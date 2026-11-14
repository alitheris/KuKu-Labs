// server/utils/cloud-usage.js — the monthly allowance of cloud characters (Cloud Text to Speech and speaking with cloud-cloned voices,
// counted together). Basic: CLOUD.limits.basic a month; Pro: CLOUD.limits.pro; no plan: none. The month is the calendar month (UTC).
// We keep when, how many characters, and whether it was a library voice or a clone: never the text, never the audio.
const crypto = require("crypto");
const db = require("../db");
const { planInfo, monthBounds, CLOUD } = require("./config");
const Provider = require("./cloud-provider");

const limitFor = (user) => { const p = planInfo(user); return p.active ? CLOUD.limits[p.tier] || 0 : 0; };
const clonesMaxFor = (user) => { const p = planInfo(user); return p.active ? CLOUD.clones[p.tier] || 0 : 0; };

async function usedThisMonth(userId, now = Date.now()) {
  const { start, end } = monthBounds(now);
  const r = await db.get(`SELECT COALESCE(SUM(chars), 0) AS c FROM cloud_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?`, [userId, start, end]);
  return Number(r?.c) || 0;
}
async function cloneCount(userId) {
  const r = await db.get(`SELECT COUNT(*) AS n FROM cloud_clones WHERE user_id = ?`, [userId]);
  return Number(r?.n) || 0;
}

/** What the pages show: { enabled, tier, limit, used, remaining, resetsAt, maxPerRequest, clones: { count, max } }. */
async function info(user, now = Date.now()) {
  const p = planInfo(user), limit = limitFor(user);
  const used = user ? await usedThisMonth(user.id, now) : 0;
  return {
    enabled: Provider.configured(),
    tier: p.active ? p.tier : null,
    limit, used: Math.min(used, limit || used), remaining: Math.max(0, limit - used), resetsAt: monthBounds(now).end,
    maxPerRequest: CLOUD.maxPerRequest, maxPerGeneration: CLOUD.maxPerGeneration,
    clones: { count: user ? await cloneCount(user.id) : 0, max: clonesMaxFor(user) },
  };
}

/** Takes `chars` from this month's allowance in one atomic step. Returns the row id, or null when it doesn't fit. */
async function reserve(user, chars, kind, now = Date.now()) {
  const limit = limitFor(user);
  if (!limit) return null;
  const { start, end } = monthBounds(now);
  const id = "cu" + crypto.randomBytes(12).toString("hex");
  const r = await db.run(
    `INSERT INTO cloud_usage (id, user_id, created_at, chars, kind)
     SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COALESCE(SUM(chars), 0) FROM cloud_usage WHERE user_id = ? AND created_at >= ? AND created_at < ?) + ? <= ?`,
    [id, user.id, now, chars, kind, user.id, start, end, chars, limit]);
  return r.changes ? id : null;
}
/** The provider counted a little differently (numbers read out, markup left out): keep its count, never more than was reserved plus 10%. */
async function settle(id, reserved, billable) {
  if (!Number.isFinite(billable) || billable < 0) return;
  const chars = Math.min(Math.round(billable), Math.ceil(reserved * 1.1));
  if (chars !== reserved) await db.run(`UPDATE cloud_usage SET chars = ? WHERE id = ?`, [chars, id]);
}
const release = (id) => db.run(`DELETE FROM cloud_usage WHERE id = ?`, [id]);

module.exports = { limitFor, clonesMaxFor, usedThisMonth, cloneCount, info, reserve, settle, release };
