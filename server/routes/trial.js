// server/routes/trial.js — the free voice: one Text to Speech generation per account.
//
//   claim   opens the window in which the voice engine is delivered (needs a signed-in
//           account that has never had a plan, and hasn't claimed before)
//   finish  closes it for good once the voice has been made
//
// Both are decided here, by the server. What happens inside the window (the 5,000-character
// limit, and generating just once) is enforced by the page, because the model runs on the
// visitor's own device.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { planInfo, trialInfo } = require("../utils/config");

const router = express.Router();
router.use(requireAuth);

const fresh = (id) => db.get(`SELECT * FROM users WHERE id = ?`, [id]);

router.post("/claim", async (req, res) => {
  if (planInfo(req.user).active) return res.status(400).json({ error: "You already have an active plan." });
  const t = trialInfo(req.user);
  if (t.state === "started") return res.json({ trial: t }); // resuming — nothing new is granted
  if (t.state === "unavailable") return res.status(403).json({ error: "The free voice is only for accounts that haven't had a plan." });
  if (t.state !== "available") return res.status(403).json({ error: "You've already used your free voice." });

  // One atomic step, so two tabs (or two requests at once) can never both be granted it.
  const r = await db.run(
    `UPDATE users SET trial_claimed_at = ?
     WHERE id = ? AND (trial_claimed_at IS NULL OR trial_claimed_at = 0) AND (plan_expires_at IS NULL OR plan_expires_at = 0)`,
    [Date.now(), req.user.id]
  );
  if (!r.changes) return res.status(409).json({ error: "Couldn't start your free voice. Please try again." });
  res.json({ trial: trialInfo(await fresh(req.user.id)) });
});

router.post("/finish", async (req, res) => {
  const t = trialInfo(req.user);
  if (t.state === "used" || t.state === "n/a") return res.json({ ok: true, trial: t });
  if (t.state !== "started") return res.status(400).json({ error: "There's no free voice in progress." });
  await db.run(`UPDATE users SET trial_used_at = ? WHERE id = ? AND (trial_used_at IS NULL OR trial_used_at = 0)`, [Date.now(), req.user.id]);
  res.json({ ok: true, trial: trialInfo(await fresh(req.user.id)) });
});

module.exports = router;
