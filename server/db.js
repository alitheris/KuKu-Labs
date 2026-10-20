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
    plan_expires_at  INTEGER NOT NULL DEFAULT 0,
    trial_claimed_at INTEGER,
    trial_used_at    INTEGER,
    email_opt_out    INTEGER DEFAULT 0,
    unsub_token      TEXT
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
  // One row per Voice Enhancer job a person started (when, and how long the audio was — never the audio).
  `CREATE TABLE IF NOT EXISTS enhance_usage (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    seconds    INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_enhance_user_time ON enhance_usage(user_id, created_at)`,
  // One row per Cloud-voice generation (when, how long the text was, which stage it reached — never the text).
  // `reference` holds a voice sample only while its generation is running: it is cleared when the job finishes (or after 2 hours).
  `CREATE TABLE IF NOT EXISTS cloud_jobs (
    id             TEXT PRIMARY KEY,
    user_id        TEXT NOT NULL,
    created_at     INTEGER NOT NULL,
    chars          INTEGER NOT NULL,
    chars_used     INTEGER NOT NULL DEFAULT 0,
    chunks_total   INTEGER NOT NULL DEFAULT 0,
    chunks_ok      INTEGER NOT NULL DEFAULT 0,
    reserved       INTEGER NOT NULL DEFAULT 0,
    calls          INTEGER NOT NULL DEFAULT 0,
    status         TEXT NOT NULL DEFAULT 'open',
    voice          TEXT,
    style          TEXT,
    reference      TEXT,
    reference_text TEXT,
    finished_at    INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cloud_jobs_user_time ON cloud_jobs(user_id, created_at)`,
  // Shared counters that keep the whole site under the cloud provider's request limits (per minute and per day).
  `CREATE TABLE IF NOT EXISTS cloud_budget (
    bucket TEXT PRIMARY KEY,
    n      INTEGER NOT NULL DEFAULT 0
  )`,
  // One row per payment made through Stripe Checkout. session_id is the primary key, so a payment can only ever
  // switch a plan on once, however many times Stripe repeats its message. user_id/email are blanked if the account
  // is deleted; the amounts and dates stay (they are accounting records).
  `CREATE TABLE IF NOT EXISTS payments (
    session_id     TEXT PRIMARY KEY,
    payment_intent TEXT,
    user_id        TEXT,
    email          TEXT,
    amount         INTEGER,
    currency       TEXT,
    months         INTEGER NOT NULL DEFAULT 1,
    status         TEXT NOT NULL,
    livemode       INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL,
    refunded_at    INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_intent ON payments(payment_intent)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at)`,
  // One row per on-device Text to Speech generation (when, how many characters, how long the audio — never the text or audio).
  // The browser reports it so the Account page can show usage; it is informational (On device is unlimited).
  `CREATE TABLE IF NOT EXISTS tts_usage (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    chars      INTEGER NOT NULL,
    seconds    INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tts_usage_user_time ON tts_usage(user_id, created_at)`,
  // Update emails the owner sends to everyone who has signed in (see server/routes/email.js).
  `CREATE TABLE IF NOT EXISTS email_campaigns (
    id         TEXT PRIMARY KEY,
    subject    TEXT NOT NULL,
    body       TEXT NOT NULL,
    audience   TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    total      INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS email_recipients (
    campaign_id TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    email       TEXT NOT NULL,
    name        TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    error       TEXT,
    claimed_at  INTEGER,
    sent_at     INTEGER,
    PRIMARY KEY (campaign_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_recipients_status ON email_recipients(campaign_id, status)`,
];

let ready = null;
function ensureSchema() {
  if (!ready) {
    ready = (async () => {
      for (const sql of SCHEMA) await client.execute(sql);
      // "CREATE TABLE IF NOT EXISTS" never adds columns to a table that already exists, so a
      // database made by an earlier version is upgraded here, once, the first time it's opened.
      const have = (await client.execute(`SELECT name FROM pragma_table_info('users')`)).rows.map((r) => r.name);
      for (const [col, type] of [["trial_claimed_at", "INTEGER"], ["trial_used_at", "INTEGER"], ["email_opt_out", "INTEGER DEFAULT 0"], ["unsub_token", "TEXT"]]) {
        if (!have.includes(col)) await client.execute(`ALTER TABLE users ADD COLUMN ${col} ${type}`);
      }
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

/** Runs several statements as ONE all-or-nothing step: tx.get / tx.all / tx.run. If anything throws, nothing is saved. */
async function transaction(fn) {
  await ensureSchema();
  const tx = await client.transaction("write");
  const api = {
    get: async (sql, args = []) => (await tx.execute({ sql, args })).rows[0] || null,
    all: async (sql, args = []) => (await tx.execute({ sql, args })).rows,
    run: async (sql, args = []) => ({ changes: (await tx.execute({ sql, args })).rowsAffected }),
  };
  try {
    const out = await fn(api);
    await tx.commit();
    return out;
  } catch (e) {
    try { await tx.rollback(); } catch (_) { /* already closed */ }
    throw e;
  } finally {
    try { tx.close(); } catch (_) { /* already closed */ }
  }
}

module.exports = { get, all, run, transaction, ensureSchema, usingTurso };
