// server/routes/email.js — "email everyone" (admin only; mounted at /api/admin/email).
//
//   status      is email set up, and how many people would each audience reach
//   test        sends the draft to the admin themself
//   campaigns   POST: freeze a list of recipients;  GET: past campaigns with delivery counts
//   .../send    sends the next small batch (the admin's page calls it in a loop with a progress bar)
//   .../retry   puts failed deliveries back in the queue
//
// Sending is split into small batches because a serverless function can only run for a few seconds.
// Every delivery is recorded per person, so a campaign can be stopped and continued, never double-sends,
// and people who unsubscribed in the meantime are skipped.
const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const { emailConfig } = require("../utils/config");
const { sendUpdate, cleanSubject, explainMailError } = require("../utils/mailer");

const router = express.Router();
const BATCH = 10;
const CONCURRENCY = 5;
const STALE_MS = 5 * 60 * 1000; // a delivery "in progress" for longer than this was interrupted: try it again
const CONFIG_ERRORS = new Set(["EAUTH", "ECONNECTION", "ESOCKET", "ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND", "NOT_CONFIGURED"]);

// Only people who have really signed in (not someone the owner pre-activated by email) and who haven't unsubscribed.
const NOT_OUT = `(email_opt_out IS NULL OR email_opt_out = 0)`;
const AUDIENCES = {
  all: { label: "Everyone who has signed in", where: `google_id IS NOT NULL AND ${NOT_OUT}`, args: () => [] },
  paying: { label: "People with an active plan", where: `google_id IS NOT NULL AND ${NOT_OUT} AND plan_expires_at > ?`, args: () => [Date.now()] },
  free: { label: "People without an active plan", where: `google_id IS NOT NULL AND ${NOT_OUT} AND (plan_expires_at IS NULL OR plan_expires_at <= ?)`, args: () => [Date.now()] },
};

const newToken = () => crypto.randomBytes(18).toString("base64url");
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;
const MAX_CUSTOM = 500;
/** The addresses typed or picked for a "specific people" email: cleaned, de-duplicated; bad ones reported. */
function parseList(raw) {
  const items = (Array.isArray(raw) ? raw : String(raw || "").split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const good = [], bad = [];
  for (const e of new Set(items)) (EMAIL_RE.test(e) && e.length <= 254 ? good : bad).push(e);
  return { good, bad };
}
/** Someone without an account: their own unsubscribe link (made once, kept). */
async function contactToken(email) {
  await db.run(`INSERT OR IGNORE INTO email_contacts (email, unsub_token, opted_out, created_at) VALUES (?, ?, 0, ?)`, [email, newToken(), Date.now()]);
  return db.get(`SELECT unsub_token, opted_out FROM email_contacts WHERE email = ?`, [email]);
}
async function ensureToken(userId) {
  await db.run(`UPDATE users SET unsub_token = ? WHERE id = ? AND (unsub_token IS NULL OR unsub_token = '')`, [newToken(), userId]);
  return (await db.get(`SELECT unsub_token FROM users WHERE id = ?`, [userId])).unsub_token;
}
const counts = async (id) => {
  const rows = await db.all(`SELECT status, COUNT(*) AS n FROM email_recipients WHERE campaign_id = ? GROUP BY status`, [id]);
  const c = { pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0 };
  for (const r of rows) c[r.status] = Number(r.n);
  return { total: Object.values(c).reduce((a, b) => a + b, 0), sent: c.sent, failed: c.failed, skipped: c.skipped, pending: c.pending + c.sending };
};
const validate = (b) => {
  const subject = cleanSubject(b?.subject), body = String(b?.body || "").trim();
  if (!subject) return { error: "Write a subject." };
  if (!body) return { error: "Write the message." };
  if (body.length > 20000) return { error: "That message is too long (20,000 characters at most)." };
  return { subject, body };
};
const needSetup = (res) => res.status(400).json({ code: "not_configured", error: "Email isn't set up yet. Add SMTP_HOST and EMAIL_FROM (and your login) in your settings first." });

router.get("/status", async (req, res) => {
  const out = {};
  for (const [k, a] of Object.entries(AUDIENCES)) out[k] = Number((await db.get(`SELECT COUNT(*) AS n FROM users WHERE ${a.where}`, a.args())).n);
  const optedOut = Number((await db.get(`SELECT COUNT(*) AS n FROM users WHERE google_id IS NOT NULL AND email_opt_out = 1`)).n);
  const c = emailConfig();
  res.json({ configured: c.configured, from: c.configured ? c.from : null, audiences: out, labels: Object.fromEntries(Object.entries(AUDIENCES).map(([k, a]) => [k, a.label])), optedOut, batchSize: BATCH });
});

router.post("/test", async (req, res) => {
  const v = validate(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  if (!emailConfig().configured) return needSetup(res);
  try {
    const token = await ensureToken(req.user.id);
    await sendUpdate({ to: { email: req.user.email, name: req.user.name, token }, subject: "[Test] " + v.subject, body: v.body, req });
    res.json({ ok: true, to: req.user.email });
  } catch (e) {
    res.status(502).json({ error: explainMailError(e) });
  }
});

router.post("/campaigns", async (req, res) => {
  const v = validate(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  const custom = req.body?.audience === "custom";
  const aud = AUDIENCES[req.body?.audience];
  if (!aud && !custom) return res.status(400).json({ error: "Choose who to send it to." });
  if (!emailConfig().configured) return needSetup(res);
  let people;
  if (custom) {
    // specific people: picked from the list or typed. An address with an account is that account (and its unsubscribe choice);
    // any other address gets its own unsubscribe link. Anyone who unsubscribed is left out.
    const { good, bad } = parseList(req.body?.emails);
    if (bad.length) return res.status(400).json({ error: `${bad.length === 1 ? "This address doesn't" : "These addresses don't"} look right: ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? "…" : ""}` });
    if (!good.length) return res.status(400).json({ error: "Add at least one email address." });
    if (good.length > MAX_CUSTOM) return res.status(400).json({ error: `At most ${MAX_CUSTOM} addresses at a time. For more, use one of the groups.` });
    people = [];
    for (const e of good) {
      const u = await db.get(`SELECT id, email, name, unsub_token, email_opt_out FROM users WHERE lower(email) = ?`, [e]);
      if (u) { if (!u.email_opt_out) people.push(u); continue; }
      const c = await contactToken(e);
      if (!c.opted_out) people.push({ id: "ext:" + e, email: e, name: null, unsub_token: c.unsub_token, external: true });
    }
    if (!people.length) return res.status(400).json({ error: "Everyone on that list has unsubscribed." });
  } else {
    people = await db.all(`SELECT id, email, name, unsub_token FROM users WHERE ${aud.where}`, aud.args());
  }
  if (!people.length) return res.status(400).json({ error: "There's no one to send this to yet." });
  const id = crypto.randomUUID();
  await db.run(`INSERT INTO email_campaigns (id, subject, body, audience, created_by, created_at, total) VALUES (?, ?, ?, ?, ?, ?, ?)`, [id, v.subject, v.body, req.body.audience, req.user.email, Date.now(), people.length]);
  for (const p of people) {
    if (!p.unsub_token && !p.external) await ensureToken(p.id); // everyone needs a personal unsubscribe link before they get an email
    await db.run(`INSERT INTO email_recipients (campaign_id, user_id, email, name, status) VALUES (?, ?, ?, ?, 'pending')`, [id, p.id, p.email, p.name]);
  }
  res.json({ id, total: people.length });
});

router.get("/campaigns", async (req, res) => {
  const rows = await db.all(`SELECT id, subject, audience, created_by, created_at, total FROM email_campaigns ORDER BY created_at DESC LIMIT 20`);
  for (const r of rows) Object.assign(r, await counts(r.id));
  res.json({ campaigns: rows });
});

router.post("/campaigns/:id/send", async (req, res) => {
  const id = String(req.params.id);
  const camp = await db.get(`SELECT * FROM email_campaigns WHERE id = ?`, [id]);
  if (!camp) return res.status(404).json({ error: "That campaign doesn't exist." });
  if (!emailConfig().configured) return needSetup(res);

  // Claim a batch in ONE statement, so two open tabs can never send the same person twice.
  const now = Date.now();
  const claimed = await db.all(
    `UPDATE email_recipients SET status = 'sending', claimed_at = ?
     WHERE rowid IN (SELECT rowid FROM email_recipients WHERE campaign_id = ? AND (status = 'pending' OR (status = 'sending' AND claimed_at < ?)) LIMIT ?)
     RETURNING user_id, email, name`,
    [now, id, now - STALE_MS, BATCH]
  );
  let stopped = null, i = 0;
  const one = async () => {
    for (;;) {
      const r = claimed[i++];
      if (!r) return;
      const release = () => db.run(`UPDATE email_recipients SET status = 'pending', claimed_at = NULL WHERE campaign_id = ? AND user_id = ?`, [id, r.user_id]);
      if (stopped) { await release(); continue; } // an email-settings problem: don't hammer the server, don't mark anyone failed
      const ext = String(r.user_id).startsWith("ext:");
      const u = ext
        ? await db.get(`SELECT unsub_token, opted_out AS email_opt_out FROM email_contacts WHERE email = ?`, [r.email])
        : await db.get(`SELECT unsub_token, email_opt_out FROM users WHERE id = ?`, [r.user_id]);
      if (!u || u.email_opt_out) { await db.run(`UPDATE email_recipients SET status = 'skipped', error = ? WHERE campaign_id = ? AND user_id = ?`, [u ? "Unsubscribed" : ext ? "Removed" : "Account deleted", id, r.user_id]); continue; }
      try {
        await sendUpdate({ to: { email: r.email, name: r.name, token: u.unsub_token }, subject: camp.subject, body: camp.body, req });
        await db.run(`UPDATE email_recipients SET status = 'sent', sent_at = ?, error = NULL WHERE campaign_id = ? AND user_id = ?`, [Date.now(), id, r.user_id]);
      } catch (e) {
        if (CONFIG_ERRORS.has(e && e.code)) { stopped = explainMailError(e); await release(); }
        else await db.run(`UPDATE email_recipients SET status = 'failed', error = ? WHERE campaign_id = ? AND user_id = ?`, [explainMailError(e), id, r.user_id]);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, claimed.length) }, one));
  res.json({ id, ...(await counts(id)), stopped });
});

router.post("/campaigns/:id/retry", async (req, res) => {
  const id = String(req.params.id);
  await db.run(`UPDATE email_recipients SET status = 'pending', error = NULL, claimed_at = NULL WHERE campaign_id = ? AND status = 'failed'`, [id]);
  res.json({ id, ...(await counts(id)) });
});

router.get("/campaigns/:id/failures", async (req, res) => {
  const rows = await db.all(`SELECT email, error FROM email_recipients WHERE campaign_id = ? AND status = 'failed' LIMIT 100`, [String(req.params.id)]);
  res.json({ failures: rows });
});

module.exports = router;
