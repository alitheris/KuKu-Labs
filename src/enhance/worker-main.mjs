// worker-main.mjs — the Voice Enhancer's Web Worker. Bundled (scripts/build-enhancer.js) into
// public/assets/js/enhance/worker.js. It runs everything off the page's main thread.
//
//   main → worker   { type: "init", ortBase, modelBase }       load ONNX Runtime + the three networks
//                   { type: "run", pcm, options }               enhance a decoded recording (mono, 48 kHz)
//                   { type: "cancel" }
//   worker → main   { type: "load", pct }                       model download progress (0..1)
//                   { type: "ready" }
//                   { type: "progress", stage, pct }            analyze | enhance | polish | encode
//                   { type: "done", wav, stats, before, after }
//                   { type: "error", code, message }
import { DfnEnhancer } from "./dfn-core.mjs";
import { runPipeline, normalizeOptions } from "./pipeline.mjs";
import { wavEncode, FS } from "./dsp.mjs";

const MODELS = ["enc.onnx", "erb_dec.onnx", "df_dec.onnx"];
const CACHE = "kuku-enhancer-v1";
let dfn = null;
let cancelFlag = false;
const post = (m, transfer) => self.postMessage(m, transfer || []);

/** Fetches one model file with byte-level progress, and keeps it in the browser's cache for next time. */
async function getModel(url, onBytes) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); onBytes(b.length, b.length); return b; } } catch (e) { /* no cache: fine */ }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download the enhancer (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onBytes(got, total || got); }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  try { if (cache) await cache.put(url, new Response(out, { headers: { "content-type": "application/octet-stream" } })); } catch (e) { /* cache full: fine */ }
  return out;
}

async function init({ ortBase, modelBase }) {
  importScripts(ortBase + "ort.wasm.min.js"); // WebAssembly-only build of ONNX Runtime Web (small)
  const ort = self.ort;
  ort.env.wasm.wasmPaths = ortBase;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = "error";
  // all three files, progress reported as one number
  const sizes = [1954042, 3292397, 3340803], totalBytes = sizes.reduce((a, b) => a + b, 0), got = [0, 0, 0];
  const bytes = await Promise.all(MODELS.map((name, i) => getModel(modelBase + name, (g) => { got[i] = Math.min(g, sizes[i]); post({ type: "load", pct: got.reduce((a, b) => a + b, 0) / totalBytes }); })));
  const make = (b) => ort.InferenceSession.create(b, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  const [enc, erbDec, dfDec] = [await make(bytes[0]), await make(bytes[1]), await make(bytes[2])];
  dfn = new DfnEnhancer(ort, { enc, erbDec, dfDec });
  post({ type: "load", pct: 1 });
  post({ type: "ready" });
}

async function run({ pcm, options }) {
  cancelFlag = false;
  const o = normalizeOptions(options);
  try {
    const r = await runPipeline(pcm, o, {
      dfn,
      onProgress: (stage, pct) => post({ type: "progress", stage, pct }),
      cancelled: () => cancelFlag,
    });
    post({ type: "progress", stage: "encode", pct: 0.2 });
    const wav = wavEncode(r.audio, { bits: o.bits, sr: FS });
    post({ type: "done", wav, stats: r.stats, before: r.before, after: r.after }, [wav]);
  } catch (e) {
    post({ type: "error", code: e.code || (e.message === "cancelled" ? "cancelled" : "failed"), message: e.message });
  }
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === "cancel") { cancelFlag = true; return; }
  const job = m.type === "init" ? init(m) : m.type === "run" ? run(m) : null;
  if (job) job.catch((err) => post({ type: "error", code: "failed", message: String((err && err.message) || err) }));
};
