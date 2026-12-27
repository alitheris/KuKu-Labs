// clip.js — picks the part of a recording a voice is made from, and says how good the recording is. Pure functions: no browser, no imports.
//
// The voice model learns best from 5 to 8 seconds of one person, starting and ending in a pause (a word cut in half would be transcribed
// wrongly, and the voice would carry it). So: find the pauses, try every stretch between two of them, and keep the one with the most steady,
// clean speech.
const HOP = 0.01; // seconds per frame
const TARGET = 6.8, MIN = 3, MAX = 9.5; // seconds
const EDGE = 0.12; // silence kept on both sides

const toDb = (v) => 20 * Math.log10(Math.max(v, 1e-6));
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];

/** Loudness of every 10 ms (dB), and which of them are speech. */
export function analyse(pcm, rate) {
  const hop = Math.round(rate * HOP), n = Math.floor(pcm.length / hop), db = new Float32Array(n);
  let clipped = 0;
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) { const v = pcm[i]; s += v * v; if (v > 0.985 || v < -0.985) clipped++; }
    db[f] = toDb(Math.sqrt(s / hop));
  }
  const sorted = Float32Array.from(db).sort();
  const loud = n ? quantile(sorted, 0.95) : -120, floor = n ? Math.max(-90, quantile(sorted, 0.08)) : -120;
  const gate = Math.max(floor + Math.min(9, (loud - floor) * 0.4), loud - 32, -58);
  const speech = new Uint8Array(n);
  for (let f = 0; f < n; f++) speech[f] = db[f] > gate ? 1 : 0;
  // a gap inside a word (a "t", a "p") is not a pause, and a click is not speech
  const runs = (v, max, to) => { for (let f = 0; f < n;) { let e = f; while (e < n && speech[e] === v) e++; if (speech[f] === v && e - f < max && f > 0 && e < n) speech.fill(to, f, e); f = Math.max(e, f + 1); } };
  runs(0, 16, 1); runs(1, 8, 0);
  const seconds = speech.reduce((a, b) => a + b, 0) * HOP;
  let level = 0, c = 0;
  for (let f = 0; f < n; f++) if (speech[f]) { level += db[f]; c++; }
  // the noise between the words (the quietest tenth of the pauses' frames says little when a recording has digital silence at its ends)
  const quiet = []; for (let f = 0; f < n; f++) if (!speech[f] && db[f] > -88) quiet.push(db[f]);
  quiet.sort((a, b) => a - b);
  const noise = quiet.length > 12 ? quantile(quiet, 0.5) : floor;
  return { db, speech, hop, seconds, level: c ? level / c : -120, noise, snr: c ? level / c - noise : 0, clipped: pcm.length ? clipped / pcm.length : 0 };
}

/** What to tell the person about their recording: { score: "great" | "good" | "poor", noisy, clipped, quiet, short, snr }. */
export function quality(a) {
  const noisy = a.snr < 26, clipped = a.clipped > 0.0008, quiet = a.level < -38, short = a.seconds < MIN;
  const bad = (a.snr < 14 ? 2 : noisy ? 1 : 0) + (clipped ? 1 : 0) + (quiet ? 1 : 0);
  return { score: bad >= 2 ? "poor" : bad ? "good" : "great", noisy, clipped, quiet, short, snr: a.snr };
}

/** The stretches between two pauses worth trying, best first: [{ from, to, score }] in seconds, at most `count`, not overlapping much. */
export function candidates(a, { count = 3 } = {}) {
  const n = a.speech.length, segs = [];
  for (let f = 0; f < n;) { if (!a.speech[f]) { f++; continue; } let e = f; while (e < n && a.speech[e]) e++; segs.push([f, e]); f = e; }
  const all = [];
  for (let i = 0; i < segs.length; i++) for (let j = i; j < segs.length; j++) {
    const from = segs[i][0], to = segs[j][1], len = (to - from) * HOP;
    if (len > MAX) break;
    if (len < MIN) continue;
    let s = 0, sum = 0, sq = 0;
    for (let f = from; f < to; f++) if (a.speech[f]) { s++; sum += a.db[f]; sq += a.db[f] * a.db[f]; }
    const mean = sum / s, spread = Math.sqrt(Math.max(0, sq / s - mean * mean));
    const dense = (s * HOP) / len, before = i ? from - segs[i - 1][1] : 30, after = j + 1 < segs.length ? segs[j + 1][0] - to : 30;
    const room = Math.min(1, Math.min(before, after) / 25); // a clear pause on both sides
    all.push({ from: from * HOP, to: to * HOP, score: 2 * dense + room - Math.abs(len - TARGET) * 0.16 + (mean - a.level) * 0.03 - spread * 0.02 });
  }
  if (!all.length && a.seconds >= MIN) { // someone who never pauses: cut at the quietest points around the target length
    const quietest = (at) => { let best = Math.max(0, Math.min(n - 1, at)); for (let f = Math.max(0, at - 60); f < Math.min(n, at + 60); f++) if (a.db[f] < a.db[best]) best = f; return best; };
    const len = Math.min(n, Math.round(TARGET / HOP));
    for (let f = 0; f + len <= n; f += 150) { const from = f ? quietest(f) : 0, to = quietest(f + len); if ((to - from) * HOP >= MIN) all.push({ from: from * HOP, to: to * HOP, score: -f * 1e-5 }); }
    if (!all.length) all.push({ from: 0, to: n * HOP, score: 0 });
  }
  all.sort((x, y) => y.score - x.score);
  const out = [];
  for (const c of all) {
    if (out.length >= count) break;
    if (out.every((o) => Math.min(o.to, c.to) - Math.max(o.from, c.from) < 0.5 * (c.to - c.from))) out.push(c);
  }
  return out;
}

/** Cuts one candidate out, with a little of the pause on both sides, faded so the ends make no click. */
export function cut(pcm, rate, { from, to }, pad = EDGE) {
  const a = Math.max(0, Math.round((from - pad) * rate)), b = Math.min(pcm.length, Math.round((to + pad) * rate)), out = pcm.slice(a, b);
  const fade = Math.min(Math.round(0.02 * rate), out.length >> 1);
  for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[out.length - 1 - i] *= i / fade; }
  return out;
}

/** Brings speech to one loudness (about -20 dBFS while speaking), without clipping. */
export function level(pcm, speechDb, target = -20) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) { const v = Math.abs(pcm[i]); if (v > peak) peak = v; }
  const g = Math.min(Math.pow(10, (target - speechDb) / 20), peak ? 0.95 / peak : 1);
  if (Math.abs(g - 1) < 0.05) return pcm;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * g;
  return out;
}
