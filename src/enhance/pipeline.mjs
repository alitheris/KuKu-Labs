// pipeline.mjs — the whole Voice Enhancer chain, from a decoded recording to a finished one.
//
//   measure → hum notch → DeepFilterNet3 (noise + room) → quieter pauses → tone matching → clarity EQ → de-ess
//   → leveler → compressor → loudness + limiter → measure
//
// Input is mono 48 kHz Float32. It works in place on what it is given, so a long recording is never copied more than needed.
import * as D from "./dsp.mjs";

export const PRESETS = {
  podcast: { label: "Podcast — recommended", strength: 1, clarity: 0.6, deEss: 0.4, leveler: "medium", loudness: -16, hum: "auto" },
  interview: { label: "Interview / several voices", strength: 0.9, clarity: 0.4, deEss: 0.4, leveler: "strong", loudness: -16, hum: "auto" },
  noisy: { label: "Noisy place", strength: 1, clarity: 0.5, deEss: 0.5, leveler: "medium", loudness: -16, hum: "auto" },
  voiceover: { label: "Voice-over / narration", strength: 0.85, clarity: 0.7, deEss: 0.6, leveler: "light", loudness: -16, hum: "auto" },
  gentle: { label: "Light touch", strength: 0.6, clarity: 0.3, deEss: 0.3, leveler: "light", loudness: -16, hum: "auto" },
};
const LEVELER = { off: { amount: 0, maxDb: 0 }, light: { amount: 0.5, maxDb: 6 }, medium: { amount: 0.75, maxDb: 9 }, strong: { amount: 0.9, maxDb: 12 } };

export function normalizeOptions(o = {}) {
  const p = PRESETS.podcast;
  const num = (v, d, lo, hi) => (typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    strength: num(o.strength, p.strength, 0, 1),
    clarity: num(o.clarity, p.clarity, 0, 1),
    deEss: num(o.deEss, p.deEss, 0, 1),
    leveler: LEVELER[o.leveler] ? o.leveler : p.leveler,
    loudness: o.loudness === null || o.loudness === "off" ? null : num(o.loudness, p.loudness, -30, -9), // LUFS target, or null = off
    peakNormalize: !!o.peakNormalize, // used when loudness is off
    hum: ["auto", "on", "off"].includes(o.hum) ? o.hum : p.hum,
    bits: o.bits === 24 ? 24 : 16,
  };
}

/** A small set of bar heights (0..1) describing the loudness shape, for the before/after picture. */
export function peaks(x, bars = 120) {
  const out = new Float32Array(bars), per = Math.max(1, Math.floor(x.length / bars));
  for (let b = 0; b < bars; b++) {
    let s = 0, c = 0;
    for (let i = b * per; i < Math.min(x.length, (b + 1) * per); i += 8) { s += x[i] * x[i]; c++; }
    out[b] = Math.sqrt(s / Math.max(1, c));
  }
  return out;
}

/**
 * @param {Float32Array} pcm mono 48 kHz; modified/replaced during the run
 * @param {object} options see normalizeOptions
 * @param {{dfn: DfnEnhancer, onProgress?: (stage:string, pct:number)=>void, cancelled?: ()=>boolean}} ctx
 * @returns {{audio: Float32Array, stats: object, before: Float32Array, after: Float32Array}}
 */
export async function runPipeline(pcm, options, ctx) {
  const o = normalizeOptions(options);
  const { dfn, onProgress = () => {}, cancelled = () => false } = ctx;
  const stats = { durationSec: pcm.length / D.FS, options: o };

  onProgress("analyze", 0);
  stats.input = { lufs: D.integratedLufs(pcm), truePeakDb: D.truePeakDb(pcm) };
  const before = peaks(pcm);
  if (!isFinite(stats.input.lufs) || stats.input.lufs < -65) {
    const e = new Error("silent");
    e.code = "silent";
    throw e; // nothing audible to enhance
  }

  stats.hum = D.humRemove(pcm, o.hum);
  if (cancelled()) throw new Error("cancelled");

  let audio = pcm;
  if (o.strength > 0) {
    audio = await dfn.process(pcm, { mix: 1 - o.strength, onProgress: (p) => onProgress("enhance", p), cancelled });
    pcm = null; // the original is no longer needed: free it
  }
  if (cancelled()) throw new Error("cancelled");

  onProgress("polish", 0.05);
  stats.pauses = D.quietPauses(audio, { reduceDb: 14 * o.strength });
  stats.tone = D.toneMatch(audio, { amount: Math.min(1, o.clarity * 1.3) });
  onProgress("polish", 0.15);
  D.clarityEq(audio, o.clarity * 0.7); // always removes rumble; adds studio tone in proportion to `clarity`
  onProgress("polish", 0.25);
  stats.deEss = o.deEss > 0 ? D.deEss(audio, { amount: o.deEss }) : { maxReductionDb: 0 };
  onProgress("polish", 0.5);
  const lv = LEVELER[o.leveler];
  stats.leveler = lv.amount > 0 ? D.leveler(audio, lv) : { moved: 0 };
  stats.compress = D.compress(audio, { amount: lv.amount * 0.8 });
  onProgress("polish", 0.7);
  if (o.loudness !== null) stats.normalize = D.normalizeLoudness(audio, o.loudness, { ceilingDb: -1 });
  else if (o.peakNormalize) stats.normalize = { gainDb: D.normalizePeak(audio, -1) };
  else { stats.normalize = { gainDb: 0 }; D.limit(audio, { ceilingDb: -1 }); }
  onProgress("polish", 0.95);

  stats.output = { lufs: D.integratedLufs(audio), truePeakDb: D.truePeakDb(audio) };
  return { audio, stats, before, after: peaks(audio) };
}
