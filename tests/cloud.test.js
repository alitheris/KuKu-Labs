// tests/cloud.test.js — Cloud voices, against a FAKE OpenRouter (no network, no real key).
const os = require("os");
const path = require("path");
const assert = require("assert");

const PORT = 4314;
const KEY = ["sk", "or", "v1", "FAKE-test-key-must-never-leak-0123456789"].join("-"); // made up; written in pieces so Netlify's secret scan doesn't take it for a real key
const REAL_VOICE = "b347db033a6549378b48d00acb0d06cd";
Object.assign(process.env, {
  PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-cloud-${Date.now()}.db`),
  GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", ADMIN_EMAILS: "owner@example.com", CONTACT_EMAIL: "hello@kukulabs.test",
  OPENROUTER_API_KEY: KEY, CLOUD_LAUNCHED: "on",
});

// ---- the fake provider: records every request, answers as told
const upstream = { calls: [], mode: "ok", delayUntilAbort: false };
const wav = (() => { const b = Buffer.alloc(44 + 4000); b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(4000, 40); return b; })();
const realFetch = global.fetch; let profile = null;
global.fetch = async (url, o = {}) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }));
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile));
  if (u.startsWith("https://openrouter.ai/api/v1/audio/speech")) {
    upstream.calls.push({ url: u, headers: o.headers, body: JSON.parse(o.body) });
    if (upstream.delayUntilAbort) await new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    const m = upstream.mode;
    if (m === "ok") return new Response(wav, { status: 200, headers: { "content-type": "audio/mpeg" } });
    if (m === "empty") return new Response(Buffer.alloc(0), { status: 200 });
    const status = { 401: 401, 402: 402, 404: 404, 400: 400, 429: 429, 500: 500 }[m];
    return new Response(JSON.stringify({ error: { code: status, message: `provider says ${status} (key ${KEY} should never be echoed to users)` } }), { status, headers: m === "429" ? { "retry-after": "7" } : {} });
  }
  return realFetch(url, o);
};
const errors = []; const origErr = console.error; console.error = (...a) => { errors.push(a.join(" ")); };

const app = require("../server/app"); const db = require("../server/db");
const B = `http://localhost:${PORT}`;
let n = 0, passed = 0;

async function signIn(email, name = "Tester") {
  profile = { sub: "g-" + email, email, name, email_verified: true };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual" });
  const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc } });
  return cb.headers.getSetCookie().find((c) => c.startsWith("kuku_session=")).split(";")[0];
}
const post = (p, cookie, body) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", cookie, origin: B }, body: JSON.stringify(body) });
const get = (p, cookie) => fetch(B + p, { headers: { cookie } });
const makePaid = (email, days = 20) => db.run("UPDATE users SET plan_expires_at = ? WHERE email = ?", [Date.now() + days * 864e5, email]);
const idOf = async (email) => (await db.get("SELECT id FROM users WHERE email = ?", [email])).id;
const wavDataUri = (bytes) => { const b = Buffer.alloc(bytes); wav.copy(b, 0, 0, 44); return "data:audio/wav;base64," + b.toString("base64"); };
const resetPaid = () => db.run("DELETE FROM cloud_jobs WHERE user_id = (SELECT id FROM users WHERE email = 'paid@example.com')");
async function test(name, fn) { try { await resetPaid(); await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.message}`); } n++; }
const reset = () => { upstream.calls.length = 0; upstream.mode = "ok"; upstream.delayUntilAbort = false; errors.length = 0; };

(async () => {
  const server = app.listen(PORT);
  await db.ensureSchema();
  console.log("\nCloud voices tests\n");
  const paid = await signIn("paid@example.com"); await makePaid("paid@example.com");
  const free = await signIn("free@example.com");
  const owner = await signIn("owner@example.com"); await makePaid("owner@example.com");

  await test("everything needs a signed-in person", async () => {
    for (const [m, p] of [["GET", "/api/cloud"], ["POST", "/api/cloud/start"], ["POST", "/api/cloud/speech"], ["POST", "/api/cloud/finish"]]) {
      const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json", origin: B }, body: m === "POST" ? "{}" : undefined });
      assert.strictEqual(r.status, 401, p);
    }
  });
  await test("status shows the allowance and voices, and never the key, the model or the real voice ids", async () => {
    const raw = await (await get("/api/cloud", paid)).text(), j = JSON.parse(raw).cloud;
    assert.deepStrictEqual([j.tier, j.perDay, j.remainingToday, j.maxChars, j.monthCharLimit, j.monthCharsLeft, j.configured, j.voices.length], ["paid", 2, 2, 5000, 300000, 300000, true, 1]);
    assert.ok(!raw.includes(KEY) && !raw.includes("sk-or") && !raw.includes("fish-audio") && !raw.includes(REAL_VOICE), "nothing secret in the status"); assert.strictEqual(j.comingSoon, false);
    assert.strictEqual(j.voices[0].id, "v0");
    const f = JSON.parse(await (await get("/api/cloud", free)).text()).cloud;
    assert.deepStrictEqual([f.tier, f.perDay, f.remainingToday, f.monthCharLimit], ["free", 0, 0, 0]);
  });
  await test("the free plan has no cloud generations (and nothing is counted)", async () => {
    const r = await post("/api/cloud/start", free, { chars: 100 }); const j = await r.json();
    assert.strictEqual(r.status, 403); assert.strictEqual(j.code, "plan_required");
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM cloud_jobs WHERE user_id = ?", [await idOf("free@example.com")])).n, 0);
  });
  await test("until Cloud is launched it is \"coming very soon\": everything is visible, nothing works, and nothing is counted", async () => {
    process.env.CLOUD_LAUNCHED = "off";
    const st = JSON.parse(await (await get("/api/cloud", paid)).text()).cloud;
    assert.deepStrictEqual([st.comingSoon, st.voices.length, st.cloning, st.perDay], [true, 1, true, 2], "the options are still there to look at");
    const r = await post("/api/cloud/start", paid, { chars: 100 }), j = await r.json();
    assert.strictEqual(r.status, 503); assert.strictEqual(j.code, "coming_soon"); assert.ok(/coming very soon/i.test(j.error) && /On device/.test(j.error));
    const s2 = await post("/api/cloud/speech", paid, { jobId: "x", text: "hello" }); assert.strictEqual(s2.status, 503); assert.strictEqual((await s2.json()).code, "coming_soon");
    assert.strictEqual((await post("/api/cloud/start", free, { chars: 100 })).status, 503, "the same for everyone");
    assert.strictEqual(upstream.calls.length, 0, "nothing was ever sent to the provider");
    assert.strictEqual(JSON.parse(await (await get("/api/cloud", paid)).text()).cloud.usedToday, 0);
    process.env.CLOUD_LAUNCHED = "on";
    assert.strictEqual(JSON.parse(await (await get("/api/cloud", paid)).text()).cloud.comingSoon, false, "switching it on launches it");
  });
  await test("with no API key set, Cloud says it isn't available (and On device is unaffected)", async () => {
    const k = process.env.OPENROUTER_API_KEY; process.env.OPENROUTER_API_KEY = "";
    const r = await post("/api/cloud/start", paid, { chars: 100 }); assert.strictEqual(r.status, 503); assert.strictEqual((await r.json()).code, "unavailable");
    assert.strictEqual(JSON.parse(await (await get("/api/cloud", paid)).text()).cloud.configured, false);
    process.env.OPENROUTER_API_KEY = k;
  });
  await test("start checks the text length, the voice, and claims one generation", async () => {
    assert.strictEqual((await post("/api/cloud/start", paid, { chars: 0 })).status, 400);
    const big = await post("/api/cloud/start", paid, { chars: 5001 }); assert.strictEqual(big.status, 403); assert.strictEqual((await big.json()).code, "too_long");
    assert.strictEqual((await post("/api/cloud/start", paid, { chars: 100, voice: "v9" })).status, 400);
    const r = await post("/api/cloud/start", paid, { chars: 2500, voice: "v0" }), j = await r.json();
    assert.strictEqual(r.status, 200); assert.ok(j.jobId); assert.strictEqual(j.pieces, 3); assert.strictEqual(j.cloud.used, 1);
    await post("/api/cloud/finish", paid, { jobId: j.jobId, outcome: "cancelled" });
  });
  await test("one piece: the provider gets exactly the right request, the key stays on the server", async () => {
    reset();
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 50, voice: "v0", style: "Warm and friendly" })).json();
    const r = await post("/api/cloud/speech", paid, { jobId, index: 0, text: "Hello there, this is a test of the cloud voice." });
    assert.strictEqual(r.status, 200); assert.ok(/audio\//.test(r.headers.get("content-type")));
    assert.ok(Buffer.from(await r.arrayBuffer()).length > 1000);
    const c = upstream.calls[0];
    assert.strictEqual(c.url, "https://openrouter.ai/api/v1/audio/speech");
    assert.strictEqual(c.headers.Authorization, `Bearer ${KEY}`);
    assert.deepStrictEqual([c.body.model, c.body.input, c.body.voice, c.body.response_format, c.body.instructions, c.body.session_id], ["fish-audio/s2.1-pro-free", "Hello there, this is a test of the cloud voice.", REAL_VOICE, "mp3", "Warm and friendly", jobId]);
    assert.ok(/^u_[0-9a-f]{20}$/.test(c.body.user) && !JSON.stringify(c.body).includes("paid@example.com"), "the provider only sees an anonymous id");
    assert.ok(![...r.headers.entries()].some(([k, v]) => v.includes(KEY) || k.toLowerCase() === "authorization"), "no key in any response header");
    assert.ok(!c.body.input_references, "no cloning data for a normal voice");
    await post("/api/cloud/finish", paid, { jobId, outcome: "done" });
  });
  await test("a generation can only speak the text it declared; other people's and closed generations are refused", async () => {
    reset();
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 20 })).json();
    assert.strictEqual((await post("/api/cloud/speech", paid, { jobId, text: "x".repeat(60) })).status, 403);
    assert.strictEqual((await post("/api/cloud/speech", free, { jobId, text: "hello" })).status, 404, "someone else's job");
    assert.strictEqual((await post("/api/cloud/speech", paid, { jobId: "nope", text: "hello" })).status, 404);
    assert.strictEqual(upstream.calls.length, 0, "refused requests never reach the provider");
    await post("/api/cloud/finish", paid, { jobId, outcome: "cancelled" });
    assert.strictEqual((await post("/api/cloud/speech", paid, { jobId, text: "hello" })).status, 409, "a finished job is closed");
  });
  await test("2 generations a day — 40 at the same instant: exactly 2 get through", async () => {
    const who = await signIn("race@example.com"); await makePaid("race@example.com");
    const rs = await Promise.all(Array.from({ length: 40 }, () => post("/api/cloud/start", who, { chars: 10 })));
    const codes = rs.map((r) => r.status);
    assert.strictEqual(codes.filter((c) => c === 200).length, 2, codes.join());
    assert.strictEqual(codes.filter((c) => c === 429).length, 38);
    const last = await post("/api/cloud/start", who, { chars: 10 }), j = await last.json();
    assert.strictEqual(last.status, 429); assert.strictEqual(j.code, "quota_day"); assert.ok(/come back tomorrow/i.test(j.error) && /On device is unlimited/.test(j.error));
    assert.deepStrictEqual([j.cloud.usedToday, j.cloud.remainingToday], [2, 0]);
  });
  await test("a failed or cancelled generation gives the allowance back; a finished one keeps it", async () => {
    const who = await signIn("refund@example.com"); await makePaid("refund@example.com");
    const used = async () => JSON.parse(await (await get("/api/cloud", who)).text()).cloud.used;
    const a = await (await post("/api/cloud/start", who, { chars: 10 })).json(); assert.strictEqual(await used(), 1);
    await post("/api/cloud/finish", who, { jobId: a.jobId, outcome: "failed" }); assert.strictEqual(await used(), 0, "failed → given back");
    const b = await (await post("/api/cloud/start", who, { chars: 10 })).json();
    await post("/api/cloud/speech", who, { jobId: b.jobId, text: "ok text" }); await post("/api/cloud/finish", who, { jobId: b.jobId, outcome: "done" });
    assert.strictEqual(await used(), 1, "finished → kept");
    const c = await (await post("/api/cloud/start", who, { chars: 10 })).json();
    await post("/api/cloud/finish", who, { jobId: c.jobId, outcome: "done" }); // claims done but nothing was made
    assert.strictEqual(await used(), 1, "'done' with no audio produced is given back");
  });
  await test("provider problems become friendly messages — never the provider's words, never the key — and the piece is given back", async () => {
    for (const [mode, status, code] of [[401, 503, "unavailable"], [402, 503, "unavailable"], [429, 429, "busy"], [500, 502, "upstream"], [400, 400, "rejected"], [404, 503, "unavailable"]]) {
      reset(); upstream.mode = String(mode);
      const { jobId } = await (await post("/api/cloud/start", paid, { chars: 30 })).json();
      const r = await post("/api/cloud/speech", paid, { jobId, text: "hello world" }), t = await r.text(), j = JSON.parse(t);
      assert.strictEqual(r.status, status, `mode ${mode}`); assert.strictEqual(j.code, code, `mode ${mode}`);
      assert.ok(!t.includes(KEY) && !/provider says/.test(t), "no provider text reaches the person");
      assert.ok(!errors.join("\n").includes(KEY), "the key is not in the server logs either");
      if (mode === 429) assert.strictEqual(r.headers.get("retry-after"), "7");
      assert.strictEqual((await db.get("SELECT chars_used FROM cloud_jobs WHERE id = ?", [jobId])).chars_used, 0, "characters handed back so a retry works");
      await post("/api/cloud/finish", paid, { jobId, outcome: "failed" });
    }
    reset(); upstream.mode = "empty";
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 30 })).json();
    assert.strictEqual((await post("/api/cloud/speech", paid, { jobId, text: "hello world" })).status, 502, "an empty answer is a failure");
    await post("/api/cloud/finish", paid, { jobId, outcome: "failed" });
  });
  await test("a piece that takes too long is stopped and reported as a timeout", async () => {
    reset(); upstream.delayUntilAbort = true; process.env.CLOUD_TIMEOUT_MS = "3000";
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 30 })).json();
    const t0 = Date.now(); const r = await post("/api/cloud/speech", paid, { jobId, text: "hello world" });
    assert.strictEqual(r.status, 504); assert.strictEqual((await r.json()).code, "timeout"); assert.ok(Date.now() - t0 < 6000);
    delete process.env.CLOUD_TIMEOUT_MS; reset(); await post("/api/cloud/finish", paid, { jobId, outcome: "failed" });
  });
  await test("the whole site is kept under the provider's per-minute limit", async () => {
    reset(); process.env.CLOUD_REQUESTS_PER_MINUTE = "2";
    await db.run("DELETE FROM cloud_budget WHERE bucket LIKE 'm:%'");
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 100 })).json();
    const codes = []; for (let i = 0; i < 3; i++) codes.push((await post("/api/cloud/speech", paid, { jobId, text: "piece number " + i })).status);
    assert.deepStrictEqual(codes, [200, 200, 429]);
    assert.strictEqual(upstream.calls.length, 2, "the third never reached the provider");
    delete process.env.CLOUD_REQUESTS_PER_MINUTE; await post("/api/cloud/finish", paid, { jobId, outcome: "done" });
  });
  await test("the whole site is kept under the provider's daily limit: a job that wouldn't fit is refused and not counted", async () => {
    const who = await signIn("cap@example.com"); await makePaid("cap@example.com");
    process.env.CLOUD_DAILY_REQUESTS = "3"; await db.run("DELETE FROM cloud_budget WHERE bucket LIKE 'd:%'");
    const r = await post("/api/cloud/start", who, { chars: 5000 }), j = await r.json();
    assert.strictEqual(r.status, 503); assert.strictEqual(j.code, "capacity"); assert.ok(/On device/.test(j.error)); assert.strictEqual(j.cloud.usedToday, 0);
    const small = await post("/api/cloud/start", who, { chars: 500 }); assert.strictEqual(small.status, 200, "a small job still fits");
    delete process.env.CLOUD_DAILY_REQUESTS; await db.run("DELETE FROM cloud_budget WHERE bucket LIKE 'd:%'");
  });
  await test("finishing hands unused request budget back", async () => {
    await db.run("DELETE FROM cloud_budget WHERE bucket LIKE 'd:%'");
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 3000 })).json();
    const today = "d:" + new Date().toISOString().slice(0, 10);
    const before = (await db.get("SELECT n FROM cloud_budget WHERE bucket = ?", [today])).n; assert.ok(before >= 4);
    await post("/api/cloud/finish", paid, { jobId, outcome: "failed" });
    assert.strictEqual((await db.get("SELECT n FROM cloud_budget WHERE bucket = ?", [today])).n, 0);
  });
  await test("each generation can be up to 5,000 characters, and no more", async () => {
    assert.strictEqual((await post("/api/cloud/start", paid, { chars: 5000 })).status, 200);
    await resetPaid();
    const r = await post("/api/cloud/start", paid, { chars: 5001 }); assert.strictEqual(r.status, 403); assert.strictEqual((await r.json()).code, "too_long");
  });
  await test("300,000 characters a month in total: the cap is enforced (and says how many are left)", async () => {
    const who = await signIn("monthcap@example.com"); await makePaid("monthcap@example.com"); const id = await idOf("monthcap@example.com");
    const monthStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
    await db.run("INSERT INTO cloud_jobs (id, user_id, created_at, chars, status) VALUES ('mc1', ?, ?, 298000, 'done')", [id, monthStart]);
    const j = JSON.parse(await (await get("/api/cloud", who)).text()).cloud;
    assert.deepStrictEqual([j.monthCharsUsed, j.monthCharsLeft], [298000, 2000]);
    const r = await post("/api/cloud/start", who, { chars: 5000 }), b = await r.json();
    assert.strictEqual(r.status, 429); assert.strictEqual(b.code, "quota_month"); assert.ok(/2,000 left/.test(b.error) && /On device is unlimited/.test(b.error), b.error);
    assert.strictEqual((await post("/api/cloud/start", who, { chars: 2000 })).status, 200, "what is left can still be used");
  });
  await test("the daily count restarts each day, while characters keep counting for the month", async () => {
    const who = await signIn("daily@example.com"); await makePaid("daily@example.com"); const id = await idOf("daily@example.com");
    const day = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    const yesterday = day - 3600 * 1000; // an hour before today began
    await db.run("INSERT INTO cloud_jobs (id, user_id, created_at, chars, status) VALUES ('d1', ?, ?, 4000, 'done'), ('d2', ?, ?, 4000, 'done')", [id, yesterday, id, yesterday - 1000]);
    const j = JSON.parse(await (await get("/api/cloud", who)).text()).cloud;
    assert.deepStrictEqual([j.usedToday, j.remainingToday], [0, 2], "yesterday's generations don't count today");
    assert.strictEqual(j.resetsAt, day + 86400000, "today's count restarts at midnight UTC");
    const inMonth = yesterday >= Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
    assert.strictEqual(j.monthCharsUsed, inMonth ? 8000 : 0);
  });
  await test("voice cloning: consent and a real WAV sample are required, and the sample is erased when the job ends", async () => {
    reset();
    assert.strictEqual((await (await post("/api/cloud/start", paid, { chars: 50, reference: wavDataUri(30000) })).json()).code, "consent");
    assert.strictEqual((await (await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: "data:audio/wav;base64," + Buffer.alloc(30000, 1).toString("base64") })).json()).code, "bad_sample", "not a WAV");
    assert.strictEqual((await (await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: wavDataUri(1000) })).json()).code, "bad_sample", "too short");
    assert.strictEqual((await (await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: wavDataUri(1.6 * 1024 * 1024) })).json()).code, "bad_sample", "too big");
    const r = await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: wavDataUri(40000), referenceText: "  The words said in the sample.  ", style: "Calm" }), j = await r.json();
    assert.strictEqual(r.status, 200);
    const s = await post("/api/cloud/speech", paid, { jobId: j.jobId, text: "Speak with the cloned voice." });
    assert.strictEqual(s.status, 200);
    const c = upstream.calls[0].body;
    assert.ok(!c.voice, "no preset voice when cloning");
    assert.strictEqual(c.input_references[0].type, "input_audio"); assert.ok(c.input_references[0].input_audio.data.startsWith("data:audio/wav;base64,")); assert.strictEqual(c.input_references[0].input_audio.format, "wav");
    assert.deepStrictEqual(c.input_references[1], { type: "text", text: "The words said in the sample." }); assert.strictEqual(c.instructions, "Calm");
    assert.ok((await db.get("SELECT reference FROM cloud_jobs WHERE id = ?", [j.jobId])).reference, "kept while the job runs");
    const fin = await post("/api/cloud/finish", paid, { jobId: j.jobId, outcome: "done" }), ft = await fin.text();
    const row = await db.get("SELECT reference, reference_text FROM cloud_jobs WHERE id = ?", [j.jobId]);
    assert.ok(row.reference === null && row.reference_text === null, "the voice sample is gone");
    assert.ok(!ft.includes("base64") && !ft.includes("reference"), "never sent back to anyone");
  });
  await test("voice cloning can be switched off", async () => {
    process.env.CLOUD_CLONING = "off";
    const r = await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: wavDataUri(40000) }); assert.strictEqual((await r.json()).code, "cloning_off");
    assert.strictEqual(JSON.parse(await (await get("/api/cloud", paid)).text()).cloud.cloning, false);
    process.env.CLOUD_CLONING = "on";
  });
  await test("cloning unsupported by the provider gives a clear message", async () => {
    reset(); upstream.mode = "404";
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: wavDataUri(40000) })).json();
    const r = await post("/api/cloud/speech", paid, { jobId, text: "hello world" }), j = await r.json();
    assert.strictEqual(r.status, 422); assert.strictEqual(j.code, "cloning_unavailable"); assert.ok(/built-in voice|on device/i.test(j.error));
    await post("/api/cloud/finish", paid, { jobId, outcome: "failed" });
  });
  await test("body limits: only the sample upload may be large", async () => {
    const huge = await post("/api/cloud/start", paid, { chars: 50, consent: true, reference: "data:audio/wav;base64," + "A".repeat(3 * 1024 * 1024) });
    assert.strictEqual(huge.status, 413);
    const other = await fetch(B + "/api/cloud/speech", { method: "POST", headers: { "content-type": "application/json", cookie: paid, origin: B }, body: JSON.stringify({ text: "x".repeat(200 * 1024) }) });
    assert.strictEqual(other.status, 413, "every other request still has the small limit");
  });
  await test("your own voice list (CLOUD_VOICES) is what people can choose; they only ever see short names and codes", async () => {
    reset(); process.env.CLOUD_VOICES = "Aria=aaaa1111bbbb; Noah=cccc2222dddd";
    const j = JSON.parse(await (await get("/api/cloud", paid)).text()).cloud;
    assert.deepStrictEqual(j.voices, [{ id: "v0", name: "Aria" }, { id: "v1", name: "Noah" }]);
    const { jobId } = await (await post("/api/cloud/start", paid, { chars: 50, voice: "v1" })).json();
    await post("/api/cloud/speech", paid, { jobId, text: "hello world" });
    assert.strictEqual(upstream.calls[0].body.voice, "cccc2222dddd");
    await post("/api/cloud/finish", paid, { jobId, outcome: "done" }); delete process.env.CLOUD_VOICES;
  });
  await test("last month's generations don't count; abandoned ones expire and their sample is erased", async () => {
    const who = await signIn("old@example.com"); await makePaid("old@example.com"); const id = await idOf("old@example.com");
    const lastMonth = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) - 5 * 864e5;
    await db.run("INSERT INTO cloud_jobs (id, user_id, created_at, chars, status) VALUES (?, ?, ?, 10, 'done')", ["old1", id, lastMonth]);
    await db.run("INSERT INTO cloud_jobs (id, user_id, created_at, chars, status, reference) VALUES (?, ?, ?, 10, 'open', 'data:audio/wav;base64,AAAA')", ["stale1", id, Date.now() - 3 * 3600 * 1000]);
    const j = JSON.parse(await (await get("/api/cloud", who)).text()).cloud;
    assert.strictEqual(j.used, 0, "an old month and an expired job use nothing");
    const row = await db.get("SELECT status, reference FROM cloud_jobs WHERE id = 'stale1'"); assert.deepStrictEqual([row.status, row.reference], ["expired", null]);
  });
  await test("only the owner sees how much of the shared request budget is used", async () => {
    const o = await (await get("/api/cloud", owner)).json(), p = await (await get("/api/cloud", paid)).json();
    assert.ok(o.capacity && o.capacity.limitToday === 900 && o.capacity.perMinute === 18); assert.strictEqual(p.capacity, undefined);
  });
  await test("deleting an account erases its cloud records, including any voice sample", async () => {
    const who = await signIn("gone@example.com"); await makePaid("gone@example.com");
    const { jobId } = await (await post("/api/cloud/start", who, { chars: 50, consent: true, reference: wavDataUri(40000) })).json();
    const id = await idOf("gone@example.com");
    assert.strictEqual((await post("/api/account/delete", who, { confirm: "DELETE" })).status, 200);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM cloud_jobs WHERE user_id = ?", [id])).n, 0);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM cloud_jobs WHERE id = ?", [jobId])).n, 0);
  });

  console.error = origErr;
  console.log(`\n${passed} passed${passed === n ? "" : `, ${n - passed} FAILED`}\n`);
  server.close(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error = origErr; console.error("CRASH", e); process.exit(1); });
