// voice-sample.js — hear a voice before using it. Plays the official sample of a library voice (a short Ogg Opus clip from Hugging Face,
// fetched once and kept). One sample plays at a time, anywhere on the site. Browsers that can't play Ogg Opus (older Safari) get a short sample
// made on the device with the voice itself instead (it loads the speech model once).
import { sampleUrl, voiceFileUrl } from "./voice-catalog.js";

const CACHE = "kuku-voice-samples-v1";
const SAYS = {
  en: "Hello, I’m {name}. I can read your text out loud.",
  fr: "Bonjour, je suis {name}. Je peux lire votre texte à voix haute.",
  de: "Hallo, ich bin {name}. Ich kann Ihren Text vorlesen.",
  es: "Hola, soy {name}. Puedo leer tu texto en voz alta.",
  pt: "Olá, eu sou {name}. Posso ler o seu texto em voz alta.",
};
const blobs = new Map(); // id → Blob (a short list of the latest)
const listeners = new Set();
let audio = null, url = null, state = { id: null, state: "idle", time: 0, duration: 0 };

function emit(patch) { state = { ...state, ...patch }; for (const l of listeners) l(state); }
export function onSampleState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export const sampleState = () => state;
export function canPlayOgg() {
  try { return !!document.createElement("audio").canPlayType('audio/ogg; codecs="opus"'); } catch (e) { return false; }
}

async function cachedFetch(u) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(u); if (hit) return hit.blob(); } catch (e) { cache = null; }
  const r = await fetch(u, { mode: "cors" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const blob = await r.blob();
  try { if (cache) await cache.put(u, new Response(blob, { headers: { "content-type": u.includes("/api/voices/donated/") ? "audio/wav" : "audio/ogg" } })); } catch (e) { /* storage full: fine */ }
  return blob;
}

async function sampleBlob(v) {
  if (blobs.has(v.id)) return blobs.get(v.id);
  let blob;
  if (v.engine === "donated" || canPlayOgg()) { // (a donated sample is a plain WAV: every browser plays it)
    const b = await cachedFetch(sampleUrl(v));
    blob = new Blob([b], { type: b.type && b.type.startsWith("audio/") ? b.type : v.engine === "donated" ? "audio/wav" : "audio/ogg" }); // keep what the server says it is, else Ogg
  } else {
    // this browser can't play Ogg Opus: make a short sample on the device instead
    const { phonon } = await import("./phonon.js");
    const text = (SAYS[v.lang] || SAYS.en).replace("{name}", v.locale === "characters" ? "a character voice" : v.name);
    blob = await phonon.previewWav(text, { lang: v.lang, id: v.id, url: voiceFileUrl(v) });
  }
  blobs.set(v.id, blob);
  if (blobs.size > 24) blobs.delete(blobs.keys().next().value);
  return blob;
}

export function stopSample() {
  if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); audio = null; }
  if (url) { URL.revokeObjectURL(url); url = null; }
  emit({ id: null, state: "idle", time: 0, duration: 0 });
}

let request = 0; // which press is current (a newer press cancels an older one that is still loading)

/** Play the voice's sample; pressing it again while it plays pauses it, and again resumes. */
export async function toggleSample(v) {
  if (audio && state.id === v.id) {
    if (audio.paused) audio.play().catch(() => {}); else audio.pause();
    return;
  }
  stopSample();
  const mine = ++request;
  emit({ id: v.id, state: "loading" });
  let blob;
  try { blob = await sampleBlob(v); } catch (e) { if (mine === request) emit({ id: v.id, state: "error", message: "The sample couldn’t be loaded. Check your connection and try again." }); return; }
  if (mine !== request) return; // another voice was pressed while this one loaded
  url = URL.createObjectURL(blob);
  const a = (audio = new Audio(url));
  a.addEventListener("playing", () => emit({ id: v.id, state: "playing" }));
  a.addEventListener("pause", () => { if (!a.ended) emit({ id: v.id, state: "paused" }); });
  a.addEventListener("ended", () => emit({ id: v.id, state: "idle", time: 0 }));
  a.addEventListener("timeupdate", () => emit({ time: a.currentTime, duration: a.duration || 0 }));
  a.addEventListener("error", () => emit({ id: v.id, state: "error", message: "This sample couldn’t be played in this browser." }));
  try { await a.play(); } catch (e) { if (mine === request) emit({ id: v.id, state: "error", message: "This sample couldn’t be played in this browser." }); }
}
