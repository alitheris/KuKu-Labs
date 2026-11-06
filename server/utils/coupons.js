// server/utils/coupons.js — the owner's own coupon codes: a custom price for the Basic plan (monthly from $10 down to $0, yearly from $100 down to $0),
// for the first payment, for a number of months, or for as long as the subscription lasts. Made and deleted only in the admin page.
//
// Every code is also a coupon in Stripe, and Stripe applies it at checkout: the browser only ever names a code. A code can be limited to a number of
// people and to a date, and deleting it here deletes it in Stripe too, so nobody can use it afterwards (people who already used it keep their price).
const crypto = require("crypto");
const db = require("../db");
const { PLANS, stripeSettings } = require("./config");
const { basePrice } = require("./pricing");

const CODE_RE = /^[A-Z0-9]{4,20}$/;
const DURATIONS = new Set(["once", "repeating", "forever"]);
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const randomCode = (n = 8) => { const b = crypto.randomBytes(n * 2); let s = ""; for (let i = 0; s.length < n; i++) s += ALPHABET[b[i] % ALPHABET.length]; return s; };

class CouponError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

/** Checks what the admin page sent and turns it into a coupon (without saving it). Throws CouponError with a message for the owner. */
function normalize(body, fullPrices = null) {
  const b = body && typeof body === "object" ? body : {};
  const code = b.code == null || String(b.code).trim() === "" ? randomCode() : String(b.code).trim().toUpperCase();
  if (!CODE_RE.test(code)) throw new CouponError("Use 4 to 20 letters and numbers for the code, with no spaces or symbols.");
  const plan = PLANS[b.plan] ? b.plan : null;
  if (!plan) throw new CouponError("Choose the monthly or the yearly plan.");
  const full = fullPrices && fullPrices[plan] ? fullPrices[plan] : PLANS[plan].amountCents; // the plan's regular price now
  const price = Math.round(Number(b.priceCents));
  if (!Number.isFinite(price) || price < 0 || price >= full) throw new CouponError(`The price must be at least $0 and less than the full price ($${full / 100}).`);
  const duration = DURATIONS.has(b.duration) ? b.duration : null;
  if (!duration) throw new CouponError("Choose how long the price lasts.");
  if (plan === "yearly" && duration === "repeating") throw new CouponError("For the yearly plan, choose the first year or every year.");
  const months = duration === "repeating" ? Math.round(Number(b.months)) : null;
  if (duration === "repeating" && !(months >= 2 && months <= 36)) throw new CouponError("Choose between 2 and 36 months.");
  const maxUses = b.maxUses == null || b.maxUses === "" ? null : Math.round(Number(b.maxUses));
  if (maxUses !== null && !(maxUses >= 1 && maxUses <= 10000)) throw new CouponError("Allow between 1 and 10,000 people, or leave it empty for no limit.");
  const expiresAt = b.expiresAt == null || b.expiresAt === "" ? null : Math.round(Number(b.expiresAt));
  if (expiresAt !== null && !(expiresAt > Date.now() + 60000 && expiresAt < Date.now() + 5 * 365 * 864e5)) throw new CouponError("The end date must be in the future (within 5 years).");
  const note = b.note == null ? null : String(b.note).trim().slice(0, 120) || null;
  // A paid price always needs a card. A free one asks for it too unless the owner says not to: then the person is charged the full price
  // when the free time ends, unless they cancel first (a card is never asked for a coupon that is free forever without it).
  const cardRequired = price > 0 ? 1 : b.cardRequired === false ? 0 : 1;
  if (price === 0 && duration !== "forever" && !cardRequired) throw new CouponError("A free start that turns into a paid plan needs a card. Tick “Ask for their card”, or make it free every month.");
  return { code, plan, price_cents: price, duration, months, max_uses: maxUses, expires_at: expiresAt, note, card_required: cardRequired };
}

/** Is this code already someone's affiliate code or link, or another coupon? (A code must mean one thing only.) */
async function codeTaken(code) {
  return !!(await db.get(`SELECT 1 AS x FROM owner_coupons WHERE code = ? UNION ALL SELECT 1 FROM affiliates WHERE code = ? OR link_code = ? UNION ALL SELECT 1 FROM affiliate_retired_codes WHERE code = ? LIMIT 1`, [code, code, code, code]));
}

/** Makes the coupon in Stripe, then saves it. */
async function create(client, body, adminEmail) {
  const c = normalize(body, { monthly: await basePrice("monthly"), yearly: await basePrice("yearly") });
  if (await codeTaken(c.code)) throw new CouponError("That code is already in use (as a coupon or an affiliate code). Choose another.", 409);
  const full = await basePrice(c.plan), mode = stripeSettings().mode || "test";
  const params = {
    currency: PLANS[c.plan].currency,
    duration: c.duration,
    name: `${c.code} · ${c.price_cents === 0 ? "free" : `$${(c.price_cents / 100).toFixed(2)}`} ${c.plan}`.slice(0, 40),
    metadata: { app: "kuku-labs", kind: "owner", code: c.code },
  };
  if (c.price_cents === 0) params.percent_off = 100; else params.amount_off = full - c.price_cents;
  if (c.duration === "repeating") params.duration_in_months = c.months;
  if (c.max_uses) params.max_redemptions = c.max_uses;
  if (c.expires_at) params.redeem_by = Math.floor(c.expires_at / 1000);
  let sc;
  try { sc = await client.coupons.create(params); }
  catch (e) {
    const perm = e && (e.type === "StripePermissionError" || e.statusCode === 403);
    throw new CouponError(perm ? "Stripe refused to make the coupon: your Stripe key needs the “Coupons: Write” permission." : `Stripe couldn’t make the coupon: ${String((e && e.message) || "unknown error").slice(0, 160)}`, 502);
  }
  const row = { id: crypto.randomUUID(), ...c, uses: 0, stripe_coupon_id: sc.id, mode, created_by: adminEmail || null, created_at: Date.now() };
  try {
    await db.run(`INSERT INTO owner_coupons (id, code, plan, price_cents, duration, months, max_uses, uses, expires_at, stripe_coupon_id, mode, note, created_by, created_at, card_required) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.code, row.plan, row.price_cents, row.duration, row.months, row.max_uses, row.expires_at, row.stripe_coupon_id, row.mode, row.note, row.created_by, row.created_at, row.card_required]);
  } catch (e) {
    try { await client.coupons.del(sc.id); } catch (_) { /* best effort */ }
    if (/UNIQUE|constraint/i.test(String(e && e.message))) throw new CouponError("That code was just taken. Choose another.", 409);
    throw e;
  }
  return row;
}

/** Deletes a coupon here and in Stripe. It stops working at once; subscriptions that already use it keep their price. */
async function remove(client, id) {
  const row = await db.get(`SELECT * FROM owner_coupons WHERE id = ?`, [id]);
  if (!row) return null;
  if (client) {
    try { await client.coupons.del(row.stripe_coupon_id); }
    catch (e) { if (!(e && (e.code === "resource_missing" || e.statusCode === 404))) throw new CouponError(`Stripe couldn’t delete the coupon: ${String((e && e.message) || "").slice(0, 160)}`, 502); }
  }
  await db.run(`DELETE FROM owner_coupons WHERE id = ?`, [id]);
  await db.run(`DELETE FROM owner_coupon_uses WHERE coupon_id = ?`, [id]);
  return row;
}

/** Why a coupon can't be used right now, or null if it can. */
function unusable(row, now = Date.now()) {
  if (row.mode !== (stripeSettings().mode || "test")) return "That code isn’t valid.";
  if (row.expires_at && now > row.expires_at) return "That code has expired.";
  if (row.max_uses && row.uses >= row.max_uses) return "That code has already been used.";
  return null;
}
/** The coupon for a typed code, if there is one (whatever its state), or null. */
async function byCode(raw) {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  if (!CODE_RE.test(code)) return null;
  return db.get(`SELECT * FROM owner_coupons WHERE code = ?`, [code]);
}

/** Does checkout ask for a card? Always for a price; for a free coupon, unless it is free forever and the owner said no card
 * (coupons made before this choice existed: free forever means no card, as before). */
const needsCard = (row) => Number(row.price_cents) > 0 || (row.card_required == null ? row.duration !== "forever" : !!Number(row.card_required));

/** What a buyer sees: the price, and for how long. */
function describe(row) {
  const price = row.price_cents === 0 ? "free" : `$${(row.price_cents / 100).toFixed(2).replace(/\.00$/, "")}`;
  const unit = row.plan === "yearly" ? "year" : "month";
  const span = row.duration === "once" ? `for your first ${unit}` : row.duration === "forever" ? `every ${unit}` : `for ${row.months} months`;
  return { plan: row.plan, priceCents: row.price_cents, duration: row.duration, months: row.months, cardRequired: needsCard(row), text: `${price} ${span}` };
}

/** One more person has used it (counted when their first payment is confirmed, inside that payment's own step). Each person counts once. */
async function countUseTx(tx, id, userId) {
  const r = await tx.run(`INSERT OR IGNORE INTO owner_coupon_uses (coupon_id, user_id, used_at) VALUES (?, ?, ?)`, [id, userId, Date.now()]);
  if (r.changes) await tx.run(`UPDATE owner_coupons SET uses = uses + 1 WHERE id = ?`, [id]);
}
/** Has this person already used this coupon? (Each person can use a coupon once.) */
const usedBy = async (id, userId) => !!(await db.get(`SELECT 1 AS x FROM owner_coupon_uses WHERE coupon_id = ? AND user_id = ?`, [id, userId]));

const list = () => db.all(`SELECT * FROM owner_coupons ORDER BY created_at DESC LIMIT 500`);

module.exports = { CouponError, normalize, create, remove, byCode, unusable, describe, needsCard, countUseTx, usedBy, list, randomCode, codeTaken };
