// tests/audio.test.js — the audio maths, at the new 30,000-character scale.
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");

const tmp = path.join(os.tmpdir(), `kuku-audio-${Date.now()}.mjs`);
fs.writeFileSync(tmp, fs.readFileSync(path.join(__dirname, "..", "public", "assets", "js", "audio.js"), "utf8"));
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; } };

(async () => {
  const A = await import("file://" + tmp);
  const state = fs.readFileSync(path.join(__dirname, "..", "public", "assets", "js", "state.js"), "utf8");
  console.log("\nAudio tests\n");

  await test("the on-device limit with a plan is 10,000 characters per generation", () => assert.ok(/MAX_CHARS = 10000;/.test(state)));

  await test("a full 30,000-character script splits into engine-sized pieces, losing nothing", () => {
    const text = "The quick brown fox jumps over the lazy dog. ".repeat(667).slice(0, 30000);
    const chunks = A.splitText(text);
    assert.ok(chunks.length >= 85 && chunks.length <= 200, `${chunks.length} chunks`);
    assert.ok(chunks.every((c) => c.length <= 360), "no piece is too long for the engine");
    const norm = (s) => s.replace(/\s+/g, "");
    assert.strictEqual(norm(chunks.join(" ")), norm(text));
  });

  await test("30,000 characters with no punctuation at all still splits safely", () => {
    const text = "word ".repeat(6000).slice(0, 30000);
    const chunks = A.splitText(text);
    assert.ok(chunks.every((c) => c.length <= 360));
    assert.strictEqual(chunks.join(" ").replace(/\s+/g, "").length, text.replace(/\s+/g, "").length);
  });

  await test("waveform shape for ~35 minutes of audio is fast and makes no big copies", () => {
    const SR = 24000, piece = SR * 6; // 6-second pieces
    const parts = Array.from({ length: 350 }, (_, i) => { const a = new Int16Array(piece); for (let k = 0; k < piece; k += 7) a[k] = Math.round(Math.sin(k / 300 + i) * 9000 * (0.3 + (i % 5) / 6)); return a; });
    global.gc && global.gc();
    const before = process.memoryUsage().arrayBuffers;
    const t0 = Date.now();
    const bars = A.peaks(parts, 90);
    const ms = Date.now() - t0, grew = process.memoryUsage().arrayBuffers - before;
    assert.strictEqual(bars.length, 90);
    assert.ok(bars.every((v) => v >= 14 && v <= 100), "heights are in range");
    assert.ok(new Set(bars).size > 5, "shape follows the loudness");
    assert.ok(ms < 3000, `took ${ms} ms`);
    assert.ok(grew < 5 * 1024 * 1024, `allocated ${(grew / 1048576).toFixed(1)} MB extra`);
  });

  await test("a WAV of 35 minutes is built from pieces with the right header", () => {
    const SR = 24000, parts = Array.from({ length: 100 }, () => new Int16Array(SR * 20));
    const { blob, seconds } = A.wavBlob(parts);
    assert.strictEqual(Math.round(seconds), 2000);
    assert.strictEqual(blob.size, 44 + 2000 * SR * 2);
  });

  await test("speed change keeps pitch-safe length maths", () => {
    const x = new Float32Array(24000 * 3).map((_, i) => Math.sin(i / 20));
    const fast = A.stretch(x, 2), slow = A.stretch(x, 0.5), same = A.stretch(x, 1);
    assert.ok(Math.abs(fast.length - x.length / 2) < 2048);
    assert.ok(Math.abs(slow.length - x.length * 2) < 2048);
    assert.strictEqual(same.length, x.length);
  });

  fs.unlinkSync(tmp);
  console.log(`\n${passed} passed\n`);
})();
