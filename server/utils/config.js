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

module.exports = { contactEmail, legalConfig, configuredUrl, baseUrl, isSecure, adminEmails, isAdminEmail, planInfo, trialInfo, hasEngineAccess, TRIAL_CHARS, TRIAL_WINDOW_MS, addMonths, publicConfig, DAY };
