// voice-maker.js — makes a voice from a recording, on this device, without asking the person anything about it:
//   the best few seconds are found (clip.js) → what is said in them is written down (transcribe.js) → the voice is made (neutts.js).
import { analyse, candidates, cut, level } from "./clip.js";
import { neutts, NEUTTS_LANGS, WARN, SR } from "./neutts.js";
import { loadTranscriber, freeTranscriber, transcribe } from "./transcribe.js";

/** Why no voice could be made, in words for the person. `code`: "short" | "words" | "language". */
export class VoiceError extends Error { constructor(message, code, language) { super(message); this.code = code; this.language = language; } }

const SPOKEN = { ur: "Urdu", hi: "Hindi", ar: "Arabic", bn: "Bengali", pa: "Punjabi", zh: "Chinese", ja: "Japanese", ru: "Russian", tr: "Turkish", nl: "Dutch", pl: "Polish", id: "Indonesian", fa: "Persian", ta: "Tamil", te: "Telugu", vi: "Vietnamese", th: "Thai", uk: "Ukrainian", ps: "Pashto", sd: "Sindhi", gu: "Gujarati", mr: "Marathi", ms: "Malay" };

async function to16k(pcm) {
  const off = new OfflineAudioContext(1, Math.ceil((pcm.length / SR) * 16000), 16000), src = off.createBufferSource(), buf = off.createBuffer(1, pcm.length, SR);
  buf.copyToChannel(pcm, 0);
  src.buffer = buf; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0).slice();
}

/** Starts the downloads cloning needs, as soon as a recording has been chosen, so they are (mostly) done when the button is pressed. */
export function prepareCloning() {
  neutts.load().catch(() => {});
  neutts.prefetchCloning();
  loadTranscriber().catch(() => {});
}

/**
 * pcm: mono Float32 at 24 kHz. Resolves { mtv, transcript, lang, weak }; weak: it worked, but the recording made it hard.
 * onStep(text, fraction 0..1) says what is happening.
 */
export async function makeVoice(pcm, onStep = () => {}) {
  const a = analyse(pcm, SR), clips = candidates(a, { count: 3 });
  if (!clips.length) throw new VoiceError("There isn’t enough speech in this recording. Use at least 5 seconds of one person talking.", "short");
  const smallDevice = (navigator.deviceMemory || 8) <= 4;
  let down = { engine: neutts.isLoaded() ? 1 : 0, words: 0 };
  const downloads = () => onStep("Getting ready (first time only)…", 0.02 + 0.28 * (0.6 * down.engine + 0.4 * down.words));
  const off = neutts.watch((st) => { down.engine = st.fraction; downloads(); });
  try {
    await Promise.all([neutts.load(), loadTranscriber((p) => { down.words = p.total ? p.loaded / p.total : 0; downloads(); })]);
  } finally { off(); }

  let best = null, lang = "", problem = null;
  for (let i = 0; i < clips.length; i++) {
    const clip = level(cut(pcm, SR, clips[i]), a.level);
    onStep("Listening to the recording…", 0.34);
    const heard = await transcribe(await to16k(clip), { language: lang });
    if (!(heard.language in NEUTTS_LANGS)) throw new VoiceError(`This sounds like ${SPOKEN[heard.language] || "a language"}${SPOKEN[heard.language] ? ", which" : " that"} private voices don’t speak yet.`, "language", SPOKEN[heard.language] || "");
    if (heard.words.length < 4 || heard.confidence < 0.5) { problem = new VoiceError("The words couldn’t be made out. Use a clearer recording with one person and no music.", "words"); continue; }
    if (smallDevice) freeTranscriber();
    lang = heard.language;
    onStep("Making your voice…", 0.55 + 0.1 * i);
    const v = await neutts.clone({ pcm: clip, transcript: heard.text, lang }, (p) => { if (!p.cached && p.total) onStep("Getting ready (first time only)…", 0.55); });
    const weak = !!(v.warnings & (WARN.TRANSCRIPT | WARN.TIMING)), made = { mtv: v.mtv, transcript: heard.text, lang, weak: weak || !!(v.warnings & (WARN.NOISY | WARN.ECHO)) };
    if (!weak) { best = made; break; }
    best = best || made; // the words and the sound don't quite match: another part of the recording may do better
  }
  freeTranscriber(); // it is only needed here
  if (!best) throw problem || new VoiceError("A voice couldn’t be made from this recording. Try another one.", "words");
  onStep("Almost done…", 0.95);
  return best;
}
