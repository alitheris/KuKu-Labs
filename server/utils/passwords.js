// server/utils/passwords.js — passwords (an option beside Google and the emailed sign-in link) and the lock that slows down guessing.
//
// A password is stored only as a salted scrypt hash (Node's own crypto: no extra package). A password can only be SET by someone who is
// already signed in (so the email address was proven first, by Google or by a sign-in link); it can never create an account by itself.
const crypto = require("crypto");
const db = require("../db");

const N = 16384, R = 8, P = 1, KEYLEN = 32;
const MIN = 10, MAX = 200;

const scrypt = (password, salt) => new Promise((resolve, reject) => crypto.scrypt(password, salt, KEYLEN, { N, r: R, p: P }, (e, k) => (e ? reject(e) : resolve(k))));

/** Why a password can't be used, or "" when it can. */
function problem(password) {
  if (typeof password !== "string" || password.length < MIN) return `Use at least ${MIN} characters.`;
  if (password.length > MAX) return `Use at most ${MAX} characters.`;
  if (/^(.)\1+$/.test(password) || /^(?:0123456789|1234567890|password\d*|qwertyuiop)$/i.test(password)) return "That password is too easy to guess.";
  return "";
}
async function hash(password) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${(await scrypt(password, salt)).toString("base64")}`;
}
/** True when the password matches the stored hash. With no hash it still does the work, so the time taken says nothing. */
async function verify(password, stored) {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([^$]+)\$([^$]+)$/.exec(String(stored || ""));
  const salt = m ? Buffer.from(m[4], "base64") : Buffer.alloc(16, 7);
  const got = await scrypt(String(password || "").slice(0, MAX + 1), salt);
  if (!m) return false;
  const want = Buffer.from(m[5], "base64");
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// ---- the lock: after 5 wrong passwords for an email, each further try must wait, twice as long every time (30 s … 1 hour)
const FREE_TRIES = 5;
const waitMs = (count) => (count < FREE_TRIES ? 0 : Math.min(3600000, 30000 * 2 ** (count - FREE_TRIES)));
const lockKey = (email) => "pw:" + String(email).toLowerCase();
/** Milliseconds this email still has to wait before another try (0 = may try). */
async function lockedFor(email, now = Date.now()) {
  const row = await db.get(`SELECT count, last_at FROM login_failures WHERE key = ?`, [lockKey(email)]);
  if (!row) return 0;
  return Math.max(0, Number(row.last_at) + waitMs(Number(row.count)) - now);
}
async function noteFailure(email, now = Date.now()) {
  await db.run(`INSERT INTO login_failures (key, count, last_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN last_at < ? THEN 1 ELSE count + 1 END, last_at = excluded.last_at`, [lockKey(email), now, now - 24 * 3600 * 1000]);
}
const clearFailures = (email) => db.run(`DELETE FROM login_failures WHERE key = ?`, [lockKey(email)]);

module.exports = { MIN, MAX, problem, hash, verify, lockedFor, noteFailure, clearFailures, waitMs };
