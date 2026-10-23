// server/routes/account.js — what a signed-in person can do with their own account.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { COOKIE } = require("../utils/sessions");
const { stripeClient } = require("../utils/stripe");
const A = require("../utils/affiliate");

const router = express.Router();
router.use(requireAuth);

// Permanently deletes the account: the person's record, every sign-in session
// (on every device) and every plan-activity record about them. If they were an
// admin, their email is also scrubbed from the log entries they made about others.
router.post("/delete", async (req, res) => {
  if (String(req.body?.confirm || "").trim() !== "DELETE") {
    return res.status(400).json({ error: "Type DELETE to confirm." });
  }
  const user = await db.get(`SELECT * FROM users WHERE id = ?`, [req.user.id]);
  // unpaid affiliate earnings are never lost by deleting an account: ask for the payout (or contact us) first
  const aff = await db.get(`SELECT * FROM affiliates WHERE user_id = ?`, [user.id]);
  if (aff) {
    const L = (await A.ledgers([aff.id])).get(aff.id);
    const open = await db.get(`SELECT 1 AS x FROM affiliate_requests WHERE affiliate_id = ? AND status = 'open'`, [aff.id]);
    if (L.payable + L.pending > 0 || open) return res.status(409).json({ error: "You still have affiliate earnings that haven’t been paid out. Please request your payout (or contact us) before deleting your account, so nothing is lost." });
  }
  // a subscription must END before the account goes, or the person would keep being charged for an account that no longer exists
  if (user.stripe_subscription_id && user.sub_status !== "canceled") {
    const client = stripeClient();
    if (client) {
      try { await client.subscriptions.cancel(user.stripe_subscription_id); } catch (e) {
        if (!(e && e.code === "resource_missing")) {
          console.error("[stripe] couldn't cancel a subscription while deleting an account:", e && e.message);
          return res.status(502).json({ error: "We couldn’t cancel your subscription with our payment provider, so your account has not been deleted (you would keep being charged). Please try again in a moment, or contact us." });
        }
      }
    }
  }
  if (aff) { // nothing is owed: the affiliate account, its clicks, requests and notes go; the signed ledger rows stay (anonymous) for the accounts
    await db.run(`DELETE FROM affiliate_clicks WHERE affiliate_id = ?`, [aff.id]);
    await db.run(`DELETE FROM affiliate_requests WHERE affiliate_id = ?`, [aff.id]);
    await db.run(`DELETE FROM affiliate_events WHERE affiliate_id = ?`, [aff.id]);
    await db.run(`DELETE FROM affiliates WHERE id = ?`, [aff.id]);
  }
  await db.run(`UPDATE users SET referred_by = NULL WHERE referred_by = ? `, [aff ? aff.id : "-"]);
  await db.run(`DELETE FROM sessions WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM activations WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM enhance_usage WHERE user_id = ?`, [user.id]);
  await db.run(`DELETE FROM cloud_jobs WHERE user_id = ?`, [user.id]).catch(() => {}); // (an older database may still hold records from the removed Cloud voices)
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
