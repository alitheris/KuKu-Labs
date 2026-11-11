// server/utils/sessions.js
const crypto = require("crypto");
const db = require("../db");
const { isSecure } = require("./config");

const COOKIE = "kuku_session";
const LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");

function cookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure(req),
    maxAge: LIFETIME_MS,
    path: "/",
  };
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  await db.run(`INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`, [
    hash(token),
    userId,
    now,
    now + LIFETIME_MS,
  ]);
  return token;
}

async function userForToken(token) {
  if (!token || typeof token !== "string") return null;
  return db.get(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned_at IS NULL`,
    [hash(token), Date.now()]
  );
}

async function destroySession(token) {
  if (token) await db.run(`DELETE FROM sessions WHERE token_hash = ?`, [hash(token)]);
}

/** Ends every session of this account and starts a fresh one (used when a password is set or changed: other devices are signed out). */
async function rotateSessions(userId) {
  await db.run(`DELETE FROM sessions WHERE user_id = ?`, [userId]);
  return createSession(userId);
}

module.exports = { COOKIE, cookieOptions, createSession, userForToken, destroySession, rotateSessions };
