// server/routes/account.js — what a signed-in person can do with their own account.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { COOKIE } = require("../utils/sessions");

const router = express.Router();
router.use(requireAuth);

// Permanently deletes the account: the person's record, every sign-in session
// (on every device) and every plan-activity record about them. If they were an
// admin, their email is also scrubbed from the log entries they made about others.
router.post("/delete", async (req, res) => {
  if (String(req.body?.confirm || "").trim() !== "DELETE") {
    return res.status(400).json({ error: "Type DELETE to confirm." });
  }
  const user = req.user;
  await db.run(`DELETE FROM sessions WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM activations WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM enhance_usage WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM cloud_jobs WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM tts_usage WHERE user_id = ?`, [user.id]);
  await db.run(`UPDATE payments SET user_id = NULL, email = NULL WHERE user_id = ?`, [user.id]); // the amount and date stay (accounting); the person goes
  await db.run(`DELETE FROM email_recipients WHERE user_id = ?`, [user.id]);
  await db.run(`UPDATE activations SET admin_email = '(deleted admin)' WHERE lower(admin_email) = lower(?)`, [user.email]);
  await db.run(`DELETE FROM users WHERE id = ?`, [user.id]);
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

// Turn the owner's update emails on or off for yourself.
router.post("/email", async (req, res) => {
  const optOut = req.body?.optOut ? 1 : 0;
  await db.run(`UPDATE users SET email_opt_out = ? WHERE id = ?`, [optOut, req.user.id]);
  res.json({ ok: true, emailOptOut: !!optOut });
});

module.exports = router;
