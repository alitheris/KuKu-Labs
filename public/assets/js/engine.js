// engine.js — a thin, promise-based wrapper around the VoiceForge worker.
// The worker script is served by /api/engine/worker.js, which only responds
// for a signed-in account whose plan is active.

export const DEFAULT_LANGUAGE = "english_2026-04";

export const LANGUAGES = [
  { id: "english_2026-04", label: "English" },
  { id: "german", label: "German" },
  { id: "italian", label: "Italian" },
  { id: "portuguese", label: "Portuguese" },
  { id: "spanish", label: "Spanish" },
];

const HELPER_IDLE_MS = 3 * 60 * 1000; // extra copies of the engine are freed when no generation has needed them for this long

/**
 * How many copies of the engine may speak at once on this device (1 = only the main one). The engine runs on ONE CPU core, so a computer
 * with cores to spare speaks a long text several pieces at a time. Each copy holds its own model in memory: phones, tablets and small
 * machines keep to one.
 */
export function parallelLimit() {
  try {
    const ua = navigator.userAgent || "";
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return 1;
    let n = Math.min(4, Math.floor((navigator.hardwareConcurrency || 1) / 2));
    const mem = navigator.deviceMemory; // in GB, Chromium only ("8" means 8 or more)
    if (mem != null) n = Math.min(n, mem >= 8 ? 4 : mem >= 4 ? 2 : 1);
    return Math.max(1, n);
  } catch (e) {
    return 1;
  }
}

class Engine {
  constructor() {
    this.helpers = []; // extra copies (only on the main engine), see helpersFor()
    this._idle = 0;
    this.worker = null;
    this.ready = false;
    this.language = DEFAULT_LANGUAGE;
    this.voices = [];
    this.defaultVoice = null;
    this.sampleRate = 24000;
    this.customId = null; // which saved voice is currently loaded as "custom"
    this._booting = null;
    this._op = null; // the single in-flight operation { done, fail, onProgress, onAudio }
    this._pct = 0;
  }

  get alive() {
    return !!this.worker;
  }

  /** Loads the model (English unless `language` is given). Safe to call repeatedly — it returns the same promise. */
  start(onProgress, language) {
    if (this.ready) return Promise.resolve();
    if (this._booting) {
      this._booting.listeners.add(onProgress);
      if (onProgress) onProgress(this._pct);
      return this._booting.promise;
    }
    const listeners = new Set([onProgress]);
    const promise = new Promise((resolve, reject) => {
      this._spawn();
      this._op = {
        onProgress: (p) => listeners.forEach((fn) => fn && fn(p)),
        done: () => {
          this._booting = null;
          resolve();
        },
        fail: (e) => {
          this._booting = null;
          this.terminate();
          reject(e);
        },
        type: "load",
      };
      this.worker.postMessage({ type: "load", data: language ? { language } : undefined });
    });
    this._booting = { promise, listeners };
    return promise;
  }

  _spawn() {
    this.terminate();
    this.ready = false;
    this._pct = 0;
    this.worker = new Worker("/api/engine/worker.js");
    this.worker.onmessage = (e) => this._message(e.data);
    this.worker.onerror = (e) => {
      const message = e.message || "The voice engine couldn't start.";
      const op = this._op;
      this._op = null;
      if (op) op.fail(new Error(message));
    };
  }

  _message(m) {
    const op = this._op;
    switch (m.type) {
      case "load_progress":
        this._pct = Math.max(this._pct, m.pct);
        if (op && op.onProgress) op.onProgress(this._pct);
        break;
      case "voices_loaded":
        this.voices = m.voices || [];
        this.defaultVoice = m.defaultVoice || this.voices[0] || null;
        this.language = m.language || this.language;
        break;
      case "bundle_loaded":
        this.sampleRate = m.sampleRate || this.sampleRate;
        break;
      case "model_status":
        this.ready = true;
        if (op && op.type === "load") {
          this._op = null;
          op.done();
        }
        break;
      case "voice_encoded":
        if (op && op.type === "encode") {
          this._op = null;
          op.done(m.embedding);
        }
        break;
      case "voice_set":
        if (op && op.type === "setvoice") {
          this._op = null;
          op.done();
        }
        break;
      case "audio_chunk":
        if (op && op.type === "generate" && op.onAudio) op.onAudio(m.data, m.metrics || {});
        break;
      case "stream_ended":
        if (op && op.type === "generate") {
          this._op = null;
          op.done();
        }
        break;
      case "error": {
        this._op = null;
        if (op) op.fail(new Error(String(m.error || "The voice engine hit a problem.").replace(/^Error:\s*/, "")));
        break;
      }
    }
  }

  _run(type, message, hooks = {}) {
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(new Error("The voice engine isn't running."));
      this._op = { type, done: resolve, fail: reject, ...hooks };
      this.worker.postMessage(message);
    });
  }

  /** Switches the language bundle (downloads/compiles another model set). */
  async setLanguage(language, onProgress) {
    if (language === this.language && this.ready) return;
    this.ready = false;
    this.customId = null;
    this._pct = 0;
    await new Promise((resolve, reject) => {
      this._op = { type: "load", onProgress, done: resolve, fail: reject };
      this.worker.postMessage({ type: "set_language", data: { language } });
    });
  }

  /** Learns a voice from ~10 s of audio (Float32 @ 24 kHz). Returns its embedding. */
  encodeVoice(pcm, onProgress) {
    this._pct = 0;
    return this._run("encode", { type: "encode_voice", data: { audio: pcm } }, { onProgress });
  }

  /** Makes a saved cloned voice the active "custom" voice (skips if already loaded). */
  async useSaved(voice) {
    if (this.customId === voice.id) return;
    await this._run("setvoice", {
      type: "set_custom_embedding",
      data: { data: voice.embedding.data, shape: voice.embedding.shape },
    });
    this.customId = voice.id;
  }

  /** Marks that the freshly cloned voice is the one currently loaded. */
  noteCloned(id) {
    this.customId = id;
  }

  setParams({ temperature, gap }) {
    this.worker.postMessage({ type: "set_params", data: { temperature, gap } });
  }

  /** Speaks one chunk of text. `onAudio` receives Float32 pieces as they decode. */
  generate(text, voice, onAudio) {
    return this._run("generate", { type: "generate", data: { text, voice } }, { onAudio });
  }

  /** Cancels the running generation; the pending promise rejects immediately. */
  stop() {
    if (!this.worker) return;
    this.worker.postMessage({ type: "stop" });
    const op = this._op;
    this._op = null;
    if (op && op.fail) op.fail(new Error("cancelled"));
  }

  /**
   * Extra copies of this engine for one long generation, ready to speak `language` with the same voice and settings. They load the model
   * from the browser's cache (the main engine has already downloaded it), each in its own worker. Returns one promise per copy that
   * resolves once that copy is ready, or to null if it couldn't start (the generation then simply uses fewer copies).
   */
  helpersFor(count, { language, saved = null, params = null }) {
    clearTimeout(this._idle);
    while (this.helpers.length < count) this.helpers.push(new Engine());
    return this.helpers.slice(0, count).map(async (h) => {
      try {
        await h.start(null, language);
        if (h.language !== language) await h.setLanguage(language);
        if (saved) await h.useSaved(saved);
        if (params) h.setParams(params);
        return h;
      } catch (e) {
        h.terminate();
        this.helpers = this.helpers.filter((x) => x !== h);
        return null;
      }
    });
  }

  /** Stops whatever the extra copies are speaking (a cancel, or a generation that failed). */
  stopHelpers() {
    this.helpers.forEach((h) => { if (h._op && h._op.type === "generate") h.stop(); });
  }

  /** A generation is over: the extra copies stay loaded for a while (the next one starts quickly), then their memory is freed. */
  releaseHelpers() {
    this.stopHelpers();
    clearTimeout(this._idle);
    this._idle = setTimeout(() => this.dropHelpers(), HELPER_IDLE_MS);
  }

  dropHelpers() {
    clearTimeout(this._idle);
    const hs = this.helpers;
    this.helpers = [];
    hs.forEach((h) => h.terminate());
  }

  terminate() {
    this.dropHelpers();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.ready = false;
    this._booting = null;
    this._op = null;
    this.customId = null;
  }
}

export const engine = new Engine();
