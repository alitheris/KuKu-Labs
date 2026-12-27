// neutts-speak.js — speaking a script with the main voices: used by Text to Speech, the Voice Editor and the "hear your new voice" line after cloning.
import { neutts } from "./neutts.js";
import { fetchVoice } from "./voice-catalog.js";
import { SR } from "./audio.js";

/** How many characters are spoken in one go: about 15 seconds, half of what the engine allows (Korean says more per character). */
export const pieceSize = (lang) => (lang === "ko" ? 90 : 210);
/** A library voice (lv) or a cloned one (saved) in the form the engine takes. */
export const asVoice = ({ lv, saved }) => (saved ? { id: saved.id, mtv: saved.mtv, transcript: saved.transcript, lang: saved.language } : { id: lv.id, get: () => fetchVoice(lv) });

/**
 * Speaks one piece. onAudio gets Float32 at 24 kHz as it is made; onWord { text, start, end } in seconds from the start of the piece.
 * A piece the engine finds too long (many digits, for example) is said in two halves. Throws "cancelled" when it was stopped.
 */
export async function speakPiece(text, { voice, seed }, onAudio, onWord) {
  let made = 0;
  async function say(t) {
    const from = made;
    try {
      const r = await neutts.synth(t, { voice, seed }, (d) => { made += d.length / SR; onAudio(d); }, onWord && ((w) => onWord({ text: w.text, start: from + w.start, end: from + w.end })));
      if (r.cancelled) throw new Error("cancelled");
    } catch (e) {
      const mid = t.lastIndexOf(" ", t.length / 2) > 0 ? t.lastIndexOf(" ", t.length / 2) : t.indexOf(" ");
      if (e.status !== 1 || made > from || t.length < 40 || mid < 1) throw e;
      await say(t.slice(0, mid)); await say(t.slice(mid + 1));
    }
  }
  await say(text);
}
