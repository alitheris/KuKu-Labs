// server/utils/events.js — the first-party event log: what happens in the funnel, kept in our own database so it can be queried.
//
// Why it exists: Google Analytics is blocked by many browsers and can't be queried freely. This log is ours, and the money events
// (purchase, subscription_cancelled) are written by the SERVER when Stripe confirms them, so an ad blocker can never erase them.
//
// What an event holds: its name, the time, the page, a few small figures (characters, a voice id, a plan) and who did it:
//   - a signed-in person: their account id
//   - a visitor: a code made from their IP address + browser type + a random salt that is thrown away every day. The IP address is never
//     stored and nothing is placed on their device, so a visitor can be counted for one day and not followed after it.
// It NEVER holds the text someone typed or any audio: the allowlist below is the only thing that can be saved.
const crypto = require("crypto");
const db = require("../db");

// name → the parameters it may carry (anything else is dropped)
const SPEC = {
  landing_view: ["page_type", "referrer_group", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"],
  guest_generate_started: ["voice_id", "chars", "language"],
  generate_completed: ["voice_id", "chars", "ms_to_first_audio", "engine", "tier"],
  download_clicked: ["format", "tier", "chars"],
  voice_cloned: ["language", "ms"],
  clone_enhanced: [],
  signup_prompt_shown: ["trigger"],
  signup_prompt_clicked: ["trigger"],
  sign_up: ["method", "entry_page"],
  onboarding_completed: ["use_case", "voice_id", "seconds"],
  activation: ["use_case"],
  free_usage_80: ["chars_used", "days_since_signup"],
  free_limit_reached: ["chars_used", "days_since_signup"],
  paywall_viewed: ["reason", "surface", "price_shown"],
  paywall_cta_clicked: ["reason", "surface", "price_shown"],
  pricing_viewed: ["billing_toggle"],
  calculator_used: ["minutes_per_month", "computed_competitor_cost"],
  begin_checkout: ["provider", "plan", "billing", "value"],
  checkout_failed: ["provider", "code"],
  purchase: ["plan", "billing", "value", "currency", "coupon", "affiliate", "transaction_id", "renewal"],
  subscription_cancelled: ["reason_if_known", "lifetime_days"],
  redeem_success: ["code_type"],
  share_clicked: ["surface"],
  share_link_opened: ["surface"],
};
const NAMES = Object.keys(SPEC);
// written only by the server (from a verified webhook or a server-side redemption): a browser can't claim them
const SERVER_ONLY = new Set(["purchase", "subscription_cancelled", "redeem_success"]);
// happen once in an account's life: a second one is ignored
const ONCE_PER_USER = new Set(["sign_up", "activation", "onboarding_completed"]);

/** Keeps only the allowed parameters, as short strings or finite numbers. */
function cleanParams(name, raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of SPEC[name] || []) {
    const v = raw[k];
    if (v === null || v === undefined || v === "") continue;
    if (typeof v === "number") { if (Number.isFinite(v)) out[k] = Math.round(v * 100) / 100; }
    else if (typeof v === "boolean") out[k] = v ? 1 : 0;
    else if (typeof v === "string") out[k] = v.replace(/[\u0000-\u001f]/g, " ").slice(0, 120);
  }
  return out;
}

const cleanPage = (p) => (typeof p === "string" && p.startsWith("/") ? p.split("?")[0].replace(/[\u0000-\u001f]/g, "").slice(0, 160) : null);

// ---- the visitor code: one random salt a day, kept in app_settings and deleted when the day is over
let saltCache = { day: "", salt: "" };
async function dailySalt(now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (saltCache.day === day) return saltCache.salt;
  const key = `events_salt:${day}`;
  await db.run(`INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)`, [key, crypto.randomBytes(24).toString("hex")]);
  const row = await db.get(`SELECT value FROM app_settings WHERE key = ?`, [key]);
  await db.run(`DELETE FROM app_settings WHERE key LIKE 'events_salt:%' AND key <> ?`, [key]); // yesterday's is gone for good
  saltCache = { day, salt: row.value };
  return saltCache.salt;
}
const clientIp = (req) => req.headers["x-nf-client-connection-ip"] || req.ip || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
async function visitorKey(req, now = Date.now()) {
  const salt = await dailySalt(now);
  return "v" + crypto.createHmac("sha256", salt).update(`${clientIp(req)}|${req.headers["user-agent"] || ""}`).digest("hex").slice(0, 24);
}

/**
 * Saves one event. `dedup` (a string) makes it once-only: a second event with the same key is ignored.
 * Returns true when it was saved. Never throws: measuring must not break the thing being measured.
 */
async function record(name, params, { userId = null, visitor = null, page = null, dedup = null, at = Date.now() } = {}) {
  if (!SPEC[name]) return false;
  try {
    const r = await db.run(`INSERT OR IGNORE INTO events (name, user_id, visitor, page, params, dedup_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, userId, visitor, cleanPage(page), JSON.stringify(cleanParams(name, params)), dedup, at]);
    return !!r.changes;
  } catch (e) {
    console.error("[events] couldn't save an event:", e && e.message);
    return false;
  }
}

// ---- Google Analytics, from the server (the Measurement Protocol). Only when GA4_API_SECRET is set; it never delays or breaks a request.
function ga4Settings() {
  return { id: (process.env.GA4_MEASUREMENT_ID || "G-EE4X9K6FWG").trim(), secret: (process.env.GA4_API_SECRET || "").trim() };
}
async function sendGa4(name, params, { userId } = {}) {
  const { id, secret } = ga4Settings();
  if (!secret || !id || typeof fetch !== "function") return false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3000);
  try {
    // the address is fixed (never taken from a request), so this can't be pointed anywhere else
    const r = await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(id)}&api_secret=${encodeURIComponent(secret)}`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal,
      // client_id: a stable code for this account that isn't the account id itself
      body: JSON.stringify({ client_id: crypto.createHash("sha256").update(`ga:${userId || "server"}`).digest("hex").slice(0, 20) + ".1", events: [{ name, params: { ...params, engagement_time_msec: 1 } }] }),
    });
    return r.ok;
  } catch (e) { return false; } finally { clearTimeout(timer); }
}

/**
 * A paid invoice switched a plan on (the first payment or a renewal). Called after the database step succeeded, so there is exactly one
 * `purchase` per paid invoice: the invoice id is the key, however many times Stripe repeats its message (or the page asks "did it go through?").
 */
async function purchase({ invoice, userId, planKey, renewal, coupon, affiliate }) {
  const params = {
    plan: /^pro/.test(planKey) ? "pro" : "basic", billing: /yearly$/.test(planKey) ? "yearly" : "monthly",
    value: (Number(invoice.amount_paid) || 0) / 100, currency: String(invoice.currency || "usd").toUpperCase(),
    coupon: coupon || "", affiliate: affiliate ? 1 : 0, transaction_id: invoice.id, renewal: renewal ? 1 : 0,
  };
  const saved = await record("purchase", params, { userId, dedup: `purchase:${invoice.id}` });
  if (saved) await sendGa4("purchase", params, { userId });
  return saved;
}

/** A subscription ended. One per subscription. */
async function subscriptionCancelled({ subId, userId, startedAt, reason }) {
  const days = startedAt ? Math.max(0, Math.round((Date.now() - startedAt) / 86400000)) : null;
  const params = { reason_if_known: reason || "", lifetime_days: days === null ? undefined : days };
  const saved = await record("subscription_cancelled", params, { userId, dedup: `cancel:${subId}` });
  if (saved) await sendGa4("subscription_cancelled", cleanParams("subscription_cancelled", params), { userId });
  return saved;
}

// ---- the funnel: visitors → guest generations → sign-ups → activated → paywall views → checkouts → paid
const STEPS = [
  { key: "visitors", label: "Visitors", event: "landing_view" },
  { key: "guest_generations", label: "Guest generations", event: "guest_generate_started" },
  { key: "sign_ups", label: "Sign-ups", event: "sign_up" },
  { key: "activated", label: "Activated", event: "activation" },
  { key: "paywall_views", label: "Paywall views", event: "paywall_viewed" },
  { key: "checkouts", label: "Checkouts", event: "begin_checkout" },
  { key: "paid", label: "Paid", event: "purchase" },
];
/** People (not events) at each step between two times. A person is an account, or a visitor code when not signed in. */
async function funnel(from, to) {
  const rows = await db.all(
    `SELECT name, COUNT(DISTINCT COALESCE(user_id, visitor)) AS people, COUNT(*) AS events FROM events
      WHERE created_at >= ? AND created_at < ? AND NOT (name = 'purchase' AND params LIKE '%"renewal":1%') GROUP BY name`, [from, to]);
  const by = Object.fromEntries(rows.map((r) => [r.name, { people: Number(r.people) || 0, events: Number(r.events) || 0 }]));
  let prev = null;
  return STEPS.map((s) => {
    const people = by[s.event] ? by[s.event].people : 0;
    const out = { key: s.key, label: s.label, event: s.event, people, events: by[s.event] ? by[s.event].events : 0, fromPrevious: prev === null ? null : prev > 0 ? Math.round((people / prev) * 1000) / 10 : null };
    prev = people;
    return out;
  });
}

module.exports = { SPEC, NAMES, SERVER_ONLY, ONCE_PER_USER, STEPS, cleanParams, cleanPage, visitorKey, record, sendGa4, purchase, subscriptionCancelled, funnel, ga4Settings };
