// tests/usage.test.js — the usage numbers on the Account page (Cloud, On device, Voice Enhancer).
const os = require("os");
const path = require("path");
const assert = require("assert");
const PORT = 4315;
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-usage-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", OPENROUTER_API_KEY: "k" });
const realFetch = global.fetch; let profile = null;
global.fetch = async (url, o) => { const u = String(url); if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" })); if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile)); return realFetch(url, o); };
const app = require("../server/app"), db = require("../server/db"), B = `http://localhost:${PORT}`;
let n = 0, passed = 0;
async function signIn(email) {
  profile = { sub: "g-" + email, email, name: "T", email_verified: true };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual" }); const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc } });
  return cb.headers.getSetCookie().find((c) => c.startsWith("kuku_session=")).split(";")[0];
}
const post = (p, cookie, body) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", cookie, origin: B }, body: JSON.stringify(body) });
const get = (p, cookie) => fetch(B + p, { headers: { cookie } });
const paidUntil = (email) => db.run("UPDATE users SET plan_expires_at = ? WHERE email = ?", [Date.now() + 20 * 864e5, email]);
const idOf = async (email) => (await db.get("SELECT id FROM users WHERE email = ?", [email])).id;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.message}`); } n++; }

(async () => {
  const server = app.listen(PORT); await db.ensureSchema();
  console.log("\nUsage tests\n");
  const paid = await signIn("u-paid@example.com"); await paidUntil("u-paid@example.com");
  const free = await signIn("u-free@example.com");

  await test("needs a signed-in person", async () => {
    assert.strictEqual((await fetch(B + "/api/usage")).status, 401);
    assert.strictEqual((await fetch(B + "/api/usage/device", { method: "POST", headers: { "content-type": "application/json", origin: B }, body: "{}" })).status, 401);
  });
  await test("a new account starts at zero, and the answer has Cloud, On device and the Voice Enhancer", async () => {
    const j = await (await get("/api/usage", paid)).json();
    assert.deepStrictEqual([j.cloud.perDay, j.cloud.usedToday, j.cloud.monthCharLimit, j.cloud.maxChars], [2, 0, 300000, 5000]);
    assert.deepStrictEqual([j.device.unlimited, j.device.maxChars, j.device.today.generations, j.device.month.chars, j.device.total.generations], [true, 10000, 0, 0, 0]);
    assert.deepStrictEqual([j.enhance.limit, j.enhance.used, j.enhance.remaining, j.enhance.secondsThisMonth], [30, 0, 30, 0]);
    const f = await (await get("/api/usage", free)).json();
    assert.deepStrictEqual([f.cloud.tier, f.cloud.perDay, f.device.unlimited, f.device.maxChars, f.enhance.limit], ["free", 0, false, 5000, 5]);
  });
  await test("an on-device generation is recorded as a count — and only once, however many times it is reported", async () => {
    const a = await post("/api/usage/device", paid, { id: "gen-0001-abcd", chars: 1200, seconds: 80 });
    assert.deepStrictEqual(await a.json(), { ok: true, counted: true });
    assert.strictEqual((await (await post("/api/usage/device", paid, { id: "gen-0001-abcd", chars: 1200, seconds: 80 })).json()).counted, false, "the same id again changes nothing");
    await post("/api/usage/device", paid, { id: "gen-0002-abcd", chars: 300, seconds: 20 });
    const j = await (await get("/api/usage", paid)).json();
    assert.deepStrictEqual([j.device.today.generations, j.device.today.chars, j.device.today.seconds], [2, 1500, 100]);
    assert.deepStrictEqual([j.device.month.generations, j.device.total.chars], [2, 1500]);
  });
  await test("a plan can make on-device generations of up to 10,000 characters", async () => {
    const r = await post("/api/usage/device", paid, { id: "gen-big-10000", chars: 10000, seconds: 600 });
    assert.deepStrictEqual(await r.json(), { ok: true, counted: true });
    await db.run("DELETE FROM tts_usage WHERE id = 'gen-big-10000'");
  });
  await test("nonsense reports are refused", async () => {
    for (const body of [{ id: "x", chars: 10 }, { id: "good-id-123", chars: 0 }, { id: "good-id-123", chars: 10100 }, { id: "good-id-123", chars: 10, seconds: -5 }, { id: "bad id!", chars: 10 }, { chars: 10 }]) {
      assert.strictEqual((await post("/api/usage/device", paid, body)).status, 400, JSON.stringify(body));
    }
    assert.strictEqual((await (await get("/api/usage", paid)).json()).device.total.generations, 2);
  });
  await test("without access to the engine (no plan, no free voice started) nothing is recorded", async () => {
    const r = await post("/api/usage/device", free, { id: "free-gen-0001", chars: 100, seconds: 5 });
    assert.strictEqual(r.status, 403);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM tts_usage WHERE user_id = ?", [await idOf("u-free@example.com")])).n, 0);
  });
  await test("yesterday counts for the month and all time, but not for today", async () => {
    const id = await idOf("u-paid@example.com");
    const todayStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    await db.run("INSERT INTO tts_usage (id, user_id, created_at, chars, seconds) VALUES ('old-gen-0001', ?, ?, 4000, 250)", [id, todayStart - 1000]);
    const j = await (await get("/api/usage", paid)).json();
    assert.strictEqual(j.device.today.generations, 2, "not today");
    assert.strictEqual(j.device.total.generations, 3, "but always in the all-time total");
    assert.strictEqual(j.device.total.chars, 5500);
  });
  await test("Voice Enhancer usage: runs and minutes this month", async () => {
    const id = await idOf("u-paid@example.com");
    await db.run("INSERT INTO enhance_usage (id, user_id, created_at, seconds) VALUES ('e1', ?, ?, 600), ('e2', ?, ?, 300)", [id, Date.now(), id, Date.now()]);
    const j = (await (await get("/api/usage", paid)).json()).enhance;
    assert.deepStrictEqual([j.used, j.remaining, j.secondsThisMonth, j.maxSeconds], [2, 28, 900, 1800]);
  });
  await test("a sanity limit stops one account from flooding the records", async () => {
    const who = await signIn("u-flood@example.com"); await paidUntil("u-flood@example.com"); const id = await idOf("u-flood@example.com");
    const rows = Array.from({ length: 400 }, (_, i) => `('flood-${String(i).padStart(4, "0")}', '${id}', ${Date.now()}, 10, 1)`).join(",");
    await db.run(`INSERT INTO tts_usage (id, user_id, created_at, chars, seconds) VALUES ${rows}`);
    assert.strictEqual((await (await post("/api/usage/device", who, { id: "flood-extra-1", chars: 10, seconds: 1 })).json()).counted, false);
  });
  await test("what is stored is only a count: no text, no audio, no voice", async () => {
    const cols = (await db.all("PRAGMA table_info(tts_usage)")).map((c) => c.name).sort();
    assert.deepStrictEqual(cols, ["chars", "created_at", "id", "seconds", "user_id"]);
  });
  await test("deleting the account removes its usage records", async () => {
    const who = await signIn("u-gone@example.com"); await paidUntil("u-gone@example.com"); const id = await idOf("u-gone@example.com");
    await post("/api/usage/device", who, { id: "gone-gen-0001", chars: 50, seconds: 3 });
    assert.strictEqual((await post("/api/account/delete", who, { confirm: "DELETE" })).status, 200);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM tts_usage WHERE user_id = ?", [id])).n, 0);
  });
  console.log(`\n${passed} passed${passed === n ? "" : `, ${n - passed} FAILED`}\n`);
  server.close(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error("CRASH", e); process.exit(1); });
