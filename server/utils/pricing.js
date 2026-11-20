// server/utils/pricing.js — what the Basic and Pro plans cost right now: their regular prices (set by the owner in the admin page, or the built-in
// $10 / $100 and $50 / $500) and the sale, if one is on (for any of the four plans).
//
// The regular price applies to NEW subscribers: someone who already subscribed keeps paying what they signed up at (Stripe keeps that price on
// their subscription, and the webhook checks each renewal against the price written on the subscription when it was made).
// A sale is a percentage off, for the first payment, a number of months, or for as long as they stay; it can end on a date. It is a coupon in
// Stripe, applied at checkout by the server, so nobody can give themselves a price the page doesn't offer.
const crypto = require("crypto");
const db = require("../db");
const { PLANS, stripeSettings } = require("./config");

const KEY_PRICE = (plan) => `price:${plan}`;
const KEY_SALE = "sale";
const LIMITS = { monthly: [100, 100000], yearly: [100, 1000000], pro_monthly: [100, 100000], pro_yearly: [100, 1000000] }; // $1 … $1,000 a month, $1 … $10,000 a year (in cents)
const DURATIONS = new Set(["once", "repeating", "forever"]);

class PricingError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

const get = async (key) => { const r = await db.get(`SELECT value FROM app_settings WHERE key = ?`, [key]); return r ? r.value : null; };
const put = (key, value) => db.run(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, value]);
const del = (key) => db.run(`DELETE FROM app_settings WHERE key = ?`, [key]);

/** The regular price of a plan, in cents (the owner's, else the built-in one). */
async function basePrice(plan) {
  const v = Number(await get(KEY_PRICE(plan)));
  const [lo, hi] = LIMITS[plan];
  return Number.isInteger(v) && v >= lo && v <= hi ? v : PLANS[plan].amountCents;
}

/** The sale as stored ({ percent, plans, duration, months, endsAt, label, couponId, mode, createdAt }), or null. */
async function storedSale() {
  try { const s = JSON.parse((await get(KEY_SALE)) || "null"); return s && typeof s === "object" ? s : null; } catch (e) { return null; }
}
/** Is this sale running now (not ended, and made in the same Stripe mode the site uses now)? */
const saleLive = (s, now = Date.now()) => !!s && !(s.endsAt && now >= s.endsAt) && s.mode === (stripeSettings().mode || "test");

/** What a plan's sale price is (cents), rounded the way Stripe rounds a percentage. */
const salePrice = (cents, percent) => cents - Math.round((cents * percent) / 100);

/**
 * Everything the pages need: for each plan its regular price and, while a sale is on, the sale price and how long it lasts.
 * { monthly: { cents, saleCents|null }, yearly: {...}, sale: { percent, plans, duration, months, endsAt, label } | null }
 */
async function current(now = Date.now()) {
  const s = await storedSale();
  const live = saleLive(s, now) ? s : null;
  const out = { sale: live ? { percent: live.percent, plans: live.plans, duration: live.duration, months: live.months || null, endsAt: live.endsAt || null, label: live.label || null } : null };
  for (const plan of Object.keys(PLANS)) {
    const cents = await basePrice(plan);
    out[plan] = { cents, saleCents: live && live.plans.includes(plan) ? salePrice(cents, live.percent) : null };
  }
  return out;
}

/** The sale running now for this plan ({ percent, couponId, ... }), or null. */
async function saleFor(plan) {
  const s = await storedSale();
  return saleLive(s) && s.plans.includes(plan) ? s : null;
}

/** Sets a plan's regular price (for new subscribers). `cents` null puts back the built-in price. */
async function setPrice(plan, cents) {
  if (!PLANS[plan]) throw new PricingError("Choose a plan: Basic or Pro, monthly or yearly.");
  if (cents == null || cents === "") { await del(KEY_PRICE(plan)); return basePrice(plan); }
  const v = Math.round(Number(cents));
  const [lo, hi] = LIMITS[plan];
  if (!Number.isFinite(v) || v < lo || v > hi) throw new PricingError(`The ${PLANS[plan].name} price must be between $${lo / 100} and $${(hi / 100).toLocaleString("en-US")}.`);
  await put(KEY_PRICE(plan), String(v));
  return v;
}

/** Starts a sale (replacing the one running): makes its coupon in Stripe, then saves it. */
async function startSale(client, body, adminEmail) {
  const b = body && typeof body === "object" ? body : {};
  const percent = Math.round(Number(b.percent));
  if (!Number.isFinite(percent) || percent < 1 || percent > 95) throw new PricingError("The discount must be between 1% and 95%.");
  const plans = Array.isArray(b.plans) ? [...new Set(b.plans.filter((p) => PLANS[p]))] : [];
  if (!plans.length) throw new PricingError("Choose which plans the sale is for.");
  const duration = DURATIONS.has(b.duration) ? b.duration : null;
  if (!duration) throw new PricingError("Choose how long the sale price lasts.");
  const months = duration === "repeating" ? Math.round(Number(b.months)) : null;
  if (duration === "repeating" && !(months >= 2 && months <= 36)) throw new PricingError("Choose between 2 and 36 months.");
  if (duration === "repeating" && plans.some((p) => /yearly$/.test(p))) throw new PricingError("A number of months only works for monthly plans. For a yearly plan choose “the first payment” or “every payment”.");
  const endsAt = b.endsAt == null || b.endsAt === "" ? null : Math.round(Number(b.endsAt));
  if (endsAt !== null && !(endsAt > Date.now() + 60000 && endsAt < Date.now() + 2 * 365 * 864e5)) throw new PricingError("The end date must be in the future (within 2 years).");
  const label = b.label == null ? null : String(b.label).replace(/\s+/g, " ").trim().slice(0, 40) || null;
  const mode = stripeSettings().mode || "test";

  const params = { percent_off: percent, duration, name: `${label || "Sale"} · ${percent}% off`.slice(0, 40), metadata: { app: "kuku-labs", kind: "sale" } };
  if (duration === "repeating") params.duration_in_months = months;
  if (endsAt) params.redeem_by = Math.floor(endsAt / 1000);
  let coupon;
  try { coupon = await client.coupons.create(params); }
  catch (e) {
    const perm = e && (e.type === "StripePermissionError" || e.statusCode === 403);
    throw new PricingError(perm ? "Stripe refused to make the sale: your Stripe key needs the “Coupons: Write” permission." : `Stripe couldn’t make the sale: ${String((e && e.message) || "unknown error").slice(0, 160)}`, 502);
  }
  const old = await storedSale();
  const sale = { id: crypto.randomUUID(), percent, plans, duration, months, endsAt, label, couponId: coupon.id, mode, createdAt: Date.now(), createdBy: adminEmail || null };
  await put(KEY_SALE, JSON.stringify(sale));
  if (old && old.couponId) { try { await client.coupons.del(old.couponId); } catch (e) { /* already gone */ } } // the old sale stops at once
  return sale;
}

/** Ends the sale now (its coupon is deleted in Stripe; people who already bought at the sale price keep it, as the sale said). */
async function endSale(client) {
  const old = await storedSale();
  await del(KEY_SALE);
  if (old && old.couponId && client) { try { await client.coupons.del(old.couponId); } catch (e) { /* already gone */ } }
  return old;
}

module.exports = { PricingError, LIMITS, basePrice, current, saleFor, salePrice, setPrice, startSale, endSale, storedSale, saleLive };
