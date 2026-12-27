// tests/guest.test.js — Text to Speech without an account: the allowance, and the ways someone might try to reset it.
const os = require("os");
const path = require("path");
const assert = require("assert");
const PORT = 4331;
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-guest-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", SESSION_SECRET: "test-secret-for-guest-cookies" });
const realFetch = global.fetch; let profile = null;
global.fetch = async (url, o) => { const u = String(url); if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" })); if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile)); return realFetch(url, o); };
const app = require("../server/app"), db = require("../server/db"), G = require("../server/utils/guest"), { GUEST } = require("../server/utils/config"), B = `http://localhost:${PORT}`;
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.stack || e.message}`); } }
async function signIn(email) {
  profile = { sub: "g-" + email, email, name: "T", email_verified: true };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual" }); const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc } });
  return cb.headers.getSetCookie().find((c) => c.startsWith("kuku_session=")).split(";")[0];
}
/** A visitor: an address (as Netlify supplies it) and a cookie jar. */
function visitor(ip) {
  const v = { ip, cookie: "" };
  v.call = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, "x-nf-client-connection-ip": v.ip, ...(v.cookie ? { cookie: v.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.getSetCookie().find((c) => c.startsWith("kuku_g="));
    if (set) { v.cookie = set.split(";")[0]; v.setCookie = set; }
    return { status: r.status, json: await r.json() };
  };
  v.reserve = (chars) => v.call("POST", "/api/guest/reserve", { chars });
  v.info = async () => (await v.call("GET", "/api/guest")).json.guest;
  return v;
}

(async () => {
  const server = app.listen(PORT); await db.ensureSchema();
  console.log("\nGuest (no account) tests\n");

  await test("the allowance: 500 characters a voiceover, 3 voiceovers or 1,500 characters a day", async () => {
    assert.deepStrictEqual([GUEST.maxChars, GUEST.dailyGenerations, GUEST.dailyChars], [500, 3, 1500]);
    const j = await (await fetch(B + "/api/me")).json();
    assert.deepStrictEqual(j.config.guest, { maxChars: 500, dailyGenerations: 3, dailyChars: 1500, enhanceMaxSeconds: 300 });
  });

  await test("a new visitor has the whole allowance, and just looking sets no cookie", async () => {
    const v = visitor("198.51.100.1");
    const g = await v.info();
    assert.deepStrictEqual([g.maxChars, g.generationsLeft, g.charsLeft, g.resetsAt], [500, 3, 1500, null]);
    assert.strictEqual(v.cookie, "");
  });

  await test("three voiceovers work with no account; the device cookie is signed and can't be read by scripts", async () => {
    const v = visitor("198.51.100.2");
    const a = await v.reserve(120);
    assert.strictEqual(a.status, 200); assert.ok(/^g[a-f0-9]{24}$/.test(a.json.id));
    assert.ok(/^kuku_g=[a-f0-9]{32}\.[a-f0-9]{32}$/.test(v.cookie));
    assert.ok(/HttpOnly/i.test(v.setCookie) && /SameSite=Lax/i.test(v.setCookie) && /Path=\//.test(v.setCookie));
    assert.deepStrictEqual([a.json.guest.generationsLeft, a.json.guest.charsLeft], [2, 1380]);
    assert.strictEqual((await v.reserve(500)).status, 200);
    const c = await v.reserve(300);
    assert.strictEqual(c.status, 200); assert.deepStrictEqual([c.json.guest.generationsLeft, c.json.guest.charsLeft], [0, 0]);
    assert.ok(c.json.guest.resetsAt > Date.now() + 23 * 3600000, "it says when the tries come back");
  });

  await test("the fourth is refused with the reason and the next step: never a silent failure", async () => {
    const v = visitor("198.51.100.3");
    for (let i = 0; i < 3; i++) assert.strictEqual((await v.reserve(50)).status, 200);
    const r = await v.reserve(50);
    assert.strictEqual(r.status, 429); assert.strictEqual(r.json.code, "guest_limit");
    assert.ok(/3 tries without an account/.test(r.json.error) && /come back/.test(r.json.error) && /free account gives you 5,000 characters a week/.test(r.json.error), r.json.error);
    assert.strictEqual(r.json.guest.generationsLeft, 0);
  });

  await test("1,500 characters a day is a limit too, even with tries left", async () => {
    const v = visitor("198.51.100.4");
    await v.reserve(500); await v.reserve(500);
    const g = await v.info();
    assert.deepStrictEqual([g.generationsLeft, g.charsLeft], [1, 500]);
    assert.strictEqual((await v.reserve(500)).status, 200);
    assert.strictEqual((await v.reserve(1)).status, 429);
  });

  await test("one voiceover can't be longer than 500 characters: the answer says what an account gives", async () => {
    const v = visitor("198.51.100.5");
    const r = await v.reserve(501);
    assert.strictEqual(r.status, 400); assert.strictEqual(r.json.code, "too_long");
    assert.ok(/up to 500 characters/.test(r.json.error) && /5,000 characters a week/.test(r.json.error));
    for (const bad of [0, -5, "abc", null, 1e9]) assert.strictEqual((await v.reserve(bad)).status, 400, String(bad));
    assert.strictEqual((await v.info()).generationsLeft, 3, "nothing was taken");
  });

  await test("clearing cookies doesn't reset the count: the address is counted too", async () => {
    const ip = "198.51.100.6";
    let made = 0;
    for (let d = 0; d < 6; d++) { // six "new devices" (cookies cleared each time) from one address
      const v = visitor(ip);
      for (let i = 0; i < 3; i++) { const r = await v.reserve(100); if (r.status === 200) made++; else { assert.strictEqual(r.status, 429); assert.strictEqual(r.json.code, d < 4 ? "guest_limit" : "address_limit"); } }
    }
    assert.strictEqual(made, GUEST.ipDailyGenerations, "the address's cap holds, whatever the cookies say");
    const fresh = visitor(ip);
    assert.strictEqual((await fresh.info()).generationsLeft, 0, "a fresh browser on that address sees nothing left");
    const r = await fresh.reserve(10);
    assert.ok(/from your network/.test(r.json.error), r.json.error);
    assert.strictEqual((await visitor("198.51.100.7").info()).generationsLeft, 3, "another address is not affected");
  });

  await test("a made-up or edited cookie is not believed", async () => {
    const victim = visitor("198.51.100.8");
    await victim.reserve(100);
    const id = victim.cookie.slice("kuku_g=".length).split(".")[0];
    // someone who used up their tries edits the cookie: another device's id with their own signature, a random signature, no signature, junk
    const used = visitor("198.51.100.9");
    for (let i = 0; i < 3; i++) await used.reserve(10);
    const mySig = used.cookie.split(".")[1];
    for (const forged of [`kuku_g=${id}.${mySig}`, `kuku_g=${id}.${"0".repeat(32)}`, `kuku_g=${id}`, "kuku_g=aaaa.bbbb", `kuku_g=${"f".repeat(32)}.${G.sign("e".repeat(32))}`]) {
      assert.strictEqual(G.deviceFromCookie({ cookies: { kuku_g: forged.slice(7) } }), null, forged);
    }
    // sending a forged cookie simply makes a NEW device (which the address cap still counts): it never borrows the victim's
    const forger = visitor("198.51.100.9"); forger.cookie = `kuku_g=${id}.${"0".repeat(32)}`;
    const r = await forger.reserve(10);
    assert.strictEqual(r.status, 200); assert.notStrictEqual(forger.cookie.slice(7).split(".")[0], id);
    assert.strictEqual((await victim.info()).generationsLeft, 2, "the victim's allowance is untouched");
    // and a correctly signed cookie IS believed
    assert.strictEqual(G.deviceFromCookie({ cookies: { kuku_g: `${"e".repeat(32)}.${G.sign("e".repeat(32))}` } }), "e".repeat(32));
  });

  await test("two tabs at once can't slip through together", async () => {
    const v = visitor("198.51.100.10");
    await v.reserve(10); // (gets the cookie)
    const rs = await Promise.all(Array.from({ length: 8 }, () => v.reserve(10)));
    assert.strictEqual(rs.filter((r) => r.status === 200).length, 2); assert.strictEqual(rs.filter((r) => r.status === 429).length, 6);
  });

  await test("a failed generation gives the try back: only your own, only a recent one", async () => {
    const v = visitor("198.51.100.11"), other = visitor("198.51.100.12");
    const a = await v.reserve(200);
    await other.reserve(10);
    await other.call("POST", "/api/guest/release", { id: a.json.id }); // someone else's id: ignored
    assert.strictEqual((await v.info()).generationsLeft, 2);
    const back = await v.call("POST", "/api/guest/release", { id: a.json.id });
    assert.deepStrictEqual([back.json.guest.generationsLeft, back.json.guest.charsLeft], [3, 1500]);
    const b = await v.reserve(200);
    await db.run("UPDATE guest_usage SET created_at = ? WHERE id = ?", [Date.now() - 20 * 60 * 1000, b.json.id]);
    await v.call("POST", "/api/guest/release", { id: b.json.id });
    assert.strictEqual((await v.info()).generationsLeft, 2, "an old one can't be given back");
    for (const junk of ["", "x", "g" + "z".repeat(24), null]) assert.strictEqual((await v.call("POST", "/api/guest/release", { id: junk })).status, 200);
  });

  await test("the tries come back 24 hours later", async () => {
    const v = visitor("198.51.100.13");
    for (let i = 0; i < 3; i++) await v.reserve(100);
    assert.strictEqual((await v.reserve(10)).status, 429);
    await db.run("UPDATE guest_usage SET created_at = created_at - ? WHERE ip = (SELECT ip FROM guest_usage WHERE device = ?)", [25 * 3600000, v.cookie.slice(7).split(".")[0]]);
    assert.strictEqual((await v.info()).generationsLeft, 3);
    assert.strictEqual((await v.reserve(10)).status, 200);
  });

  await test("what is kept: a count. Never the address, never text", async () => {
    const rows = await db.all("SELECT * FROM guest_usage");
    assert.ok(rows.length > 10);
    assert.deepStrictEqual(Object.keys(rows[0]).sort(), ["chars", "created_at", "device", "id", "ip"]);
    assert.ok(rows.every((r) => /^i[a-f0-9]{24}$/.test(r.ip)) && !/198\.51\.100/.test(JSON.stringify(rows)), "only a keyed hash of the address");
  });

  await test("a signed-in person uses their account's allowance, not the guest one", async () => {
    const cookie = await signIn("has-account@example.com");
    const r = await fetch(B + "/api/guest/reserve", { method: "POST", headers: { "content-type": "application/json", origin: B, cookie }, body: JSON.stringify({ chars: 10 }) });
    assert.strictEqual(r.status, 409); assert.strictEqual((await r.json()).code, "signed_in");
  });

  await test("a forged cross-site request is refused", async () => {
    const r = await fetch(B + "/api/guest/reserve", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ chars: 10 }) });
    assert.strictEqual(r.status, 403);
  });

  console.log(`\n${passed} passed\n`);
  server.close();
  process.exit(process.exitCode || 0);
})();
