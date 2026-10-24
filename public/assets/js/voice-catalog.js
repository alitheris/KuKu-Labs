// voice-catalog.js — the Voice Library's data: all 102 Phonon voices (built by scripts/build-voice-catalog.js from Gradium's official list,
// gradium/phonon-voices, Apache-2.0). The list itself ships with this site; each voice's file and sample are fetched from Hugging Face,
// pinned to ONE commit of that repository so they can never change under you.
import { ctx } from "./ctx.js";
export const CATALOG_REV = "0ee17205f254b5abc43b266c8a0f215565c352f7";
const BASE = `/assets/vendor/phonon-voices-${CATALOG_REV.slice(0, 8)}/`;
const HUB = `https://huggingface.co/gradium/phonon-voices/resolve/${CATALOG_REV}/`;

// The donated voices (the Unmute voice donation project, CC0) are part of the same library: one list, each voice knows which model speaks it.
// They are known only by an anonymous id; their samples come through /api/voices/donated/<id>/sample (see server/routes/voices.js).
const DONATED_BASE = "/assets/vendor/donated-voices-323332d3/";
let loading = null;
let voices = null;
let index = null;

const getJson = (u, what) => fetch(u).then((r) => { if (!r.ok) throw new Error(`The ${what} couldn’t be loaded (HTTP ${r.status}).`); return r.json(); });
/** Is the Pocket TTS 18M model (and with it the donated voices) switched on? (POCKET18=off in the site settings turns it off.) */
const donatedOn = () => !(ctx.config && ctx.config.pocket18 === false);

/** All voices, in library order: the Phonon voices, then the donated ones. Loaded once (small files from this site). */
export function loadVoices() {
  if (voices) return Promise.resolve(voices);
  loading ||= Promise.all([getJson(`${BASE}voices.json`, "voice list"), donatedOn() ? getJson(`${DONATED_BASE}voices.json`, "donated voice list") : Promise.resolve({ voices: [] })])
    .then(([c, d]) => {
      if (!c || !Array.isArray(c.voices) || !c.voices.length) throw new Error("The voice list is empty.");
      voices = [...c.voices, ...((d && Array.isArray(d.voices)) ? d.voices : [])];
      index = new Map(voices.map((v) => [v.id, v]));
      return voices;
    })
    .catch((e) => { loading = null; throw e; });
  return loading;
}

export const allVoices = () => voices || [];
export const voiceById = (id) => (index ? index.get(id) || null : null);
/** The official sample (Ogg Opus, made with Phonon 31M). */
export const sampleUrl = (v) => (v.engine === "donated" ? `/api/voices/donated/${encodeURIComponent(v.id)}/sample` : `${HUB}${v.sample}`);
/** The voice embedding the speech model uses (a small .safetensors file). */
export const voiceFileUrl = (v) => `${HUB}voices/${encodeURIComponent(v.id)}.safetensors`;
/** The page about this voice. */
export const voicePage = (v) => `#/voices/${encodeURIComponent(v.id)}`;
