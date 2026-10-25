// tests/pocket18.test.js — the Pocket TTS 18.2M engine profile, run against stand-in models that ENFORCE the real model's interface
// (the input and output names, types and shapes from the ONNX files' own description). It proves the plumbing and the rules; only listening
// proves how it sounds.
const vm = require("vm");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SRC0 = fs.readFileSync(path.join(__dirname, "..", "server", "engine", "inference-worker.js"), "utf8");
const BASE = "https://huggingface.co/maxime/pocket-tts-18m-onnx/resolve/9b874ef8e0be4a95a352a0fe0455e064e75404e0/english_18m_refl_2026-10/";
const FILES = ["text_conditioner.onnx", "flow_lm_main_int8.onnx", "flow_lm_flow.onnx", "mimi_decoder.onnx", "mimi_encoder.onnx", "tokenizer.model", "bos_before_voice.npy"];
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

function npy(values) { // a real .npy file: float32, shape (n,)
  const h = `{'descr': '<f4', 'fortran_order': False, 'shape': (${values.length},), }`;
  const pad = 64 - ((10 + h.length + 1) % 64);
  const header = Buffer.from(h + " ".repeat(pad % 64) + "\n", "latin1");
  const head = Buffer.alloc(10); head.write("\x93NUMPY", 0, "latin1"); head[6] = 1; head[7] = 0; head.writeUInt16LE(header.length, 8);
  return new Uint8Array(Buffer.concat([head, header, Buffer.from(new Float32Array(values).buffer)]));
}
const MOCK = Object.fromEntries(FILES.map((n) => [n, n === "bos_before_voice.npy" ? npy(new Array(512).fill(0.25)) : new Uint8Array(Buffer.concat([Buffer.from(`MODEL:${n}:`), Buffer.alloc(20000, 7)]))]));
// the worker pins each file's real SHA-256; the stand-ins have their own, so the test swaps those in (the checksum check itself is tested below)
let SRC = SRC0;
for (const n of FILES) { const m = new RegExp(`"${n.replace(".", "\\.")}": "([0-9a-f]{64})"`).exec(SRC0); assert.ok(m, "the worker pins " + n); SRC = SRC.replace(m[1], sha(MOCK[n])); }

function makeCache() { const store = new Map(); return { store, async open() { return { async match(u) { return store.has(u) ? store.get(u).clone() : undefined; }, async put(u, r) { store.set(u, r); }, async delete(u) { return store.delete(u); } }; } }; }

class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
const T = (type, data, dims) => new Tensor(type, data, dims);
const must = (c, msg) => { if (!c) throw new Error("INTERFACE: " + msg); };
const STATE_SHAPES = { state_step: [1], state_upsample_1: [1, 128, 16], state_conv_14: [1, 128, 2], state_convtr_15: [1, 128, 6], state_conv_16: [1, 128, 2], state_convtr_17: [1, 64, 5], state_conv_18: [1, 64, 2], state_convtr_19: [1, 32, 4], state_conv_20: [1, 32, 2], state_conv_21: [1, 32, 2] };
for (let i = 0; i < 12; i++) STATE_SHAPES[`state_window_${i}`] = [2, 1, 50, 4, 32];

/** opts: eosAt (the step where the end-of-speech score rises), nanUnlessNanFilled, alwaysNan */
function boot(cache, opts = {}) {
  const out = [], fetched = [], log = { ar: [], prefill: [], flow: [], decode: [], noise: [] };
  let arStep = 0;
  const sessionFor = (marker) => {
    const dims = (t) => t.dims.slice();
    if (marker === "text_conditioner.onnx") return { inputNames: ["token_ids"], outputNames: ["embeddings"], release: async () => {}, run: async (f) => { must(f.token_ids.type === "int64" && f.token_ids.dims.length === 2, "token_ids"); return { embeddings: T("float32", new Float32Array(f.token_ids.dims[1] * 512).fill(0.01), [1, f.token_ids.dims[1], 512]) }; } };
    if (marker === "mimi_encoder.onnx") return { inputNames: ["audio"], outputNames: ["conditioning"], release: async () => {}, run: async (f) => { must(f.audio.dims.length === 3 && f.audio.dims[1] === 1, "audio [1,1,samples]"); must(f.audio.dims[2] % 1920 === 0, `audio must be a whole number of 1920-sample blocks (got ${f.audio.dims[2]})`); const fr = Math.ceil(f.audio.dims[2] / 1920); return { conditioning: T("float32", new Float32Array(fr * 512).fill(0.02), [1, fr, 512]) }; } };
    if (marker === "flow_lm_flow.onnx") return { inputNames: ["c", "x"], outputNames: ["latent"], release: async () => {}, run: async (f) => { must(Object.keys(f).sort().join() === "c,x", "flow takes ONLY c and x, got " + Object.keys(f)); must(f.c.dims.join() === "1,64" && f.x.dims.join() === "1,32", "c [1,64], x [1,32]"); log.flow.push(Object.keys(f)); log.noise.push(...f.x.data); return { latent: T("float32", Float32Array.from(f.x.data, (v) => v * 0.9), [1, 32]) }; } };
    if (marker === "flow_lm_main_int8.onnx") return { inputNames: [], outputNames: [], release: async () => {}, run: async (f) => {
      must(f.sequence.type === "float32" && f.sequence.dims.length === 3 && f.sequence.dims[2] === 32, "sequence [1,seq,32]");
      must(f.text_embeddings.dims.length === 3 && f.text_embeddings.dims[2] === 512, "text_embeddings [1,text,512] (got last dim " + f.text_embeddings.dims[2] + ")");
      must(f.state_offset.type === "int64" && f.state_offset.dims.join() === "1", "state_offset int64 [1]");
      for (let k = 0; k < 8; k++) { const c = f[`state_cache_${k}`]; must(c && c.dims.length === 5 && c.dims[0] === 2 && c.dims[1] === 1 && c.dims[3] === 8 && c.dims[4] === 64, `state_cache_${k} [2,1,len,8,64]`); }
      const L = f.state_cache_0.dims[2], off = Number(f.state_offset.data[0]), add = f.sequence.dims[1] + f.text_embeddings.dims[1];
      must(L > 0, "the cache is EMPTY: the model writes into a buffer that must be allocated up front (the voice prompt + the text + the frames to make)");
      for (let k = 1; k < 8; k++) must(f[`state_cache_${k}`].dims[2] === L, "every layer's cache has the same length");
      must(off + add <= L, `the cache is too small: position ${off} + ${add} new > length ${L}`);
      if (off === 0) must(f.state_cache_0.data.every((x) => x === 0) && f.state_cache_7.data.every((x) => x === 0), "the cache must start zero-filled");
      log.cacheLen = L; log.cacheUse = Math.max(log.cacheUse | 0, off + add); const len = off + add;
      const isAr = f.sequence.dims[1] === 1 && f.text_embeddings.dims[1] === 0;
      if (isAr) log.ar.push({ nanStart: Number.isNaN(f.sequence.data[0]) }); else { log.prefill.push({ seq: f.sequence.dims[1], text: f.text_embeddings.dims[1] }); arStep = 0; }
      const eos = isAr ? (arStep++ >= (opts.eosAt == null ? 9 : opts.eosAt) ? 0 : -5) : -5;
      const o = { conditioning: T("float32", new Float32Array(64).fill(0.1), [1, 64]), eos_logit: T("float32", new Float32Array([eos]), [1, 1]), out_state_offset: T("int64", BigInt64Array.from([BigInt(len)]), [1]) };
      for (let k = 0; k < 8; k++) o[`out_state_cache_${k}`] = T("float32", new Float32Array(2 * L * 8 * 64), [2, 1, L, 8, 64]); // (the same buffer, written into)
      return o; } };
    if (marker === "mimi_decoder.onnx") return { inputNames: [], outputNames: ["audio"], release: async () => {}, run: async (f) => {
      must(f.latent.dims.length === 3 && f.latent.dims[2] === 32, "latent [1,frames,32]");
      for (const [name, shape] of Object.entries(STATE_SHAPES)) { must(f[name] && f[name].dims.join() === shape.join(), `${name} must be [${shape}] (got ${f[name] && f[name].dims})`); }
      must(f.state_step.type === "int64", "state_step int64");
      if (opts.throwNumber) throw 59968200; const n = f.latent.dims[1]; log.decode.push(n);
      const bad = opts.alwaysNan || (opts.nanUnlessNanFilled && f.state_step.data[0] === 0n && !Number.isNaN(f.state_window_0.data[0])); // (only the very first decode depends on how the windows started)
      const o = { audio: T("float32", new Float32Array(n * 1920).fill(bad ? NaN : 0.1), [1, 1, n * 1920]), out_state_step: T("int64", BigInt64Array.from([f.state_step.data[0] + BigInt(n)]), [1]) };
      for (const [name, shape] of Object.entries(STATE_SHAPES)) if (name !== "state_step") o[`out_${name}`] = T("float32", new Float32Array(shape.reduce((a, b) => a * b, 1)), shape);
      return o; } };
    throw new Error("unknown model " + marker);
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, performance, Promise, Math, Date, JSON, Object, Array, Map, Set, Error, Number, String, Symbol, Float32Array, Int16Array, Uint8Array, BigInt64Array, ArrayBuffer, DataView, TextDecoder, TextEncoder, BigInt, isNaN, Response, ReadableStream, RegExp, parseInt, parseFloat,
    navigator: { userAgent: "Chrome/120", platform: "Win32", hardwareConcurrency: 4, maxTouchPoints: 0 }, caches: cache, crypto: crypto.webcrypto, postMessage: (m) => out.push(m), crossOriginIsolated: false,
    fetch: async (url) => {
      const name = String(url).split("/").pop(); fetched.push(String(url));
      if (!String(url).startsWith(BASE) || !MOCK[name]) return new Response("nope", { status: 404 });
      const b = opts.tamper === name ? Buffer.concat([Buffer.from(MOCK[name]), Buffer.from("x")]) : Buffer.from(MOCK[name]);
      return new Response(b, { headers: { "content-length": String(b.length) } });
    },
  };
  ctx.self = ctx;
  ctx.importScripts = (url) => {
    if (String(url).includes("onnxruntime")) ctx.ort = { env: { wasm: {} }, Tensor, InferenceSession: { create: async (bytes) => sessionFor(Buffer.from(bytes).toString("latin1").slice(6, 40).split(":")[0] === "" ? "" : Buffer.from(bytes).toString("latin1").split(":")[1]) } };
    else if (String(url).includes("sentencepiece")) ctx.SentencePieceProcessor = class { async loadFromArrayBuffer() {} encodeIds(t) { return Array.from({ length: String(t).split(/\s+/).filter(Boolean).length * 2 }, (_, i) => i + 1); } decodeIds(ids) { return ids.map(String).join(" "); } };
  };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  const send = (type, data) => ctx.onmessage({ data: { type, data } });
  const until = async (cond, ms = 5000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error("timed out; last messages: " + JSON.stringify(out.slice(-3).map((m) => m.type + ":" + (m.error || m.status || "")))); await new Promise((r) => setTimeout(r, 4)); } };
  return { out, fetched, log, send, until, ctx };
}
async function ready(opts) { const cache = makeCache(), w = boot(cache, opts); w.send("load", { language: "english_18m_refl_2026-10" }); await w.until(() => w.out.some((m) => m.type === "loaded" || m.type === "error")); w.cache = cache; return w; }
async function speak(w, text) {
  const mark = w.out.length; w.send("generate", { text, voice: "custom" });
  await w.until(() => w.out.slice(mark).some((m) => m.type === "stream_ended" || m.type === "error"));
  const msgs = w.out.slice(mark); const err = msgs.find((m) => m.type === "error");
  return { err: err && err.error, samples: msgs.filter((m) => m.type === "audio_chunk").reduce((n, m) => n + m.data.length, 0), chunks: msgs.filter((m) => m.type === "audio_chunk").length };
}
async function withVoice(w, seconds = 4) { w.send("encode_voice", { audio: new Float32Array(24000 * seconds).fill(0.1) }); await w.until(() => w.out.some((m) => m.type === "voice_encoded" || m.type === "error")); return w.out.find((m) => m.type === "voice_encoded"); }

let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.stack || e.message).split("\n").slice(0, 3).join("\n    ")); } }

(async () => {
  console.log("\nPocket TTS 18M engine tests\n");
  await test("it loads exactly the pinned files from the pinned commit: no bundle.json, no 34 MB voices.bin", async () => {
    const w = await ready(); assert.ok(!w.out.some((m) => m.type === "error"), JSON.stringify(w.out.find((m) => m.type === "error")));
    assert.deepStrictEqual([...new Set(w.fetched.map((u) => u.split("/").pop()))].sort(), [...FILES].sort());
    assert.ok(w.fetched.every((u) => u.startsWith(BASE)), "every request goes to the one pinned commit");
    const b = w.out.find((m) => m.type === "bundle_loaded"), v = w.out.find((m) => m.type === "voices_loaded");
    assert.deepStrictEqual([b.sampleRate, [...v.voices], b.language], [24000, [], "english_18m_refl_2026-10"]);
  });
  await test("progress goes up and never back, ending at 100%", async () => {
    const w = await ready(); const p = w.out.filter((m) => m.type === "load_progress").map((m) => m.pct);
    assert.ok(p.length >= 3 && p.every((x, i) => i === 0 || x >= p[i - 1]) && p[p.length - 1] === 1, p.join(","));
  });
  await test("a file that isn't the pinned one is refused and never kept (checksum)", async () => {
    const cache = makeCache(), w = boot(cache, { tamper: "mimi_decoder.onnx" }); w.send("load", { language: "english_18m_refl_2026-10" });
    await w.until(() => w.out.some((m) => m.type === "error" || m.type === "loaded"));
    const e = w.out.find((m) => m.type === "error"); assert.ok(e && /mimi_decoder\.onnx didn't match its checksum/.test(e.error), JSON.stringify(e));
    assert.ok(![...cache.store.keys()].some((u) => u.endsWith("mimi_decoder.onnx")), "the bad file was not cached");
  });
  await test("a voice learned from audio gets the BOS prompt in front, then speech comes out in whole frames", async () => {
    const w = await ready(); const v = await withVoice(w, 4);
    assert.deepStrictEqual(v.embedding.shape, [1, 50, 512], "4 s of audio = 50 voice frames of 512");
    assert.deepStrictEqual(w.log.prefill[0], { seq: 0, text: 1 + 50 }, "BOS + the voice are one prompt");
    const r = await speak(w, "Hello there friend."); assert.ok(!r.err, r.err);
    assert.ok(r.samples > 0 && r.samples % 1920 === 0 && !w.out.some((m) => m.type === "audio_chunk" && m.data.some((x) => x !== x)));
  });
  await test("every flow step takes ONLY c and x (one step, no s and t) and the first latent is NaN (the model's own start marker)", async () => {
    const w = await ready(); await withVoice(w); const r = await speak(w, "Hello there friend."); assert.ok(!r.err, r.err);
    assert.ok(w.log.flow.length > 5 && w.log.flow.every((k) => k.join() === "c,x")); assert.strictEqual(w.log.ar[0].nanStart, true);
  });
  await test("end of speech: the score must pass −1.0 and the step must be at least 6; then 5 more frames for a short text, 3 for a long one", async () => {
    let w = await ready({ eosAt: 9 }); await withVoice(w); let r = await speak(w, "Hello there friend.");
    assert.strictEqual(r.samples / 1920, 9 + 5 + 1, "short text: 15 frames"); // the score rises at step 9, then 5 more
    w = await ready({ eosAt: 9 }); await withVoice(w); r = await speak(w, "This is a much longer sentence of words.");
    assert.strictEqual(r.samples / 1920, 9 + 3 + 1, "long text: 13 frames");
    w = await ready({ eosAt: 0 }); await withVoice(w); r = await speak(w, "Hello there friend.");
    assert.strictEqual(r.samples / 1920, 6 + 5 + 1, "a score that is high from the start still waits for step 6");
  });
  await test("a voice that never says it is done is stopped at the model's own limit: tokens ÷ 3 per second + 2 s, at 12.5 frames a second", async () => {
    const w = await ready({ eosAt: 9999 }); await withVoice(w); const r = await speak(w, "Hello there friend.");
    const tokens = 3 * 2 + 0; // the stand-in tokenizer makes 2 tokens a word; the sentence gets its full stop but no new words
    assert.strictEqual(r.samples / 1920, Math.ceil((tokens / 3 + 2) * 12.5), "stopped at the limit");
  });
  await test("the Calmness setting maps to this model's own temperature: the default 0.7 gives the recommended 0.3 (noise spread √0.3)", async () => {
    const w = await ready({ eosAt: 40 }); await withVoice(w); await speak(w, "Hello there friend."); const n = w.log.noise;
    const sd = Math.sqrt(n.reduce((a, b) => a + b * b, 0) / n.length); assert.ok(Math.abs(sd - Math.sqrt(0.3)) < 0.08, `spread ${sd.toFixed(3)} vs ${Math.sqrt(0.3).toFixed(3)}`);
    w.send("set_params", { temperature: 0.35 }); w.log.noise.length = 0; await speak(w, "Hello there friend."); const m = w.log.noise, sd2 = Math.sqrt(m.reduce((a, b) => a + b * b, 0) / m.length);
    assert.ok(sd2 < sd * 0.85, "a calmer setting means less noise");
  });
  await test("SAFETY NET: if the first audio comes out as NaN the decoder is started again with NaN-filled windows, once, with nothing played from the failed try", async () => {
    const w = await ready({ nanUnlessNanFilled: true }); await withVoice(w); const r = await speak(w, "Hello there friend.");
    assert.ok(!r.err && r.samples > 0, "it recovered: " + r.err); assert.ok(!w.out.some((m) => m.type === "audio_chunk" && m.data.some((x) => x !== x)), "no NaN ever reached the player");
  });
  await test("…and if it is NaN even then, it stops with a clear error, not a loop", async () => {
    const w = await ready({ alwaysNan: true }); await withVoice(w); const r = await speak(w, "Hello there friend."); assert.ok(/NAN_AUDIO/.test(r.err || ""), r.err); assert.strictEqual(r.samples, 0);
  });
  await test("REAL-MODEL RULE: the cache is a fixed, zero-filled buffer with room for the voice prompt + one piece of text + its speech frames, and nothing is ever written past its end", async () => {
    const w = await ready({ eosAt: 9999 }); await withVoice(w, 4); const r = await speak(w, "Hello there friend, how are you today?"); assert.ok(!r.err, r.err);
    assert.strictEqual(w.log.cacheLen, (1 + 50) + 96 + 432 + 8, "voice prompt + text + frames + a little spare");
    assert.ok(w.log.cacheUse <= w.log.cacheLen && w.log.cacheUse > 51, "it used part of it: " + w.log.cacheUse);
  });
  await test("REAL-MODEL RULE: the voice encoder gets whole blocks of 1920 samples: a 10.5 s recording is trimmed, and a recording shorter than one block is padded (this was the model error 59968200)", async () => {
    let w = await ready(); let v = await withVoice(w, 10.5); assert.ok(!w.out.some((m) => m.type === "error"), JSON.stringify(w.out.find((m) => m.type === "error")));
    assert.deepStrictEqual([...v.embedding.shape], [1, 131, 512], "251,520 samples = 131 blocks");
    assert.ok(!(await speak(w, "Hello there friend.")).err);
    w = await ready(); w.send("encode_voice", { audio: new Float32Array(1200) }); await w.until(() => w.out.some((m) => m.type === "voice_encoded" || m.type === "error"));
    assert.deepStrictEqual([...w.out.find((m) => m.type === "voice_encoded").embedding.shape], [1, 1, 512]);
  });
  await test("a model that fails with only a NUMBER is reported in words (never a bare number like 59968200)", async () => {
    const w = await ready({ throwNumber: true }); await withVoice(w); const r = await speak(w, "Hello there friend.");
    assert.ok(/internal error \(code 59968200\)/.test(r.err || "") && r.err !== "59968200", r.err);
  });
  await test("the older engine is untouched: a plain 'load' still starts the old default language and asks for its own bundle.json", async () => {
    const cache = makeCache(), w = boot(cache); const urls = [];
    const f = w.ctx.fetch; w.ctx.fetch = async (u) => { urls.push(String(u)); return String(u).endsWith("bundle.json") ? new Response(JSON.stringify({ sample_rate: 24000, samples_per_frame: 1920, latent_dim: 32, conditioning_dim: 1024, tokenizer_file: "tokenizer.model", mimi_state_manifest: [], flow_lm_state_manifest: [] })) : f(u); };
    w.send("load"); await w.until(() => urls.length > 0);
    assert.ok(urls[0].includes("KevinAHM/pocket-tts-web") && urls[0].endsWith("/onnx/english_2026-04/bundle.json"), urls[0]);
  });
  console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}\n`); process.exit(failed ? 1 : 0);
})();
