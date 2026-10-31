// server/routes/affiliate.js — the affiliate program, from the affiliate's side.
//
//   GET  /api/affiliate                 their status and dashboard (clicks, buyers, sales, earnings, payable…)
//   POST /api/affiliate/activate        agree to the Affiliate Terms and switch the account on
//   POST /api/affiliate/coupon          choose the coupon code, ONCE (this also creates their link)
//   POST /api/affiliate/payout-request  ask for a payout (only when $20 or more is payable)
//   POST /api/affiliate/validate        "does this code or link give me a discount?" (used by the Buy page)
//   POST /api/affiliate/click           a visit through a link (public; counts one per visitor per day)
//
// Nothing here ever accepts a money figure, an id or a status from the browser: who someone is comes from their session, and every number is
// computed on the server from the signed ledger. A request that tries to send such fields is treated as a tampering signal (see affiliate.strike).
const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { baseUrl } = require("../utils/config");
const A = require("../utils/affiliate");
const C = require("../utils/coupons");
const { sendNotice } = require("../utils/mailer");

const router = express.Router();
const fail = (res, status, code, error) => res.status(status).json({ code, error });
const affiliateOf = (userId) => db.get(`SELECT * FROM affiliates WHERE user_id = ?`, [userId]);
const linkFor = (aff, req) => (aff && aff.link_code ? `${baseUrl(req)}/?ref=${aff.link_code}` : null);

/** Everything the dashboard shows (and nothing the owner keeps to themselves: no strike count, no internal field names). */
async function dashboard(aff, req) {
  if (!aff) return { status: "none", minPayoutCents: A.MIN_PAYOUT_CENTS, commissionCents: A.COMMISSION_CENTS, discountCents: A.DISCOUNT_CENTS, promoSales: A.PROMO_SALES, bonusMonths: A.BONUS_MONTHS };
  const L = (await A.ledgers([aff.id])).get(aff.id);
  const open = await db.get(`SELECT * FROM affiliate_requests WHERE affiliate_id = ? AND status = 'open'`, [aff.id]);
  const frozen = L.tampered > 0;
  return {
    status: aff.status,
    code: aff.code || null,
    link: linkFor(aff, req),
    minPayoutCents: A.MIN_PAYOUT_CENTS, commissionCents: A.COMMISSION_CENTS, discountCents: A.DISCOUNT_CENTS, holdDays: A.holdDays(),
    stats: { clicks: L.clicks, buyers: L.buyers, sales: L.sales, earnedCents: L.earned, pendingCents: L.pending, payableCents: L.payable, paidCents: L.paid },
    recent: L.recent.slice(0, 20), payouts: L.payouts.slice(0, 20),
    request: open ? { code: open.code, amountCents: Number(open.amount_cents), createdAt: Number(open.created_at) } : null,
    canRequest: aff.status === "active" && !!aff.code && !frozen && !open && L.payable >= A.MIN_PAYOUT_CENTS,
    underReview: frozen, // a figure was changed outside the app: payouts wait until the owner has looked
    sixMonth: Number(aff.recurring_months) > 0, // on the 6-month program (stated in the Affiliate Terms)
    promotion: await A.promotionProgress(aff),
    monthlyCents: L.monthly, // what the later monthly payments of referred customers have earned (the 6-month program)
  };
}

/** Refuses a body that tries to set money, status or someone else's data: and, for an affiliate, counts it as a strike. */
async function guard(req, res, aff) {
  const bad = A.tamperedKeys(req.body);
  if (!bad.length) return false;
  if (aff) await A.strike(aff.id, "forbidden fields in a request", { path: req.path, fields: bad.slice(0, 6) });
  fail(res, 400, "not_allowed", "That request isn’t allowed.");
  return true;
}

router.get("/", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store").json(await dashboard(await affiliateOf(req.user.id), req));
});

router.post("/activate", requireAuth, async (req, res) => {
  const existing = await affiliateOf(req.user.id);
  if (await guard(req, res, existing)) return;
  if (existing) return res.json(await dashboard(existing, req)); // already on (or paused / banned: the status says which)
  if (req.body?.accept !== true) return fail(res, 400, "terms", "Please agree to the Affiliate Terms to continue.");
  const id = crypto.randomUUID(), now = Date.now();
  try {
    await db.run(`INSERT INTO affiliates (id, user_id, status, terms_version, terms_accepted_at, created_at) VALUES (?, ?, 'active', ?, ?, ?)`, [id, req.user.id, A.TERMS_VERSION, now, now]);
  } catch (e) { /* two clicks at once: the unique user_id makes the second a no-op */ }
  const aff = await affiliateOf(req.user.id);
  if (aff && aff.id === id) await A.event(db, id, "user", req.user.email, "activated", { terms: A.TERMS_VERSION });
  res.json(await dashboard(aff, req));
});

router.post("/coupon", requireAuth, async (req, res) => {
  const aff = await affiliateOf(req.user.id);
  if (!aff) return fail(res, 403, "not_affiliate", "Activate your affiliate account first.");
  if (await guard(req, res, aff)) return;
  if (aff.status !== "active") return fail(res, 403, "paused", "Your affiliate account is paused. Please contact us.");
  if (aff.code) return fail(res, 409, "already", "Your code is already chosen. It can’t be changed.");
  const v = A.validateCode(req.body?.code);
  if (!v.ok) return fail(res, 400, "bad_code", v.error);
  for (let attempt = 0; attempt < 6; attempt++) {
    const link = A.newLinkCode();
    try {
      const done = await db.transaction(async (tx) => {
        if (await tx.get(`SELECT 1 AS x FROM affiliates WHERE code = ? OR link_code = ? UNION ALL SELECT 1 FROM owner_coupons WHERE code = ? UNION ALL SELECT 1 FROM affiliate_retired_codes WHERE code = ? AND affiliate_id != ?`, [v.code, v.code, v.code, v.code, aff.id])) return "taken";
        if (!aff.link_code && await tx.get(`SELECT 1 AS x FROM affiliates WHERE code = ? OR link_code = ?`, [link, link])) return "retry";
        // a new code after deleting the old one keeps the same personal link
        const r = await tx.run(`UPDATE affiliates SET code = ?, link_code = COALESCE(link_code, ?), coupon_set_at = ? WHERE id = ? AND code IS NULL`, [v.code, link, Date.now(), aff.id]);
        if (r.changes) await tx.run(`DELETE FROM affiliate_retired_codes WHERE code = ? AND affiliate_id = ?`, [v.code, aff.id]);
        return r.changes ? "ok" : "already";
      });
      if (done === "retry") continue;
      if (done === "taken") return fail(res, 409, "taken", "That code is already taken. Please choose another.");
      if (done === "already") return fail(res, 409, "already", "Your code is already chosen. It can’t be changed.");
      await A.event(db, aff.id, "user", req.user.email, "coupon_chosen", { code: v.code });
      return res.json(await dashboard(await affiliateOf(req.user.id), req));
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e && e.message))) return fail(res, 409, "taken", "That code is already taken. Please choose another."); // a second person chose it at the same instant
      throw e;
    }
  }
  fail(res, 503, "busy", "Please try again.");
});

// Deletes the affiliate's coupon code: it stops working at once, and they can choose a new one (their link stays the same).
// Sales already made keep counting for them. A deleted code is retired: nobody else can take it.
router.post("/coupon/delete", requireAuth, async (req, res) => {
  const aff = await affiliateOf(req.user.id);
  if (!aff) return fail(res, 403, "not_affiliate", "Activate your affiliate account first.");
  if (await guard(req, res, aff)) return;
  if (!aff.code) return fail(res, 409, "no_code", "You don’t have a coupon code right now.");
  await db.transaction(async (tx) => {
    await tx.run(`INSERT OR REPLACE INTO affiliate_retired_codes (code, affiliate_id, retired_at) VALUES (?, ?, ?)`, [aff.code, aff.id, Date.now()]);
    await tx.run(`UPDATE affiliates SET code = NULL WHERE id = ? AND code = ?`, [aff.id, aff.code]);
  });
  await A.event(db, aff.id, "user", req.user.email, "coupon_deleted", { code: aff.code });
  res.json(await dashboard(await affiliateOf(req.user.id), req));
});

router.post("/payout-request", requireAuth, async (req, res) => {
  const aff = await affiliateOf(req.user.id);
  if (!aff) return fail(res, 403, "not_affiliate", "Activate your affiliate account first.");
  if (await guard(req, res, aff)) return;
  if (aff.status !== "active") return fail(res, 403, "paused", "Your affiliate account can’t request a payout right now.");
  const d = await dashboard(aff, req);
  if (d.underReview) return fail(res, 409, "review", "Your account is being reviewed, so payouts are on hold for now. We’ll be in touch.");
  let reqRow = await db.get(`SELECT * FROM affiliate_requests WHERE affiliate_id = ? AND status = 'open'`, [aff.id]);
  let fresh = false;
  if (!reqRow) {
    if (d.stats.payableCents < A.MIN_PAYOUT_CENTS) { await A.event(db, aff.id, "user", req.user.email, "payout_request_refused", { payable: d.stats.payableCents }); return fail(res, 400, "below_minimum", `You can request a payout once ${A.money(A.MIN_PAYOUT_CENTS)} or more is payable.`); }
    const row = { id: crypto.randomUUID(), code: A.newRequestCode(), affiliate_id: aff.id, amount_cents: d.stats.payableCents, created_at: Date.now() };
    try {
      await db.run(`INSERT INTO affiliate_requests (id, code, affiliate_id, amount_cents, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)`, [row.id, row.code, row.affiliate_id, row.amount_cents, row.created_at]);
      reqRow = row; fresh = true;
    } catch (e) { reqRow = await db.get(`SELECT * FROM affiliate_requests WHERE affiliate_id = ? AND status = 'open'`, [aff.id]); if (!reqRow) throw e; }
  }
  const message = A.payoutMessage({ name: req.user.name, email: req.user.email, code: aff.code, requestCode: reqRow.code, amountCents: Number(reqRow.amount_cents) });
  if (fresh) {
    await A.event(db, aff.id, "user", req.user.email, "payout_requested", { code: reqRow.code, cents: Number(reqRow.amount_cents) });
    const to = A.payoutEmail();
    if (to) sendNotice({ to, replyTo: req.user.email, subject: `Affiliate payout request ${reqRow.code}: ${A.money(reqRow.amount_cents)} (${req.user.email})`, text: `${message}\n\nFind them in the admin page → Affiliates (search ${reqRow.code}), pay them, then press “Mark paid”.` }).catch(() => { /* email isn't set up: the request is still recorded and shown in the admin page */ });
  }
  res.json({ request: { code: reqRow.code, amountCents: Number(reqRow.amount_cents), createdAt: Number(reqRow.created_at) }, email: { to: A.payoutEmail(), url: A.payoutMailto(reqRow.code, message), message } });
});

router.post("/validate", requireAuth, async (req, res) => {
  const aff = await affiliateOf(req.user.id);
  if (await guard(req, res, aff)) return;
  const own = await C.byCode(req.body?.code); // the owner's own coupon codes: a custom price
  if (own) { const why = C.unusable(own) || ((await C.usedBy(own.id, req.user.id)) ? "You’ve already used this code. Each code can be used once per person." : null); return res.json(why ? { valid: false, message: why } : { valid: true, via: "coupon", custom: C.describe(own) }); }
  try {
    const r = await A.resolveReferral(req.user, { code: req.body?.code, ref: req.body?.ref });
    res.json(r ? { valid: true, via: r.via, discountCents: A.DISCOUNT_CENTS } : { valid: false });
  } catch (e) {
    if (e instanceof A.ReferralError) return res.json({ valid: false, message: e.message });
    throw e;
  }
});

// a visit through someone's link: counted once per visitor per day, and never trusted for anything that earns money
const BOT = /bot|crawl|spider|slurp|headless|curl|wget|python|java\/|go-http|monitor|preview|facebookexternalhit|lighthouse/i;
router.post("/click", async (req, res) => {
  try {
    const ref = typeof req.body?.ref === "string" ? req.body.ref.trim().toUpperCase() : "";
    if (/^[A-Z0-9]{6,16}$/.test(ref) && !BOT.test(String(req.headers["user-agent"] || ""))) {
      const aff = await db.get(`SELECT id FROM affiliates WHERE link_code = ? AND status = 'active'`, [ref]);
      if (aff) {
        let v = req.cookies && req.cookies.kuku_v;
        if (!/^[a-f0-9]{32}$/.test(String(v || ""))) { v = crypto.randomBytes(16).toString("hex"); res.cookie("kuku_v", v, { httpOnly: true, sameSite: "lax", secure: /^https:/.test(baseUrl(req)), maxAge: 180 * 86400000, path: "/" }); }
        await db.run(`INSERT OR IGNORE INTO affiliate_clicks (affiliate_id, day, visitor, created_at) VALUES (?, ?, ?, ?)`, [aff.id, A.today(), A.visitorHash(v), Date.now()]);
      }
    }
  } catch (e) { /* a click must never break a page */ }
  res.status(204).end(); // the same answer for a real link, a made-up one and a bot: nothing to learn from it
});

module.exports = router;
