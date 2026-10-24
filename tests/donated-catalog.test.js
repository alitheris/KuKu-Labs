// tests/donated-catalog.test.js — the donated voices (CC0, Unmute voice donation project): who is named, what is public, how a sample is reached.
const os = require("os");
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const PORT = 4337;
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-don-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "h@k.test" });
console.error = () => {}; const out = console.log; console.log = () => {};
const root = path.join(__dirname, "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const { build } = require("../scripts/build-donated-catalog");
const { publicConfig } = require("../server/utils/config");
const app = require("../server/app");
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; out("  ✓ " + name); } catch (e) { failed++; out("  ✗ " + name + "\n    " + e.message.split("\n").slice(0, 4).join("\n    ")); } }

(async () => {
  out("\nDonated voices tests\n");
  const pub = read("public/assets/vendor/donated-voices-323332d3/voices.json"), map = read("server/data/donated-files.json"), survey = read("scripts/data/donated-voices.survey.json");
  const phonon = read("public/assets/vendor/" + fs.readdirSync(path.join(root, "public/assets/vendor")).find((d) => /^phonon-voices-/.test(d)) + "/voices.json");
  const pools = read("scripts/data/name-pools.json"), poolSet = new Set([...Object.values(pools.pools).flat(), ...pools.spare].map((n) => n.toLowerCase()));

  await test("228 recordings were surveyed; the ones with a technical problem are left out and the rest are all there", () => {
    assert.strictEqual(survey.voices.length, 228); assert.strictEqual(survey.source.license, "CC0-1.0");
    const bad = survey.voices.filter((v) => v.flags.some((f) => ["clipped", "mostly_silence", "silent", "unreadable", "too_short", "little_voiced_speech"].includes(f)));
    assert.strictEqual(pub.count, 228 - bad.length); assert.strictEqual(pub.voices.length, pub.count); assert.strictEqual(pub.license, "CC0-1.0");
  });
  await test("every voice has its own name: not one repeats, and none repeats a Phonon voice", () => {
    const names = pub.voices.map((v) => v.name.toLowerCase()); assert.strictEqual(new Set(names).size, names.length);
    const ph = new Set(phonon.voices.map((v) => v.name.toLowerCase())); assert.deepStrictEqual(names.filter((n) => ph.has(n)), []);
  });
  await test("PRIVACY: no donor's name is used anywhere — every name comes from our own list, and no file name or address of a recording is public", () => {
    assert.deepStrictEqual(pub.voices.filter((v) => !poolSet.has(v.name.toLowerCase()) && !/^Voice \d+$/.test(v.name)).map((v) => v.name), [], "a name that is not from our list");
    const donorNames = survey.voices.map((v) => v.name.toLowerCase()).filter((n) => !poolSet.has(n));
    const text = JSON.stringify(pub).toLowerCase(), names = new Set(pub.voices.map((v) => v.name.toLowerCase())), words = new Set(pub.voices.flatMap((v) => (v.about + " " + v.name).toLowerCase().match(/[a-zà-ÿ]+/g)));
    assert.deepStrictEqual(donorNames.filter((n) => names.has(n)), [], "a donor's name used as a voice name");
    assert.deepStrictEqual(donorNames.filter((n) => !n.includes(" ") && words.has(n)), [], "a donor's name used as a word");
    assert.deepStrictEqual(donorNames.filter((n) => n.includes(" ") && text.includes(n)), [], "a donor's full name appears"); // (whole names and words: a short name can sit inside another word, like "Erick" in "Roderick")
    assert.ok(!/\.wav|voice-donations|huggingface/i.test(JSON.stringify(pub)), "no file name or address in the public list");
    for (const f of ["public/voices.html", "public/english-text-to-speech.html"]) assert.ok(!/voice-donations|kyutai\/tts-voices/.test(fs.readFileSync(path.join(root, f), "utf8")), f + " exposes a recording");
  });
  await test("ids are anonymous (don- plus 8 hex characters), unique, and every one is known to the server", () => {
    assert.ok(pub.voices.every((v) => /^don-[0-9a-f]{8}$/.test(v.id))); assert.strictEqual(new Set(pub.voices.map((v) => v.id)).size, pub.voices.length);
    assert.deepStrictEqual(Object.keys(map.files).sort(), pub.voices.map((v) => v.id).sort()); assert.strictEqual(map.rev, "323332d33f997de8394f24a193e1a76df720e01a");
  });
  await test("what the website says about each voice: English, a measured description, and no claim about gender or age", () => {
    assert.ok(pub.voices.every((v) => v.lang === "en" && v.locale === "en-open" && v.engine === "donated" && /\.$/.test(v.about) && !v.gender && !v.age));
    assert.ok(!/\b(male|female|man|woman|young|old|elderly)\b/i.test(JSON.stringify(pub.voices.map((v) => v.about))));
  });
  await test("the committed catalogue is exactly what the builder makes from the survey (nothing edited by hand)", () => {
    const b = build(); assert.deepStrictEqual(b.voices, pub.voices); assert.deepStrictEqual(b.files, map.files);
  });
  const server = app.listen(PORT), B = `http://localhost:${PORT}`;
  await test("a sample is reached through this site: it sends you on to the recording at the pinned commit (and nothing else can be reached)", async () => {
    const id = pub.voices[0].id, r = await fetch(`${B}/api/voices/donated/${id}/sample`, { redirect: "manual" });
    assert.strictEqual(r.status, 302); const loc = r.headers.get("location");
    assert.ok(loc.startsWith(`https://huggingface.co/kyutai/tts-voices/resolve/${map.rev}/voice-donations/`) && loc.endsWith(".wav"), loc);
    assert.ok(/public/.test(r.headers.get("cache-control")), "it can be cached");
    for (const bad of ["don-zzzzzzzz", "don-0094195", "__proto__", "constructor", "..%2F..%2Fetc", "don-0094195f%00", "DON-0094195F"]) assert.strictEqual((await fetch(`${B}/api/voices/donated/${bad}/sample`, { redirect: "manual" })).status, 404, bad);
  });
  await test("the switch: the new model is on by default, and POCKET18=off turns it off", () => {
    delete process.env.POCKET18; assert.strictEqual(publicConfig().pocket18, true);
    process.env.POCKET18 = "off"; assert.strictEqual(publicConfig().pocket18, false); delete process.env.POCKET18;
  });
  server.close(); setTimeout(() => { out(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}\n`); process.exit(failed ? 1 : 0); }, 150);
})();
