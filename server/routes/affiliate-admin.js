// server/routes/affiliate-admin.js — the owner's view of the affiliate program (admins only).
//
//   GET  /api/admin/affiliates            everyone, with clicks, buyers, sales, earned, pending, payable, paid and any open payout request
//   GET  /api/admin/affiliates/:id        one person in detail: sales, payouts, and the audit trail
//   POST /api/admin/affiliates/:id/pay    "I have paid them": turns payable money into PAID (an append-only, signed entry), closes their request
//   POST /api/admin/affiliates/:id/bonus  the 6-month program switch (it also starts by itself at 50 sales in a calendar month)
//   POST /api/admin/affiliates/:id/status active | suspended | banned (a ban also ends their sessions and blocks the email for good)
const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const { requireAdmin } = require("../utils/guards");
const { isAdminEmail } = require("../utils/config");
const A = require("../utils/affiliate");

const router = express.Router();
router.use(requireAdmin);
const fail = (res, status, code, error) => res.status(status).json({ code, error });
const ID = /^[A-Za-z0-9-]{8,64}$/;

const shape = (a, L, open) => ({
  id: a.id, email: a.email, name: a.name, code: a.code, linkCode: a.link_code, status: a.status, strikes: Number(a.strikes),
  bonus: Number(a.recurring_months) > 0, createdAt: Number(a.created_at), termsVersion: a.terms_version,
  clicks: L.clicks, buyers: L.buyers, sales: L.sales, earnedCents: L.earned, pendingCents: L.pending, payableCents: L.payable, paidCents: L.paid,
  tampered: L.tampered, openRequest: open ? { code: open.code, amountCents: Number(open.amount_cents), createdAt: Number(open.created_at) } : null,
});

router.get("/", async (req, res) => {
  const rows = await db.all(`SELECT a.*, u.email AS email, u.name AS name FROM affiliates a JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 500`);
  const L = await A.ledgers(rows.map((r) => r.id));
  const open = new Map((await db.all(`SELECT * FROM affiliate_requests WHERE status = 'open'`)).map((r) => [r.affiliate_id, r]));
  const list = rows.map((r) => shape(r, L.get(r.id), open.get(r.id)));
  res.set("Cache-Control", "no-store").json({
    affiliates: list,
    totals: { people: list.length, payableCents: list.reduce((s, a) => s + a.payableCents, 0), pendingCents: list.reduce((s, a) => s + a.pendingCents, 0), paidCents: list.reduce((s, a) => s + a.paidCents, 0), openRequests: list.filter((a) => a.openRequest).length, tampered: list.filter((a) => a.tampered).length },
    holdDays: A.holdDays(), minPayoutCents: A.MIN_PAYOUT_CENTS, secretConfigured: A.secretConfigured(),
  });
});

router.get("/:id", async (req, res) => {
  if (!ID.test(req.params.id)) return fail(res, 404, "not_found", "Not found.");
  const a = await db.get(`SELECT a.*, u.email AS email, u.name AS name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?`, [req.params.id]);
  if (!a) return fail(res, 404, "not_found", "Not found.");
  const L = (await A.ledgers([a.id])).get(a.id);
  const open = await db.get(`SELECT * FROM affiliate_requests WHERE affiliate_id = ? AND status = 'open'`, [a.id]);
  const commissions = (await db.all(`SELECT c.id, c.created_at, c.amount_cents, c.kind, c.seq, c.status, c.releases_at, c.sig, c.affiliate_id, c.buyer_user_id, c.invoice_id, u.email AS buyer_email FROM affiliate_commissions c LEFT JOIN users u ON u.id = c.buyer_user_id WHERE c.affiliate_id = ? ORDER BY c.created_at DESC LIMIT 200`, [a.id]))
    .map((c) => ({ at: Number(c.created_at), amountCents: Number(c.amount_cents), kind: c.kind, seq: Number(c.seq), status: c.status, releasesAt: Number(c.releases_at), buyer: c.buyer_email || "(deleted account)", valid: A.commissionOk(c) }));
  const payouts = (await db.all(`SELECT * FROM affiliate_payouts WHERE affiliate_id = ? ORDER BY created_at DESC LIMIT 100`, [a.id])).map((p) => ({ at: Number(p.created_at), amountCents: Number(p.amount_cents), by: p.admin_email, note: p.note, valid: A.payoutOk(p) }));
  const events = (await db.all(`SELECT * FROM affiliate_events WHERE affiliate_id = ? ORDER BY created_at DESC LIMIT 100`, [a.id])).map((e) => ({ at: Number(e.created_at), actor: e.actor, by: e.actor_email, action: e.action, detail: e.detail }));
  res.set("Cache-Control", "no-store").json({ affiliate: shape(a, L, open), commissions, payouts, events });
});

/** payable, computed INSIDE the transaction from the signed rows, so two clicks can never pay the same money twice */
async function payableIn(tx, id, now = Date.now()) {
  let released = 0, paid = 0, bad = 0;
  for (const c of await tx.all(`SELECT * FROM affiliate_commissions WHERE affiliate_id = ?`, [id])) { if (!A.commissionOk(c)) { bad++; continue; } if (c.status === "active" && Number(c.releases_at) <= now) released += Number(c.amount_cents); }
  for (const p of await tx.all(`SELECT * FROM affiliate_payouts WHERE affiliate_id = ?`, [id])) { if (!A.payoutOk(p)) { bad++; continue; } paid += Number(p.amount_cents); }
  return { payable: Math.max(0, released - paid), bad };
}

router.post("/:id/pay", async (req, res) => {
  if (!ID.test(req.params.id)) return fail(res, 404, "not_found", "Not found.");
  const a = await db.get(`SELECT * FROM affiliates WHERE id = ?`, [req.params.id]);
  if (!a) return fail(res, 404, "not_found", "Not found.");
  const asked = req.body?.amountCents;
  if (asked != null && !(Number.isInteger(asked) && asked > 0)) return fail(res, 400, "bad_amount", "Enter a whole number of cents above zero, or leave it empty to pay everything that is payable.");
  const note = String(req.body?.note || "").slice(0, 200);
  const out = await db.transaction(async (tx) => {
    const { payable, bad } = await payableIn(tx, a.id);
    if (bad) return { error: [409, "integrity", "A figure for this person doesn’t match its signature, so nothing can be paid until you have looked into it."] };
    if (payable <= 0) return { error: [409, "nothing_payable", "There is nothing payable for this person right now."] };
    const amount = asked == null ? payable : asked;
    if (amount > payable) return { error: [409, "too_much", `Only ${A.money(payable)} is payable.`] };
    const now = Date.now(), p = { id: crypto.randomUUID(), affiliate_id: a.id, amount_cents: amount, admin_email: req.user.email, created_at: now };
    await tx.run(`INSERT INTO affiliate_payouts (id, affiliate_id, amount_cents, admin_email, note, created_at, sig) VALUES (?, ?, ?, ?, ?, ?, ?)`, [p.id, p.affiliate_id, p.amount_cents, p.admin_email, note || null, p.created_at, A.payoutSig(p)]);
    const left = payable - amount;
    if (left < A.MIN_PAYOUT_CENTS) await tx.run(`UPDATE affiliate_requests SET status = 'paid', closed_at = ? WHERE affiliate_id = ? AND status = 'open'`, [now, a.id]); // the request is answered
    await A.event(tx, a.id, "admin", req.user.email, "payout_marked_paid", { cents: amount, note: note || undefined });
    return { paid: amount, left };
  });
  if (out.error) return fail(res, ...out.error);
  res.json({ ok: true, paidCents: out.paid, payableCents: out.left });
});

router.post("/:id/bonus", async (req, res) => {
  if (!ID.test(req.params.id) || typeof req.body?.enabled !== "boolean") return fail(res, 400, "bad_request", "Invalid request.");
  const a = await db.get(`SELECT id FROM affiliates WHERE id = ?`, [req.params.id]);
  if (!a) return fail(res, 404, "not_found", "Not found.");
  await db.run(`UPDATE affiliates SET recurring_months = ? WHERE id = ?`, [req.body.enabled ? A.BONUS_MONTHS : 0, a.id]);
  await A.event(db, a.id, "admin", req.user.email, req.body.enabled ? "bonus_on" : "bonus_off", null);
  res.json({ ok: true, bonus: req.body.enabled });
});

router.post("/:id/status", async (req, res) => {
  const status = req.body?.status;
  if (!ID.test(req.params.id) || !["active", "suspended", "banned"].includes(status)) return fail(res, 400, "bad_request", "Invalid request.");
  const a = await db.get(`SELECT a.*, u.email AS email FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?`, [req.params.id]);
  if (!a) return fail(res, 404, "not_found", "Not found.");
  if (isAdminEmail(a.email)) return fail(res, 400, "admin", "An admin account can’t be suspended or banned here.");
  const reason = String(req.body?.reason || "").slice(0, 200);
  const now = Date.now();
  await db.transaction(async (tx) => {
    await tx.run(`UPDATE affiliates SET status = ?, strikes = CASE WHEN ? = 'active' THEN 0 ELSE strikes END WHERE id = ?`, [status, status, a.id]);
    if (status === "banned") {
      await tx.run(`UPDATE users SET banned_at = ? WHERE id = ?`, [now, a.user_id]);
      await tx.run(`DELETE FROM sessions WHERE user_id = ?`, [a.user_id]); // signed out everywhere, at once
      await tx.run(`INSERT OR REPLACE INTO banned_emails (email_norm, reason, created_at, created_by) VALUES (?, ?, ?, ?)`, [A.normalizeEmail(a.email), reason || "affiliate terms", now, req.user.email]);
      await tx.run(`UPDATE affiliate_requests SET status = 'cancelled', closed_at = ? WHERE affiliate_id = ? AND status = 'open'`, [now, a.id]);
    } else if (a.status === "banned") { // lifting a ban
      await tx.run(`UPDATE users SET banned_at = NULL WHERE id = ?`, [a.user_id]);
      await tx.run(`DELETE FROM banned_emails WHERE email_norm = ?`, [A.normalizeEmail(a.email)]);
    }
    await A.event(tx, a.id, "admin", req.user.email, `status_${status}`, reason || null);
  });
  res.json({ ok: true, status });
});

module.exports = router;
