// server/utils/cloud-usage.js — the monthly allowance of cloud characters (Cloud Text to Speech and speaking with cloud-cloned voices,
// counted together). Basic: CLOUD.limits.basic a month; Pro: CLOUD.limits.pro; no plan: none, except the one-time trial below.
// The month is the calendar month (UTC).
//
// The trial: an account that has NEVER had a plan gets CLOUD.trial cloud characters once (not every month), for the library voices only,
// so someone who came for Urdu or Hindi can hear their own script in a premium voice before paying. Trial characters are recorded with
// kind 'trial' and never count against a plan bought later.
// We keep when, how many characters, and whether it was a library voice, a clone or the trial: never the text, never the audio.
const crypto = require("crypto");
const db = require("../db");
const { planInfo, monthBounds, CLOUD } = require("./config");
const Provider = require("./cloud-provider");

const limitFor = (user) => { const p = planInfo(user); return p.active ? CLOUD.limits[p.tier] || 0 : 0; };
const clonesMaxFor = (user) => { const p = planInfo(user); return p.active ? CLOUD.clones[p.tier] || 0 : 0; };
/** The one-time trial this account can have at all (0 once it has ever had a plan). */
const trialFor = (user) => { if (!user || !CLOUD.trial) return 0; const p = planInfo(user); return p.active || p.everActive ? 0 : CLOUD.trial; };

async function usedThisMonth(userId, now = Date.now()) {
  const { start, end } = monthBounds(now);
  const r = await db.get(`SELECT COALESCE(SUM(chars), 0) AS c FROM cloud_usage WHERE user_id = ? AND created_at >= ? AND created_at < ? AND kind != 'trial'`, [userId, start, end]);
  return Number(r?.c) || 0;
}
async function trialUsed(userId) {
  const r = await db.get(`SELECT COALESCE(SUM(chars), 0) AS c FROM cloud_usage WHERE user_id = ? AND kind = 'trial'`, [userId]);
  return Number(r?.c) || 0;
}
async function cloneCount(userId) {
  const r = await db.get(`SELECT COUNT(*) AS n FROM cloud_clones WHERE user_id = ?`, [userId]);
  return Number(r?.n) || 0;
}

/** What the pages show: { enabled, tier, limit, used, remaining, resetsAt, maxPerRequest, clones: { count, max }, trial: { limit, used, remaining } | null }. */
async function info(user, now = Date.now()) {
  const p = planInfo(user), limit = limitFor(user), tl = trialFor(user);
  const used = user ? await usedThisMonth(user.id, now) : 0;
  const tUsed = tl ? await trialUsed(user.id) : 0;
  return {
    enabled: Provider.configured(),
    tier: p.active ? p.tier : null,
    limit, used: Math.min(used, limit || used), remaining: Math.max(0, limit - used), resetsAt: monthBounds(now).end,
    maxPerRequest: CLOUD.maxPerRequest, maxPerGeneration: CLOUD.maxPerGeneration,
    clones: { count: user ? await cloneCount(user.id) : 0, max: clonesMaxFor(user) },
    trial: tl ? { limit: tl, used: Math.min(tUsed, tl), remaining: Math.max(0, tl - tUsed) } : null,
  };
}

/**
 * Takes `chars` from the allowance in one atomic step: the plan's month, or (no plan, library voice) the one-time trial.
 * Returns the row id, or null when it doesn't fit.
 */
async function reserve(user, chars, kind, now = Date.now()) {
  const limit = limitFor(user);
  const id = "cu" + crypto.randomBytes(12).toString("hex");
  if (!limit) {
    const tl = kind === "tts" ? trialFor(user) : 0; // the trial is for the library voices, never for cloud clones
    if (!tl) return null;
    const r = await db.run(
      `INSERT INTO cloud_usage (id, user_id, created_at, chars, kind)
       SELECT ?, ?, ?, ?, 'trial'
       WHERE (SELECT COALESCE(SUM(chars), 0) FROM cloud_usage WHERE user_id = ? AND kind = 'trial') + ? <= ?`,
      [id, user.id, now, chars, user.id, chars, tl]);
    return r.changes ? id : null;
  }
  const { start, end } = monthBounds(now);
  const r = await db.run(
    `INSERT INTO cloud_usage (id, user_id, created_at, chars, kind)
     SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COALESCE(SUM(chars), 0) FROM cloud_usage WHERE user_id = ? AND created_at >= ? AND created_at < ? AND kind != 'trial') + ? <= ?`,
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

module.exports = { limitFor, clonesMaxFor, trialFor, usedThisMonth, trialUsed, cloneCount, info, reserve, settle, release };
