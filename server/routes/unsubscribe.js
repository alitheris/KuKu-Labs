// server/routes/unsubscribe.js — the "Unsubscribe" link in every update email.
//
// GET shows a page with a button (a mail scanner opening the link must not unsubscribe anyone);
// POST does it. The POST also answers the one-click button Gmail / Apple Mail show next to the
// sender's name (RFC 8058), which sends "List-Unsubscribe=One-Click" with no cookies.
const express = require("express");
const db = require("../db");
const { legalConfig } = require("../utils/config");
const { renderNotice } = require("../legal/render");

const router = express.Router();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mask = (e) => { const [a, b] = String(e).split("@"); return (a.length <= 2 ? a[0] + "•" : a.slice(0, 2) + "•••") + "@" + (b || ""); };
// Referrer-Policy "same-origin": the button's own form post carries a normal Origin header (with the site-wide
// "no-referrer" a browser sends "Origin: null", which the cross-site protection correctly refuses), while
// other sites (e.g. the font host) still never see this address, and so never see the token.
const send = (req, res, status, title, html) =>
  res.status(status).set("Content-Type", "text/html; charset=utf-8").set("Cache-Control", "no-store").set("Referrer-Policy", "same-origin").send(renderNotice({ title, html }, legalConfig(req)));

const PATHS = ["/unsubscribe", "/api/unsubscribe"];
const tokenOf = (req) => String(req.query.t || (req.body && req.body.t) || "").slice(0, 100);
const bad = (req, res) => send(req, res, 404, "This link isn't valid", `<p>This unsubscribe link isn't valid any more. If you still get emails you don't want, write to us${legalConfig(req).email ? ` at <a href="mailto:${esc(legalConfig(req).email)}">${esc(legalConfig(req).email)}</a>` : ""} and we'll remove you.</p>`);

router.get(PATHS, async (req, res) => {
  const t = tokenOf(req);
  // an account, or an address the owner emailed that has no account
  const u = t ? (await db.get(`SELECT email, email_opt_out FROM users WHERE unsub_token = ?`, [t])) || (await db.get(`SELECT email, opted_out AS email_opt_out, 1 AS ext FROM email_contacts WHERE unsub_token = ?`, [t])) : null;
  if (!u) return bad(req, res);
  if (u.email_opt_out) return send(req, res, 200, "You're unsubscribed", `<p><b>${esc(mask(u.email))}</b> won't get update emails from us.</p>${u.ext ? "" : "<p>Changed your mind? Sign in and turn updates back on in your Account.</p>"}`);
  send(req, res, 200, "Unsubscribe", `<p>Stop update emails to <b>${esc(mask(u.email))}</b>?</p>
    <form method="post" action="/unsubscribe?t=${encodeURIComponent(t)}" style="margin-top:20px"><button class="act" style="width:auto;padding:14px 28px" type="submit">Unsubscribe</button></form>
    <p style="margin-top:18px;color:#86868b;font-size:15px">You'll still be able to use your account. We only stop the update emails.</p>`);
});

router.post(PATHS, express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
  const t = tokenOf(req);
  let r = t ? await db.run(`UPDATE users SET email_opt_out = 1 WHERE unsub_token = ?`, [t]) : { changes: 0 };
  if (t && !r.changes) r = await db.run(`UPDATE email_contacts SET opted_out = 1 WHERE unsub_token = ?`, [t]);
  if (!r.changes) return bad(req, res);
  send(req, res, 200, "You're unsubscribed", `<p>Done. You won't get update emails from us any more.</p><p>You can still use your account. Changed your mind? Sign in and turn updates back on in your Account.</p>`);
});

module.exports = router;
