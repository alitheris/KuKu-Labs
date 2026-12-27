// The main voice engine (NeuTTS Mini 1) and its voices: every file the browser will ask for exists, says what it should, and the pages describe
// the same thing the engine does. Nothing here downloads a model.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.join(__dirname, ".."), PUBLIC = path.join(ROOT, "public"), JS = path.join(PUBLIC, "assets/js");
const read = (f) => fs.readFileSync(path.join(PUBLIC, f), "utf8");
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.message || e).split("\n").slice(0, 6).join("\n    ")); } }

(async () => {
  console.log("\nNeuTTS tests\n");
  const src = fs.readFileSync(path.join(JS, "neutts.js"), "utf8");
  const packs = JSON.parse(read("assets/lists/voice-packs.json")).packs.map((f) => JSON.parse(read(f)));
  const voices = packs.flatMap((p) => p.voices.map((v) => ({ ...v, base: p.base })));
  const LANGS = Function(`return ${src.match(/export const NEUTTS_LANGS = (\{[^}]*\})/)[1]}`)();

  await test("the engine's folder, program and licence are where the browser looks for them", () => {
    const dir = path.join(PUBLIC, "assets/vendor/neutts-" + src.match(/NEUTTS_VERSION = "([^"]+)"/)[1]);
    for (const f of ["neutts-web.mjs", "neutts-web.wasm", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]) assert.ok(fs.existsSync(path.join(dir, f)), f);
    assert.strictEqual(fs.readFileSync(path.join(dir, "neutts-web.wasm")).subarray(0, 4).toString("latin1"), "\0asm");
  });
  await test("every model file is checked by its SHA-256, and every public copy is pinned to one revision", () => {
    assert.strictEqual((src.match(/sha256: "[0-9a-f]{64}"/g) || []).length, 3);
    const hosts = [...src.matchAll(/"(https:\/\/huggingface\.co\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(hosts.length >= 2 && hosts.every((h) => /\/resolve\/[0-9a-f]{40}\/$/.test(h)), hosts.join(" "));
    assert.ok(/sha-?256/i.test(fs.readFileSync(path.join(JS, "model-files.js"), "utf8")));
  });
  await test("every voice in the packs has a unique id, a voice file the engine can read, and a sample", () => {
    assert.strictEqual(new Set(voices.map((v) => v.id)).size, voices.length);
    for (const v of voices) {
      assert.ok(/^[A-Za-z0-9_-]{8,32}$/.test(v.id) && v.name && v.about && LANGS[v.lang], v.id);
      if (v.recording) {
        const audio = path.join(PUBLIC, v.base, decodeURIComponent(v.recording));
        assert.ok(fs.statSync(audio).size > 0, v.id);
        if (v.preview) assert.ok(fs.statSync(path.join(PUBLIC, v.base, v.preview)).size > 0, v.id);
        assert.ok(fs.readFileSync(audio.replace(/\.mp3$/i, ".txt"), "utf8").trim(), v.id);
        continue;
      }
      const b = fs.readFileSync(path.join(PUBLIC, v.base, v.id + ".kvoice")), n = b.readUInt32LE(0), head = JSON.parse(b.toString("utf8", 4, 4 + n));
      assert.ok(head.transcript && head.lang === v.lang && b.length > 4 + n + 1000, v.id + ": voice file");
      assert.ok(fs.statSync(path.join(PUBLIC, v.base, v.id + ".mp3")).size > 5000, v.id + ": sample");
    }
  });
  await test("pack counts, sources, prepared voice licences and Studio recording pairs are consistent", () => {
    for (const p of packs) {
      assert.ok(p.source && p.count === p.voices.length, p.pack);
      if (p.pack === "studio") assert.deepStrictEqual(p, JSON.parse(JSON.stringify(require("../scripts/studio-voices").catalog(path.join(PUBLIC, p.base)))));
      else assert.ok(p.rights, p.pack);
    }
    const credits = fs.readFileSync(path.join(ROOT, "server/legal/content.js"), "utf8");
    for (const w of ["NeuTTS Open License 1.1", "Unmute voice donation project", "FLEURS", "Common Voice", "Whisper"]) assert.ok(credits.includes(w), w);
  });
  await test("the pages name exactly the languages the engine clones and speaks", () => {
    const { TOKENS } = require("../server/utils/facts"), split = (s) => s.split(/, | and /).sort();
    assert.deepStrictEqual(split(TOKENS.CLONE_LANGS), Object.entries(LANGS).filter(([k]) => k !== "en-GB").map(([, v]) => v).sort());
    assert.deepStrictEqual(split(TOKENS.PRIVATE_LANGS.replace(" (US and UK)", "")), split(TOKENS.CLONE_LANGS));
  });
  await test("the home page: every clip exists, every button names a voice that exists, and the count is the real one", async () => {
    const demos = await import(pathToFileURL(path.join(JS, "home-demos.js")).href), html = read("index.html");
    const clips = [...new Set([...JSON.stringify([demos.DEMOS, demos.CLONE, demos.ENHANCE]).matchAll(/\/assets\/audio\/[^"]+\.mp3/g)].map((m) => m[0]))];
    assert.ok(clips.length >= 8); for (const c of clips) assert.ok(fs.existsSync(path.join(PUBLIC, c)), c);
    const phonon = require("../scripts/seo-voices").voiceEntries(), known = new Set([...voices.map((v) => v.id), ...phonon.map((v) => v.id)]);
    const used = [...html.matchAll(/data-usevoice="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(used.length >= 12, used.length + " voices"); for (const id of used) assert.ok(known.has(id), id);
    assert.ok(html.includes(`${voices.length + phonon.length} natural voices`));
  });
  await test("the Phonon voices are all still in the library", () => { assert.strictEqual(require("../scripts/seo-voices").voiceEntries().length, 102); });
  await test("no blue in the site's stylesheet: the theme is black, white and grey", () => { assert.ok(!/#0066ff|#007aff|#0071e3|rgba\(0,\s*102,\s*255/i.test(read("assets/css/app.css"))); });

  console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}\n`);
  process.exit(failed ? 1 : 0);
})();
