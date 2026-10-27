// server/routes/usage.js — everything a person has used, for the Account page.
//
//   GET  /api/usage          → Text to Speech (counts), Voice Enhancer
//   POST /api/usage/device   → the browser reports one finished on-device generation (a count: never the text or audio)
//   POST /api/usage/free/reserve → a FREE account asks before generating: the characters are taken from this week's allowance (or refused)
//   POST /api/usage/free/release → the generation failed or was cancelled: the characters are given back
//
// Generation runs in the browser. With a plan it is unlimited, so those numbers are informational. Without one, each generation must reserve
// its characters here first, in one atomic step, so the weekly allowance (FREE_WEEKLY_CHARS, Monday to Monday, UTC) can't be exceeded.
// We keep when it happened, how many characters it had and how long the audio was: never the text or the audio.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const crypto = require("crypto");
const { enhanceInfo, planInfo, hasEngineAccess, monthBounds, dayBounds, DEVICE_MAX_CHARS, FREE_WEEKLY_CHARS, weekBounds, freeInfo } = require("../utils/config");
const enhance = require("./enhance");

const router = express.Router();
router.use(requireAuth);

const MAX_PER_DAY = 400; // a sanity limit on how many a single account can report in a day

async function deviceTotals(userId, from, to) {
  const r = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(chars), 0) AS chars, COALESCE(SUM(seconds), 0) AS seconds FROM tts_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [userId, from, to]);
  return { generations: Number(r?.n) || 0, chars: Number(r?.chars) || 0, seconds: Number(r?.seconds) || 0 };
}

/** Characters this account has used from its free weekly allowance this week. */
async function freeUsedThisWeek(userId, now = Date.now()) {
  const { start, end } = weekBounds(now);
  const r = await db.get(`SELECT COALESCE(SUM(chars), 0) AS c FROM tts_usage WHERE user_id = ? AND free = 1 AND created_at >= ? AND created_at < ?`, [userId, start, end]);
  return Number(r?.c) || 0;
}

router.get("/", async (req, res) => {
  const user = req.user, now = Date.now();
  const day = dayBounds(now), month = monthBounds(now);
  const [today, thisMonth, total, enhUsed, enhSecs] = await Promise.all([
    deviceTotals(user.id, day.start, day.end),
    deviceTotals(user.id, month.start, month.end),
    deviceTotals(user.id, 0, 8.64e15),
    enhance.usedThisMonth(user.id, now),
    db.get(`SELECT COALESCE(SUM(seconds), 0) AS s FROM enhance_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [user.id, month.start, month.end]),
  ]);
  res.set("Cache-Control", "no-store").json({
    device: { unlimited: planInfo(user).active, maxChars: planInfo(user).active ? DEVICE_MAX_CHARS : FREE_WEEKLY_CHARS, today, month: thisMonth, total, monthResetsAt: month.end, dayResetsAt: day.end },
    free: freeInfo(user, await freeUsedThisWeek(user.id, now)), // the free weekly allowance (null with a plan)
    enhance: { ...enhanceInfo(user, enhUsed, now), secondsThisMonth: Number(enhSecs?.s) || 0 },
  });
});

router.post("/free/reserve", async (req, res) => {
  if (planInfo(req.user).active) return res.json({ ok: true, unlimited: true, free: null }); // a plan has no weekly limit
  const chars = Math.round(Number(req.body?.chars));
  if (!Number.isFinite(chars) || chars < 1 || chars > FREE_WEEKLY_CHARS) return res.status(400).json({ code: "too_long", error: `A free account can generate up to ${FREE_WEEKLY_CHARS.toLocaleString("en-US")} characters a week.`, free: freeInfo(req.user, await freeUsedThisWeek(req.user.id)) });
  const { start, end } = weekBounds();
  const id = `fr${crypto.randomBytes(12).toString("hex")}`;
  // one atomic step: the row goes in only if the week's total stays within the allowance, so two tabs at once can't both slip through
  const r = await db.run(
    `INSERT INTO tts_usage (id, user_id, created_at, chars, seconds, free)
     SELECT ?, ?, ?, ?, 0, 1
     WHERE (SELECT COALESCE(SUM(chars), 0) FROM tts_usage WHERE user_id = ? AND free = 1 AND created_at >= ? AND created_at < ?) + ? <= ?`,
    [id, req.user.id, Date.now(), chars, req.user.id, start, end, chars, FREE_WEEKLY_CHARS]
  );
  const free = freeInfo(req.user, await freeUsedThisWeek(req.user.id));
  if (!r.changes) {
    const when = new Date(free.resetsAt).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
    return res.status(429).json({ code: "quota", error: free.remaining > 0 ? `That is ${chars.toLocaleString("en-US")} characters, and you have ${free.remaining.toLocaleString("en-US")} left this week. Shorten the text, or get Basic for unlimited.` : `You’ve used this week’s ${FREE_WEEKLY_CHARS.toLocaleString("en-US")} free characters. They come back on ${when}, or get Basic for unlimited.`, free });
  }
  res.json({ ok: true, id, free });
});

// Gives the characters back (the generation failed or was cancelled). Only recent reservations, only your own.
router.post("/free/release", async (req, res) => {
  const id = String(req.body?.id || "");
  if (/^fr[a-f0-9]{24}$/.test(id)) await db.run(`DELETE FROM tts_usage WHERE id = ? AND user_id = ? AND free = 1 AND seconds = 0 AND created_at > ?`, [id, req.user.id, Date.now() - 3 * 3600 * 1000]);
  res.json({ ok: true, free: freeInfo(req.user, await freeUsedThisWeek(req.user.id)) });
});

router.post("/device", async (req, res) => {
  if (!hasEngineAccess(req.user)) return res.status(403).json({ error: "Not available." });
  const id = String(req.body?.id || "");
  const chars = Math.round(Number(req.body?.chars));
  const seconds = Math.round(Number(req.body?.seconds) || 0);
  const cap = planInfo(req.user).active ? DEVICE_MAX_CHARS : FREE_WEEKLY_CHARS; // a plan: 10,000; free: within the weekly allowance
  // a free generation was already counted when it reserved its characters: this only adds how long the audio was
  if (/^fr[a-f0-9]{24}$/.test(id)) {
    if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 4 * 3600) await db.run(`UPDATE tts_usage SET seconds = ? WHERE id = ? AND user_id = ? AND free = 1`, [Math.max(1, seconds), id, req.user.id]);
    return res.json({ ok: true, counted: true });
  }
  if (!planInfo(req.user).active) return res.status(403).json({ error: "Not available." }); // a free account only records what it reserved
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
module.exports.freeUsedThisWeek = freeUsedThisWeek;
