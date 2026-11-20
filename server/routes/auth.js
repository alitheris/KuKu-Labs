// server/routes/auth.js
const express = require("express");
const crypto = require("crypto");
const db = require("../db");
const google = require("../utils/google");
const { COOKIE, cookieOptions, createSession, destroySession } = require("../utils/sessions");
const { isSecure, configuredUrl, planInfo, freeInfo, enhanceInfo, isAdminEmail, publicConfig } = require("../utils/config");
const { usedThisMonth } = require("./enhance");
const P = require("../utils/pricing");
const Promo = require("../utils/promo");
const { freeUsedThisWeek } = require("./usage");
const Events = require("../utils/events");
const CloudUsage = require("../utils/cloud-usage");

const router = express.Router();
const STATE_COOKIE = "kuku_oauth_state";

const login = (error, code) =>
  `/#/login${error ? `?error=${encodeURIComponent(error)}${code ? `&code=${encodeURIComponent(code)}` : ""}` : ""}`;

// ------------------------------------------------------------ start sign-in
router.get("/google", (req, res) => {
  if (!google.configured()) return res.redirect(login("not_configured"));

  // Sign-in has to START on the same address Google will send people back to (APP_URL): the
  // anti-forgery cookie belongs to the address that set it, and a browser won't show it to any
  // other. So anyone who starts elsewhere (www, the netlify.app address, 127.0.0.1…) is moved first.
  // (c=1 marks "already moved", so a misconfigured setup can never loop.)
  const canonical = configuredUrl();
  if (canonical && req.query.c !== "1" && req.get("host") !== new URL(canonical).host) {
    return res.redirect(`${canonical}/api/auth/google?c=1`);
  }

  const state = crypto.randomBytes(16).toString("hex");
  res.cookie(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure(req),
    maxAge: 10 * 60 * 1000,
    path: "/api/auth",
  });
  res.redirect(google.authUrl(state, req));
});

// ---------------------------------------------------- Google sends them back
router.get("/google/callback", async (req, res) => {
  const { code, state, error } = req.query;
  const expected = req.cookies && req.cookies[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE, { path: "/api/auth" });

  if (error) return res.redirect(login("cancelled"));
  if (!code || !state || !expected || state !== expected) return res.redirect(login("expired"));

  try {
    const profile = await google.profileFromCode(String(code), req);
    const email = String(profile.email || "").toLowerCase();
    if (!email) return res.redirect(login("failed"));
    if (profile.email_verified !== true && profile.email_verified !== "true") return res.redirect(login("unverified")); // only an address Google says it has verified (admin rights depend on it)
    if (await db.get(`SELECT 1 AS x FROM banned_emails WHERE email_norm = ?`, [require("../utils/affiliate").normalizeEmail(email)])) return res.redirect(login("failed")); // permanently banned

    const now = Date.now();
    let user = await db.get(`SELECT * FROM users WHERE google_id = ?`, [profile.sub]);
    let created = false; // a brand-new account gets the welcome animation

    if (!user) {
      // An admin may have activated this email before the person ever signed
      // in — in that case the row already exists, so adopt it (keeps the plan).
      user = await db.get(`SELECT * FROM users WHERE email = ?`, [email]);
      if (user) {
        await db.run(`UPDATE users SET google_id = ? WHERE id = ?`, [profile.sub, user.id]);
      } else {
        const id = crypto.randomUUID();
        await db.run(
          `INSERT INTO users (id, email, name, google_id, created_at, plan_expires_at, signup_method) VALUES (?, ?, ?, ?, ?, 0, 'google')`,
          [id, email, profile.name || email.split("@")[0], profile.sub, now]
        );
        user = await db.get(`SELECT * FROM users WHERE id = ?`, [id]);
        created = true;
        await Events.record("sign_up", { method: "google" }, { userId: id, dedup: `sign_up:${id}` });
      }
    }

    await db.run(`UPDATE users SET last_login = ?, email = ?, name = ? WHERE id = ?`, [
      now,
      email,
      profile.name || user.name || email.split("@")[0],
      user.id,
    ]);

    const token = await createSession(user.id);
    res.cookie(COOKIE, token, cookieOptions(req));
    res.redirect(created ? "/#/studio?welcome=1" : "/#/studio");
  } catch (err) {
    console.error("Google sign-in failed:", err.code ? `${err.code} — ${err.message}` : err.message);
    res.redirect(login("failed", err.code));
  }
});

// ----------------------------------------------------------------- sign out
router.post("/logout", async (req, res) => {
  await destroySession(req.sessionToken);
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

// ---------------------------------------------------------- who am I (+plan)
async function me(req, res) {
  const config = { ...publicConfig(), pricing: { ...(await P.current()), promo: await Promo.publicPromo() } }; // what the plans cost now (the sale, and the owner's offer pop-ups): every page shows the same
  if (!req.user) return res.json({ user: null, config });
  const enhance = enhanceInfo(req.user, await usedThisMonth(req.user.id));
  const aff = await db.get(`SELECT status FROM affiliates WHERE user_id = ?`, [req.user.id]); // for the top bar: an affiliate sees "Affiliate"
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      name: req.user.name,
      isAdmin: isAdminEmail(req.user.email),
      createdAt: req.user.created_at || null,
      lastLogin: req.user.last_login || null,
      emailOptOut: !!req.user.email_opt_out, // has switched off the owner's update emails
      affiliate: aff ? aff.status : null, // null | active | suspended
      hasPassword: !!req.user.password_hash,
      hasGoogle: !!req.user.google_id,
    },
    // the first visit to the Studio asks what the person is making: only while they have never generated anything and haven't answered or skipped
    onboarding: { needed: !req.user.onboarded_at && !(await db.get(`SELECT 1 AS x FROM tts_usage WHERE user_id = ? LIMIT 1`, [req.user.id])), useCase: req.user.use_case || null },
    plan: planInfo(req.user),
    free: freeInfo(req.user, await freeUsedThisWeek(req.user.id)), // the free weekly allowance (null with a plan)
    cloud: await CloudUsage.info(req.user), // the cloud voices this month: { tier, limit, used, remaining, resetsAt, clones }
    enhance, // the Voice Enhancer (free and unlimited): { unlimited, used this month, maxSeconds, resetsAt }
    config,
  });
}

module.exports = { router, me };
