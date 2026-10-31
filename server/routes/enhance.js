// server/routes/enhance.js — counts Voice Enhancer runs.
//
// The enhancer runs on the visitor's own device (nothing is uploaded) and is free and unlimited for everyone. The server only counts
// the runs for the Account page: `start` records one (refusing only a recording longer than the limit); `cancel` removes a run that
// failed or was stopped.
const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { enhanceInfo, monthBounds, ENHANCE_MAX_SECONDS } = require("../utils/config");

const router = express.Router();
router.use(requireAuth);

/** This month's runs: { all, editor } (the rest were in the Voice Enhancer tab). */
async function usedThisMonth(userId, now = Date.now()) {
  const { start, end } = monthBounds(now);
  const row = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN source = 'editor' THEN 1 ELSE 0 END), 0) AS ed FROM enhance_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [userId, start, end]);
  return { all: Number(row?.n) || 0, editor: Number(row?.ed) || 0 };
}
async function infoFor(user) {
  return enhanceInfo(user, await usedThisMonth(user.id));
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

router.get("/", async (req, res) => res.json({ enhance: await infoFor(req.user) }));

router.post("/start", async (req, res) => {
  const seconds = Number(req.body?.seconds);
  if (!isFinite(seconds) || seconds < 1 || seconds > 6 * 3600) return res.status(400).json({ error: "We couldn't tell how long this audio is." });
  const source = req.body?.source === "editor" ? "editor" : "enhancer"; // the Voice Editor, or the Voice Enhancer tab
  if (seconds > ENHANCE_MAX_SECONDS + 2) {
    return res.status(403).json({ code: "too_long", error: `This audio is ${mmss(seconds)} long. The Voice Enhancer handles recordings up to ${Math.round(ENHANCE_MAX_SECONDS / 60)} minutes.`, enhance: await infoFor(req.user) });
  }
  // free and unlimited: the run is only counted (for the Account page)
  const id = crypto.randomUUID();
  await db.run(`INSERT INTO enhance_usage (id, user_id, created_at, seconds, source) VALUES (?, ?, ?, ?, ?)`, [id, req.user.id, Date.now(), Math.round(seconds), source]);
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
