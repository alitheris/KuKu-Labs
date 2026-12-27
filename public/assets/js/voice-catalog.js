// voice-catalog.js — the Voice Library's data, from two kinds of source:
//   • voice packs: the main voices, spoken by NeuTTS. /assets/lists/voice-packs.json names each pack's voices.json (made by
//     scripts/build-private-voices.mjs or scripts/studio-voices.js for on-device preparation); a voice is one small file, <id>.kvoice, and its sample is <id>.mp3, in the pack's own folder.
//   • all 102 Phonon voices (built by scripts/build-voice-catalog.js from Gradium's official list, gradium/phonon-voices, Apache-2.0). The list
//     itself ships with this site; each voice's file and sample are fetched from Hugging Face, pinned to ONE commit of that repository so they
//     can never change under you.
export const CATALOG_REV = "0ee17205f254b5abc43b266c8a0f215565c352f7";
const BASE = `/assets/vendor/phonon-voices-${CATALOG_REV.slice(0, 8)}/`;
const HUB = `https://huggingface.co/gradium/phonon-voices/resolve/${CATALOG_REV}/`;
const PACKS = "/assets/lists/voice-packs.json";

let loading = null;
let voices = null;
let index = null;

const json = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`The voice list couldn’t be loaded (HTTP ${r.status}).`); return r.json(); };

/** The voices of every pack. A pack that can't be read is skipped: it never takes the rest of the library with it. */
async function loadPacks() {
  const { packs = [] } = await json(PACKS);
  const lists = await Promise.all(packs.map((u) => json(u).then((p) => (p.voices || []).map((v) => ({ ...v, engine: "neutts", base: p.base }))).catch(() => [])));
  return lists.flat();
}

/** All voices, in library order: the main voices first. Loaded once. */
export function loadVoices() {
  if (voices) return Promise.resolve(voices);
  loading ||= Promise.all([loadPacks().catch(() => []), json(`${BASE}voices.json`)])
    .then(([packs, c]) => {
      if (!c || !Array.isArray(c.voices) || !c.voices.length) throw new Error("The voice list is empty.");
      index = new Map([...packs, ...c.voices].map((v) => [v.id, v]));
      voices = [...index.values()];
      return voices;
    })
    .catch((e) => { loading = null; throw e; });
  return loading;
}

export const allVoices = () => voices || [];
export const voiceById = (id) => (index ? index.get(id) || null : null);
/** The voice's sample: made with the voice itself. */
const referenceUrl = v => v.base + v.recording + "?v=" + v.id;
export const sampleUrl = (v) => v.preview ? v.base + v.preview : v.recording ? referenceUrl(v) : (v.engine === "neutts" ? `${v.base}${encodeURIComponent(v.id)}.mp3` : `${HUB}${v.sample}`);
/** What the speech model needs to speak with this voice (one small file). */
export const voiceFileUrl = (v) => (v.engine === "neutts" ? `${v.base}${encodeURIComponent(v.id)}.kvoice` : `${HUB}voices/${encodeURIComponent(v.id)}.safetensors`);
/** The page about this voice. */
export const voicePage = (v) => `#/voices/${encodeURIComponent(v.id)}`;

/** Reads a .kvoice file: [length of the header, 4 bytes little-endian][header: JSON { transcript, lang }][the engine's own voice file]. */
export function readVoiceFile(buf) {
  const n = buf.byteLength > 4 ? new DataView(buf).getUint32(0, true) : 0;
  if (!n || n > 65536 || 4 + n >= buf.byteLength) throw new Error("That voice file is damaged.");
  const { transcript, lang } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  return { transcript, lang, mtv: buf.slice(4 + n) };
}
/** Fetches a main voice, ready for the engine (the browser keeps the file, so the second time is instant). */
export async function fetchVoice(v) {
  if (v.recording) {
    const [{ decodeToMono24k, SR }, { analyse, level }, { neutts }] = await Promise.all([
      import("./audio.js"), import("./clip.js"), import("./neutts.js")
    ]);
    const [response, words] = await Promise.all([
      fetch(referenceUrl(v)), fetch(v.base + v.recording.slice(0, -4) + ".txt?v=" + v.id)
    ]);
    if (!response.ok || !words.ok) throw new Error(`Couldn’t load ${v.name}. Please try again.`);
    const pcm = await decodeToMono24k(await response.blob());
    const lang = v.locale === "en-gb" ? "en-GB" : v.lang;
    const transcript = (await words.text()).trim();
    if (!transcript || /^<!doctype html/i.test(transcript)) throw new Error("This voice is missing its transcript.");
    const { mtv } = await neutts.clone({ pcm: level(pcm, analyse(pcm, SR).level), transcript, lang });
    return { mtv, transcript, lang };
  }
  const r = await fetch(voiceFileUrl(v));
  if (!r.ok) throw new Error(`The voice “${v.name}” couldn’t be downloaded. Check your connection and try again.`);
  return readVoiceFile(await r.arrayBuffer());
}
