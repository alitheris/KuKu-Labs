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
  await db.run(`UPDATE activations SET admin_email = '(deleted admin)' WHERE lower(admin_email) = lower(?)`, [user.email]);
  await db.run(`DELETE FROM users WHERE id = ?`, [user.id]);
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

module.exports = router;
