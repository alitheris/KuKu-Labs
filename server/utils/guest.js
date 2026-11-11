// server/utils/guest.js — trying Text to Speech without an account.
//
// The voice model runs on the visitor's own device, so a try costs the server nothing; the allowance exists only so that "free without
// an account" can't replace having one. It is counted two ways, and a generation must fit BOTH:
//   - per device: a random id in a signed, HTTP-only cookie (kuku_g). Signed, so a made-up or edited cookie is simply not believed.
//   - per address: a keyed, one-way hash of the visitor's IP address, so clearing cookies doesn't reset the count. The address itself
//     is never stored, and the rows are deleted after two days.
// We keep the time and the number of characters: never the text, never the audio.
const crypto = require("crypto");
const db = require("../db");
const { isSecure, GUEST } = require("./config");

const COOKIE = "kuku_g";
const DAY = 24 * 3600 * 1000;
const key = () => crypto.createHmac("sha256", process.env.SESSION_SECRET || process.env.AFFILIATE_SECRET || "kuku-development-only-secret").update("kuku-guest-v1").digest();
const sign = (id) => crypto.createHmac("sha256", key()).update(id).digest("hex").slice(0, 32);
const clientIp = (req) => req.headers["x-nf-client-connection-ip"] || req.ip || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
const ipKey = (req) => "i" + crypto.createHmac("sha256", key()).update("ip|" + clientIp(req)).digest("hex").slice(0, 24);

/** The device id from the cookie, or null when there is none or its signature is wrong. */
function deviceFromCookie(req) {
  const raw = req.cookies && req.cookies[COOKIE];
  if (typeof raw !== "string") return null;
  const m = /^([a-f0-9]{32})\.([a-f0-9]{32})$/.exec(raw);
  if (!m) return null;
  const a = Buffer.from(sign(m[1])), b = Buffer.from(m[2]);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? m[1] : null;
}
/** The device id for this request; a new one (and its cookie) when there is no valid cookie. */
function ensureDevice(req, res) {
  let id = deviceFromCookie(req);
  if (!id) {
    id = crypto.randomBytes(16).toString("hex");
    res.cookie(COOKIE, `${id}.${sign(id)}`, { httpOnly: true, sameSite: "lax", secure: isSecure(req), maxAge: 30 * DAY, path: "/" });
  }
  return id;
}

async function totals(col, value, since) {
  const r = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(chars), 0) AS c, MIN(created_at) AS first FROM guest_usage WHERE ${col} = ? AND created_at > ?`, [value, since]);
  return { n: Number(r?.n) || 0, chars: Number(r?.c) || 0, first: Number(r?.first) || 0 };
}

/** What this visitor has left in the last 24 hours (the smaller of the device's and the address's allowance). */
async function info(req, device = deviceFromCookie(req), now = Date.now()) {
  const since = now - DAY;
  const d = device ? await totals("device", device, since) : { n: 0, chars: 0, first: 0 };
  const a = await totals("ip", ipKey(req), since);
  const generationsLeft = Math.max(0, Math.min(GUEST.dailyGenerations - d.n, GUEST.ipDailyGenerations - a.n));
  const charsLeft = Math.max(0, Math.min(GUEST.dailyChars - d.chars, GUEST.ipDailyChars - a.chars));
  const exhausted = generationsLeft <= 0 || charsLeft <= 0;
  const first = [d.first, a.first].filter(Boolean);
  return {
    maxChars: GUEST.maxChars, dailyGenerations: GUEST.dailyGenerations, dailyChars: GUEST.dailyChars,
    generationsLeft: exhausted ? 0 : generationsLeft, charsLeft: exhausted ? 0 : charsLeft,
    resetsAt: exhausted && first.length ? Math.min(...first) + DAY : null, // when the oldest try falls out of the 24 hours
  };
}

/** Takes one generation of `chars` characters from the allowance, in one atomic step. { id } or { refused: "device" | "address" }. */
async function reserve(req, res, chars, now = Date.now()) {
  const device = ensureDevice(req, res), ip = ipKey(req), since = now - DAY;
  db.run(`DELETE FROM guest_usage WHERE created_at < ?`, [now - 2 * DAY]).catch(() => {}); // old rows go (they hold nothing but a count)
  const id = `g${crypto.randomBytes(12).toString("hex")}`;
  const r = await db.run(
    `INSERT INTO guest_usage (id, device, ip, chars, created_at)
     SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM guest_usage WHERE device = ? AND created_at > ?) < ?
       AND (SELECT COALESCE(SUM(chars), 0) FROM guest_usage WHERE device = ? AND created_at > ?) + ? <= ?
       AND (SELECT COUNT(*) FROM guest_usage WHERE ip = ? AND created_at > ?) < ?
       AND (SELECT COALESCE(SUM(chars), 0) FROM guest_usage WHERE ip = ? AND created_at > ?) + ? <= ?`,
    [id, device, ip, chars, now, device, since, GUEST.dailyGenerations, device, since, chars, GUEST.dailyChars, ip, since, GUEST.ipDailyGenerations, ip, since, chars, GUEST.ipDailyChars]);
  if (r.changes) return { id, device };
  const d = await totals("device", device, since);
  return { refused: d.n >= GUEST.dailyGenerations || d.chars + chars > GUEST.dailyChars ? "device" : "address", device };
}

/** Gives a try back (the generation failed or was stopped): only this device's own, and only a recent one. */
async function release(req, id, now = Date.now()) {
  const device = deviceFromCookie(req);
  if (device && /^g[a-f0-9]{24}$/.test(String(id))) await db.run(`DELETE FROM guest_usage WHERE id = ? AND device = ? AND created_at > ?`, [id, device, now - 15 * 60 * 1000]);
}

module.exports = { COOKIE, deviceFromCookie, ensureDevice, info, reserve, release, sign };
