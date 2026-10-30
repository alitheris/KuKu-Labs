// server/utils/affiliate.js — the affiliate program: rules, the signed money ledger, and the "credit this sale once" logic.
//
// HOW MONEY MOVES (and why it is hard to cheat):
//   • A commission is created ONLY by a Stripe-signed "invoice.paid" message (see utils/stripe.js → fulfillInvoice), inside the same all-or-nothing
//     database step that records the payment. The browser never sends an amount, an affiliate id or a status that the server believes.
//   • One invoice can produce at most one commission (invoice_id is UNIQUE). A full refund REVERSES its commission.
//   • Every commission and every payout row carries an HMAC signature made with a server-side secret. If anyone edits a row behind the app's back
//     (a leaked database token, a typo in a console) the signature no longer matches: that row is ignored, the affiliate's payouts are frozen
//     and the admin page shows a warning.
//   • Payouts are APPEND-ONLY entries made by the owner. "Payable" is always computed (released commissions − payouts), never stored.
const crypto = require("crypto");
const db = require("../db");
const { addMonths } = require("./config");

const COMMISSION_CENTS = 200; // earned per qualifying sale
const DISCOUNT_CENTS = { monthly: 200, yearly: 1000 }; // off the buyer's FIRST payment: $10 → $8 a month, $100 → $90 a year
const MIN_PAYOUT_CENTS = 2000; // the smallest amount that can be requested
const BONUS_MONTHS = 6; // the 6-month program: $2 for each month a referred customer keeps paying, up to 6 months from their first payment
const PROMO_SALES = 50; // 50 qualifying sales in one calendar month (UTC) move an affiliate to the 6-month program, by themselves
const MAX_STRIKES = 3; // tampering signals before an account is paused
const TERMS_VERSION = "2026-10-26";
const DAY = 86400000;

const holdDays = () => { const n = Number(process.env.AFFILIATE_HOLD_DAYS); return Number.isFinite(n) && n >= 0 && n <= 90 ? n : 7; }; // time for refunds to show up before money becomes payable

// ---------------------------------------------------------------------------------------------- codes
const RESERVED = new Set(["ADMIN", "KUKU", "KUKULABS", "SUPPORT", "STAFF", "OFFICIAL", "FREE", "TEST", "STRIPE", "PAYPAL", "NULL", "UNDEFINED", "ROOT", "HELP", "SALE", "PROMO", "DISCOUNT", "COUPON", "AFFILIATE", "OWNER"]);
const CODE_RE = /^[A-Z0-9]{4,20}$/;
function validateCode(raw) {
  if (typeof raw !== "string") return { ok: false, error: "Use 4 to 20 letters and numbers, with no spaces or symbols." }; // never coerce: an array or object must not pass as text
  const code = raw.trim().toUpperCase();
  if (!CODE_RE.test(code)) return { ok: false, error: "Use 4 to 20 letters and numbers, with no spaces or symbols." };
  if (!/[A-Z]/.test(code)) return { ok: false, error: "Include at least one letter." };
  if (RESERVED.has(code) || /^KUKU/.test(code)) return { ok: false, error: "That code isn’t available. Please choose another." };
  return { ok: true, code };
}
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no 0/O, 1/I/L: nothing to misread
function randomCode(n) { let s = ""; const b = crypto.randomBytes(n * 2); for (let i = 0; s.length < n; i++) s += ALPHABET[b[i] % ALPHABET.length]; return s; }
const newLinkCode = () => randomCode(10);
const newRequestCode = () => `KP-${randomCode(6)}`;

/** One address per person: lower case, no "+tag", and Gmail's dots ignored: so a second email can't pose as a different buyer. */
function normalizeEmail(e) {
  const raw = String(e == null ? "" : e).trim().toLowerCase();
  const at = raw.lastIndexOf("@");
  if (at < 1) return raw;
  let local = raw.slice(0, at).split("+")[0], domain = raw.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

// ---------------------------------------------------------------------------------------------- the signature
/** True when the owner has set a secret of their own. Without one the signatures use a key that is in the source code, which proves nothing. */
const secretConfigured = () => !!(process.env.AFFILIATE_SECRET || process.env.SESSION_SECRET);
function secret() { return crypto.createHmac("sha256", process.env.AFFILIATE_SECRET || process.env.SESSION_SECRET || "kuku-development-only-secret").update("kuku-affiliate-ledger-v1").digest(); }
const sign = (parts) => crypto.createHmac("sha256", secret()).update(parts.map((p) => String(p == null ? "" : p)).join("|")).digest("hex");
const same = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const commissionSig = (c) => sign(["commission", c.id, c.affiliate_id, c.buyer_user_id, c.invoice_id, c.amount_cents, c.kind, c.seq, c.status, c.created_at, c.releases_at]);
const payoutSig = (p) => sign(["payout", p.id, p.affiliate_id, p.amount_cents, p.admin_email, p.created_at]);
const commissionOk = (c) => same(c.sig, commissionSig(c));
const payoutOk = (p) => same(p.sig, payoutSig(p));

// ---------------------------------------------------------------------------------------------- audit trail and strikes
async function event(q, affiliateId, actor, actorEmail, action, detail) {
  await q.run(`INSERT INTO affiliate_events (affiliate_id, actor, actor_email, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)`, [affiliateId || null, actor, actorEmail || null, action, detail == null ? null : String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600), Date.now()]);
}
/**
 * A clear sign of tampering (a request that tries to set money, status or someone else's data). Three strikes pause the affiliate account:
 * its earnings are frozen and the owner sees it at once. It is deliberately NOT a ban: a person decides that.
 */
async function strike(affiliateId, reason, detail) {
  const a = await db.get(`SELECT id, status, strikes FROM affiliates WHERE id = ?`, [affiliateId]);
  if (!a) return null;
  const strikes = Number(a.strikes) + 1;
  await event(db, a.id, "system", null, "strike", { reason, detail, strikes });
  if (strikes >= MAX_STRIKES && a.status === "active") {
    await db.run(`UPDATE affiliates SET strikes = ?, status = 'suspended' WHERE id = ?`, [strikes, a.id]);
    await event(db, a.id, "system", null, "auto_suspended", `after ${strikes} tampering signals`);
  } else await db.run(`UPDATE affiliates SET strikes = ? WHERE id = ?`, [strikes, a.id]);
  return strikes;
}
/** Body fields no honest page ever sends to an affiliate endpoint. Sending one is a tampering signal. */
const SENSITIVE_FIELDS = new Set(["affiliateid", "affiliate_id", "userid", "user_id", "amount", "amountcents", "amount_cents", "earnings", "earned", "payable", "paid", "pending", "status", "strikes", "bonus", "recurring", "recurring_months", "months", "sig", "id", "role", "isadmin", "admin", "commission", "balance", "sales", "clicks", "buyers", "linkcode", "link_code", "referred_by", "banned"]);
function tamperedKeys(body) { return body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).filter((k) => SENSITIVE_FIELDS.has(String(k).toLowerCase())) : []; }

// ---------------------------------------------------------------------------------------------- the numbers
/** Everything the dashboards show, computed from the signed rows (rows that fail their signature are left out and counted as "tampered"). */
async function ledgers(ids, now = Date.now()) {
  const out = new Map();
  if (!ids.length) return out;
  const ph = ids.map(() => "?").join(",");
  const [com, pay, clicks] = await Promise.all([
    db.all(`SELECT * FROM affiliate_commissions WHERE affiliate_id IN (${ph}) ORDER BY created_at DESC`, ids),
    db.all(`SELECT * FROM affiliate_payouts WHERE affiliate_id IN (${ph}) ORDER BY created_at DESC`, ids),
    db.all(`SELECT affiliate_id, COUNT(*) AS n FROM affiliate_clicks WHERE affiliate_id IN (${ph}) GROUP BY affiliate_id`, ids),
  ]);
  for (const id of ids) out.set(id, { clicks: 0, buyers: 0, sales: 0, earned: 0, monthly: 0, pending: 0, released: 0, paid: 0, payable: 0, tampered: 0, recent: [], payouts: [] });
  for (const c of clicks) out.get(c.affiliate_id).clicks = Number(c.n);
  const buyers = new Map(ids.map((i) => [i, new Set()]));
  for (const c of com) {
    const L = out.get(c.affiliate_id);
    if (!commissionOk(c)) { L.tampered++; continue; }
    if (c.status !== "active") continue;
    if (c.kind === "first") L.sales++; else L.monthly += Number(c.amount_cents); // a "sale" is a new subscriber; a later month of theirs is a monthly payment
    L.earned += Number(c.amount_cents); buyers.get(c.affiliate_id).add(c.buyer_user_id || c.id);
    if (Number(c.releases_at) > now) L.pending += Number(c.amount_cents);
    if (L.recent.length < 30) L.recent.push({ at: Number(c.created_at), amountCents: Number(c.amount_cents), releasesAt: Number(c.releases_at), month: Number(c.seq) || 1 });
  }
  for (const p of pay) {
    const L = out.get(p.affiliate_id);
    if (!payoutOk(p)) { L.tampered++; continue; }
    L.paid += Number(p.amount_cents);
    L.payouts.push({ at: Number(p.created_at), amountCents: Number(p.amount_cents) });
  }
  for (const id of ids) { const L = out.get(id); L.buyers = buyers.get(id).size; L.released = L.earned - L.pending; L.payable = Math.max(0, L.released - L.paid); }
  return out;
}

// ---------------------------------------------------------------------------------------------- crediting a sale (called inside the payment's own transaction)
/**
 * An invoice was paid. If the buyer came through an affiliate, credit them. Called from fulfillInvoice, inside its transaction, so the payment record,
 * the plan and the commission appear together or not at all.
 *   • A referral is established ONLY by the first invoice, from the metadata our own server put on the checkout (never from anything the browser sent later).
 *   • Not credited: your own purchase (same account or same normalised email), a buyer who had paid before, a paused or banned affiliate.
 *   • Renewals earn only on the 6-month program (reached with 50 sales in one calendar month, or granted by the owner): $2 per paid invoice,
 *     up to 6 payments in all (the first is month 1), within 6 months of the customer's first payment. A cancelled subscription has no more invoices.
 */
async function creditInTx(tx, { invoice, user, meta, first, now = Date.now() }) {
  let aff = null, kind, seq;
  if (first) {
    const id = String((meta && meta.affiliate_id) || "");
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id) || user.referred_by) return null;
    aff = await tx.get(`SELECT a.*, u.email AS owner_email FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?`, [id]);
    if (!aff) return null;
    const why = aff.status !== "active" ? `affiliate is ${aff.status}`
      : aff.user_id === user.id || normalizeEmail(aff.owner_email) === normalizeEmail(user.email) ? "self referral"
      : Number((await tx.get(`SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status IN ('paid', 'refunded') AND session_id != ?`, [user.id, invoice.id])).n) > 0 ? "buyer had paid before" : null;
    if (why) { await event(tx, aff.id, "system", null, "sale_not_credited", { invoice: invoice.id, why }); return { status: "blocked", why }; }
    await tx.run(`UPDATE users SET referred_by = ?, referred_via = ?, referred_at = ? WHERE id = ? AND referred_by IS NULL`, [aff.id, meta.affiliate_via === "link" ? "link" : "coupon", now, user.id]);
    kind = "first"; seq = 1;
  } else {
    if (!user.referred_by) return null;
    aff = await tx.get(`SELECT * FROM affiliates WHERE id = ?`, [user.referred_by]);
    if (!aff || aff.status !== "active" || !(Number(aff.recurring_months) > 0)) return null;
    if (now > addMonths(Number(user.referred_at) || now, Number(aff.recurring_months))) return null;
    const n = Number((await tx.get(`SELECT COUNT(*) AS n FROM affiliate_commissions WHERE affiliate_id = ? AND buyer_user_id = ?`, [aff.id, user.id])).n);
    if (n >= Number(aff.recurring_months)) return null;
    kind = "recurring"; seq = n + 1;
  }
  const c = { id: crypto.randomUUID(), affiliate_id: aff.id, buyer_user_id: user.id, invoice_id: invoice.id, amount_cents: COMMISSION_CENTS, kind, seq, status: "active", created_at: now, releases_at: now + holdDays() * DAY };
  await tx.run(`INSERT INTO affiliate_commissions (id, affiliate_id, buyer_user_id, invoice_id, amount_cents, kind, seq, status, created_at, releases_at, sig) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [c.id, c.affiliate_id, c.buyer_user_id, c.invoice_id, c.amount_cents, c.kind, c.seq, c.status, c.created_at, c.releases_at, commissionSig(c)]);
  await event(tx, aff.id, "system", null, "commission", { invoice: invoice.id, kind, seq, cents: COMMISSION_CENTS });
  // 50 qualifying sales in one calendar month: the 6-month program starts (stated in the Affiliate Terms; the owner can also grant it by hand)
  let promoted = false;
  if (kind === "first" && !(Number(aff.recurring_months) > 0) && !(await tx.get(`SELECT 1 AS x FROM affiliate_events WHERE affiliate_id = ? AND action = 'bonus_off' LIMIT 1`, [aff.id]))) { // (the owner switched it off: that is final)
    const sales = await monthSales(tx, aff.id, now);
    if (sales >= PROMO_SALES) {
      await tx.run(`UPDATE affiliates SET recurring_months = ? WHERE id = ? AND recurring_months = 0`, [BONUS_MONTHS, aff.id]);
      await event(tx, aff.id, "system", null, "promoted_six_month", { sales, month: monthKey(now) });
      promoted = true;
    }
  }
  return { status: "credited", affiliateId: aff.id, kind, seq, promoted };
}

/** The calendar month (UTC) a time falls in: its first instant, the first instant of the next one, and a label such as "2026-10". */
function monthBounds(now = Date.now()) {
  const d = new Date(now);
  return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
}
const monthKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);
/** New subscribers credited to an affiliate this calendar month: only signed rows that are still valid (a refunded sale doesn't count). */
async function monthSales(q, affiliateId, now = Date.now()) {
  const { start, end } = monthBounds(now);
  const rows = await q.all(`SELECT * FROM affiliate_commissions WHERE affiliate_id = ? AND kind = 'first' AND created_at >= ? AND created_at < ?`, [affiliateId, start, end]);
  return rows.filter((r) => r.status === "active" && commissionOk(r)).length;
}

/** Progress towards the 6-month program, for the affiliate's dashboard. */
async function promotionProgress(aff, now = Date.now()) {
  const { end } = monthBounds(now);
  const earned = Number(aff.recurring_months) > 0;
  let since = null;
  if (earned) { const e = await db.get(`SELECT created_at FROM affiliate_events WHERE affiliate_id = ? AND action IN ('promoted_six_month', 'bonus_on') ORDER BY created_at DESC LIMIT 1`, [aff.id]); since = e ? Number(e.created_at) : null; }
  return { target: PROMO_SALES, months: BONUS_MONTHS, sales: aff.code ? await monthSales(db, aff.id, now) : 0, resetsAt: end, daysLeft: Math.max(1, Math.ceil((end - now) / DAY)), state: earned ? "earned" : "open", since };
}

/** A full refund took a payment back: take its commission back too (re-signed, so a hand edit of the status still shows). */
async function reverseForInvoiceTx(tx, invoiceId, now = Date.now()) {
  const c = await tx.get(`SELECT * FROM affiliate_commissions WHERE invoice_id = ?`, [invoiceId]);
  if (!c || c.status === "reversed") return null;
  const r = { ...c, status: "reversed" };
  await tx.run(`UPDATE affiliate_commissions SET status = 'reversed', sig = ? WHERE id = ?`, [commissionSig(r), c.id]);
  await event(tx, c.affiliate_id, "system", null, "commission_reversed", { invoice: invoiceId });
  return { status: "reversed", affiliateId: c.affiliate_id };
}

// ---------------------------------------------------------------------------------------------- at checkout
class ReferralError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
/**
 * Works out whether this person gets the first-payment discount, and for whom. A typed COUPON CODE wins over a stored LINK; a bad code is an error the
 * person should see, a stale link is simply ignored. Only new subscribers qualify, and never for their own code.
 */
async function resolveReferral(user, { code, ref } = {}) {
  const typed = code != null && !(typeof code === "string" && code.trim() === "");
  if (!typed && (typeof ref !== "string" || ref.trim() === "")) return null;
  const paidBefore = Number((await db.get(`SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status IN ('paid', 'refunded')`, [user.id])).n) > 0;
  if (typed) {
    const v = validateCode(code);
    const aff = v.ok ? await db.get(`SELECT a.*, u.email AS owner_email FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.code = ? AND a.status = 'active'`, [v.code]) : null;
    if (!aff) throw new ReferralError("That code isn’t valid.");
    if (aff.user_id === user.id || normalizeEmail(aff.owner_email) === normalizeEmail(user.email)) { await event(db, aff.id, "system", null, "own_code_attempt", null); throw new ReferralError("You can’t use your own code."); }
    if (paidBefore || user.referred_by) throw new ReferralError("Referral codes are for new subscribers.");
    return { affiliate: aff, via: "coupon" };
  }
  const link = ref.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,16}$/.test(link) || paidBefore || user.referred_by) return null;
  const aff = await db.get(`SELECT a.*, u.email AS owner_email FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.link_code = ? AND a.status = 'active'`, [link]);
  if (!aff || aff.user_id === user.id || normalizeEmail(aff.owner_email) === normalizeEmail(user.email)) return null;
  return { affiliate: aff, via: "link" };
}

/** The Stripe coupon for a plan's first-payment discount ($2 off monthly, $10 off yearly): your own (STRIPE_REFERRAL_COUPON_ID / _YEARLY) or one made once, here, and remembered. */
async function referralCouponId(client, mode, plan = "monthly") {
  const yearly = plan === "yearly";
  const own = yearly ? process.env.STRIPE_REFERRAL_COUPON_ID_YEARLY : process.env.STRIPE_REFERRAL_COUPON_ID;
  if (own) return own;
  const key = `referral_coupon_id:${mode || "test"}${yearly ? ":yearly" : ""}`; // (the monthly key keeps its old name so an existing coupon is still used)
  const row = await db.get(`SELECT value FROM app_settings WHERE key = ?`, [key]);
  if (row && row.value) return row.value;
  const c = await client.coupons.create({ amount_off: DISCOUNT_CENTS[yearly ? "yearly" : "monthly"], currency: "usd", duration: "once", name: yearly ? "Referral discount (yearly)" : "Referral discount", metadata: { app: "kuku-labs", plan: yearly ? "yearly" : "monthly" } });
  await db.run(`INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)`, [key, c.id]);
  return (await db.get(`SELECT value FROM app_settings WHERE key = ?`, [key])).value;
}

// ---------------------------------------------------------------------------------------------- payout requests
const money = (cents) => `$${(Number(cents) / 100).toFixed(2)}`;
function payoutMessage({ name, email, code, requestCode, amountCents }) {
  return [
    "Hello KUKU Labs, I would like to request my affiliate payout.",
    "",
    `Name: ${name || "-"}`,
    `Email: ${email}`,
    `Affiliate code: ${code || "-"}`,
    `Request ID: ${requestCode}`,
    `Amount: ${money(amountCents)}`,
  ].join("\n");
}
/** Where an affiliate emails their payout request (the same address the owner is notified at), or "" when none is set. */
const payoutEmail = () => (process.env.AFFILIATE_NOTIFY_EMAIL || process.env.CONTACT_EMAIL || String(process.env.ADMIN_EMAILS || "").split(",")[0] || "").trim();
const payoutMailto = (requestCode, message) => {
  const to = payoutEmail();
  return to ? `mailto:${to}?subject=${encodeURIComponent(`Affiliate payout request ${requestCode}`)}&body=${encodeURIComponent(message)}` : "";
};

/** Unique-visitor key for click counting: a keyed hash of the visitor's cookie (never the cookie, never an address). */
const visitorHash = (token) => sign(["visitor", token]);
const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

module.exports = {
  COMMISSION_CENTS, DISCOUNT_CENTS, MIN_PAYOUT_CENTS, BONUS_MONTHS, PROMO_SALES, monthBounds, monthSales, promotionProgress, MAX_STRIKES, TERMS_VERSION, holdDays, payoutEmail,
  secretConfigured, validateCode, newLinkCode, newRequestCode, normalizeEmail, sign, commissionSig, payoutSig, commissionOk, payoutOk,
  event, strike, tamperedKeys, ledgers, creditInTx, reverseForInvoiceTx, resolveReferral, ReferralError, referralCouponId,
  money, payoutMessage, payoutMailto, visitorHash, today,
};
