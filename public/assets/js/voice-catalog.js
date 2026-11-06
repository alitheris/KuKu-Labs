// voice-catalog.js — the Voice Library's data: the English Phonon voices (built by scripts/build-voice-catalog.js from Gradium's official list,
// gradium/phonon-voices, Apache-2.0). The list itself ships with this site; each voice's file and sample are fetched from Hugging Face,
// pinned to ONE commit of that repository so they can never change under you.
export const CATALOG_REV = "0ee17205f254b5abc43b266c8a0f215565c352f7";
const BASE = `/assets/vendor/phonon-voices-${CATALOG_REV.slice(0, 8)}/`;
const HUB = `https://huggingface.co/gradium/phonon-voices/resolve/${CATALOG_REV}/`;

let loading = null;
let voices = null;
let index = null;

/** All voices, in library order. Loaded once (a small file from this site). */
export function loadVoices() {
  if (voices) return Promise.resolve(voices);
  loading ||= fetch(`${BASE}voices.json`)
    .then((r) => { if (!r.ok) throw new Error(`The voice list couldn’t be loaded (HTTP ${r.status}).`); return r.json(); })
    .then((c) => {
      if (!c || !Array.isArray(c.voices) || !c.voices.length) throw new Error("The voice list is empty.");
      voices = c.voices;
      index = new Map(voices.map((v) => [v.id, v]));
      return voices;
    })
    .catch((e) => { loading = null; throw e; });
  return loading;
}

export const allVoices = () => voices || [];
export const voiceById = (id) => (index ? index.get(id) || null : null);
/** The official sample (Ogg Opus, made with Phonon 31M). */
export const sampleUrl = (v) => `${HUB}${v.sample}`;
/** The voice embedding the speech model uses (a small .safetensors file). */
export const voiceFileUrl = (v) => `${HUB}voices/${encodeURIComponent(v.id)}.safetensors`;
/** The page about this voice. */
export const voicePage = (v) => `#/voices/${encodeURIComponent(v.id)}`;
