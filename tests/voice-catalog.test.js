// The Voice Library's catalog: the English Phonon voices (the site's model, phonon-31m-en, speaks English), checked against Gradium's official list.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.message || e).split("\n")[0]); } }
const rev = (fs.readFileSync(path.join(ROOT, "public/assets/js/voice-catalog.js"), "utf8").match(/CATALOG_REV = "([0-9a-f]{40})"/) || [])[1];
const dir = path.join(ROOT, "public", "assets", "vendor", `phonon-voices-${(rev || "").slice(0, 8)}`);
const cat = JSON.parse(fs.readFileSync(path.join(dir, "voices.json"), "utf8"));
const V = cat.voices;
const official = fs.readFileSync(path.join(__dirname, "data", "phonon-voices-samples.txt"), "utf8").split("\n").filter(Boolean);
const raw = fs.readFileSync(path.join(ROOT, "scripts", "data", "phonon-voices.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

test("the catalog is pinned to one commit of gradium/phonon-voices, the same one in the app and in the catalog file", () => {
  assert.ok(/^[0-9a-f]{40}$/.test(rev));
  assert.strictEqual(cat.rev, rev);
  assert.strictEqual(cat.repo, "gradium/phonon-voices");
  assert.strictEqual(cat.license, "Apache-2.0");
});
test("every English voice is there, each once: 25 in US and UK English + 12 English characters (13 female, 12 male); no other language", () => {
  assert.strictEqual(V.length, 37);
  assert.strictEqual(cat.count, 37);
  assert.strictEqual(new Set(V.map((v) => v.id)).size, 37);
  const n = (f) => V.filter(f).length;
  assert.deepStrictEqual(["en-us", "en-gb", "characters"].map((l) => n((v) => v.locale === l)), [12, 13, 12]);
  assert.deepStrictEqual([n((v) => v.gender === "female"), n((v) => v.gender === "male"), n((v) => v.gender === null)], [13, 12, 12]);
  assert.strictEqual(raw.filter((r) => r.language === "en").length, 37, "every English voice in Gradium's list is offered");
});
test("every voice is complete: id, name, language, locale, a description, and a sample path", () => {
  for (const v of V) {
    assert.ok(/^[A-Za-z0-9_-]{16}$/.test(v.id), v.name + " id");
    assert.ok(v.name && v.about && v.about.length > 20, v.name + " description");
    assert.ok(["en", "fr", "de", "es", "pt"].includes(v.lang), v.name + " language");
    assert.ok(v.sample.startsWith(`samples/${v.lang}/`) && v.sample.endsWith(".ogg") && v.sample.includes(v.id), v.name + " sample");
    assert.strictEqual(v.locale === "characters", v.gender === null && v.age === null, v.name + ": characters (and only they) have no gender or age");
  }
});
test("EVERY sample path is in the official list as the repository's own page shows it (so every voice id is right)", () => {
  assert.strictEqual(official.length, 102);
  for (const v of V) assert.ok(official.includes(v.sample), v.name + ": " + v.sample);
});
test("the catalog is faithful to Gradium's voices.jsonl (names, languages, locales, genders, ages, descriptions), nothing added or altered", () => {
  const byId = new Map(V.map((v) => [v.id, v]));
  for (const r of raw.filter((x) => x.language === "en")) {
    const v = byId.get(r.voice_id);
    assert.ok(v, r.name + " is missing");
    assert.deepStrictEqual([v.name, v.lang, v.locale, v.gender, v.age, v.about], [r.name, r.language, r.locale, r.gender || null, r.age || null, r.description], r.name);
    assert.strictEqual(r.filename, `voices/${r.voice_id}.safetensors`, "the voice file is where the app looks for it");
  }
});
test("the starter voices of a new studio exist in the library (8: US and UK, female and male)", () => {
  const starter = [...fs.readFileSync(path.join(ROOT, "public/assets/js/my-voices.js"), "utf8").match(/STARTER = \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(starter.length, 8);
  const found = starter.map((id) => V.find((v) => v.id === id));
  assert.ok(found.every(Boolean), "a starter voice is not in the catalog");
  assert.deepStrictEqual(found.map((v) => v.name), ["Zoey", "Harper", "Easton", "Micah", "Freya", "Maeve", "Toby", "Hugh"]);
});
test("the app only ever reads voice files and samples from Hugging Face (already allowed by the security policy), pinned to the commit", () => {
  const code = fs.readFileSync(path.join(ROOT, "public/assets/js/voice-catalog.js"), "utf8");
  assert.ok(code.includes("https://huggingface.co/gradium/phonon-voices/resolve/${CATALOG_REV}/"));
  const { directives } = require("../server/utils/csp");
  assert.ok(directives().connectSrc.includes("https://huggingface.co") && directives().connectSrc.includes("https://*.hf.co"));
});
test("a notice with the source and licence travels with the catalog", () => {
  const n = fs.readFileSync(path.join(dir, "NOTICE.txt"), "utf8");
  assert.ok(/Apache-2\.0/.test(n) && n.includes(rev) && /gradium/i.test(n));
});

console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
