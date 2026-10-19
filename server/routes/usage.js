// server/routes/usage.js — everything a person has used, for the Account page.
//
//   GET  /api/usage          → Cloud (today's generations, this month's characters), On device (counts), Voice Enhancer
//   POST /api/usage/device   → the browser reports one finished on-device generation (a count: never the text or audio)
//
// On device runs in the browser and is unlimited, so these numbers are informational. We keep when it happened,
// how many characters it had and how long the audio was.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { enhanceInfo, cloudInfo, planInfo, hasEngineAccess, monthBounds, dayBounds, DEVICE_MAX_CHARS, TRIAL_CHARS } = require("../utils/config");
const cloud = require("./cloud");
const enhance = require("./enhance");

const router = express.Router();
router.use(requireAuth);

const MAX_PER_DAY = 400; // a sanity limit on how many a single account can report in a day

async function deviceTotals(userId, from, to) {
  const r = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(chars), 0) AS chars, COALESCE(SUM(seconds), 0) AS seconds FROM tts_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [userId, from, to]);
  return { generations: Number(r?.n) || 0, chars: Number(r?.chars) || 0, seconds: Number(r?.seconds) || 0 };
}

router.get("/", async (req, res) => {
  const user = req.user, now = Date.now();
  const day = dayBounds(now), month = monthBounds(now);
  const [today, thisMonth, total, enhUsed, enhSecs, cloudUsage] = await Promise.all([
    deviceTotals(user.id, day.start, day.end),
    deviceTotals(user.id, month.start, month.end),
    deviceTotals(user.id, 0, 8.64e15),
    enhance.usedThisMonth(user.id, now),
    db.get(`SELECT COALESCE(SUM(seconds), 0) AS s FROM enhance_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [user.id, month.start, month.end]),
    cloud.usageFor(user.id, now),
  ]);
  res.set("Cache-Control", "no-store").json({
    cloud: cloudInfo(user, cloudUsage, now),
    device: { unlimited: planInfo(user).active, maxChars: planInfo(user).active ? DEVICE_MAX_CHARS : TRIAL_CHARS, today, month: thisMonth, total, monthResetsAt: month.end, dayResetsAt: day.end },
    enhance: { ...enhanceInfo(user, enhUsed, now), secondsThisMonth: Number(enhSecs?.s) || 0 },
  });
});

router.post("/device", async (req, res) => {
  if (!hasEngineAccess(req.user)) return res.status(403).json({ error: "Not available." });
  const id = String(req.body?.id || "");
  const chars = Math.round(Number(req.body?.chars));
  const seconds = Math.round(Number(req.body?.seconds) || 0);
  const cap = planInfo(req.user).active ? DEVICE_MAX_CHARS : TRIAL_CHARS; // a plan: 10,000; the free voice: 5,000
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id) || !Number.isFinite(chars) || chars < 1 || chars > cap + 50 || seconds < 0 || seconds > 4 * 3600) {
    return res.status(400).json({ error: "That usage record couldn’t be read." });
  }
  const day = dayBounds();
  const today = await deviceTotals(req.user.id, day.start, day.end);
  if (today.generations >= MAX_PER_DAY) return res.json({ ok: true, counted: false });
  const r = await db.run(`INSERT OR IGNORE INTO tts_usage (id, user_id, created_at, chars, seconds) VALUES (?, ?, ?, ?, ?)`, [id, req.user.id, Date.now(), chars, seconds]);
  res.json({ ok: true, counted: !!r.changes });
});

module.exports = router;
