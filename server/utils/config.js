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
    price: `US$${PLANS.monthly.amountCents / 100}`, // from PLANS below: the Terms can never name a price the checkout doesn't charge
    priceYearly: `US$${PLANS.yearly.amountCents / 100}`,
    pricePro: `US$${PLANS.pro_monthly.amountCents / 100}`,
    priceProYearly: `US$${PLANS.pro_yearly.amountCents / 100}`,
    updated: "December 27, 2026",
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
    interval: PLANS[user.sub_plan] ? PLANS[user.sub_plan].interval : "month",
    tier: PLANS[user.sub_plan] ? PLANS[user.sub_plan].tier : "basic",
    cancelAtPeriodEnd: !!Number(user.sub_cancel_at_period_end),
    renewsAt: Number(user.sub_renews_at) || null,
  };
}

function planInfo(user) {
  const expiresAt = Number(user?.plan_expires_at) || 0;
  const now = Date.now();
  // past its date but still renewing (the renewal payment is on its way): keep working for a short while
  const renewing = ["active", "trialing"].includes(user?.sub_status) && !Number(user?.sub_cancel_at_period_end) && expiresAt > 0 && now < expiresAt + SUB_GRACE_MS;
  const active = expiresAt > now || renewing;
  return {
    active,
    tier: active ? (PLANS[user?.sub_plan] && PLANS[user.sub_plan].tier) || "basic" : null, // a plan activated by hand (admin page) is Basic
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

// ---- Trying without an account --------------------------------------------------------------
// A visitor with no account can make a few short voiceovers a day (server/utils/guest.js counts them per device AND per address).
const GUEST = {
  maxChars: 500, // one voiceover
  dailyGenerations: 3, // per device, in any 24 hours
  dailyChars: 1500,
  ipDailyGenerations: 12, // per address (a household or an office shares one), so clearing cookies doesn't reset the count
  ipDailyChars: 6000,
  enhanceMaxSeconds: 5 * 60, // one recording in the Voice Enhancer (it runs on their own device, so how many isn't counted); an account handles 30 minutes
};
// What someone is making (asked once, on their first visit to the Studio): used to pick the starting script and voices.
const USE_CASES = ["youtube", "shorts", "podcast", "audiobook", "ads", "course", "testing"];

// ---- The Voice Enhancer ---------------------------------------------------------------------
// Free and unlimited, with a plan or without (it runs on the person's own device). Without an account too, for shorter recordings (GUEST above). Each run is still
// counted, per calendar month (UTC), only so the Account page can show how much was enhanced. One recording can be up to 30 minutes.
const ENHANCE_MAX_SECONDS = 30 * 60;
function monthBounds(now = Date.now()) {
  const d = new Date(now);
  return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
}
/** `used` is this month's runs ({ all, editor } or just a number). */
function enhanceInfo(user, used, now = Date.now()) {
  const all = typeof used === "number" ? used : Number(used.all) || 0;
  return { unlimited: true, maxSeconds: ENHANCE_MAX_SECONDS, used: all, resetsAt: monthBounds(now).end };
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
// What can be bought: Basic and Pro, each renewing every month or every year until the person cancels. The SERVER owns these: the browser only
// ever names one of the keys, never a price or a length. The Basic keys stay "monthly" and "yearly" (existing subscriptions and webhooks use them).
// `name` is the ONLY text the Stripe checkout page shows for the plan. `tier` decides the cloud allowance (CLOUD below).
const PLANS = {
  monthly: { key: "monthly", tier: "basic", interval: "month", months: 1, amountCents: 1000, currency: "usd", name: "Basic plan" },
  yearly: { key: "yearly", tier: "basic", interval: "year", months: 12, amountCents: 10000, currency: "usd", name: "Basic plan (yearly)" },
  pro_monthly: { key: "pro_monthly", tier: "pro", interval: "month", months: 1, amountCents: 5000, currency: "usd", name: "Pro plan" },
  pro_yearly: { key: "pro_yearly", tier: "pro", interval: "year", months: 12, amountCents: 50000, currency: "usd", name: "Pro plan (yearly)" },
};
const TIER_NAMES = { basic: "Basic", pro: "Pro" };

// ---- Cloud voices (Cloud Text to Speech and Cloud Voice Cloning). Characters a month, for both together; private (on-device) voices stay unlimited.
const CLOUD = {
  limits: { basic: 100000, pro: 2000000 },
  clones: { basic: 3, pro: 20 }, // cloud-cloned voices an account can keep
  trial: 1000, // once per account that has never had a plan: library voices only (no cloud cloning), so people hear their own script before paying
  maxPerRequest: 600, // one request to the server: about 4–5 seconds of work, well inside Netlify's 10-second limit (the Studio splits longer scripts at sentence ends)
  parallel: 3, // pieces made at the same time
  maxPerGeneration: 10000, // one generation in Cloud Text to Speech
};
const PLAN = PLANS.monthly; // (older code and tests)
// A plan runs to the same date the next month (bought on 4 December: until 4 January). Stripe charges a renewal about an hour after the
// period ends, so a subscription that is still renewing keeps working for up to SUB_GRACE_MS after that date while the payment comes in
// (see planInfo); the date the person sees never moves. A cancelled subscription stops on its date.
const SUB_GRACE_MS = 3 * 24 * 3600 * 1000;
function stripeSettings() {
  const env = process.env;
  const key = String(env.STRIPE_SECRET_KEY || "").trim();
  const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET || "").trim();
  return {
    key,
    webhookSecret,
    priceId: String(env.STRIPE_PRICE_ID || "").trim(),
    priceIds: { monthly: String(env.STRIPE_PRICE_ID || "").trim(), yearly: String(env.STRIPE_PRICE_ID_YEARLY || "").trim(), pro_monthly: String(env.STRIPE_PRICE_ID_PRO || "").trim(), pro_yearly: String(env.STRIPE_PRICE_ID_PRO_YEARLY || "").trim() },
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

/** Can people sign in with an emailed link? Yes when an email server is set up; on a developer's own computer the link is printed in the server's console instead. */
const devMailLog = () => !emailConfig().configured && !configuredUrl().startsWith("https://") && !process.env.NETLIFY && process.env.NODE_ENV !== "production";
const emailLoginEnabled = () => emailConfig().configured || devMailLog();

/**
 * NEUTTS_MODEL_URL: a folder on Hugging Face with the owner's own copy of the three NeuTTS files, for example
 * https://huggingface.co/<you>/<repo>/resolve/main/ . Only Hugging Face: the pages' security policy lets the browser reach nothing else.
 */
function neuttsModelUrl() {
  const u = String(process.env.NEUTTS_MODEL_URL || "").trim();
  return /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[\w./-]+$/.test(u) ? u : "";
}

function publicConfig() {
  return {
    emailLoginEnabled: emailLoginEnabled(),
    cloudEnabled: !!String(process.env.SPEECHIFY_API_KEY || process.env.CLOUD_TTS_API_KEY || "").trim(), // premium cloud voices are set up
    cloud: { limits: CLOUD.limits, clones: CLOUD.clones, trial: CLOUD.trial, maxPerGeneration: CLOUD.maxPerGeneration, maxPerRequest: CLOUD.maxPerRequest, parallel: CLOUD.parallel }, // sign in with an emailed link or a password (beside Google)
    neuttsModelUrl: neuttsModelUrl(), // the owner's own copy of the voice model, tried before the public ones
    guest: { maxChars: GUEST.maxChars, dailyGenerations: GUEST.dailyGenerations, dailyChars: GUEST.dailyChars, enhanceMaxSeconds: GUEST.enhanceMaxSeconds }, // trying without an account
    paymentsEnabled: stripeSettings().enabled, // true when people can pay for a plan online
    googleEnabled: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    // people reach the owner by email only: the contact link is always a mailto: (a WhatsApp or other link in SUPPORT_CONTACT is ignored)
    supportContact: /^mailto:/i.test((process.env.SUPPORT_CONTACT || "").trim()) ? process.env.SUPPORT_CONTACT.trim() : contactEmail() ? `mailto:${contactEmail()}` : "",
    supportLabel: /whats\s*app|wa\.me/i.test(process.env.SUPPORT_LABEL || "") ? "" : process.env.SUPPORT_LABEL || "",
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
  CLOUD, TIER_NAMES,
  GUEST, USE_CASES, emailLoginEnabled, devMailLog,
  nodePatched, PLAN, PLANS, SUB_GRACE_MS, subscriptionInfo, stripeSettings, emailConfig, contactEmail, legalConfig, configuredUrl, baseUrl, isSecure, adminEmails, isAdminEmail, planInfo, hasEngineAccess, FREE_WEEKLY_CHARS, weekBounds, freeInfo, ENHANCE_MAX_SECONDS, monthBounds, enhanceInfo, DEVICE_MAX_CHARS, dayBounds, addMonths, publicConfig, DAY };
