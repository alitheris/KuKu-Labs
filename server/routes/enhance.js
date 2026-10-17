// server/routes/enhance.js — the Voice Enhancer's monthly allowance.
//
// The enhancer itself runs on the visitor's own device (nothing is uploaded). The server only keeps the
// count: `start` is asked before a run and records it (refusing when the allowance or the length limit
// is exceeded); `cancel` gives the run back if it failed or was stopped.
const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { enhanceInfo, monthBounds } = require("../utils/config");

const router = express.Router();
router.use(requireAuth);

async function usedThisMonth(userId, now = Date.now()) {
  const { start, end } = monthBounds(now);
  const row = await db.get(`SELECT COUNT(*) AS n FROM enhance_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [userId, start, end]);
  return Number(row?.n) || 0;
}
async function infoFor(user) {
  return enhanceInfo(user, await usedThisMonth(user.id));
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

router.get("/", async (req, res) => res.json({ enhance: await infoFor(req.user) }));

router.post("/start", async (req, res) => {
  const seconds = Number(req.body?.seconds);
  if (!isFinite(seconds) || seconds < 1 || seconds > 6 * 3600) return res.status(400).json({ error: "We couldn't tell how long this audio is." });
  const info = await infoFor(req.user);

  if (seconds > info.maxSeconds + 2) {
    return res.status(403).json({
      code: "too_long",
      error: `This audio is ${mmss(seconds)} long. ${info.tier === "paid" ? "Your plan" : "The free allowance"} covers audio up to ${Math.round(info.maxSeconds / 60)} minutes.`,
      enhance: info,
    });
  }
  if (info.remaining <= 0) {
    return res.status(429).json({
      code: "quota",
      error: `You've used all ${info.limit} of this month's enhancements. They reset on ${new Date(info.resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}.`,
      enhance: info,
    });
  }

  // One atomic step: insert only while the count is still under the limit, so two requests at the same
  // moment can never both slip through.
  const { start, end } = monthBounds();
  const id = crypto.randomUUID();
  const r = await db.run(
    `INSERT INTO enhance_usage (id, user_id, created_at, seconds)
     SELECT ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM enhance_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?) < ?`,
    [id, req.user.id, Date.now(), Math.round(seconds), req.user.id, start, end, info.limit]
  );
  if (!r.changes) return res.status(429).json({ code: "quota", error: "You've used all of this month's enhancements.", enhance: await infoFor(req.user) });
  res.json({ id, enhance: await infoFor(req.user) });
});

// Gives a run back (it failed, or the person stopped it). Only recent runs can be given back.
router.post("/cancel", async (req, res) => {
  const id = String(req.body?.id || "");
  if (id) await db.run(`DELETE FROM enhance_usage WHERE id = ? AND user_id = ? AND created_at > ?`, [id, req.user.id, Date.now() - 3 * 3600 * 1000]);
  res.json({ ok: true, enhance: await infoFor(req.user) });
});

module.exports = router;
module.exports.usedThisMonth = usedThisMonth;
