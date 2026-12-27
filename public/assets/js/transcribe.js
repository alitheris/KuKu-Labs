// transcribe.js — what is said in a recording, and when, worked out on this device (whisper-worker.js). Cloning needs the words, so nobody
// has to type them. The recording is not uploaded.
export const WHISPER_VERSION = "1.9.6"; // the folder under /assets/vendor (a test checks it)
export const WHISPER_FILE = { name: "ggml-base-q5_1.bin", size: 59707625, sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898" };
export const WHISPER_HOSTS = ["https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/"];

let worker = null, loadP = null, next = 1;
const jobs = new Map();
const watchers = new Set();

function run(type, data = {}, transfer = []) {
  if (!worker) {
    worker = new Worker(new URL("./whisper-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: d }) => {
      if (d.type === "progress") return watchers.forEach((fn) => fn(d));
      const j = jobs.get(d.job);
      if (!j) return;
      jobs.delete(d.job);
      d.type === "done" ? j.resolve(d.result) : j.reject(new Error(d.message));
    };
    worker.onerror = (e) => { const all = [...jobs.values()]; jobs.clear(); freeTranscriber(); all.forEach((j) => j.reject(new Error(e.message || "Transcription couldn’t start."))); };
  }
  return new Promise((resolve, reject) => { const job = next++; jobs.set(job, { resolve, reject }); worker.postMessage({ type, job, ...data }, transfer); });
}

/** Downloads (once) and starts the transcriber. */
export async function loadTranscriber(onProgress) {
  if (onProgress) watchers.add(onProgress);
  try {
    if (!loadP) { const p = run("load", { file: WHISPER_FILE, hosts: WHISPER_HOSTS }); loadP = p; p.catch(() => { if (loadP === p) freeTranscriber(); }); }
    return await loadP;
  } finally { watchers.delete(onProgress); }
}
/** Gives its memory back: it is only needed while a voice is being made. */
export function freeTranscriber() { if (worker) worker.terminate(); worker = null; loadP = null; }

const utf8 = new TextDecoder();
/** Whisper's pieces ([start, end, probability, bytes as hex]) as words: a new word starts at a space. */
export function toWords(tokens) {
  const words = [];
  for (const [start, end, p, hx] of tokens) {
    const bytes = (hx.match(/../g) || []).map((h) => parseInt(h, 16));
    const last = words[words.length - 1];
    if (!last || bytes[0] === 0x20) words.push({ bytes, start, end, p: [p] });
    else { last.bytes.push(...bytes); last.end = end; last.p.push(p); }
  }
  return words.map((w) => ({ text: utf8.decode(new Uint8Array(w.bytes)).trim(), start: w.start, end: w.end, p: Math.min(...w.p) })).filter((w) => w.text);
}

/** The words of a mono 16 kHz recording: { language, text, words: [{ text, start, end, p }], confidence }. */
export async function transcribe(pcm, { language = "", onProgress } = {}) {
  await loadTranscriber(onProgress);
  const r = await run("transcribe", { pcm, language });
  const words = toWords(r.tokens);
  return { language: r.language, words, text: words.map((w) => w.text).join(" "), confidence: words.length ? words.reduce((a, w) => a + w.p, 0) / words.length : 0 };
}
