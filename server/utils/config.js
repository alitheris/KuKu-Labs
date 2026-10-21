// server/utils/config.js
// Everything that reads environment variables or decides plan state lives
// here, so the rest of the server never hard-codes either.

/** The configured public address (no trailing slash), or "" if APP_URL isn't set. */
function configuredUrl() {
  return (process.env.APP_URL || "").trim().replace(/\/+$/, "");
}

/**
 * The site's public address. APP_URL wins; otherwise it's worked out from the
 * request itself, so a forgotten APP_URL on Netlify doesn't break Google sign-in.
 */
function baseUrl(req) {
  const set = configuredUrl();
  if (set) return set;
  if (req) return `${req.protocol}://${req.get("host")}`;
  return `http://localhost:${process.env.PORT || 3000}`;
}

/** Cookies are marked Secure whenever the site is served over https. */
function isSecure(req) {
  return configuredUrl().startsWith("https://") || !!(req && req.secure);
}

// ---- Sending email (the owner's update emails). Any SMTP account works: a Gmail app password, Brevo,
// Resend, Mailgun, SendGrid… Read lazily so tests and the setup check always see the live values.
function emailConfig() {
  const host = (process.env.SMTP_HOST || "").trim();
  const port = Number(process.env.SMTP_PORT) || (String(process.env.SMTP_SECURE).toLowerCase() === "true" ? 465 : 587);
  const user = (process.env.SMTP_USER || "").trim();
  const pass = process.env.SMTP_PASS || "";
  const secure = String(process.env.SMTP_SECURE).toLowerCase() === "true" || port === 465;
  const from = (process.env.EMAIL_FROM || "").trim() || (user ? `KUKU Labs <${user}>` : "");
  return { host, port, user, pass, secure, from, configured: !!(host && from) };
}

/** Who people write to — shown on the privacy policy and terms. Set CONTACT_EMAIL. */
function contactEmail() {
  const e = (process.env.CONTACT_EMAIL || "").trim();
  if (e) return e;
  const m = /^mailto:([^?]+)/i.exec((process.env.SUPPORT_CONTACT || "").trim());
  return m ? decodeURIComponent(m[1]) : "";
}

function legalConfig(req) {
  const name = "KUKU Labs";
  return {
    name,
    legalName: (process.env.LEGAL_NAME || "").trim() || name,
    country: (process.env.LEGAL_COUNTRY || "").trim(),
    email: contactEmail(),
    siteUrl: baseUrl(req),
    price: "US$10",
    priceYearly: "US$100",
    updated: "October 6, 2026",
  };
}

function adminEmails() {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminEmail(email) {
  return !!email && adminEmails().includes(String(email).toLowerCase());
}

const DAY = 24 * 60 * 60 * 1000;

function planInfo(user) {
  const expiresAt = Number(user?.plan_expires_at) || 0;
  const now = Date.now();
  const active = expiresAt > now;
  return {
    active,
    expiresAt: expiresAt || null,
    daysLeft: active ? Math.max(1, Math.ceil((expiresAt - now) / DAY)) : 0,
    everActive: expiresAt > 0,
  };
}

// ---- The free voice -------------------------------------------------------------------
// An account that has never had a plan can claim ONE free voice: a single Text to Speech
// generation of up to TRIAL_CHARS characters. Claiming opens a TRIAL_WINDOW_MS window in which
// the voice engine is delivered; finishing (or the window running out) closes it for good.
const TRIAL_CHARS = 5000;
const TRIAL_WINDOW_MS = 60 * 60 * 1000;

function trialInfo(user) {
  const claimed = Number(user?.trial_claimed_at) || 0;
  const used = Number(user?.trial_used_at) || 0;
  const plan = planInfo(user);
  const base = { maxChars: TRIAL_CHARS };
  if (plan.active) return { ...base, state: "n/a" }; // paying customers don't need it
  if (used) return { ...base, state: "used" };
  if (claimed) {
    const expiresAt = claimed + TRIAL_WINDOW_MS;
    return Date.now() < expiresAt ? { ...base, state: "started", expiresAt } : { ...base, state: "used" };
  }
  if (plan.everActive) return { ...base, state: "unavailable" }; // had a plan before: not a new account
  return { ...base, state: "available" };
}

/** May this account be handed the voice engine right now? A plan, or a free voice in progress. */
const hasEngineAccess = (user) => planInfo(user).active || trialInfo(user).state === "started";

// ---- The Voice Enhancer's monthly allowance ----------------------------------------------
// Everyone who is signed in gets a free allowance; an active plan gets a bigger one. It is counted per
// calendar month (UTC), so it resets on the 1st. Each run counts once, whatever the length (up to the cap).
const ENHANCE_LIMITS = {
  free: { limit: 5, maxSeconds: 10 * 60 },
  paid: { limit: 30, maxSeconds: 30 * 60 },
};
function monthBounds(now = Date.now()) {
  const d = new Date(now);
  return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
}
function enhanceInfo(user, used, now = Date.now()) {
  const tier = planInfo(user).active ? "paid" : "free";
  const t = ENHANCE_LIMITS[tier];
  return { tier, limit: t.limit, maxSeconds: t.maxSeconds, used, remaining: Math.max(0, t.limit - used), resetsAt: monthBounds(now).end };
}

// ---------------------------------------------------------------------------------------------
// Cloud voices (text to speech made by OpenRouter → Fish Audio). Everything is read from the
// environment on every call, so changing a setting only needs a redeploy. The API key never leaves
// the server: the browser talks to /api/cloud/*, which talks to OpenRouter.
const CLOUD_LIMITS = {
  free: { perDay: 0 }, // the free plan has no cloud generations
  paid: { perDay: 2 }, // cloud generations per day (UTC day)
  maxChars: 5000, // per generation
  monthChars: 300000, // per calendar month in total (2 a day × 5,000 characters × 30 days)
};
const DEVICE_MAX_CHARS = 10000; // On device, with a plan: per generation (the free voice is limited to TRIAL_CHARS)
const DEFAULT_CLOUD_VOICE = { name: "Default voice", id: "b347db033a6549378b48d00acb0d06cd" }; // the example voice from OpenRouter's docs

function envInt(name, dflt, min, max) {
  const n = Math.round(Number(process.env[name]));
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt;
}
/** CLOUD_VOICES is "Name=voiceid; Name=voiceid" (or a JSON list of {name,id}). Anything unusable is skipped. */
function parseCloudVoices(raw) {
  const out = [];
  const add = (name, id) => {
    name = String(name || "").trim().slice(0, 40);
    id = String(id || "").trim();
    if (name && /^[A-Za-z0-9_-]{4,64}$/.test(id) && !out.some((v) => v.id === id) && out.length < 24) out.push({ name, id });
  };
  const text = String(raw || "").trim();
  if (text.startsWith("[")) {
    try { JSON.parse(text).forEach((v) => add(v && v.name, v && v.id)); } catch (e) { /* fall through to the default */ }
  } else if (text) {
    text.split(/[;\n]/).forEach((part) => { const i = part.indexOf("="); if (i > 0) add(part.slice(0, i), part.slice(i + 1)); });
  }
  return out.length ? out : [DEFAULT_CLOUD_VOICE];
}
function cloudSettings() {
  const env = process.env;
  const key = String(env.OPENROUTER_API_KEY || "").trim();
  return {
    key,
    configured: !!key,
    launched: String(env.CLOUD_LAUNCHED || "off").trim().toLowerCase() === "on", // Cloud voices are "coming very soon" until this is on
    model: String(env.CLOUD_TTS_MODEL || "fish-audio/s2.1-pro-free").trim(),
    baseUrl: String(env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").trim().replace(/\/+$/, ""),
    cloning: String(env.CLOUD_CLONING || "on").trim().toLowerCase() !== "off",
    recommendedChars: envInt("CLOUD_RECOMMENDED_CHARS", 3000, 500, CLOUD_LIMITS.maxChars),
    chunkChars: envInt("CLOUD_CHUNK_CHARS", 1000, 200, 3000),
    dailyRequests: envInt("CLOUD_DAILY_REQUESTS", 900, 1, 1000000),
    perMinute: envInt("CLOUD_REQUESTS_PER_MINUTE", 18, 1, 600),
    timeoutMs: envInt("CLOUD_TIMEOUT_MS", 24000, 3000, 55000),
    voices: parseCloudVoices(env.CLOUD_VOICES),
  };
}
function dayBounds(now = Date.now()) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return { start, end: start + 86400000 };
}
/**
 * What the browser may know about Cloud voices: never the key, the model, or the real voice ids.
 * usage = { today: generations made today, monthChars: characters used this month }.
 */
function cloudInfo(user, usage, now = Date.now()) {
  const c = cloudSettings();
  const tier = planInfo(user).active ? "paid" : "free";
  const perDay = CLOUD_LIMITS[tier].perDay;
  const monthLimit = tier === "paid" ? CLOUD_LIMITS.monthChars : 0;
  const today = Number(usage && usage.today) || 0;
  const monthChars = Number(usage && usage.monthChars) || 0;
  const remainingToday = Math.max(0, perDay - today);
  return {
    configured: c.configured,
    comingSoon: !c.launched, // everything is visible, but generating is switched off
    tier,
    perDay,
    usedToday: today,
    remainingToday,
    resetsAt: dayBounds(now).end, // today's count restarts at midnight UTC
    monthCharLimit: monthLimit,
    monthCharsUsed: monthChars,
    monthCharsLeft: Math.max(0, monthLimit - monthChars),
    monthResetsAt: monthBounds(now).end,
    maxChars: CLOUD_LIMITS.maxChars,
    recommendedChars: c.recommendedChars,
    chunkChars: c.chunkChars,
    cloning: c.cloning,
    voices: c.voices.map((v, i) => ({ id: `v${i}`, name: v.name })),
    // what the Cloud screen counts down: today's generations
    limit: perDay,
    used: today,
    remaining: remainingToday,
  };
}

// ---------------------------------------------------------------------------------------------
// Payments (Stripe Checkout). Everything comes from the server's environment; the browser never sees a key.
//   STRIPE_SECRET_KEY      a restricted key (rk_...) or secret key (sk_...): lets the server create Checkout sessions
//   STRIPE_WEBHOOK_SECRET  (whsec_...) lets the server trust Stripe's "payment succeeded" messages
//   STRIPE_PRICE_ID        optional: a Price you made in Stripe; without it the price below is used
// Payments are switched on only when BOTH the key and the webhook secret are set, so nobody can pay for a plan the
// server wouldn't be able to switch on afterwards.
// What can be bought. The SERVER owns these: the browser only ever names one of the keys, never a price or a length.
// (Pro is coming soon and deliberately not here, so it cannot be bought.)
const PLANS = {
  monthly: { key: "monthly", months: 1, amountCents: 1000, currency: "usd", name: "KUKU Labs Basic plan (1 month)", description: "One month of the Basic plan. No automatic renewal." },
  yearly: { key: "yearly", months: 12, amountCents: 10000, currency: "usd", name: "KUKU Labs Basic plan (12 months)", description: "Twelve months of the Basic plan for one payment. No automatic renewal." },
};
const PLAN = PLANS.monthly; // (older code and tests)
const MAX_MONTHS_AHEAD = 24; // a purchase may not take anyone more than two years ahead
function stripeSettings() {
  const env = process.env;
  const key = String(env.STRIPE_SECRET_KEY || "").trim();
  const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET || "").trim();
  return {
    key,
    webhookSecret,
    priceId: String(env.STRIPE_PRICE_ID || "").trim(),
    priceIds: { monthly: String(env.STRIPE_PRICE_ID || "").trim(), yearly: String(env.STRIPE_PRICE_ID_YEARLY || "").trim() },
    hasKey: !!key,
    hasWebhookSecret: !!webhookSecret,
    enabled: !!(key && webhookSecret),
    mode: /^[sr]k_test_/.test(key) ? "test" : /^[sr]k_live_/.test(key) ? "live" : key ? "unknown" : null,
  };
}

/** Adds calendar months (Oct 4 + 1 month = Nov 4), clamping short months. */
function addMonths(timestamp, months) {
  const d = new Date(timestamp);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.getTime();
}

function publicConfig() {
  return {
    paymentsEnabled: stripeSettings().enabled, // true when people can pay for a plan online
    googleEnabled: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    supportContact: process.env.SUPPORT_CONTACT || "",
    supportLabel: process.env.SUPPORT_LABEL || "",
  };
}

module.exports = { PLAN, PLANS, MAX_MONTHS_AHEAD, stripeSettings, TRIAL_CHARS, emailConfig, contactEmail, legalConfig, configuredUrl, baseUrl, isSecure, adminEmails, isAdminEmail, planInfo, trialInfo, hasEngineAccess, ENHANCE_LIMITS, monthBounds, enhanceInfo, CLOUD_LIMITS, DEVICE_MAX_CHARS, dayBounds, cloudSettings, cloudInfo, parseCloudVoices, TRIAL_CHARS, TRIAL_WINDOW_MS, addMonths, publicConfig, DAY };
