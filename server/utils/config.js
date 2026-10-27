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
    updated: "October 26, 2026",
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

/** What the Account page needs to know about someone's subscription (null if they have never subscribed). */
function subscriptionInfo(user) {
  if (!user || !user.stripe_subscription_id) return null;
  const status = user.sub_status || null;
  return {
    status,
    live: ["active", "trialing", "past_due"].includes(status), // still running (it may be set to end at the end of the period)
    plan: user.sub_plan || null,
    interval: user.sub_plan === "yearly" ? "year" : "month",
    cancelAtPeriodEnd: !!Number(user.sub_cancel_at_period_end),
    renewsAt: Number(user.sub_renews_at) || null,
  };
}

function planInfo(user) {
  const expiresAt = Number(user?.plan_expires_at) || 0;
  const now = Date.now();
  const active = expiresAt > now;
  return {
    active,
    expiresAt: expiresAt || null,
    daysLeft: active ? Math.max(1, Math.ceil((expiresAt - now) / DAY)) : 0,
    everActive: expiresAt > 0,
    subscription: subscriptionInfo(user),
  };
}

/** May this account be handed the voice engine right now? (see below) */
// Every signed-in account may load the voice engines (they run on the person's own device). What a FREE account may generate is limited by its
// weekly allowance, which the server keeps: each generation reserves its characters first (see /api/usage/free/reserve).
const hasEngineAccess = (user) => !!user;

// ---- The free weekly allowance -------------------------------------------------------------
// Without a plan, an account can generate as many voices as it likes, up to FREE_WEEKLY_CHARS characters a week in all.
// The week runs from Monday 00:00 UTC to the next Monday, then it starts again.
const FREE_WEEKLY_CHARS = 5000;
function weekBounds(now = Date.now()) {
  const d = new Date(now), day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  return { start, end: start + 7 * 86400000 };
}
/** The free allowance for an account, given the characters it has used this week. null for an active plan (no limit). */
function freeInfo(user, used, now = Date.now()) {
  if (planInfo(user).active) return null;
  const u = Math.max(0, Number(used) || 0);
  return { weekly: FREE_WEEKLY_CHARS, used: Math.min(u, FREE_WEEKLY_CHARS), remaining: Math.max(0, FREE_WEEKLY_CHARS - u), resetsAt: weekBounds(now).end };
}

// ---- The Voice Enhancer's monthly allowance ----------------------------------------------
// Everyone who is signed in gets a free allowance; an active plan gets a bigger one. It is counted per
// calendar month (UTC), so it resets on the 1st. Each run counts once, whatever the length (up to the cap).
// `total` is the month's allowance across the whole site; `limit` is how many of those can be used in the Voice Enhancer tab itself.
// The Voice Editor can use what is left of the total: with Basic, 30 in the Enhancer + at least 10 more in the Editor (40 in all).
const ENHANCE_LIMITS = {
  free: { limit: 5, total: 5, maxSeconds: 10 * 60 },
  paid: { limit: 30, total: 40, maxSeconds: 30 * 60 },
};
function monthBounds(now = Date.now()) {
  const d = new Date(now);
  return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
}
/**
 * `used` is this month's runs in all ({ all, editor } or just a number: all of them in the Enhancer). limit / used / remaining describe the
 * Enhancer tab (what it can still run: its own cap, and never more than is left of the total); total / editorRemaining describe the month.
 */
function enhanceInfo(user, used, now = Date.now()) {
  const tier = planInfo(user).active ? "paid" : "free";
  const t = ENHANCE_LIMITS[tier];
  const all = typeof used === "number" ? used : Number(used.all) || 0, editor = typeof used === "number" ? 0 : Number(used.editor) || 0;
  const left = Math.max(0, t.total - all);
  const remaining = Math.max(0, Math.min(t.limit - (all - editor), left));
  return { tier, limit: t.limit, maxSeconds: t.maxSeconds, used: t.limit - remaining, remaining, total: { limit: t.total, used: all, remaining: left }, editorRemaining: left, resetsAt: monthBounds(now).end };
}

// ---------------------------------------------------------------------------------------------
const DEVICE_MAX_CHARS = 10000; // per generation with a plan (a free account: FREE_WEEKLY_CHARS a week in all)

function dayBounds(now = Date.now()) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return { start, end: start + 86400000 };
}

// ---------------------------------------------------------------------------------------------
// Payments (Stripe Checkout). Everything comes from the server's environment; the browser never sees a key.
//   STRIPE_SECRET_KEY      a restricted key (rk_...) or secret key (sk_...): lets the server create Checkout sessions
//   STRIPE_WEBHOOK_SECRET  (whsec_...) lets the server trust Stripe's "payment succeeded" messages
//   STRIPE_PRICE_ID        optional: a Price you made in Stripe; without it the price below is used
// Payments are switched on only when BOTH the key and the webhook secret are set, so nobody can pay for a plan the
// server wouldn't be able to switch on afterwards.
// What can be bought: the Basic plan, renewing every month or every year until the person cancels. The SERVER owns these: the browser only ever
// names one of the keys, never a price or a length. (Pro is coming soon and deliberately not here, so it cannot be bought.)
// `name` is the ONLY text the Stripe checkout page shows for the plan.
const PLANS = {
  monthly: { key: "monthly", interval: "month", months: 1, amountCents: 1000, currency: "usd", name: "Basic plan" },
  yearly: { key: "yearly", interval: "year", months: 12, amountCents: 10000, currency: "usd", name: "Basic plan (yearly)" },
};
const PLAN = PLANS.monthly; // (older code and tests)
// A renewal is charged about an hour after a period ends, so a subscriber gets a few days of slack that is added ONCE, when they first subscribe
// (renewals then add whole periods on top of it). When a subscription ends, access stops right then, whatever slack was left.
const SUB_GRACE_MS = 3 * 24 * 3600 * 1000;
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


// The Node.js October 2026 security releases (CVE-2026-111497 and nine others) are fixed in these versions, or any later release of the same line.
// Lines that have reached end of life (20 and older, 23, 25) get no fix at all.
const NODE_PATCHED = { 22: [22, 23, 4], 24: [24, 22, 1], 26: [26, 12, 1] };
function nodePatched(version = process.versions.node) {
  const [major, minor, patch] = String(version).split(".").map(Number);
  const need = NODE_PATCHED[major];
  if (need) return minor > need[1] || (minor === need[1] && patch >= need[2]);
  return major > 26; // a newer line than any listed; older or end-of-life lines have no fix
}

module.exports = {
  nodePatched, PLAN, PLANS, SUB_GRACE_MS, subscriptionInfo, stripeSettings, emailConfig, contactEmail, legalConfig, configuredUrl, baseUrl, isSecure, adminEmails, isAdminEmail, planInfo, hasEngineAccess, FREE_WEEKLY_CHARS, weekBounds, freeInfo, ENHANCE_LIMITS, monthBounds, enhanceInfo, DEVICE_MAX_CHARS, dayBounds, addMonths, publicConfig, DAY };
