// server/routes/auth-email.js — signing in without Google: an emailed sign-in link (the default) and, for people who set one, a password.
//
//   POST /api/auth/magic            { email }            → emails a sign-in link. The answer is ALWAYS the same sentence, whether or not
//                                                          the address has an account (so nobody can find out who has one).
//   GET  /api/auth/magic/verify     ?token=…             → the link. In the browser that asked for it: signs in at once. Anywhere else
//                                                          (another device, a mail scanner): shows a "Sign in" button; nothing is used up
//                                                          until a person presses it.
//   POST /api/auth/magic/confirm    token (a form post)  → that button
//   POST /api/auth/password         { email, password }  → sign in with a password that was set on the Account page
//
// A link is single-use, lasts 15 minutes, is stored only as a hash, and stops working as soon as any link for that address is used.
// Requests are limited per address (3 in 15 minutes, 8 a day) and per network, so the form can't be used to flood someone's inbox.
const express = require("express");
const crypto = require("crypto");
const db = require("../db");
const { COOKIE, cookieOptions, createSession } = require("../utils/sessions");
const { isSecure, baseUrl, legalConfig, emailLoginEnabled } = require("../utils/config");
const { normalizeEmail } = require("../utils/affiliate");
const { renderNotice } = require("../legal/render");
const mailer = require("../utils/mailer");
const Passwords = require("../utils/passwords");
const Events = require("../utils/events");

const router = express.Router();
const NONCE_COOKIE = "kuku_ml";
const TTL_MS = 15 * 60 * 1000;
const PER_EMAIL_15MIN = 3, PER_EMAIL_DAY = 8, PER_IP_HOUR = 20;
const EMAIL = /^[^\s@<>"',;:\\()[\]]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,180}[a-z0-9])?\.[a-z]{2,24}$/i;
const SAME = "If that address can receive email, a sign-in link is on its way. It works for 15 minutes.";

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clientIp = (req) => req.headers["x-nf-client-connection-ip"] || req.ip || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
const ipKey = (req) => crypto.createHmac("sha256", process.env.SESSION_SECRET || process.env.AFFILIATE_SECRET || "kuku-development-only-secret").update("login-ip|" + clientIp(req)).digest("hex").slice(0, 24);
const cleanEmail = (v) => { const e = String(v || "").trim().toLowerCase(); return e.length <= 254 && EMAIL.test(e) ? e : ""; };
const loginUrl = (error) => `/#/login${error ? `?error=${encodeURIComponent(error)}` : ""}`;
const page = (req, res, status, title, html) => res.status(status).set("Content-Type", "text/html; charset=utf-8").set("Cache-Control", "no-store").set("Referrer-Policy", "same-origin").send(renderNotice({ title, html }, legalConfig(req)));

// ------------------------------------------------------------------------------------------------ ask for a link
router.post("/magic", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!emailLoginEnabled()) return res.status(503).json({ code: "email_off", error: "Email sign-in isn’t set up on this site yet. Please use Google." });
  const email = cleanEmail(req.body?.email);
  if (!email) return res.status(400).json({ code: "bad_email", error: "That doesn’t look like an email address. Check it and try again." });
  const now = Date.now(), ip = ipKey(req);
  db.run(`DELETE FROM login_tokens WHERE created_at < ?`, [now - 2 * 86400000]).catch(() => {});
  const fromIp = await db.get(`SELECT COUNT(*) AS n FROM login_tokens WHERE ip = ? AND created_at > ?`, [ip, now - 3600000]);
  if (Number(fromIp.n) >= PER_IP_HOUR) return res.status(429).json({ code: "slow_down", error: "Too many sign-in links were asked for from your network. Try again in an hour." });

  // From here on the answer is the same whatever happens, so it can't be used to learn who has an account or to tell a blocked address apart.
  const recent = await db.get(`SELECT SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS quarter, COUNT(*) AS day FROM login_tokens WHERE email = ? AND created_at > ?`, [now - TTL_MS, email, now - 86400000]);
  const banned = await db.get(`SELECT 1 AS x FROM banned_emails WHERE email_norm = ?`, [normalizeEmail(email)]);
  const nonce = crypto.randomBytes(24).toString("base64url");
  res.cookie(NONCE_COOKIE, nonce, { httpOnly: true, sameSite: "lax", secure: isSecure(req), maxAge: TTL_MS, path: "/api/auth" });
  if (!banned && Number(recent.quarter || 0) < PER_EMAIL_15MIN && Number(recent.day || 0) < PER_EMAIL_DAY) {
    const token = crypto.randomBytes(32).toString("base64url");
    await db.run(`INSERT INTO login_tokens (token_hash, email, nonce_hash, ip, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`, [sha(token), email, sha(nonce), ip, now, now + TTL_MS]);
    try {
      await mailer.sendLoginLink({ to: email, link: `${baseUrl(req)}/api/auth/magic/verify?token=${token}`, req });
    } catch (e) {
      console.error("[auth] the sign-in email couldn't be sent:", mailer.explainMailError(e));
    }
  }
  res.json({ ok: true, message: SAME });
});

// ------------------------------------------------------------------------------------------------ use a link
/** Uses the link up (once only) and returns the account it signs in (made now if this address has none), or null. */
async function consume(token, now = Date.now()) {
  const hash = sha(token);
  return db.transaction(async (tx) => {
    const row = await tx.get(`SELECT email FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`, [hash, now]);
    if (!row) return null;
    const used = await tx.run(`UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL`, [now, hash]);
    if (!used.changes) return null;
    await tx.run(`UPDATE login_tokens SET used_at = ? WHERE email = ? AND used_at IS NULL`, [now, row.email]); // any other link for this address stops working too
    if (await tx.get(`SELECT 1 AS x FROM banned_emails WHERE email_norm = ?`, [normalizeEmail(row.email)])) return null;
    let user = await tx.get(`SELECT * FROM users WHERE email = ?`, [row.email]);
    let created = false;
    if (user && user.banned_at) return null;
    if (!user) {
      const id = crypto.randomUUID();
      await tx.run(`INSERT INTO users (id, email, name, google_id, created_at, plan_expires_at, signup_method) VALUES (?, ?, ?, NULL, ?, 0, 'magic_link')`, [id, row.email, row.email.split("@")[0], now]);
      user = await tx.get(`SELECT * FROM users WHERE id = ?`, [id]);
      created = true;
    }
    await tx.run(`UPDATE users SET last_login = ? WHERE id = ?`, [now, user.id]);
    return { user, created };
  });
}
async function finish(req, res, token) {
  const r = token ? await consume(token) : null;
  res.clearCookie(NONCE_COOKIE, { path: "/api/auth" });
  if (!r) return res.redirect(303, loginUrl("link_expired"));
  if (r.created) await Events.record("sign_up", { method: "magic_link" }, { userId: r.user.id, dedup: `sign_up:${r.user.id}` });
  res.cookie(COOKIE, await createSession(r.user.id), cookieOptions(req));
  res.redirect(303, r.created ? "/#/studio?welcome=1&m=magic_link" : "/#/studio");
}
const tokenOf = (v) => (/^[A-Za-z0-9_-]{40,50}$/.test(String(v || "")) ? String(v) : "");

router.get("/magic/verify", async (req, res) => {
  const token = tokenOf(req.query.token);
  const row = token ? await db.get(`SELECT email, nonce_hash FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`, [sha(token), Date.now()]) : null;
  if (!row) return res.redirect(loginUrl("link_expired"));
  const nonce = req.cookies && req.cookies[NONCE_COOKIE];
  if (nonce && sha(nonce) === row.nonce_hash) return finish(req, res, token); // the same browser that asked: straight in
  // Another device, or a program that opens links in emails: nothing is used up until a person presses the button.
  page(req, res, 200, "Sign in", `<p>Sign in to KUKU Labs as <b>${esc(row.email)}</b>?</p>
    <form method="post" action="/api/auth/magic/confirm" style="margin-top:20px"><input type="hidden" name="token" value="${esc(token)}"><button class="act" style="width:auto;padding:14px 28px" type="submit">Sign in</button></form>
    <p style="margin-top:18px;color:#86868b;font-size:15px">Didn’t ask for this? Close this page: nothing happens, and the link stops working in a few minutes.</p>`);
});
router.post("/magic/confirm", express.urlencoded({ extended: false, limit: "2kb" }), (req, res) => finish(req, res, tokenOf(req.body && req.body.token)));

// ------------------------------------------------------------------------------------------------ a password
router.post("/password", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const email = cleanEmail(req.body?.email), password = String(req.body?.password || "");
  const WRONG = "That email and password don’t match. Check them, or use a sign-in link instead.";
  if (!email || !password) return res.status(400).json({ code: "wrong", error: WRONG });
  const wait = await Passwords.lockedFor(email);
  if (wait > 0) return res.status(429).json({ code: "locked", error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60000)} minute${Math.ceil(wait / 60000) === 1 ? "" : "s"}, or use a sign-in link instead.` });
  const user = await db.get(`SELECT * FROM users WHERE email = ?`, [email]);
  const ok = (await Passwords.verify(password, user && user.password_hash)) && !!user && !user.banned_at; // the work is done even when there is no such account
  if (!ok) { await Passwords.noteFailure(email); return res.status(401).json({ code: "wrong", error: WRONG }); }
  await Passwords.clearFailures(email);
  await db.run(`UPDATE users SET last_login = ? WHERE id = ?`, [Date.now(), user.id]);
  res.cookie(COOKIE, await createSession(user.id), cookieOptions(req));
  res.json({ ok: true });
});

module.exports = router;
