// engine.js — a thin, promise-based wrapper around the VoiceForge worker.
// The worker script is served by /api/engine/worker.js, which only responds
// for a signed-in account whose plan is active.

export const LEGACY_ENGLISH = "english_2026-04"; // the older English model: clones made before the new one keep using it
export const POCKET18 = "english_18m_refl_2026-10"; // Kyutai's Pocket TTS 18.2M: the donated voices, and English cloning
export const POCKET18_REV = "9b874ef8e0be4a95a352a0fe0455e064e75404e0"; // the exact export of it (the worker pins the same one)
export let DEFAULT_LANGUAGE = POCKET18;

export const LANGUAGES = [
  { id: POCKET18, label: "English" },
  { id: "german", label: "German" },
  { id: "italian", label: "Italian" },
  { id: "portuguese", label: "Portuguese" },
  { id: "spanish", label: "Spanish" },
];

/** The label of a language id: both English ids (the new model and the older one) read "English". */
export const languageLabel = (id) => (id === POCKET18 || id === LEGACY_ENGLISH ? "English" : (LANGUAGES.find((l) => l.id === id) || { label: "" }).label);

/** Called with the site's settings: POCKET18=off in the site settings brings the older English model back for everything. */
export function configureEngine(config) {
  const id = config && config.pocket18 === false ? LEGACY_ENGLISH : POCKET18;
  LANGUAGES[0].id = id;
  DEFAULT_LANGUAGE = id;
  if (!engine.alive) engine.language = id;
}

class Engine {
  constructor() {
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

  /** Loads the model. Safe to call repeatedly — it returns the same promise. */
  start(onProgress) {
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
      this.worker.postMessage({ type: "load", data: { language: DEFAULT_LANGUAGE } });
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

  terminate() {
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
