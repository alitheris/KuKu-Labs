// server/db.js
//
// One small SQL layer that works two ways with no code changes:
//   - Local development: a plain SQLite file in ./data (zero setup).
//   - Netlify / production: a hosted Turso database (set TURSO_DATABASE_URL
//     and TURSO_AUTH_TOKEN) — serverless functions have no persistent disk.

const path = require("path");
const fs = require("fs");

const usingTurso = !!process.env.TURSO_DATABASE_URL;

// The "/web" entry point is pure HTTP with no native bindings, which is what
// a serverless bundle needs. Locally the full client (native SQLite) is used.
// The native client is only for your own computer. Its name is kept in a variable so
// bundlers (Netlify's) don't try to package native binaries that are never used there.
const NATIVE_CLIENT = "@libsql/client";
const { createClient } = usingTurso ? require("@libsql/client/web") : require(NATIVE_CLIENT);

let client;
if (usingTurso) {
  client = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
} else {
  const dir = path.join(__dirname, "..", "data");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  client = createClient({ url: `file:${process.env.DB_FILE || path.join(dir, "kuku.db")}` });
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id               TEXT PRIMARY KEY,
    email            TEXT UNIQUE NOT NULL,
    name             TEXT,
    google_id        TEXT UNIQUE,
    created_at       INTEGER NOT NULL,
    last_login       INTEGER,
    plan_expires_at  INTEGER NOT NULL DEFAULT 0
  )`,
  // Session tokens are stored hashed, so a leaked database can't be replayed.
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  // Audit trail of every activation / revoke the admin does.
  `CREATE TABLE IF NOT EXISTS activations (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL,
    admin_email     TEXT,
    action          TEXT NOT NULL,
    months          INTEGER,
    expires_before  INTEGER,
    expires_after   INTEGER,
    created_at      INTEGER NOT NULL
  )`,
];

let ready = null;
function ensureSchema() {
  if (!ready) {
    ready = (async () => {
      for (const sql of SCHEMA) await client.execute(sql);
    })();
  }
  return ready;
}

async function get(sql, args = []) {
  await ensureSchema();
  const rs = await client.execute({ sql, args });
  return rs.rows[0] || null;
}

async function all(sql, args = []) {
  await ensureSchema();
  const rs = await client.execute({ sql, args });
  return rs.rows;
}

async function run(sql, args = []) {
  await ensureSchema();
  const rs = await client.execute({ sql, args });
  return { changes: rs.rowsAffected };
}

module.exports = { get, all, run, ensureSchema, usingTurso };
