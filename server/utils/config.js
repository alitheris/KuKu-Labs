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
    googleEnabled: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    supportContact: process.env.SUPPORT_CONTACT || "",
    supportLabel: process.env.SUPPORT_LABEL || "",
  };
}

module.exports = { emailConfig, contactEmail, legalConfig, configuredUrl, baseUrl, isSecure, adminEmails, isAdminEmail, planInfo, trialInfo, hasEngineAccess, ENHANCE_LIMITS, monthBounds, enhanceInfo, TRIAL_CHARS, TRIAL_WINDOW_MS, addMonths, publicConfig, DAY };
