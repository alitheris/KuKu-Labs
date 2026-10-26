// state.js — Studio state that survives switching tools (and leaving/returning).
import { DEFAULT_LANGUAGE } from "./engine.js";

export const MAX_CHARS = 10000; // per on-device generation with a plan (the free voice has its own, smaller limit from the server: 5,000)

export const TOOLS = [
  { id: "tts", label: "Text to Speech", desc: "Turn any text into lifelike speech.", live: true },
  { id: "clone", label: "Voice Cloning", desc: "Create a digital voice from a short sample.", live: true },
  { id: "enh", label: "Voice Enhancer", desc: "Studio-grade clean-up: noise, echo, volume and loudness.", live: true },
  { id: "thumb", label: "Thumbnail Generator", desc: "Create eye-catching YouTube thumbnails from one idea." },
  { id: "editor", label: "Voice Editor", desc: "A multitrack studio: arrange, trim, clean up and export your voices.", live: true },
  { id: "script", label: "Script Writer", desc: "Write scripts for video, audio and ads." },
];

export const GRADS = [
  "linear-gradient(135deg,#a8c0ff,#ffc3d8)",
  "linear-gradient(135deg,#1d1d1f,#6e6e73)",
  "linear-gradient(135deg,#ffd6a5,#ffadad)",
  "linear-gradient(135deg,#b5ead7,#a0c4ff)",
  "linear-gradient(135deg,#e2d1f9,#f7c8e0)",
  "linear-gradient(135deg,#d4a373,#8d6e63)",
];
export const CLONE_GRAD = "linear-gradient(135deg,#a0c4ff,#0066FF)";

export const S = {
  tool: "tts",
  fastError: "", // why the voice model could not be loaded (a message), else ""
  text: "Welcome to KUKU Labs. Write anything here and turn it into natural speech.",
  speed: 1,
  calm: 40,
  voice: null, // { kind: "builtin", name } | { kind: "cloned", id }
  cloned: [], // saved cloned voices for this account
  results: [], // generated voices, newest first
  restoredFor: null, // whose saved generations have been put back (see saved-results.js)
  language: DEFAULT_LANGUAGE, // the language chosen on the Text to Speech screen
  phononOff: false, // the fast voices couldn't start in this session: classic voices are used instead
  clone: { name: "", file: null, consent: false, language: DEFAULT_LANGUAGE },
  busy: false,
  trialDone: false, // the one free voice has been generated in this session
};

export function resetForUser() {
  S.results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
  S.results = [];
  S.restoredFor = null;
  S.language = DEFAULT_LANGUAGE;
  S.phononOff = false;
  S.cloned = [];
  S.voice = null;
  S.busy = false;
  S.trialDone = false;
  S.fastError = "";
  S.clone = { name: "", file: null, consent: false, language: DEFAULT_LANGUAGE };
}
