// neutts.js — the main voices: NeuTTS Mini 1 (by Neuphonic), running in THIS browser. It speaks, and it clones.
//
// No server and no API key. Downloaded once and kept: the engine (from this site), the voice model (about 79 MB) and, only for cloning, the
// voice encoder (49 MB). Each voice is a file of about 90 KB. What you type and what you upload never leave the device.
//
// The model files come from public copies on Hugging Face. Whoever runs a copy can't change what runs here: every file is checked against the
// SHA-256 Neuphonic published before it is used (model-files.js). The owner can add a copy of their own, tried first (NEUTTS_MODEL_URL).
import { ctx } from "./ctx.js";
import { isKept } from "./model-files.js";

export const NEUTTS_VERSION = "2.0.1"; // the folder under /assets/vendor (a test checks it)
export const NEUTTS_FILES = {
  backbone: { name: "neutts-backbone-q8_0.gguf", size: 54083840, sha256: "03385d49ed39ff33cb560cb996b4d687c2bd504d9f9cc4bc1e829ee6deb7c119" },
  decoder: { name: "neutts-decoder-q8_0.gguf", size: 24452704, sha256: "3d08dd4dc9ba827b15aa14dc6e3f84bf5fee78d72f4e70ceb204090025bdc72d" },
  encoder: { name: "neutts-voice-encoder-q8_0.gguf", size: 49207712, sha256: "716fae94ff76eabd4dca162e6b07f37f4c8b020478bf67ee84dc0b7f9a7a4f08" },
};
/** Public copies, each pinned to one revision. */
export const NEUTTS_HOSTS = [
  "https://huggingface.co/brevitech/neutts-mini-1-web/resolve/f543c7d1ea564f1ca48c5e79edaaa49ab7652832/",
  "https://huggingface.co/lunahr/neutts-mini-1-ungated/resolve/43e256bfa43f1f6d8e00427f716670acbc729819/",
];
/** The languages this build speaks (Chinese and Japanese need large dictionaries and are left out). */
export const NEUTTS_LANGS = { en: "English", "en-GB": "English (UK)", fr: "French", de: "German", es: "Spanish", pt: "Portuguese", it: "Italian", ko: "Korean" };
export const SR = 24000;
/** Bits of `warnings` after cloning. */
export const WARN = { SHORT: 1, LONG: 2, EDGE_NOISE: 4, TIMING: 8, TRANSCRIPT: 16, NOISY: 32, PHONE: 64, ECHO: 128 };

const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
/** A tiny module that uses the exception instructions the engine is built with (Chrome 95, Firefox 100, Safari 15.2). */
const EH_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 8, 1, 6, 0, 6, 64, 25, 11, 11]);

let worker = null;
let loadP = null;
let ready = false;
let jobs = new Map(); // job -> { resolve, reject, onProgress }
let nextJob = 1, nextSpeech = 1;
let speech = null; // { id, onAudio, onWord } of the speech being made
let progress = { loaded: 0, total: NEUTTS_FILES.backbone.size + NEUTTS_FILES.decoder.size, cached: false };
const watchers = new Set(); // everyone who shows how far the model is
const opening = new Map(); // share preparation between selection and Generate
const opened = new Map(); // voices the worker has seen since it started → the language each speaks

const tell = () => watchers.forEach((fn) => { try { fn(neutts.status()); } catch (e) { /* a screen that is gone */ } });
const hosts = () => [ctx.config && ctx.config.neuttsModelUrl, ...NEUTTS_HOSTS].filter(Boolean).map((h) => (h.endsWith("/") ? h : h + "/"));

function start() {
  if (worker) return;
  worker = new Worker(new URL("./neutts-worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    if (data.type === "audio") { if (speech && data.id === speech.id && speech.onAudio) speech.onAudio(data.pcm); return; }
    if (data.type === "word") { if (speech && data.id === speech.id && speech.onWord) speech.onWord(data); return; }
    if (data.type === "progress") {
      if (data.what === "encoder") { jobs.forEach((j) => j.onProgress && j.onProgress(data)); return; }
      progress = data; return tell();
    }
    const j = jobs.get(data.job);
    if (!j) return;
    jobs.delete(data.job);
    if (data.type === "done") j.resolve(data);
    else j.reject(Object.assign(new Error(data.message), { status: data.status }));
  };
  worker.onerror = (e) => crash(new Error(e.message || "The voice engine couldn’t start."));
}
function crash(err) {
  if (worker) worker.terminate();
  worker = null; ready = false; loadP = null; speech = null; opened.clear(); opening.clear();
  const waiting = jobs; jobs = new Map();
  waiting.forEach((j) => j.reject(err));
  tell();
}
function run(type, data = {}, { transfer = [], onProgress } = {}) {
  start();
  return new Promise((resolve, reject) => {
    const job = nextJob++;
    jobs.set(job, { resolve, reject, onProgress });
    worker.postMessage({ type, job, ...data }, transfer);
  });
}

export function friendlyNeuttsError(e) {
  const m = String((e && e.message) || e || "");
  if (/download|fetch|network|HTTP|connection/i.test(m)) return "The voice model couldn’t be downloaded. Check your connection and try again.";
  if (/memory|allocat|Out of bounds/i.test(m)) return "This device ran out of memory for the voice engine. Close other tabs and try again.";
  return `The voice engine couldn’t start: ${m.slice(0, 160)}`;
}

export const neutts = {
  supported() {
    try { return typeof Worker !== "undefined" && typeof WebAssembly === "object" && WebAssembly.validate(SIMD_PROBE) && WebAssembly.validate(EH_PROBE); } catch (e) { return false; }
  },
  isLoaded: () => ready,
  isLoading: () => !!loadP && !ready,
  /** Is the model already in this browser (so starting takes a second or two, not a download)? */
  async kept() { return (await isKept(NEUTTS_FILES.backbone)) && (await isKept(NEUTTS_FILES.decoder)); },
  /** { state: "idle" | "loading" | "ready", fraction, loaded, total, cached } */
  status() { return { state: ready ? "ready" : loadP ? "loading" : "idle", fraction: ready ? 1 : progress.total ? Math.min(1, progress.loaded / progress.total) : 0, ...progress }; },
  /** Calls fn(status) now and on every change. Returns the function that stops it. */
  watch(fn) { watchers.add(fn); fn(neutts.status()); return () => watchers.delete(fn); },

  /** Downloads and starts the engine, once. Safe to call any number of times, from anywhere. */
  load() {
    if (loadP) return loadP;
    const p = run("load", { hosts: hosts(), files: NEUTTS_FILES }).then(() => { ready = true; tell(); });
    loadP = p;
    p.catch((e) => { if (loadP === p) crash(e); });
    tell();
    return p;
  },

  /** Makes a voice available. voice: { id, mtv: ArrayBuffer, transcript, lang }, or { …, get: async () => ({ mtv, transcript, lang }) }. */
  async ensureVoice(voice) {
    await neutts.load();
    if (opened.has(voice.id)) return;
    if (opening.has(voice.id)) return opening.get(voice.id);
    const prepare = async () => {
      const v = voice.mtv ? voice : { ...voice, ...(await voice.get()) };
      await run("voice", { voice: { id: v.id, mtv: v.mtv, transcript: v.transcript, lang: v.lang } });
      opened.set(voice.id, v.lang);
    };
    const pending = prepare();
    opening.set(voice.id, pending);
    try { await pending; }
    finally { if (opening.get(voice.id) === pending) opening.delete(voice.id); }
  },

  /**
   * Speaks one piece of text (at most about 25 seconds of it). onAudio gets mono Float32 at 24 kHz as it is made, onWord { text, start, end }.
   * Resolves { cancelled, cut }.
   */
  async synth(text, { voice, seed = (Math.random() * 2 ** 32) >>> 0 }, onAudio, onWord) {
    await neutts.ensureVoice(voice);
    const id = nextSpeech++;
    speech = { id, onAudio, onWord };
    const say = () => run("speak", { id, voiceId: voice.id, text, lang: opened.get(voice.id), seed });
    try { return await say(); }
    catch (e) { if (!/isn’t loaded/.test(e.message)) throw e; opened.delete(voice.id); await neutts.ensureVoice(voice); return await say(); } // (many other voices were used since)
    finally { if (speech && speech.id === id) speech = null; }
  },
  /** Stops the speech in progress: nothing more of it is heard, and the engine is free after the piece it is on. */
  stop() { speech = null; if (worker) worker.postMessage({ type: "stop", before: nextSpeech }); },

  /** Downloads what only cloning needs (the voice encoder) ahead of time, without holding anything up. */
  prefetchCloning() { start(); worker.postMessage({ type: "prefetch", hosts: hosts(), files: NEUTTS_FILES }); },
  /** Makes a voice from a clip and its transcript. Resolves { mtv, warnings }. */
  async clone({ pcm, rate = SR, transcript, lang }, onProgress) {
    await neutts.load();
    return run("clone", { pcm, rate, transcript, lang }, { onProgress });
  },
  /** Frees its memory (sign-out). The files stay in the browser. */
  dispose() { crash(new Error("cancelled")); },
};
