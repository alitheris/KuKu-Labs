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
  // ---- the affiliate program (see server/utils/affiliate.js). Money rows are SIGNED (HMAC) so a change made behind the app's back is detected.
  `CREATE TABLE IF NOT EXISTS affiliates (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE,
    code TEXT UNIQUE,
    link_code TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'active',
    recurring_months INTEGER NOT NULL DEFAULT 0,
    strikes INTEGER NOT NULL DEFAULT 0,
    terms_version TEXT,
    terms_accepted_at INTEGER,
    created_at INTEGER NOT NULL,
    coupon_set_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS affiliate_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    affiliate_id TEXT NOT NULL,
    day TEXT NOT NULL,
    visitor TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (affiliate_id, day, visitor)
  )`,
  `CREATE TABLE IF NOT EXISTS affiliate_commissions (
    id TEXT PRIMARY KEY,
    affiliate_id TEXT NOT NULL,
    buyer_user_id TEXT,
    invoice_id TEXT NOT NULL UNIQUE,
    amount_cents INTEGER NOT NULL,
    kind TEXT NOT NULL,
    seq INTEGER NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    releases_at INTEGER NOT NULL,
    sig TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_aff_com_aff ON affiliate_commissions(affiliate_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS affiliate_payouts (
    id TEXT PRIMARY KEY,
    affiliate_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    admin_email TEXT,
    note TEXT,
    created_at INTEGER NOT NULL,
    sig TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_aff_pay_aff ON affiliate_payouts(affiliate_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS affiliate_requests (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    affiliate_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    closed_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS affiliate_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    affiliate_id TEXT,
    actor TEXT NOT NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    detail TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_aff_events_aff ON affiliate_events(affiliate_id, created_at)`,
  // ---- the owner's own coupon codes (made in the admin page): a custom price for the Basic plan, from full price down to free.
  // Each one is also a coupon in Stripe; deleting it here deletes it there, so it stops working at once.
  `CREATE TABLE IF NOT EXISTS owner_coupons (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    plan TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    duration TEXT NOT NULL,
    months INTEGER,
    max_uses INTEGER,
    uses INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER,
    stripe_coupon_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    note TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    card_required INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS banned_emails (
    email_norm TEXT PRIMARY KEY,
    reason TEXT,
    created_at INTEGER NOT NULL,
    created_by TEXT
  )`,
  // addresses the owner emailed that have no account here: their own unsubscribe link and choice
  `CREATE TABLE IF NOT EXISTS email_contacts (
    email TEXT PRIMARY KEY,
    unsub_token TEXT NOT NULL UNIQUE,
    opted_out INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  // who has used which of the owner's coupons (each person can use a coupon once)
  `CREATE TABLE IF NOT EXISTS owner_coupon_uses (
    coupon_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    used_at INTEGER NOT NULL,
    PRIMARY KEY (coupon_id, user_id)
  )`,
  // affiliate codes their owner deleted: nobody else can take them (people may still have them written down)
  `CREATE TABLE IF NOT EXISTS affiliate_retired_codes (
    code TEXT PRIMARY KEY,
    affiliate_id TEXT NOT NULL,
    retired_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )`,
  // The funnel event log (server/utils/events.js): a name, the time, the page and a few small figures. Never text or audio, never an IP address.
  // dedup_key makes an event once-only (one purchase per paid invoice, one sign_up per account).
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    user_id TEXT,
    visitor TEXT,
    page TEXT,
    params TEXT,
    dedup_key TEXT UNIQUE,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_name_time ON events(name, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id)`,
  // Tries without an account (server/utils/guest.js): when, how many characters, the device's random id and a keyed hash of the address.
  // Never the text or the audio, never the address itself. Rows older than two days are deleted.
  `CREATE TABLE IF NOT EXISTS guest_usage (
    id TEXT PRIMARY KEY,
    device TEXT NOT NULL,
    ip TEXT NOT NULL,
    chars INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_guest_device ON guest_usage(device, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_guest_ip ON guest_usage(ip, created_at)`,
  // Emailed sign-in links (server/routes/auth-email.js): only a hash of the link is kept; single-use; 15 minutes.
  `CREATE TABLE IF NOT EXISTS login_tokens (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    nonce_hash TEXT,
    ip TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_login_tokens_email ON login_tokens(email, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_login_tokens_ip ON login_tokens(ip, created_at)`,
  // Wrong passwords, per email: each further try has to wait longer (server/utils/passwords.js)
  // Cloud voices: characters used each month (never the text), the cloud-cloned voices (the provider keeps the voice; we keep its id and
  // label), and the consent phrases handed out (single use).
  `CREATE TABLE IF NOT EXISTS cloud_usage (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    chars INTEGER NOT NULL,
    kind TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cloud_usage_user ON cloud_usage(user_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS cloud_clones (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    name TEXT NOT NULL,
    gender TEXT,
    locale TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_cloud_clones_user ON cloud_clones(user_id)`,
  `CREATE TABLE IF NOT EXISTS cloud_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS login_failures (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    last_at INTEGER NOT NULL
  )`,
];

let ready = null;
function ensureSchema() {
  if (!ready) {
    ready = (async () => {
      for (const sql of SCHEMA) await client.execute(sql);
      // "CREATE TABLE IF NOT EXISTS" never adds columns to a table that already exists, so a
      // database made by an earlier version is upgraded here, once, the first time it's opened.
      const have = (await client.execute(`SELECT name FROM pragma_table_info('users')`)).rows.map((r) => r.name);
      for (const [col, type] of [["trial_claimed_at", "INTEGER"], ["trial_used_at", "INTEGER"], ["email_opt_out", "INTEGER DEFAULT 0"], ["unsub_token", "TEXT"], ["stripe_customer_id", "TEXT"], ["stripe_subscription_id", "TEXT"], ["sub_status", "TEXT"], ["sub_plan", "TEXT"], ["sub_cancel_at_period_end", "INTEGER DEFAULT 0"], ["sub_renews_at", "INTEGER"], ["referred_by", "TEXT"], ["referred_via", "TEXT"], ["referred_at", "INTEGER"], ["banned_at", "INTEGER"], ["password_hash", "TEXT"], ["password_set_at", "INTEGER"], ["signup_method", "TEXT"], ["use_case", "TEXT"], ["onboarded_at", "INTEGER"]]) {
        if (!have.includes(col)) await client.execute(`ALTER TABLE users ADD COLUMN ${col} ${type}`);
      }
      const tts = (await client.execute(`SELECT name FROM pragma_table_info('tts_usage')`)).rows.map((r) => r.name);
      if (!tts.includes("free")) await client.execute(`ALTER TABLE tts_usage ADD COLUMN free INTEGER NOT NULL DEFAULT 0`); // 1 = counted against the free weekly allowance
      const enh = (await client.execute(`SELECT name FROM pragma_table_info('enhance_usage')`)).rows.map((r) => r.name);
      const oc = (await client.execute(`SELECT name FROM pragma_table_info('owner_coupons')`)).rows.map((r) => r.name);
      if (!oc.includes("card_required")) await client.execute(`ALTER TABLE owner_coupons ADD COLUMN card_required INTEGER`); // 1: a free coupon still asks for a card
      if (!enh.includes("source")) await client.execute(`ALTER TABLE enhance_usage ADD COLUMN source TEXT NOT NULL DEFAULT 'enhancer'`); // 'enhancer' or 'editor'
      await client.execute(`CREATE INDEX IF NOT EXISTS idx_users_sub ON users(stripe_subscription_id)`);
      await client.execute(`CREATE INDEX IF NOT EXISTS idx_users_customer ON users(stripe_customer_id)`);
      await client.execute(`CREATE INDEX IF NOT EXISTS idx_users_referred ON users(referred_by)`);
      // Plans used to get 3 extra days when someone first subscribed. A plan now runs to the same date the next month, so the 3 days are
      // taken off the plans that still end on the date that first payment gave them. Once only (the app_settings row marks it done),
      // in one all-or-nothing step.
      await client.batch([
        `UPDATE users SET plan_expires_at = plan_expires_at - 259200000
           WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'plan_exact_month')
             AND plan_expires_at > 0
             AND EXISTS (SELECT 1 FROM activations a WHERE a.user_id = users.id AND a.action = 'stripe_payment' AND a.expires_after = users.plan_expires_at)`,
        `INSERT OR IGNORE INTO app_settings (key, value) VALUES ('plan_exact_month', 'done')`,
      ], "write");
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
