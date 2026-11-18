// tests/migration.test.js — a database made by an EARLIER version must upgrade cleanly.
// (Your live Turso database was created before the free voice existed.)
const os = require("os");
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const file = path.join(os.tmpdir(), `kuku-migrate-${Date.now()}.db`);
process.env.DB_FILE = file;
delete process.env.TURSO_DATABASE_URL;

(async () => {
  console.log("\nDatabase upgrade test\n");
  const { createClient } = require("@libsql/client");
  const old = createClient({ url: `file:${file}` });
  // exactly the users table the first release created — no free-voice columns
  await old.execute(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, google_id TEXT UNIQUE, created_at INTEGER NOT NULL, last_login INTEGER, plan_expires_at INTEGER NOT NULL DEFAULT 0)`);
  const future = Date.now() + 20 * 864e5;
  await old.execute({ sql: `INSERT INTO users (id, email, name, google_id, created_at, last_login, plan_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, args: ["u-paying", "paying@example.com", "Paying", "g-1", 1000, 2000, future] });
  await old.execute({ sql: `INSERT INTO users (id, email, name, google_id, created_at, last_login, plan_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, args: ["u-new", "new@example.com", "New", "g-2", 1000, 2000, 0] });
  old.close();

  const db = require("../server/db");
  const { freeInfo } = require("../server/utils/config");
  let passed = 0;
  const test = async (name, fn) => { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; } };

  await test("opening an old database adds the two new columns", async () => {
    await db.ensureSchema();
    const cols = (await db.all(`SELECT name FROM pragma_table_info('users')`)).map((r) => r.name);
    assert.ok(cols.includes("trial_claimed_at") && cols.includes("trial_used_at"), cols.join());
  });
  await test("nobody's existing data is touched: the paying customer keeps their plan", async () => {
    const u = await db.get(`SELECT * FROM users WHERE id = 'u-paying'`);
    assert.strictEqual(u.email, "paying@example.com");
    assert.strictEqual(Number(u.plan_expires_at) > Date.now(), true);
    assert.strictEqual(freeInfo(u, 0), null, "a plan: no weekly limit");
  });
  await test("an existing account with no plan gets the free weekly allowance", async () => {
    assert.strictEqual(freeInfo(await db.get(`SELECT * FROM users WHERE id = 'u-new'`), 0).remaining, 5000);
  });
  await test("upgrading is repeatable (a second start-up changes nothing and doesn't fail)", async () => {
    const before = (await db.all(`SELECT name FROM pragma_table_info('users')`)).length;
    delete require.cache[require.resolve("../server/db")];
    const again = require("../server/db");
    await again.ensureSchema();
    assert.strictEqual((await again.all(`SELECT name FROM pragma_table_info('users')`)).length, before);
  });

  try { fs.rmSync(file, { force: true }); } catch (e) { /* Windows: the database file is still open; the temp folder is cleaned by the system */ }
  console.log(`\n${passed} passed\n`);
  process.exit(process.exitCode || 0);
})();
