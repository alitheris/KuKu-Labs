// tests/donated-catalog.test.js — the donated voices (CC0, Unmute voice donation project): who is named, what is public, how a sample is reached.
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const root = path.join(__dirname, "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const { build } = require("../scripts/build-donated-catalog");
const { publicConfig } = require("../server/utils/config");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message.split("\n").slice(0, 4).join("\n    ")); } }

console.log("\nDonated voices tests\n");
const pub = read("public/assets/lists/donated-voices.json"), survey = read("scripts/data/donated-voices.survey.json");
const phonon = read("public/assets/vendor/" + fs.readdirSync(path.join(root, "public/assets/vendor")).find((d) => /^phonon-voices-/.test(d)) + "/voices.json");
const pools = read("scripts/data/name-pools.json"), poolSet = new Set([...Object.values(pools.pools).flat(), ...pools.spare].map((n) => n.toLowerCase()));
const toml = fs.readFileSync(path.join(root, "netlify.toml"), "utf8");
const REV = "323332d33f997de8394f24a193e1a76df720e01a";

test("228 recordings were surveyed; the ones with a technical problem are left out and the rest are all there", () => {
  assert.strictEqual(survey.voices.length, 228); assert.strictEqual(survey.source.license, "CC0-1.0");
  const bad = survey.voices.filter((v) => v.flags.some((f) => ["clipped", "mostly_silence", "silent", "unreadable", "too_short", "little_voiced_speech"].includes(f)));
  assert.strictEqual(pub.count, 228 - bad.length); assert.strictEqual(pub.voices.length, pub.count); assert.strictEqual(pub.license, "CC0-1.0");
});
test("every voice has its own name: not one repeats, and none repeats a Phonon voice", () => {
  const names = pub.voices.map((v) => v.name.toLowerCase()); assert.strictEqual(new Set(names).size, names.length);
  const ph = new Set(phonon.voices.map((v) => v.name.toLowerCase())); assert.deepStrictEqual(names.filter((n) => ph.has(n)), []);
});
test("PRIVACY: no donor's name is used anywhere public — every name comes from our own list, and no file name or address of a recording is public", () => {
  assert.deepStrictEqual(pub.voices.filter((v) => !poolSet.has(v.name.toLowerCase()) && !/^Voice \d+$/.test(v.name)).map((v) => v.name), [], "a name that is not from our list");
  const donorNames = survey.voices.map((v) => v.name.toLowerCase()).filter((n) => !poolSet.has(n));
  const text = JSON.stringify(pub).toLowerCase(), names = new Set(pub.voices.map((v) => v.name.toLowerCase())), words = new Set(pub.voices.flatMap((v) => (v.about + " " + v.name).toLowerCase().match(/[a-zà-ÿ]+/g)));
  assert.deepStrictEqual(donorNames.filter((n) => names.has(n)), [], "a donor's name used as a voice name");
  assert.deepStrictEqual(donorNames.filter((n) => !n.includes(" ") && words.has(n)), [], "a donor's name used as a word");
  assert.deepStrictEqual(donorNames.filter((n) => n.includes(" ") && text.includes(n)), [], "a donor's full name appears"); // (whole names and words: a short name can sit inside another word)
  assert.ok(!/\.wav|voice-donations|huggingface/i.test(JSON.stringify(pub)), "no file name or address in the public list");
  for (const f of ["public/voices.html", "public/english-text-to-speech.html", "public/voice/aria.html"]) assert.ok(!/voice-donations|kyutai\/tts-voices/.test(fs.readFileSync(path.join(root, f), "utf8")), f + " exposes a recording");
});
test("ids are anonymous (don- plus 8 hex characters) and unique", () => {
  assert.ok(pub.voices.every((v) => /^don-[0-9a-f]{8}$/.test(v.id))); assert.strictEqual(new Set(pub.voices.map((v) => v.id)).size, pub.voices.length);
});
test("what the website says about each voice: English, a measured description, and no claim about gender or age", () => {
  assert.ok(pub.voices.every((v) => v.lang === "en" && v.locale === "en-open" && v.engine === "donated" && /\.$/.test(v.about) && !v.gender && !v.age));
  assert.ok(!/\b(male|female|man|woman|young|old|elderly)\b/i.test(JSON.stringify(pub.voices.map((v) => v.about))));
});
test("SAMPLES need no server: each voice has ONE redirect rule in netlify.toml (/samples/<id>.wav → the recording at the pinned commit), and nothing else is reachable", () => {
  const rules = [...toml.matchAll(/\[\[redirects\]\]\s+from = "\/samples\/([^"]+)\.wav"\s+to = "([^"]+)"\s+status = 302\s+force = true/g)].map((m) => ({ id: m[1], to: m[2] }));
  assert.deepStrictEqual(rules.map((r) => r.id).sort(), pub.voices.map((v) => v.id).sort(), "exactly the voices of the list");
  assert.ok(rules.every((r) => r.to.startsWith(`https://huggingface.co/kyutai/tts-voices/resolve/${REV}/voice-donations/`) && r.to.endsWith(".wav")), "all at the pinned commit");
  assert.strictEqual(new Set(rules.map((r) => r.to)).size, rules.length, "no two voices share a recording");
  assert.ok(!fs.existsSync(path.join(root, "server/routes/voices.js")) && !fs.existsSync(path.join(root, "server/data")), "no server code or data file for it");
});
test("the committed catalogue and the redirect rules are exactly what the builder makes from the survey (nothing edited by hand)", () => {
  const b = build(); assert.deepStrictEqual(b.voices, pub.voices);
  const { redirectBlock } = require("../scripts/build-donated-catalog"); assert.ok(toml.includes(redirectBlock(b.files, b.rev)));
});
test("the switch: the new model is on by default, and POCKET18=off turns it off", () => {
  delete process.env.POCKET18; assert.strictEqual(publicConfig().pocket18, true);
  process.env.POCKET18 = "off"; assert.strictEqual(publicConfig().pocket18, false); delete process.env.POCKET18;
});
console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`); process.exit(failed ? 1 : 0);
