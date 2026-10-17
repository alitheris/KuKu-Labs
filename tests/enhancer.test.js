// tests/enhancer.test.js — the Voice Enhancer's audio engineering, and (when onnxruntime-node is installed) the neural model
// checked against the OFFICIAL DeepFilterNet program's output. Run with `npm test`.
//   To run the neural part too:  npm i --no-save onnxruntime-node@1.18.0
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { pathToFileURL } = require("url");

const ROOT = path.join(__dirname, "..");
const FIX = path.join(__dirname, "fixtures");
const load = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
function readWav(p) {
  const b = fs.readFileSync(p); let o = 12, bits = 16, data = null;
  while (o < b.length - 8) { const id = b.toString("ascii", o, o + 4), sz = b.readUInt32LE(o + 4); if (id === "fmt ") bits = b.readUInt16LE(o + 22); if (id === "data") { data = b.subarray(o + 8, o + 8 + sz); break; } o += 8 + sz + (sz & 1); }
  const n = data.length / (bits / 8), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = data.readInt16LE(i * 2) / 32768; return out;
}
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
const db = (x) => 10 * Math.log10(Math.max(x, 1e-20));
const siSdr = (ref, est) => { const L = Math.min(ref.length, est.length); let d = 0, r = 0; for (let i = 0; i < L; i++) { d += ref[i] * est[i]; r += ref[i] ** 2; } const a = d / r; let t = 0, e = 0; for (let i = 0; i < L; i++) { const s = a * ref[i]; t += s * s; e += (est[i] - s) ** 2; } return db(t / e); };
const sine = (f, a, sec) => Float32Array.from({ length: Math.round(sec * 48000) }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / 48000));

let passed = 0, skipped = 0;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; } }

(async () => {
  console.log("\nVoice Enhancer tests\n");
  const D = await load("src/enhance/dsp.mjs");
  const noisy = readWav(path.join(FIX, "noisy_snr0.wav")), clean = readWav(path.join(FIX, "clean.wav"));

  await test("loudness: a 997 Hz sine at -20 dBFS measures -23.01 LUFS (the ITU-R BS.1770 reference value)", () => assert.ok(Math.abs(D.integratedLufs(sine(997, 0.1, 6)) - -23.01) < 0.05));
  await test("true peak sees what sample peak misses (inter-sample peaks)", () => {
    const x = Float32Array.from({ length: 48000 }, (_, i) => 0.99 * Math.sin((Math.PI / 2) * i + Math.PI / 4));
    assert.ok(D.samplePeakDb(x) < -3 && Math.abs(D.truePeakDb(x) - 20 * Math.log10(0.99)) < 0.2);
  });
  await test("limiter: +18 dB speech ends at or under -1 dBTP, with a smooth gain (no clicks)", () => {
    const x = new Float32Array(clean); for (let i = 0; i < x.length; i++) x[i] *= D.dbToGain(18); const orig = new Float32Array(x);
    D.limit(x, { ceilingDb: -1 }); assert.ok(D.truePeakDb(x) <= -1.0, "true peak " + D.truePeakDb(x));
    let slope = 0, prev = 1, pi = 0; for (let i = 0; i < x.length; i++) if (Math.abs(orig[i]) > 0.2) { const g = x[i] / orig[i]; if (i) slope = Math.max(slope, Math.abs(prev - g) / (i - pi)); prev = g; pi = i; }
    assert.ok(slope < 0.02, "steepest gain change " + slope);
  });
  await test("limiter: audio under the ceiling passes through bit-for-bit untouched", () => { const x = new Float32Array(clean).map((v) => v * 0.5), c = new Float32Array(x); assert.strictEqual(D.limit(x), 0); assert.ok(x.every((v, i) => v === c[i])); });
  await test("normalisation: lands on the loudness target (-16, -14, -23 LUFS) without breaking -1 dBTP", () => {
    for (const t of [-16, -14, -23]) { const y = new Float32Array(noisy); D.normalizeLoudness(y, t, { ceilingDb: -1 }); const got = D.integratedLufs(y); /* very peaky material may stop a little short of a loud target rather than break the peak ceiling, but never overshoots */ assert.ok(got <= t + 0.1 && got > t - 0.5, `${t}: ${got}`); assert.ok(D.truePeakDb(y) <= -1.0, `${t} peak ${D.truePeakDb(y)}`); }
  });
  await test("normalisation: material that cannot reach the target stops at the peak ceiling instead of clipping", () => {
    const y = new Float32Array(48000 * 6); for (let i = 0; i < y.length; i += 4800) y[i] = 0.9; for (let i = 0; i < y.length; i++) y[i] += 0.002 * Math.sin(i / 7);
    D.normalizeLoudness(y, -14, { ceilingDb: -1 }); assert.ok(D.truePeakDb(y) <= -1.0);
  });
  await test("clarity EQ: cuts boxiness (280 Hz), adds presence (3.3 kHz) and air (12 kHz); 'off' is transparent but still removes rumble", () => {
    const f = D.clarityStages(1), z = D.clarityStages(0), at = (s, hz) => D.responseDb(s, hz);
    assert.ok(at(f, 280) < -1.8 && at(f, 3300) > 2 && at(f, 12000) > 1.6 && Math.abs(at(z, 1000)) < 0.2 && Math.abs(at(z, 5000)) < 0.2 && at(z, 30) < -9);
  });
  await test("de-esser: cuts harsh sibilance, leaves the voiced vowel alone", () => {
    const n = 48000 * 4, x = new Float32Array(n); let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
    for (let i = 0; i < n; i++) if (Math.floor(i / 24000) % 2 === 0) { let v = 0; for (let h = 1; h <= 20; h++) v += Math.sin((2 * Math.PI * 140 * h * i) / 48000) / h; x[i] = 0.25 * v; } else x[i] = rnd() * 0.5;
    const band = (s) => { const z = new Float32Array(s); D.filterInPlace(z, [D.biquad("highpass", 5000), D.biquad("lowpass", 9500)]); return z; };
    const y = new Float32Array(x); D.deEss(y, { amount: 1 });
    assert.ok(20 * Math.log10(rms(band(y), 30000, 47000) / rms(band(x), 30000, 47000)) < -3.5, "sibilance not reduced");
    assert.ok(Math.abs(20 * Math.log10(rms(y, 6000, 22000) / rms(x, 6000, 22000))) < 0.5, "vowel changed");
  });
  await test("hum removal: finds 50 and 60 Hz hum (>25 dB reduction), and never fires on clean or noisy speech", () => {
    const band = (x, hz) => { let re = 0, im = 0; const w = (2 * Math.PI * hz) / 48000; for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); } return 20 * Math.log10(Math.hypot(re, im) / x.length + 1e-12); };
    for (const base of [50, 60]) {
      const y = new Float32Array(clean.length * 3); for (let r = 0; r < 3; r++) y.set(clean, r * clean.length); for (let i = 0; i < y.length; i++) for (let h = 1; h <= 5; h++) y[i] += (0.02 / h) * Math.sin((2 * Math.PI * base * h * i) / 48000);
      const before = band(y, base * 2); const found = D.humRemove(y, "auto"); assert.strictEqual(found.hz, base); assert.ok(before - band(y, base * 2) > 25, `${base} Hz`);
    }
    for (const sig of [clean, noisy]) { const c = new Float32Array(sig.length * 3); for (let r = 0; r < 3; r++) c.set(sig, r * sig.length); assert.strictEqual(D.humRemove(c, "auto").hz, 0); }
  });
  await test("leveler: evens out loud and quiet sections, leaves even speech and silence alone", () => {
    const N = clean.length, y = new Float32Array(N * 3), g = [0, -12, 6]; for (let r = 0; r < 3; r++) for (let i = 0; i < N; i++) y[r * N + i] = clean[i] * D.dbToGain(g[r]);
    const spread = (x) => { const e = D.kEnergies(x), v = []; for (let j = 0; j + 30 <= e.length; j += 10) { let s = 0; for (let k = 0; k < 30; k++) s += e[j + k]; const L = -0.691 + 10 * Math.log10(s / 30); if (L > -50) v.push(L); } const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
    const z = new Float32Array(y); D.leveler(z, { amount: 0.8, maxDb: 12 }); assert.ok(spread(z) < spread(y) * 0.65);
    const w = new Float32Array(clean); assert.ok(D.leveler(w, { amount: 0.5, maxDb: 9 }).moved < 5);
    const s = new Float32Array(48000 * 4); D.leveler(s, { amount: 1, maxDb: 12 }); assert.ok(s.every((v) => v === 0));
  });
  await test("WAV export: correct 16- and 24-bit headers and sizes", () => {
    const x = sine(440, 0.5, 1); for (const bits of [16, 24]) { const b = Buffer.from(D.wavEncode(x, { bits })); assert.ok(b.toString("ascii", 0, 4) === "RIFF" && b.readUInt16LE(34) === bits && b.readUInt32LE(24) === 48000 && b.length === 44 + (x.length * bits) / 8); }
  });

  // ---- the neural model: only when onnxruntime-node is present (it is large, so it is not a project dependency)
  let ort = null; try { ort = require("onnxruntime-node"); } catch (e) { /* optional */ }
  if (!ort) { skipped++; console.log("  – neural model checks skipped (to run them: npm i --no-save onnxruntime-node@1.18.0)"); }
  else {
    const { DfnEnhancer } = await load("src/enhance/dfn-core.mjs"), { runPipeline, PRESETS } = await load("src/enhance/pipeline.mjs");
    const M = path.join(ROOT, "public", "assets", "models", "dfn3");
    const s = (n) => ort.InferenceSession.create(path.join(M, n));
    const dfn = new DfnEnhancer(ort, { enc: await s("enc.onnx"), erbDec: await s("erb_dec.onnx"), dfDec: await s("df_dec.onnx") });
    const official = readWav(path.join(FIX, "official_output.wav"));
    let enh;
    await test("DeepFilterNet3: matches the OFFICIAL program's output (better than 55 dB agreement) and lifts the speech by ~14 dB", async () => {
      enh = await dfn.process(noisy);
      const L = Math.min(official.length, enh.length) - 3000; let s1 = 0, n1 = 0; for (let i = 1000; i < L; i++) { s1 += official[i] ** 2; n1 += (official[i] - enh[i]) ** 2; }
      assert.ok(db(s1 / n1) > 55, "agreement " + db(s1 / n1) + " dB");
      const gain = siSdr(clean, enh) - siSdr(clean, noisy); assert.ok(gain > 12, "improvement " + gain);
    });
    await test("long recordings: independent segments join without clicks and match one-piece processing", async () => {
      const x = new Float32Array(noisy.length * 3); for (let r = 0; r < 3; r++) x.set(noisy, r * noisy.length);
      const whole = await dfn.process(x, { segFrames: 99999 }), seg = await dfn.process(x, { segFrames: 1500, leadFrames: 300 });
      let s1 = 0, n1 = 0; for (let i = 2000; i < x.length - 2000; i++) { s1 += whole[i] ** 2; n1 += (whole[i] - seg[i]) ** 2; } assert.ok(db(s1 / n1) > 30, "segments differ " + db(s1 / n1));
      const c = 1500 * 480; let jump = 0, typ = 0; for (let i = c - 1200; i < c + 1200; i++) jump = Math.max(jump, Math.abs(seg[i] - seg[i - 1])); for (let i = 100000; i < 130000; i++) typ = Math.max(typ, Math.abs(seg[i] - seg[i - 1])); assert.ok(jump < typ, "click at the join"); assert.strictEqual(seg.length, x.length);
    });
    await test("full chain: hits the loudness target and peak limit for every preset; silent audio is refused", async () => {
      for (const [k, p] of Object.entries(PRESETS)) { const r = await runPipeline(new Float32Array(noisy), p, { dfn }); assert.ok(Math.abs(r.stats.output.lufs - p.loudness) < 0.3, `${k} ${r.stats.output.lufs}`); assert.ok(r.stats.output.truePeakDb <= -1.0, k); assert.strictEqual(r.audio.length, noisy.length); }
      await assert.rejects(runPipeline(new Float32Array(48000 * 3), PRESETS.podcast, { dfn }), (e) => e.code === "silent");
    });
  }
  console.log(`\n${passed} passed${skipped ? `, ${skipped} skipped` : ""}\n`);
})();
