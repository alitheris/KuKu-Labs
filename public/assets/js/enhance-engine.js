// enhance-engine.js — the page's side of the Voice Enhancer: reading audio files, and driving the worker.
// Nothing here ever uploads audio: it is decoded, enhanced and encoded on the person's own device.

const ORT_VERSION = "1.18.0"; // the same ONNX Runtime the voice engine uses, so the browser reuses its cached copy
const ortBase = () => window.__KUKU_ORT_BASE || `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
export const SAMPLE_RATE = 48000;

export class ReadError extends Error {}

/** The enhancer's ready-made settings (shared by the Voice Enhancer and the Voice Editor). */
export const PRESETS = {
  podcast: { label: "Podcast — recommended", strength: 100, clarity: 60, deEss: 40, leveler: "medium", loudness: "-16", hum: "auto" },
  interview: { label: "Interview / several voices", strength: 90, clarity: 40, deEss: 40, leveler: "strong", loudness: "-16", hum: "auto" },
  noisy: { label: "Noisy place", strength: 100, clarity: 50, deEss: 50, leveler: "medium", loudness: "-16", hum: "auto" },
  voiceover: { label: "Voice-over / narration", strength: 85, clarity: 70, deEss: 60, leveler: "light", loudness: "-16", hum: "auto" },
  gentle: { label: "Light touch", strength: 60, clarity: 30, deEss: 30, leveler: "light", loudness: "-16", hum: "auto" },
};

/** Duration from the file's metadata alone — instant, no decoding. null when the browser can't tell. */
export function probeDuration(file) {
  return new Promise((resolve) => {
    const a = document.createElement("audio");
    a.preload = "metadata";
    const url = URL.createObjectURL(file);
    const done = (v) => { clearTimeout(timer); URL.revokeObjectURL(url); a.removeAttribute("src"); resolve(v); };
    const timer = setTimeout(() => done(null), 8000);
    a.onloadedmetadata = () => done(isFinite(a.duration) && a.duration > 0 ? a.duration : null);
    a.onerror = () => done(null);
    a.src = url;
  });
}

/** Decodes any audio (or the sound of a video) to mono, 48 kHz, Float32 — what the enhancer works on. */
export async function decodeToMono48k(file) {
  const bytes = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  let audio;
  try {
    audio = await new Promise((res, rej) => ctx.decodeAudioData(bytes, res, rej)); // both the promise and callback forms work everywhere
  } catch (e) {
    throw new ReadError("We couldn't read this file. Try a WAV, MP3, M4A, FLAC or OGG recording, or a video with sound.");
  }
  if (!audio.length) throw new ReadError("This file has no audio in it.");
  if (audio.sampleRate !== SAMPLE_RATE) {
    // some browsers keep the file's own rate: resample with the browser's high-quality resampler
    const off = new OfflineAudioContext(1, Math.ceil(audio.duration * SAMPLE_RATE), SAMPLE_RATE);
    const src = off.createBufferSource();
    src.buffer = audio;
    src.connect(off.destination);
    src.start();
    audio = await off.startRendering();
  }
  const n = audio.length, ch = audio.numberOfChannels, out = new Float32Array(n);
  if (ch === 1) out.set(audio.getChannelData(0));
  else for (let c = 0; c < ch; c++) { const d = audio.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ch; }
  return { pcm: out, seconds: n / SAMPLE_RATE };
}

export class EnhanceEngine {
  constructor() { this.worker = null; this.ready = false; this.loading = null; }

  /** Starts the worker and downloads the model (about 8.6 MB, once — then it's cached by the browser). */
  load(onProgress) {
    if (this.ready) return Promise.resolve();
    if (this.loading) return this.loading;
    this.loading = new Promise((resolve, reject) => {
      const w = new Worker("/assets/js/enhance/worker.js");
      this.worker = w;
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === "load") onProgress && onProgress(m.pct);
        else if (m.type === "ready") { this.ready = true; resolve(); }
        else if (m.type === "error") reject(new Error(m.message));
      };
      w.onerror = (e) => reject(new Error(e.message || "The enhancer couldn't start."));
      w.postMessage({ type: "init", ortBase: ortBase(), modelBase: new URL("/assets/models/dfn3/", location.href).href });
    }).catch((err) => { this.terminate(); throw err; });
    return this.loading;
  }

  /** Enhances `pcm` (transferred to the worker). Resolves with { wav, stats, before, after }. */
  run(pcm, options, onProgress) {
    return new Promise((resolve, reject) => {
      const w = this.worker;
      if (!w || !this.ready) return reject(new Error("The enhancer isn't loaded."));
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === "progress") onProgress && onProgress(m.stage, m.pct);
        else if (m.type === "done") resolve(m);
        else if (m.type === "error") reject(Object.assign(new Error(m.message), { code: m.code }));
      };
      w.onerror = (e) => reject(new Error(e.message || "The enhancer stopped unexpectedly."));
      w.postMessage({ type: "run", pcm, options }, [pcm.buffer]);
    });
  }

  cancel() { if (this.worker) this.worker.postMessage({ type: "cancel" }); }

  terminate() {
    if (this.worker) this.worker.terminate();
    this.worker = null; this.ready = false; this.loading = null;
  }
}
