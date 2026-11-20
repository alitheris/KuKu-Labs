// server/utils/promo.js — the owner's offer pop-ups for free users (set on the admin page).
//
// Free users (and visitors without an account) see a small pop-up at three moments the owner can switch on or off:
//   afterGeneration  after each voiceover they make (only when there is something to offer: a sale, a code or a message)
//   onLimit          when they reach the free limit (the weekly characters, the no-account tries, the premium trial)
//   onPaidPages      when they open a tool that needs a plan (the premium cloud voices and cloud voice cloning)
// It shows the sale (if one is on), the owner's message, and optionally one of the owner's coupon codes, with a button to the payment page
// that has the code typed in. A code is shown only while it can really be used (not deleted, expired or used up), so a pop-up never offers
// something the checkout would refuse.
const db = require("../db");
const Coupons = require("./coupons");

const KEY = "promo";
const DEFAULTS = { enabled: false, code: null, message: null, afterGeneration: true, onLimit: true, onPaidPages: true };

class PromoError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

async function stored() {
  try {
    const r = await db.get(`SELECT value FROM app_settings WHERE key = ?`, [KEY]);
    const v = r ? JSON.parse(r.value) : null;
    return { ...DEFAULTS, ...(v && typeof v === "object" ? v : {}) };
  } catch (e) { return { ...DEFAULTS }; }
}

/** Whether a code can be offered now: { ok, why }. */
async function checkCode(code) {
  if (!code) return { ok: true, why: null };
  const row = await Coupons.byCode(code);
  if (!row) return { ok: false, why: "There’s no coupon code with that name. Make it in “Coupon codes” first." };
  const why = Coupons.unusable(row);
  return why ? { ok: false, why } : { ok: true, why: null, plan: row.plan };
}

/** What the pages get: null when off; otherwise the switches, the message and the code (only if it can be used now). */
async function publicPromo() {
  const p = await stored();
  if (!p.enabled) return null;
  const c = p.code ? await checkCode(p.code) : { ok: false };
  return { afterGeneration: !!p.afterGeneration, onLimit: !!p.onLimit, onPaidPages: !!p.onPaidPages, message: p.message || null, code: c.ok && p.code ? p.code : null, codePlan: c.ok && p.code ? c.plan || "monthly" : null };
}

/** The admin page's view: the stored settings, and whether the code works right now. */
async function adminView() {
  const p = await stored();
  const c = await checkCode(p.code);
  return { ...p, codeOk: c.ok, codeProblem: c.why };
}

async function save(body) {
  const b = body && typeof body === "object" ? body : {};
  const code = b.code == null || String(b.code).trim() === "" ? null : String(b.code).trim().toUpperCase();
  if (code && !/^[A-Z0-9]{3,30}$/.test(code)) throw new PromoError("A code is 3 to 30 letters and numbers.");
  if (code) { const c = await checkCode(code); if (!c.ok) throw new PromoError(c.why); }
  const message = b.message == null ? null : String(b.message).replace(/\s+/g, " ").trim().slice(0, 140) || null;
  const v = { enabled: b.enabled === true, code, message, afterGeneration: b.afterGeneration !== false, onLimit: b.onLimit !== false, onPaidPages: b.onPaidPages !== false };
  await db.run(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [KEY, JSON.stringify(v)]);
  return adminView();
}

module.exports = { PromoError, publicPromo, adminView, save, DEFAULTS };
