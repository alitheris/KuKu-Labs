// tests/worker.test.js — run with `npm test`.
// Runs the real (patched) engine worker inside a Node VM with a mocked ONNX
// Runtime, network and Cache Storage. Verifies the parts KUKU Labs added:
// real progress, persistent caching, cloned-voice messages and cancel safety.

const vm = require("vm");
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const SRC = fs.readFileSync(path.join(__dirname, "..", "server", "engine", "inference-worker.js"), "utf8");

function makeCache() {
  const store = new Map();
  return {
    store,
    async open() {
      return {
        async match(u) { return store.has(u) ? store.get(u).clone() : undefined; },
        async put(u, r) { store.set(u, r); },
      };
    },
  };
}

function bytes(n) {
  const b = new Uint8Array(n);
  b.fill(7);
  return b;
}

const FILE_SIZES = {
  "text_conditioner_int8.onnx": 3_000_000,
  "flow_lm_main_int8.onnx": 9_000_000,
  "flow_lm_flow_int8.onnx": 1_000_000,
  "mimi_decoder_int8.onnx": 4_000_000,
  "mimi_encoder_int8.onnx": 5_000_000,
  "tokenizer.model": 100_000,
  "bos.npy": 2_000,
  "voices.bin": 300_000,
};

function boot(cache) {
  const out = [];
  const fetched = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, performance, Promise, Math, Date, JSON, Object, Array, Map, Set, Error, Number, String, Symbol,
    Float32Array, Int16Array, Uint8Array, BigInt64Array, ArrayBuffer, DataView, TextDecoder, TextEncoder, BigInt, isNaN, Response,
    navigator: { userAgent: "Chrome/120", platform: "Win32", hardwareConcurrency: 4, maxTouchPoints: 0 },
    caches: cache,
    postMessage: (m) => out.push(m),
    crossOriginIsolated: false,
    fetch: async (url) => {
      const name = url.split("/").pop();
      fetched.push(name);
      if (name === "bundle.json") {
        return new Response(JSON.stringify({
          sample_rate: 24000, samples_per_frame: 1920, latent_dim: 32, conditioning_dim: 1024, max_token_per_chunk: 50,
          predefined_voices: ["alba", "marius"], tokenizer_file: "tokenizer.model", bos_before_voice_file: "bos.npy",
          mimi_state_manifest: [], flow_lm_state_manifest: [],
        }));
      }
      if (!(name in FILE_SIZES)) return new Response("nope", { status: 404 });
      const size = FILE_SIZES[name];
      // Stream in 64 KB pieces so progress genuinely advances.
      let sent = 0;
      const stream = new ReadableStream({
        async pull(c) {
          await new Promise((r) => setTimeout(r, 3)); // behave like a real network
          if (sent >= size) return c.close();
          const n = Math.min(65536, size - sent);
          c.enqueue(bytes(n));
          sent += n;
        },
      });
      return new Response(stream, { headers: { "content-length": String(size) } });
    },
  };
  ctx.self = ctx;
  ctx.importScripts = (url) => {
    if (String(url).includes("onnxruntime")) {
      class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
      const session = (names) => ({
        inputNames: ["x"], outputNames: names || ["out"],
        run: async () => ({ out: { dims: [1, 10, 1024], data: new Float32Array(10 * 1024).fill(0.5) } }),
        release: async () => {},
      });
      ctx.ort = {
        env: { wasm: {} }, Tensor,
        InferenceSession: { create: async (src) => { assert.ok(src instanceof Uint8Array, "sessions are built from downloaded bytes"); return session(); } },
      };
    } else if (String(url).includes("sentencepiece")) {
      assert.strictEqual(String(url).split("?")[0], "/assets/vendor/sentencepiece.js", "tokenizer comes from our own origin");
      ctx.SentencePieceProcessor = class { async loadFromArrayBuffer() {} encodeIds() { return [1, 2, 3]; } };
    }
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  // The model maths is out of scope here — stub only what needs real tensors.
  ctx.parseVoiceStatesBin = () => ({ alba: {}, marius: {} });
  ctx.parseNpyFloat32 = () => ({});
  ctx.stateFromVoiceRecord = () => ({});
  ctx.buildVoiceConditionedState = async () => ({});
  return { ctx, out, fetched, send: (type, data) => ctx.self.onmessage({ data: { type, data } }) };
}

const until = async (fn, ms = 8000) => {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.stack || e.message}`); process.exitCode = 1; }
}

(async () => {
  console.log("\nEngine worker tests\n");
  const cache = makeCache();

  await test("first load reports smooth, monotonic progress from 0 to 100%", async () => {
    const w = boot(cache);
    w.send("load");
    await until(() => w.out.some((m) => m.type === "loaded"));
    const pcts = w.out.filter((m) => m.type === "load_progress").map((m) => m.pct);
    assert.ok(pcts.length > 8, `many progress updates (got ${pcts.length})`);
    for (let i = 1; i < pcts.length; i++) assert.ok(pcts[i] >= pcts[i - 1], "never goes backwards");
    assert.strictEqual(pcts[pcts.length - 1], 1);
    assert.ok(pcts.some((p) => p > 0.2 && p < 0.8), "has real in-between values");
    const v = w.out.find((m) => m.type === "voices_loaded");
    assert.deepStrictEqual(v.voices, ["alba", "marius"]);
    assert.ok(w.out.some((m) => m.type === "model_status" && m.status === "ready"));
    assert.ok(!w.out.some((m) => m.type === "error"), "no errors");
  });

  await test("model files are cached, so the next visit downloads nothing big", async () => {
    assert.ok(cache.store.size >= 6, `cached ${cache.store.size} files`);
    const w = boot(cache);
    w.send("load");
    await until(() => w.out.some((m) => m.type === "loaded"));
    const big = w.fetched.filter((n) => n.endsWith(".onnx") || n === "voices.bin" || n === "tokenizer.model");
    assert.deepStrictEqual(big, [], "all heavy files came from cache");
    assert.strictEqual(w.out.filter((m) => m.type === "load_progress").pop().pct, 1);
  });

  const w = boot(cache);
  w.send("load");
  await until(() => w.out.some((m) => m.type === "loaded"));

  await test("cloning returns the voice embedding so it can be saved", async () => {
    w.out.length = 0;
    w.send("encode_voice", { audio: new Float32Array(24000 * 5) });
    await until(() => w.out.some((m) => m.type === "voice_encoded"));
    const m = w.out.find((x) => x.type === "voice_encoded");
    assert.deepStrictEqual(m.embedding.shape, [1, 10, 1024]);
    assert.strictEqual(m.embedding.data.length, 10 * 1024);
    assert.ok(w.out.some((x) => x.type === "load_progress"), "encoder download reports progress too");
  });

  await test("a saved voice can be loaded back without the original audio", async () => {
    w.out.length = 0;
    w.send("set_custom_embedding", { data: new Float32Array(10 * 1024), shape: [1, 10, 1024] });
    await until(() => w.out.some((m) => m.type === "voice_set"));
    assert.strictEqual(w.out.find((m) => m.type === "voice_set").voiceName, "custom");
  });

  await test("cancel then regenerate: old loop stops, new one finishes cleanly, never concurrent", async () => {
    let running = 0, maxRunning = 0;
    const log = [];
    w.ctx.splitIntoBestSentences = () => ({ chunks: ["x"], framesAfterEos: 1 });
    w.ctx.runGenerationPipeline = async (voice, chunks, f, alive) => {
      const id = log.length + 1;
      log.push({ id, steps: 0 });
      running++; maxRunning = Math.max(maxRunning, running);
      for (let i = 0; i < 30 && alive(); i++) {
        await new Promise((r) => setTimeout(r, 15));
        log[id - 1].steps++;
        w.out.push({ type: "audio_chunk", gen: id });
      }
      running--;
    };
    w.out.length = 0;
    w.send("generate", { text: "hello", voice: "alba" });
    await new Promise((r) => setTimeout(r, 120));
    w.send("stop");
    w.send("generate", { text: "again", voice: "alba" });
    await until(() => w.out.filter((m) => m.type === "stream_ended").length >= 1);
    await new Promise((r) => setTimeout(r, 150));

    assert.strictEqual(maxRunning, 1, "never two loops at once");
    assert.ok(log[0].steps < 30, `first loop was cut short (${log[0].steps} steps)`);
    assert.strictEqual(log[1].steps, 30, "second loop ran to the end");
    assert.strictEqual(w.out.filter((m) => m.type === "stream_ended").length, 1, "exactly one 'ended' — for the new run");
    const ended = w.out.findIndex((m) => m.type === "stream_ended");
    assert.ok(!w.out.slice(ended + 1).some((m) => m.type === "audio_chunk"), "nothing after it ends");
  });

  await test("a normal generation still reports ended exactly once", async () => {
    w.out.length = 0;
    w.send("generate", { text: "hi", voice: "alba" });
    await until(() => w.out.some((m) => m.type === "stream_ended"));
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(w.out.filter((m) => m.type === "stream_ended").length, 1);
  });

  console.log(`\n${passed} passed${process.exitCode ? " — with failures" : ""}\n`);
})();
