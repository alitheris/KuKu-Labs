// phonon.js — the fast built-in voices: Phonon, running in THIS browser (WebAssembly in a worker).
//
// No server and no API key. What is downloaded: the runtime (from this very site, /assets/vendor/phonon-<version>/), the voice model
// (Phonon 31M, Apache-2.0, from Hugging Face), once, then kept in the browser's cache, and — for each voice you actually use — its small voice
// file (from the Phonon voice catalog on Hugging Face, kept too). Nothing you type leaves your device.
//
// Loaded only when needed: nothing here runs, and nothing is downloaded, until someone presses Generate (or a device-made sample).
export const PHONON_VERSION = "0.4.0"; // must match the folder written by `npm run vendor:phonon` (a test checks it)
const BASE = `/assets/vendor/phonon-${PHONON_VERSION}/`;
// Settings:
//   quant "q8"   the smaller, faster weights
//   device "cpu" the documented default. WebGPU ("auto") can be faster on some desktops but not everywhere, so it is opt-in
//   threads 1    more threads need cross-origin-isolation headers (COOP/COEP) on the WHOLE site, which this site deliberately doesn't send
// (the text language, `lang`, comes from the voice: "en", "fr", "de", "es" or "pt")
/**
 * Which copy of the model to load. "f32" is the full-precision model (about 103 MB, the most natural-sounding); "q8" is the 8-bit copy
 * (about 65 MB, lighter and a little quicker). Computers get the full model; phones, tablets and devices with little memory keep the light one.
 */
export function quantFor(nav = typeof navigator === "undefined" ? {} : navigator) {
  try {
    const ua = nav.userAgent || "";
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1)) return "q8";
    if (nav.deviceMemory != null && nav.deviceMemory < 4) return "q8"; // (Chromium only: GB, "4" means 4 or more)
    return "f32";
  } catch (e) {
    return "q8";
  }
}
const OPTIONS = { quant: quantFor(), device: "cpu", threads: 1, cache: true };
const VOICE_CACHE = "kuku-phonon-voices-v1";
// A tiny WebAssembly module using one SIMD instruction: the runtime can't load in a browser that rejects it.
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

let libP = null; // import of the runtime's entry module
let hubP = null; // import of its Hugging Face resolver
let catalogP = null; // the model's file list (one small request)
let catalog = null; // { spec }
let loadP = null; // the model load in progress (so it never happens twice)
let loadLang = null; // the text language that load is for
let tts = null; // the loaded model
let loadedLang = null; // …and the language it was loaded for
let running = null; // the generation in progress: { abort }
const listeners = new Set();

const memo = (get, reset) => get().catch((e) => { reset(); throw e; });

/**
 * How far along a model download is (0…1) and a line to show, from the engine's progress report. The model's host doesn't always say how big
 * a file is, so without a total the bar still moves with every megabyte (easing towards the end) instead of sitting at 0% until it is done.
 */
export function loadProgress(p) {
  if (!p) return { fraction: 0, text: "Your model is loading…" };
  const f = p.cached && p.total ? 0.96 : p.total ? Math.min(0.96, p.loaded / p.total) : Math.min(0.94, 1 - Math.exp(-p.loaded / 26e6));
  return { fraction: f, text: f >= 0.85 ? "Almost ready…" : "Your model is loading…" };
}

export function friendlyError(e) {
  const m = String((e && e.message) || e || "");
  if (/simd/i.test(m)) return "This browser can’t run the fast voices (it needs WebAssembly SIMD).";
  if (/cannot reach the Hugging Face Hub|Failed to fetch|NetworkError|Load failed|HTTP 5\d\d/i.test(m)) return "Couldn’t reach the voice model host. Check your connection and try again.";
  if (/quota/i.test(m)) return "Your browser has no room to keep the voice model. Free some space and try again.";
  return `The fast voices couldn’t start: ${m.slice(0, 160)}`;
}

function summarize(files) {
  let loaded = 0, total = 0, unknown = false, cached = files.size > 0;
  for (const p of files.values()) {
    loaded += p.loaded || 0;
    if (p.total == null) unknown = true; else total += p.total;
    if (!p.cached) cached = false;
  }
  return { loaded, total: unknown ? null : total, cached };
}

/** A voice file's bytes: from this browser's cache if it has been used before, else fetched once and kept. */
async function voiceBytes(url) {
  let cache = null;
  try { cache = await caches.open(VOICE_CACHE); const hit = await cache.match(url); if (hit) return hit.arrayBuffer(); } catch (e) { cache = null; }
  const r = await fetch(url, { mode: "cors" });
  if (!r.ok) throw new Error(`the voice file couldn’t be fetched (HTTP ${r.status})`);
  const buf = await r.arrayBuffer();
  try { if (cache) await cache.put(url, new Response(buf.slice(0), { headers: { "content-type": "application/octet-stream" } })); } catch (e) { /* storage full: fine */ }
  return buf;
}

export const phonon = {
  /** Can this browser run it at all (WebAssembly SIMD and workers)? Checked up front so nothing is downloaded in vain. */
  supported() {
    try { return typeof Worker !== "undefined" && typeof WebAssembly === "object" && WebAssembly.validate(SIMD_PROBE); } catch (e) { return false; }
  },

  /** Where the voice model's files are (one small request to Hugging Face, remembered). */
  catalog() {
    if (catalog) return Promise.resolve(catalog);
    catalogP ||= memo(async () => {
      hubP ||= import(`${BASE}hub.js`);
      const { resolveHubModel, DEFAULT_MODEL } = await hubP;
      catalog = { spec: await resolveHubModel(DEFAULT_MODEL) };
      return catalog;
    }, () => { catalogP = null; hubP = null; });
    return catalogP;
  },

  isLoaded: (lang) => !!tts && (lang == null || loadedLang === lang),
  isLoading: () => !!loadP && !tts,
  isRunning: () => !!running,

  /**
   * Loads the model for a text language ("en", "fr", "de", "es", "pt"), once. Asking again while it loads (or after) returns the same load:
   * nothing is downloaded or started twice. Asking for another language swaps the model's language (the files are already kept, so it is quick).
   * onProgress({ loaded, total, cached }) reports real bytes (total is null when a size isn't known), never an invented percentage.
   */
  async load({ lang = "en", onProgress } = {}) {
    if (tts && loadedLang === lang) return;
    if (onProgress) listeners.add(onProgress);
    try {
      if (loadP && loadLang === lang) return await loadP;
      if (loadP) { try { await loadP; } catch (e) { /* that one failed: ours starts fresh below */ } if (tts && loadedLang === lang) return; }
      if (tts) { try { tts.dispose(); } catch (e) { /* gone */ } tts = null; loadedLang = null; } // another language: free the old one first (one model in memory)
      loadLang = lang;
      loadP = memo(async () => {
        const [{ PhononTTS }, cat] = await Promise.all([(libP ||= import(`${BASE}index.js`)), phonon.catalog()]);
        const files = new Map();
        const instance = await PhononTTS.load({
          ...OPTIONS,
          lang,
          model: cat.spec, // the answer we already have: the Hub isn't asked a second time
          onProgress: (p) => { files.set(p.file, p); const s = summarize(files); for (const l of listeners) l(s); },
        });
        if (instance.sampleRate !== 24000) { instance.dispose(); throw new Error(`unexpected sample rate ${instance.sampleRate}`); }
        tts = instance;
        loadedLang = lang;
      }, () => { loadP = null; loadLang = null; libP = null; });
      return await loadP;
    } finally { listeners.delete(onProgress); }
  },

  /** Makes a library voice available to the loaded model (its small file is fetched once and kept). Does nothing if it already is. */
  async ensureVoice({ id, url }) {
    if (!tts) throw new Error("The fast voice engine isn’t loaded yet.");
    if (tts.voices.includes(id)) return;
    await tts.addVoice(id, await voiceBytes(url));
  },

  /**
   * Speaks one piece of text, handing each 80 ms chunk of audio (mono Float32, 24 kHz) to onChunk as it is made.
   * Resolves with the runtime's stats ({ cancelled, firstAudioMs, totalMs, … }). One generation at a time.
   */
  async synth(text, { voice, temperature, signal } = {}, onChunk) {
    if (!tts) throw new Error("The fast voice engine isn’t loaded yet.");
    if (running) throw new Error("A voice is already being generated.");
    if (voice && !tts.voices.includes(voice)) throw new Error("That voice isn’t available.");
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal) signal.aborted ? ac.abort() : signal.addEventListener("abort", onAbort, { once: true });
    running = { abort: () => ac.abort() };
    try {
      const stream = tts.stream(text, { voice, temperature, signal: ac.signal });
      for await (const pcm of stream) onChunk(pcm);
      return await stream.done;
    } finally {
      running = null;
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  },

  /** A short sample made on the device, for browsers that can't play the official Ogg samples. Returns a WAV Blob. */
  async previewWav(text, { lang = "en", id, url } = {}) {
    await phonon.load({ lang });
    await phonon.ensureVoice({ id, url });
    const chunks = [];
    await phonon.synth(text, { voice: id }, (pcm) => chunks.push(pcm));
    const { concatPcm, encodeWav } = await libP;
    return encodeWav(concatPcm(chunks), 24000);
  },

  /** Stops the generation in progress (safe to call at any time). */
  stop() { if (running) running.abort(); },

  /** Frees the model's memory (sign-out, end of a free voice, plan ended). It is loaded again if needed. */
  dispose() {
    try { if (running) running.abort(); tts?.dispose(); } catch (e) { /* already gone */ }
    tts = null; loadedLang = null; loadP = null; loadLang = null; running = null; listeners.clear();
  },
};
