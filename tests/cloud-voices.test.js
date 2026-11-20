// tests/cloud-voices.test.js — premium cloud voices: the library, speaking, the monthly allowance, cloud cloning.
//   The cloud speech provider is a small fake server here (no real key, no network, no cost). Every request it gets is recorded.
const os = require("os");
const path = require("path");
const http = require("http");
const assert = require("assert");
const PORT = 4341, FAKE = 4342;
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-cloud-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", SESSION_SECRET: "t", ADMIN_EMAILS: "owner@example.com", CLOUD_TTS_BASE_URL: `http://127.0.0.1:${FAKE}` });
process.env.SPEECHIFY_API_KEY = ""; // empty, not deleted: a local .env (with a real key) must never fill it in during the tests

// ---- the fake provider
const seen = []; let mode = "ok";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const voice = (id, name, locale, gender, extra = {}) => ({ id, display_name: name, gender, locale, type: "shared", tags: ["timbre:warm", "use-case:narration"], preview_audio: `http://127.0.0.1:${FAKE}/samples/${id}.mp3`, models: [{ name: "simba-3.5", languages: [{ locale }] }, ...(locale.startsWith("en") ? [{ name: "simba-3.2", languages: [{ locale }] }] : [])], ...extra });
const PAGE1 = [voice("harper_32", "Harper", "en-US", "female", { staff_pick_rank: 1 }), voice("hugh_32", "Hugh", "en-GB", "male"), voice("isabelle-agent", "Isabelle", "fr-FR", "female")];
const PAGE2 = [voice("ayesha", "Ayesha", "ur-PK", "female"), { ...voice("mine_x", "Someone's clone", "en-US", "male"), type: "personal" }];
const fake = http.createServer((req, res) => {
  let body = [];
  req.on("data", (c) => body.push(c)).on("end", () => {
    body = Buffer.concat(body);
    const rec = { method: req.method, url: req.url, auth: req.headers.authorization, version: req.headers["speechify-version"], type: req.headers["content-type"] || "", body: /json/.test(req.headers["content-type"] || "") ? JSON.parse(body.toString() || "{}") : body };
    seen.push(rec);
    const json = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (mode === "down") return json({ error: { code: "upstream_failure", message: "Speechify internal: secret detail" } }, 502);
    if (req.url.startsWith("/v1/voices?")) return new URL("http://x" + req.url).searchParams.get("cursor") ? json({ voices: PAGE2, has_more: false, next_cursor: null }) : json({ voices: PAGE1, has_more: true, next_cursor: "p2" });
    if (req.url.startsWith("/samples/")) { res.writeHead(200, { "content-type": "audio/mpeg" }); return res.end(MP3); }
    if (req.url === "/v1/audio/speech") {
      if (mode === "busy") { res.writeHead(429, { "content-type": "application/json", "retry-after": "7" }); return res.end(JSON.stringify({ error: { code: "rate_limited", message: "Speechify says slow down" } })); }
      if (rec.body.model === "simba-3.2" && rec.body.voice_id === "refuse32") return json({ error: { code: "validation_failed", message: "no" } }, 400);
      return json({ audio_data: MP3.toString("base64"), audio_format: "mp3", billable_characters_count: rec.body.input.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt);/g, "x").length, /* like the real one: markup is not billed */ speech_marks: { chunks: [] } });
    }
    if (req.url === "/v1/voices/consent-challenges" && mode === "noclone") return json({ error: { code: "voice_cloning_not_included", message: "Upgrade your Speechify plan" } }, 402);
    if (req.url === "/v1/voices/consent-challenges") return json({ id: "chal_" + seen.length, phrase: "I agree that my voice may be cloned today.", expires_at: new Date(Date.now() + 600000).toISOString() }, 201);
    if (req.url === "/v1/voices" && req.method === "POST") {
      if (mode === "mismatch") return json({ error: { code: "consent_phrase_mismatch", message: "x" } }, 422);
      return json({ id: "clone_" + seen.length, display_name: "x", locale: "en-US", gender: "female", type: "personal", models: [] }, 201);
    }
    if (req.method === "DELETE" && req.url.startsWith("/v1/voices/")) { res.writeHead(204); return res.end(); }
    json({ error: { code: "not_found" } }, 404);
  });
});

const realFetch = global.fetch; let profile = null;
global.fetch = async (url, o) => { const u = String(url); if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" })); if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile)); return realFetch(url, o); };
const app = require("../server/app"), db = require("../server/db"), Catalog = require("../server/utils/cloud-catalog"), B = `http://localhost:${PORT}`;
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.stack || e.message}`); } }
async function signIn(email) {
  profile = { sub: "g-" + email, email, name: "T", email_verified: true };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual" }); const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc } });
  return cb.headers.getSetCookie().find((c) => c.startsWith("kuku_session=")).split(";")[0];
}
const plan = (email, sub_plan) => db.run("UPDATE users SET plan_expires_at = ?, sub_plan = ? WHERE email = ?", [Date.now() + 20 * 864e5, sub_plan, email]);
const post = (p, cookie, body) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", origin: B, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const get = (p, cookie) => fetch(B + p, { headers: cookie ? { cookie } : {} });
const speak = (cookie, body) => post("/api/cloud/speak", cookie, body);
function wav(seconds, rate = 24000) {
  const n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b.toString("base64");
}

(async () => {
  await new Promise((r) => fake.listen(FAKE, "127.0.0.1", r));
  const server = app.listen(PORT); await db.ensureSchema();
  console.log("\nCloud voice tests\n");

  await test("without an API key the cloud tools say they aren't set up, and nothing is sent anywhere", async () => {
    const j = await (await get("/api/cloud/voices")).json();
    assert.deepStrictEqual([j.enabled, j.voices.length, j.languages.length], [false, 0, 48]);
    const c = await signIn("nokey@example.com"); await plan("nokey@example.com", "monthly");
    assert.strictEqual((await speak(c, { text: "Hi", voiceId: "harper_32" })).status, 503);
    assert.strictEqual(seen.length, 0);
    assert.strictEqual((await (await get("/api/me", c)).json()).config.cloudEnabled, false);
  });
  process.env.SPEECHIFY_API_KEY = "test-key-123"; Catalog.reset();

  await test("the library: every shared voice (all pages), English staff picks first, each with a description and a colour of its own", async () => {
    const r = await get("/api/cloud/voices"); const j = await r.json();
    assert.strictEqual(j.enabled, true);
    assert.deepStrictEqual(j.voices.map((v) => v.id), ["harper_32", "hugh_32", "ayesha", "isabelle-agent"], "staff picks first, then English, then A to Z; personal clones of the provider account are never listed");
    const h = j.voices[0];
    assert.deepStrictEqual([h.name, h.language, h.accent, h.gender, h.featured, h.sample], ["Harper", "English", "American", "female", 1, true]);
    assert.ok(/^Harper is a warm American female voice\. A strong choice for narration\b/.test(h.description), h.description);
    assert.ok(j.voices.find((v) => v.id === "ayesha").description.startsWith("Ayesha is a Urdu female voice from Pakistan") || /Urdu/.test(j.voices.find((v) => v.id === "ayesha").description));
    assert.strictEqual(new Set(j.voices.map((v) => v.gradient)).size, 4);
    assert.ok(/public, max-age=600/.test(r.headers.get("cache-control")));
    const raw = JSON.stringify(j);
    assert.ok(!/speechify|simba|127\.0\.0\.1|preview_audio|"preview"|"models"/i.test(raw), "no provider name, model or address reaches the page");
    assert.deepStrictEqual([seen[0].auth, seen[0].version], ["Bearer test-key-123", "2026-09-13"]);
    assert.ok(seen.some((s) => /cursor=p2/.test(s.url)) && /type=shared/.test(seen[0].url));
  });

  await test("samples are played through this site (the provider's address stays hidden), for anyone", async () => {
    const r = await get("/api/cloud/voices/harper_32/sample");
    assert.strictEqual(r.status, 200); assert.strictEqual(r.headers.get("content-type"), "audio/mpeg");
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(MP3));
    assert.ok(/max-age=604800/.test(r.headers.get("cache-control")));
    for (const bad of ["nope", "..%2F..%2Fetc", "a".repeat(90)]) assert.strictEqual((await get(`/api/cloud/voices/${bad}/sample`)).status, 404, bad);
  });

  await test("without a plan: guests get 401; a free account gets a one-time premium trial of 1,000 characters, library voices only", async () => {
    const before = seen.length;
    assert.strictEqual((await speak(null, { text: "Hello", voiceId: "harper_32" })).status, 401);
    assert.strictEqual(seen.length, before, "a guest sends nothing");
    const free = await signIn("free@example.com");
    let me = await (await get("/api/me", free)).json();
    assert.deepStrictEqual([me.cloud.limit, me.cloud.tier, me.cloud.trial, me.config.cloudEnabled, me.config.cloud.limits, me.config.cloud.trial], [0, null, { limit: 1000, used: 0, remaining: 1000 }, true, { basic: 100000, pro: 2000000 }, 1000]);
    const r = await speak(free, { text: "Hello", voiceId: "harper_32" });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual([r.headers.get("x-cloud-trial"), r.headers.get("x-cloud-limit"), r.headers.get("x-cloud-remaining")], ["1", "1000", "995"]);
    me = await (await get("/api/me", free)).json();
    assert.deepStrictEqual([me.cloud.limit, me.cloud.remaining, me.cloud.trial.remaining], [0, 0, 995]);
    const row = await db.get("SELECT kind FROM cloud_usage WHERE user_id = (SELECT id FROM users WHERE email = 'free@example.com')");
    assert.strictEqual(row.kind, "trial");
  });

  await test("the trial: a script longer than what is left is refused before anything is sent; once used up it says so", async () => {
    const free = await signIn("trial2@example.com");
    const id = (await db.get("SELECT id FROM users WHERE email = 'trial2@example.com'")).id;
    await db.run("INSERT INTO cloud_usage (id, user_id, created_at, chars, kind) VALUES ('tseed', ?, ?, 990, 'trial')", [id, Date.now() - 40 * 864e5]); // long ago: the trial never resets
    const before = seen.length;
    let r = await speak(free, { text: "This text is longer than ten characters.", voiceId: "harper_32" });
    assert.strictEqual(r.status, 429); let j = await r.json();
    assert.strictEqual(j.code, "trial_used"); assert.strictEqual(j.cloud.trial.remaining, 10); assert.ok(/free premium trial has 10 left/.test(j.error));
    assert.strictEqual(seen.length, before, "nothing was sent to the provider");
    assert.strictEqual((await speak(free, { text: "Hi there!", voiceId: "harper_32" })).status, 200);
    await db.run("UPDATE cloud_usage SET chars = 1000 WHERE id = 'tseed'");
    r = await speak(free, { text: "Hi", voiceId: "harper_32" }); j = await r.json();
    assert.strictEqual(j.code, "trial_used"); assert.ok(/used your free premium trial/.test(j.error));
  });

  await test("the trial is never for cloud clones, never for someone who has had a plan, and never counts against a plan bought later", async () => {
    const free = await signIn("trial3@example.com");
    const r = await speak(free, { text: "Hi", cloneId: "cvnotmine" });
    assert.strictEqual((await r.json()).code, "plan_required");
    assert.strictEqual((await post("/api/cloud/clones/challenge", free, { fullName: "Trial Person" })).status, 403);
    assert.strictEqual((await speak(free, { text: "Twenty characters!!", voiceId: "harper_32" })).status, 200);
    await plan("trial3@example.com", "monthly");
    let j = (await (await get("/api/cloud/usage", free)).json()).cloud;
    assert.deepStrictEqual([j.tier, j.limit, j.used, j.remaining, j.trial], ["basic", 100000, 0, 100000, null], "the trial characters don't come off Basic");
    await db.run("UPDATE users SET plan_expires_at = ? WHERE email = 'trial3@example.com'", [Date.now() - 864e5 * 5]);
    j = (await (await get("/api/cloud/usage", free)).json()).cloud;
    assert.deepStrictEqual([j.limit, j.trial], [0, null], "after a plan ends there is no new trial");
    assert.strictEqual((await (await speak(free, { text: "Hi", voiceId: "harper_32" })).json()).code, "plan_required");
  });

  await test("Basic: 100,000 cloud characters a month; an English voice speaking English uses the English model", async () => {
    basic = await signIn("basic@example.com"); await plan("basic@example.com", "monthly");
    const r = await speak(basic, { text: "Hello from the cloud.", voiceId: "harper_32" });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.headers.get("content-type"), "audio/mpeg");
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(MP3));
    assert.deepStrictEqual([r.headers.get("x-cloud-limit"), r.headers.get("x-cloud-remaining")], ["100000", String(100000 - 21)]);
    const call = seen[seen.length - 1].body;
    assert.deepStrictEqual([call.model, call.voice_id, call.input, call.output_format, call.language, call.options.loudness_normalization], ["simba-3.2", "harper_32", "<speak>Hello from the cloud.</speak>", "mp3_24000_128", undefined, false]);
    assert.ok(/^[a-f0-9]{32}$/.test(call.safety_identifier) && !/basic@/.test(JSON.stringify(call)), "an opaque per-account code, never the email");
    assert.strictEqual((await (await get("/api/me", basic)).json()).cloud.tier, "basic");
  });

  await test("speed, pitch and even loudness reach the provider as its own settings; typed markup is read as text", async () => {
    await speak(basic, { text: "Slow <b>and</b> low & clear.", voiceId: "harper_32", speed: 0.7, pitch: -10, loudness: true });
    const c = seen.at(-1).body;
    assert.strictEqual(c.input, '<speak><prosody rate="-30%" pitch="-10%">Slow &lt;b&gt;and&lt;/b&gt; low &amp; clear.</prosody></speak>');
    assert.strictEqual(c.options.loudness_normalization, true);
    await speak(basic, { text: "Fast.", voiceId: "harper_32", speed: 9, pitch: 99 }); // out of range: kept to 2× and +20%
    assert.strictEqual(seen.at(-1).body.input, '<speak><prosody rate="+100%" pitch="+20%">Fast.</prosody></speak>');
  });
  await test("another language (or a non-English voice) uses the multilingual model", async () => {
    await speak(basic, { text: "Bonjour.", voiceId: "harper_32", language: "fr" });
    assert.deepStrictEqual([seen.at(-1).body.model, seen.at(-1).body.language], ["simba-3.5", "fr"]);
    await speak(basic, { text: "Bonjour.", voiceId: "isabelle-agent" });
    assert.strictEqual(seen.at(-1).body.model, "simba-3.5");
    await speak(basic, { text: "Assalam o alaikum.", voiceId: "ayesha", language: "ur" });
    assert.strictEqual(seen.at(-1).body.model, "simba-3.5");
    assert.strictEqual((await speak(basic, { text: "x", voiceId: "harper_32", language: "xx-YY" })).status, 400);
  });

  await test("one request carries at most 600 characters (inside Netlify's 10-second limit); empty text and unknown voices are refused without a call", async () => {
    const before = seen.length;
    assert.strictEqual((await speak(basic, { text: "a".repeat(601), voiceId: "harper_32" })).status, 400);
    assert.strictEqual((await speak(basic, { text: "   ", voiceId: "harper_32" })).status, 400);
    assert.strictEqual((await speak(basic, { text: "Hi", voiceId: "no_such_voice" })).status, 404);
    assert.strictEqual(seen.length, before);
  });

  await test("the month's allowance is enforced on the server, atomically; what the provider fails to make is given back", async () => {
    const id = (await db.get("SELECT id FROM users WHERE email = 'basic@example.com'")).id;
    const already = Number((await db.get('SELECT COALESCE(SUM(chars), 0) AS c FROM cloud_usage WHERE user_id = ?', [id])).c);
    await db.run("INSERT INTO cloud_usage (id, user_id, created_at, chars, kind) VALUES ('seed1', ?, ?, ?, 'tts')", [id, Date.now(), 99960 - already]);
    const used = Number((await db.get("SELECT SUM(chars) AS c FROM cloud_usage WHERE user_id = ?", [id])).c);
    const left = 100000 - used;
    const r = await speak(basic, { text: "x".repeat(left + 1), voiceId: "harper_32" });
    assert.strictEqual(r.status, 429); const j = await r.json();
    assert.strictEqual(j.code, "cloud_limit"); assert.strictEqual(j.cloud.remaining, left); assert.ok(/Private Text to Speech/.test(j.error));
    const rs = await Promise.all(Array.from({ length: 4 }, () => speak(basic, { text: "y".repeat(left), voiceId: "harper_32" })));
    assert.deepStrictEqual(rs.map((x) => x.status).sort(), [200, 429, 429, 429], "two tabs at once can't both get the last characters");
    await db.run("DELETE FROM cloud_usage WHERE id = 'seed1'");
    mode = "down";
    const before = Number((await db.get("SELECT SUM(chars) AS c FROM cloud_usage WHERE user_id = ?", [id])).c);
    const d = await speak(basic, { text: "This will fail.", voiceId: "harper_32" });
    mode = "ok";
    assert.strictEqual(d.status, 502); const dj = await d.json();
    assert.ok(!/speechify|secret detail|simba/i.test(JSON.stringify(dj)), "the provider's own words never reach the page");
    assert.strictEqual(Number((await db.get("SELECT SUM(chars) AS c FROM cloud_usage WHERE user_id = ?", [id])).c), before, "the characters came back");
  });

  await test("busy provider: a friendly 503 with Retry-After; no characters spent", async () => {
    mode = "busy";
    const r = await speak(basic, { text: "Busy?", voiceId: "harper_32" });
    mode = "ok";
    assert.strictEqual(r.status, 503); assert.strictEqual(r.headers.get("retry-after"), "7");
    assert.ok(/busy/.test((await r.json()).error));
  });

  await test("Pro: 2,000,000 cloud characters a month", async () => {
    const pro = await signIn("pro@example.com"); await plan("pro@example.com", "pro_monthly");
    const j = (await (await get("/api/cloud/usage", pro)).json()).cloud;
    assert.deepStrictEqual([j.tier, j.limit, j.remaining, j.clones.max], ["pro", 2000000, 2000000, 20]);
    assert.strictEqual((await speak(pro, { text: "Pro voice.", voiceId: "hugh_32" })).status, 200);
  });

  await test("a plan that ends stops cloud audio at once", async () => {
    const c = await signIn("ended@example.com"); await plan("ended@example.com", "monthly");
    assert.strictEqual((await speak(c, { text: "Hi", voiceId: "harper_32" })).status, 200);
    await db.run("UPDATE users SET plan_expires_at = ? WHERE email = 'ended@example.com'", [Date.now() - 864e5 * 5]);
    assert.strictEqual((await speak(c, { text: "Hi", voiceId: "harper_32" })).status, 403);
  });

  // ------------------------------------------------------------------------------------------------ cloud cloning
  let clone;
  await test("cloning: a consent phrase, then the voice; recordings are checked first, the phrase is single use", async () => {
    const free = await signIn("free@example.com");
    assert.strictEqual((await post("/api/cloud/clones/challenge", free, { fullName: "Free Person" })).status, 403);
    const ch = await (await post("/api/cloud/clones/challenge", basic, { fullName: "Ali Test" })).json();
    assert.ok(/^cc[a-f0-9]{24}$/.test(ch.id) && ch.phrase === "I agree that my voice may be cloned today." && ch.expiresAt > Date.now());
    assert.deepStrictEqual(seen.at(-1).body, { full_name: "Ali Test" });
    assert.ok(!JSON.stringify(ch).includes("chal_"), "the provider's challenge id stays on the server");
    const body = { challengeId: ch.id, name: "My narrator", gender: "female", locale: "en-US", sample: wav(12), consentRecording: wav(6), consent: true };
    for (const [bad, code] of [[{ consent: false }, "consent"], [{ sample: Buffer.from("not audio").toString("base64") }, "audio"], [{ sample: wav(5) }, "sample_length"], [{ consentRecording: wav(40) }, "consent_length"], [{ name: "  " }, "name"]]) {
      const r = await post("/api/cloud/clones", basic, { ...body, ...bad });
      assert.strictEqual((await r.json()).code, code, JSON.stringify(Object.keys(bad)));
    }
    const r = await post("/api/cloud/clones", basic, body);
    assert.strictEqual(r.status, 201); const j = await r.json();
    clone = j.clone;
    assert.deepStrictEqual([clone.name, clone.gender, clone.locale, clone.language], ["My narrator", "female", "en-US", "English"]);
    assert.ok(!JSON.stringify(j).includes("clone_"), "the provider's voice id stays on the server");
    const sent = seen.at(-1);
    assert.ok(/multipart\/form-data/.test(sent.type));
    const form = sent.body.toString("latin1");
    for (const field of ["name", "gender", "locale", "consent_challenge_id", "sample", "consent_recording"]) assert.ok(form.includes(`name="${field}"`), field);
    assert.ok(/chal_\d+/.test(form) && form.includes("RIFF"));
    assert.strictEqual((await post("/api/cloud/clones", basic, body)).status, 409, "a used phrase can't be used again");
  });

  await test("speaking with a cloud clone uses the provider's id and the same monthly characters", async () => {
    const r = await speak(basic, { text: "My own voice.", cloneId: clone.id });
    assert.strictEqual(r.status, 200);
    assert.ok(/^clone_\d+$/.test(seen.at(-1).body.voice_id)); assert.strictEqual(seen.at(-1).body.model, "simba-3.2");
    const kind = await db.get("SELECT kind FROM cloud_usage ORDER BY created_at DESC LIMIT 1");
    assert.strictEqual(kind.kind, "clone");
    const other = await signIn("pro@example.com");
    assert.strictEqual((await speak(other, { text: "Not mine.", cloneId: clone.id })).status, 404, "another account can't use it");
  });

  await test("a refused consent check is explained in plain words, and spends the phrase", async () => {
    const ch = await (await post("/api/cloud/clones/challenge", basic, { fullName: "Ali Test" })).json();
    mode = "mismatch";
    const r = await post("/api/cloud/clones", basic, { challengeId: ch.id, name: "Second", gender: "male", locale: "en-GB", sample: wav(11), consentRecording: wav(6), consent: true });
    mode = "ok";
    const j = await r.json();
    assert.strictEqual(r.status, 422); assert.ok(/Read the phrase exactly as shown/.test(j.error)); assert.strictEqual(j.code, "consent_phrase_mismatch");
  });

  await test("when the provider plan doesn't include cloning, the page says cloning isn't available (never the provider's words)", async () => {
    mode = "noclone";
    const r = await post("/api/cloud/clones/challenge", basic, { fullName: "Ali Test" });
    mode = "ok";
    const j = await r.json();
    assert.deepStrictEqual([r.status, j.code], [503, "cloning_unavailable"]);
    assert.ok(/isn’t available right now/.test(j.error) && !/speechify|upgrade/i.test(j.error));
  });
  await test("Basic keeps up to 3 cloud voices", async () => {
    for (let i = 0; i < 2; i++) {
      const ch = await (await post("/api/cloud/clones/challenge", basic, { fullName: "Ali Test" })).json();
      assert.strictEqual((await post("/api/cloud/clones", basic, { challengeId: ch.id, name: "V" + i, gender: "male", locale: "en-GB", sample: wav(11), consentRecording: wav(6), consent: true })).status, 201);
    }
    const r = await post("/api/cloud/clones/challenge", basic, { fullName: "Ali Test" });
    assert.strictEqual(r.status, 409); assert.ok(/holds 3 cloud voices/.test((await r.json()).error));
    const list = await (await get("/api/cloud/clones", basic)).json();
    assert.strictEqual(list.clones.length, 3); assert.strictEqual(list.cloud.clones.count, 3);
  });

  await test("deleting a cloud voice deletes it at the provider; deleting the account deletes them all", async () => {
    const r = await fetch(`${B}/api/cloud/clones/${clone.id}`, { method: "DELETE", headers: { cookie: basic, origin: B } });
    assert.strictEqual(r.status, 200); assert.ok(seen.at(-1).method === "DELETE" && /^\/v1\/voices\/clone_\d+$/.test(seen.at(-1).url));
    const before = seen.filter((s) => s.method === "DELETE").length;
    assert.strictEqual((await post("/api/account/delete", basic, { confirm: "DELETE" })).status, 200);
    assert.strictEqual(seen.filter((s) => s.method === "DELETE").length - before, 2);
    assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM cloud_clones")).n), 0);
    assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM cloud_usage WHERE user_id NOT IN (SELECT id FROM users)")).n), 0);
  });

  await test("the stored usage holds counts only: never the text", async () => {
    const rows = await db.all("SELECT * FROM cloud_usage");
    assert.deepStrictEqual(Object.keys(rows[0]).sort(), ["chars", "created_at", "id", "kind", "user_id"]);
    assert.ok(!/Hello|Bonjour|Pro voice/.test(JSON.stringify(rows)));
  });

  await test("admin People list: each person's private and cloud characters for a month, the trial apart, a paid-only filter", async () => {
    const owner = await signIn("owner@example.com"), usage = await signIn("usage@example.com"); await plan("usage@example.com", "monthly");
    const id = (await db.get("SELECT id FROM users WHERE email = 'usage@example.com'")).id;
    const now = Date.now(), lastMonth = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 1, 15);
    await db.run("INSERT INTO tts_usage (id, user_id, created_at, chars, seconds) VALUES ('adm1', ?, ?, 1200, 60), ('adm2', ?, ?, 800, 40), ('adm3', ?, ?, 5000, 300)", [id, now, id, now, id, lastMonth]);
    await db.run("INSERT INTO cloud_usage (id, user_id, created_at, chars, kind) VALUES ('admc', ?, ?, 7000, 'tts')", [id, lastMonth]);
    const cloudNow = Number((await db.get("SELECT COALESCE(SUM(chars), 0) AS c FROM cloud_usage WHERE user_id = ? AND kind != 'trial' AND created_at >= ?", [id, Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1)])).c);
    let j = await (await get("/api/admin/users?paid=1", owner)).json();
    assert.ok(j.paid && j.users.length && j.users.every((u) => u.active), "paid only");
    let b = j.users.find((u) => u.email === "usage@example.com");
    assert.deepStrictEqual([b.tier, b.usage.privateChars, b.usage.privateGenerations, b.usage.cloudChars, b.usage.cloudLimit], ["basic", 2000, 2, cloudNow, 100000]);
    assert.ok(!j.users.some((u) => u.email === "free@example.com"));
    const lm = new Date(lastMonth).toISOString().slice(0, 7);
    j = await (await get(`/api/admin/users?month=${lm}`, owner)).json();
    b = j.users.find((u) => u.email === "usage@example.com");
    assert.deepStrictEqual([j.month, b.usage.privateChars, b.usage.cloudChars], [lm, 5000, 7000]);
    const f = j.users.find((u) => u.email === "free@example.com");
    assert.ok(f.usage.trialChars > 0 && f.usage.cloudLimit === 0, "the trial is shown apart");
    assert.strictEqual((await get("/api/admin/users", usage)).status, 403);
  });

  await test("admin Interested list: free users ranked by use and buying signals; plan holders and other people's text never in it", async () => {
    const owner = await signIn("owner@example.com");
    const keen = await signIn("keen@example.com"), mild = await signIn("mild@example.com");
    const id = async (e) => (await db.get("SELECT id FROM users WHERE email = ?", [e])).id;
    const k = await id("keen@example.com"), m = await id("mild@example.com"), now = Date.now();
    for (let i = 0; i < 6; i++) await db.run("INSERT INTO tts_usage (id, user_id, created_at, chars, seconds, free) VALUES (?, ?, ?, 800, 40, 1)", ["kn" + i, k, now - i * 864e5]);
    await db.run("INSERT INTO tts_usage (id, user_id, created_at, chars, seconds, free) VALUES ('ml0', ?, ?, 100, 5, 1)", [m, now]);
    await db.run("INSERT INTO events (name, user_id, created_at) VALUES ('free_limit_reached', ?, ?), ('begin_checkout', ?, ?)", [k, now, k, now]);
    const j = await (await get("/api/admin/interested?days=30", owner)).json();
    const ks = j.users.find((u) => u.email === "keen@example.com"), ms = j.users.find((u) => u.email === "mild@example.com");
    assert.ok(ks && ms && j.users.indexOf(ks) < j.users.indexOf(ms), "the keener one ranks first");
    assert.deepStrictEqual([ks.chars, ks.generations, ks.activeDays, ks.limitHits, ks.checkoutsStarted, ks.canEmail], [4800, 6, 6, 1, 1, true]);
    assert.ok(!j.users.some((u) => u.email === "usage@example.com"), "people with a plan are not listed");
    assert.ok(!JSON.stringify(j).includes("Hello"), "counts only");
    assert.strictEqual((await get("/api/admin/interested", keen)).status, 403);
  });

  await test("the API key never reaches a page", async () => {
    const pages = [await (await get("/api/me", await signIn("pro@example.com"))).text(), await (await get("/api/cloud/voices")).text(), await (await get("/api/setup-check")).text()];
    assert.ok(pages.every((p) => !p.includes("test-key-123")));
  });

  console.log(`\n${passed} passed\n`);
  server.close(); fake.close();
  process.exit(process.exitCode || 0);
})();
