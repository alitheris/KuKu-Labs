// dsp.mjs — the audio-engineering layer of the Voice Enhancer (48 kHz mono Float32).
//
//   loudness   ITU-R BS.1770-4 / EBU R128 integrated loudness (LUFS), with the standard gating
//   limiter    look-ahead true-peak limiter (4x oversampled peak detection), never clips
//   normalise  iterates gain + limiter until the integrated loudness hits the target
//   leveler    slow, speech-gated volume riding: evens out loud and quiet passages
//   clarity    "studio tone" EQ: removes boxiness, adds presence and air
//   toneMatch  undoes what a microphone or room did to the voice's tone, measured against studio voices
//   quietPauses turns down what is left of the room between phrases
//   compress   gentle density, like a close microphone
//   deEss      dynamic sibilance control
//   humRemove  detects 50/60 Hz mains hum and notches it
//   wavEncode  16-bit (TPDF-dithered) or 24-bit WAV
//
// Pure JavaScript and DOM-free: runs in the worker, and in Node for the tests.

export const FS = 48000;
export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => 20 * Math.log10(Math.max(g, 1e-12));

// ------------------------------------------------------------------ biquads (RBJ cookbook)
export function biquad(type, f0, q = 0.7071, gainDb = 0, fs = FS) {
  const A = Math.pow(10, gainDb / 40), w = (2 * Math.PI * f0) / fs, cos = Math.cos(w), sin = Math.sin(w);
  const al = sin / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case "highpass": b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; a0 = 1 + al; a1 = -2 * cos; a2 = 1 - al; break;
    case "lowpass": b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; a0 = 1 + al; a1 = -2 * cos; a2 = 1 - al; break;
    case "bandpass": b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cos; a2 = 1 - al; break;
    case "notch": b0 = 1; b1 = -2 * cos; b2 = 1; a0 = 1 + al; a1 = -2 * cos; a2 = 1 - al; break;
    case "peaking": b0 = 1 + al * A; b1 = -2 * cos; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cos; a2 = 1 - al / A; break;
    case "lowshelf": { const s = 2 * Math.sqrt(A) * al;
      b0 = A * ((A + 1) - (A - 1) * cos + s); b1 = 2 * A * ((A - 1) - (A + 1) * cos); b2 = A * ((A + 1) - (A - 1) * cos - s);
      a0 = (A + 1) + (A - 1) * cos + s; a1 = -2 * ((A - 1) + (A + 1) * cos); a2 = (A + 1) + (A - 1) * cos - s; break; }
    case "highshelf": { const s = 2 * Math.sqrt(A) * al;
      b0 = A * ((A + 1) + (A - 1) * cos + s); b1 = -2 * A * ((A - 1) + (A + 1) * cos); b2 = A * ((A + 1) + (A - 1) * cos - s);
      a0 = (A + 1) - (A - 1) * cos + s; a1 = 2 * ((A - 1) - (A + 1) * cos); a2 = (A + 1) - (A - 1) * cos - s; break; }
    default: throw new Error("unknown filter " + type);
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** Magnitude response in dB of a list of biquads at frequency f. */
export function responseDb(stages, f, fs = FS) {
  const w = (2 * Math.PI * f) / fs, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  let db = 0;
  for (const c of stages) {
    const nr = c.b0 + c.b1 * c1 + c.b2 * c2, ni = -(c.b1 * s1 + c.b2 * s2);
    const dr = 1 + c.a1 * c1 + c.a2 * c2, di = -(c.a1 * s1 + c.a2 * s2);
    db += 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
  }
  return db;
}

/** Runs the cascade over x in place (double-precision state, transposed direct form II). */
export function filterInPlace(x, stages) {
  for (const c of stages) {
    let z1 = 0, z2 = 0;
    const { b0, b1, b2, a1, a2 } = c;
    for (let i = 0; i < x.length; i++) {
      const v = x[i], y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
  }
}

// ------------------------------------------------------------------ loudness (BS.1770-4)
// K-weighting at 48 kHz: the standard's pre-filter (high shelf) and revised low-frequency (RLB) high-pass.
const K_STAGES = [
  { b0: 1.53512485958697, b1: -2.69169618940638, b2: 1.19839281085285, a1: -1.69065929318241, a2: 0.73248077421585 },
  { b0: 1.0, b1: -2.0, b2: 1.0, a1: -1.99004745483398, a2: 0.99007225036621 },
];
const SUB = 4800; // 100 ms sub-blocks; a 400 ms block = 4 sub-blocks (75 % overlap)

/** Mean-square energy of each 100 ms sub-block of the K-weighted signal (streamed; no copy of x). */
export function kEnergies(x) {
  const nSub = Math.floor(x.length / SUB);
  const e = new Float64Array(nSub);
  const z = K_STAGES.map(() => [0, 0]);
  let acc = 0, idx = 0, cnt = 0;
  for (let i = 0; i < nSub * SUB; i++) {
    let v = x[i];
    for (let s = 0; s < 2; s++) {
      const c = K_STAGES[s], st = z[s];
      const y = c.b0 * v + st[0];
      st[0] = c.b1 * v - c.a1 * y + st[1];
      st[1] = c.b2 * v - c.a2 * y;
      v = y;
    }
    acc += v * v;
    if (++cnt === SUB) { e[idx++] = acc / SUB; acc = 0; cnt = 0; }
  }
  return e;
}
const lufs = (ms) => -0.691 + 10 * Math.log10(Math.max(ms, 1e-12));

/** Integrated loudness (LUFS) with the standard −70 LUFS absolute and −10 LU relative gates. */
export function integratedLufs(x, energies) {
  const e = energies || kEnergies(x);
  const blocks = [];
  for (let j = 0; j + 4 <= e.length; j++) blocks.push((e[j] + e[j + 1] + e[j + 2] + e[j + 3]) / 4);
  if (!blocks.length) return -Infinity;
  const abs = blocks.filter((b) => lufs(b) > -70);
  if (!abs.length) return -Infinity;
  const rel = lufs(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const keep = abs.filter((b) => lufs(b) > rel);
  if (!keep.length) return -Infinity;
  return lufs(keep.reduce((a, b) => a + b, 0) / keep.length);
}

// ------------------------------------------------------------------ true peak (4x oversampled)
const TP_TAPS = 48; // per phase
const TP_FIR = (() => {
  // Kaiser-windowed sinc, 4 phases. Gives the inter-sample peaks a DAC would reconstruct.
  const L = 4, N = TP_TAPS * L, h = new Float64Array(N);
  const beta = 9, i0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
  for (let n = 0; n < N; n++) {
    const m = n - (N - 1) / 2, sinc = m === 0 ? 1 : Math.sin((Math.PI * m) / L) / ((Math.PI * m) / L);
    const r = (2 * n) / (N - 1) - 1;
    h[n] = sinc * i0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0(beta);
  }
  const phases = [];
  for (let p = 0; p < L; p++) {
    const t = new Float64Array(TP_TAPS);
    let sum = 0;
    for (let k = 0; k < TP_TAPS; k++) { t[k] = h[k * L + p]; sum += t[k]; }
    for (let k = 0; k < TP_TAPS; k++) t[k] /= sum; // unity gain at DC for every phase: no under-reading of peaks
    phases.push(t);
  }
  return phases;
})();

/** The largest value the reconstructed waveform reaches (in linear amplitude) around sample i. */
function interSamplePeak(x, i) {
  let pk = Math.abs(x[i]);
  const half = TP_TAPS / 2;
  for (let p = 1; p < 4; p++) {
    const t = TP_FIR[p];
    let s = 0;
    for (let k = 0; k < TP_TAPS; k++) { const j = i - half + 1 + k; if (j >= 0 && j < x.length) s += x[j] * t[k]; }
    if (Math.abs(s) > pk) pk = Math.abs(s);
  }
  return pk;
}
export function truePeakDb(x) {
  let pk = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a < pk * 0.5) continue; // cheap skip: a sample far below the running peak can't set a new one
    const p = interSamplePeak(x, i);
    if (p > pk) pk = p;
  }
  return gainToDb(pk);
}
export function samplePeakDb(x) { let pk = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; } return gainToDb(pk); }

// ------------------------------------------------------------------ limiter
/**
 * Look-ahead true-peak limiter.
 *   need[i]  the gain sample i would need so its (inter-sample) peak stays under the ceiling
 *   m[i]     the smallest need over the next L samples: the dip is in place BEFORE the peak arrives
 *   s[i]     m smoothed over the previous L samples: the gain glides down instead of jumping (no clicks),
 *            and because every window that contains sample i has m <= need[i], s[i] <= need[i] always holds
 *   g[i]     s with a slow release, so the gain recovers gently (no pumping) but never exceeds s
 * It is the identity on audio that never reaches the ceiling. Returns the deepest gain reduction (dB).
 */
// BS.1770's 4x oversampling can under-read a true peak by up to ~0.17 dB; aim a little under the ceiling
// so even a stricter (8x) measurement never ends up above it.
const TP_MARGIN_DB = 0.15;
export function limit(x, { ceilingDb: requestedCeilingDb = -1, lookaheadMs = 2.5, releaseMs = 150 } = {}) {
  const ceilingDb = requestedCeilingDb - TP_MARGIN_DB;
  const n = x.length, ceil = dbToGain(ceilingDb), L = Math.max(2, Math.round((lookaheadMs / 1000) * FS));
  const need = new Float32Array(n).fill(1);
  let any = false;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(x[i]);
    if (a < ceil * 0.6) continue; // cannot reach the ceiling, even with inter-sample overshoot
    const p = interSamplePeak(x, i);
    if (p > ceil) { need[i] = ceil / p; any = true; }
  }
  if (!any) return 0;

  // forward sliding minimum over [i, i+L] (monotonic deque, iterating downwards)
  const m = new Float32Array(n);
  const dq = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = n - 1; i >= 0; i--) {
    while (tail > head && need[dq[tail - 1]] >= need[i]) tail--;
    dq[tail++] = i;
    while (dq[head] > i + L) head++;
    m[i] = need[dq[head]];
  }
  // moving average of m over [i-L, i] (m = 1 before the start), then the release stage
  const rel = Math.exp(-1 / ((releaseMs / 1000) * FS));
  let sum = L + 1, cur = 1, deepest = 1; // running sum of the window [i-L, i]; before the start, m counts as 1
  for (let i = 0; i < n; i++) {
    sum += m[i];
    const gone = i - L - 1; // the sample that just left the window
    sum -= gone >= 0 ? m[gone] : 1;
    const s = sum / (L + 1);
    cur = s < cur ? s : s + (cur - s) * rel;
    if (cur < deepest) deepest = cur;
    x[i] *= cur;
  }
  // safety net: the true peak after limiting must be at or under the ceiling
  const tp = truePeakDb(x);
  if (tp > ceilingDb + 0.01) { const f = dbToGain(ceilingDb - tp); for (let i = 0; i < n; i++) x[i] *= f; }
  return -gainToDb(deepest);
}

// ------------------------------------------------------------------ loudness normalisation
/** Brings the integrated loudness to `targetLufs` without ever exceeding `ceilingDb` (true peak). */
export function normalizeLoudness(x, targetLufs, { ceilingDb = -1 } = {}) {
  const e0 = kEnergies(x);
  const start = integratedLufs(x, e0);
  if (!isFinite(start)) return { gainDb: 0, limitedDb: 0 };
  let total = 0, limited = 0;
  let current = start;
  let previousGap = Infinity;
  for (let pass = 0; pass < 10; pass++) {
    const need = targetLufs - current;
    if (Math.abs(need) < 0.05 && pass > 0) break;
    if (pass > 1 && Math.abs(need) > previousGap - 0.02) break; // not getting closer any more: the limiter is the limit
    previousGap = Math.abs(need);
    const g = dbToGain(need);
    for (let i = 0; i < x.length; i++) x[i] *= g;
    total += need;
    limited = Math.max(limited, limit(x, { ceilingDb }));
    current = integratedLufs(x);
    if (!isFinite(current)) break;
    if (limited === 0 && Math.abs(targetLufs - current) < 0.05) break;
  }
  return { gainDb: total, limitedDb: limited, resultLufs: current };
}

export function normalizePeak(x, peakDb = -1) {
  const pk = samplePeakDb(x);
  if (!isFinite(pk) || pk < -90) return 0;
  const g = dbToGain(peakDb - pk);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return peakDb - pk;
}

// ------------------------------------------------------------------ leveler (slow, speech-gated gain riding)
/**
 * Evens out loud and quiet passages. It works on 1 s windows of K-weighted loudness, only reacts to
 * speech (it holds its gain through pauses, so breaths and room tone are never pumped up), moves slowly
 * (0.4 s down / 1.2 s up) and never moves more than `maxDb`.
 */
export function leveler(x, { amount = 0.5, maxDb = 9 } = {}) {
  if (amount <= 0) return { moved: 0 };
  const e = kEnergies(x), nSub = e.length;
  if (nSub < 12) return { moved: 0 };
  const win = 10; // 1 s of 100 ms sub-blocks
  const st = new Float64Array(nSub); // short-term loudness per sub-block (window ending here)
  for (let j = 0; j < nSub; j++) { let s = 0, c = 0; for (let k = Math.max(0, j - win + 1); k <= j; k++) { s += e[k]; c++; } st[j] = lufs(s / c); }
  const integ = integratedLufs(x, e);
  if (!isFinite(integ)) return { moved: 0 };
  const speechGate = integ - 18; // below this (relative) it is pause / room tone: hold the gain
  const att = Math.exp(-0.1 / 0.4), rel = Math.exp(-0.1 / 1.2);
  const gains = new Float64Array(nSub + 1);
  let cur = 0, minG = 0, maxG = 0;
  for (let j = 0; j < nSub; j++) {
    if (st[j] > speechGate) {
      let want = (integ - st[j]) * amount;
      want = Math.max(-maxDb, Math.min(maxDb, want));
      const c = want < cur ? att : rel;
      cur = want + (cur - want) * c;
    }
    gains[j] = cur;
    if (cur < minG) minG = cur; if (cur > maxG) maxG = cur;
  }
  gains[nSub] = cur;
  // the gain at the END of sub-block j applies across it: ramp linearly between neighbours, per sample
  let g0 = 1;
  for (let j = 0; j < nSub; j++) {
    const g1 = dbToGain(gains[j]), step = (g1 - g0) / SUB;
    let g = g0;
    for (let i = 0; i < SUB; i++) { g += step; x[j * SUB + i] *= g; }
    g0 = g1;
  }
  for (let i = nSub * SUB; i < x.length; i++) x[i] *= g0;
  return { moved: maxG - minG };
}

// ------------------------------------------------------------------ clarity EQ ("studio tone")
export function clarityStages(amount) {
  const a = Math.max(0, Math.min(1, amount));
  return [
    biquad("highpass", 70, 0.7071), // rumble
    biquad("peaking", 280, 0.9, -2.2 * a), // boxiness / proximity mud
    biquad("peaking", 3300, 0.9, 2.4 * a), // presence: speech intelligibility
    biquad("highshelf", 9500, 0.7071, 2.0 * a), // air
  ];
}
export function clarityEq(x, amount) { filterInPlace(x, clarityStages(amount)); }

// ------------------------------------------------------------------ tone matching (what the microphone did to the voice)
// How speech energy is spread over the spectrum, in dB relative to the whole, measured on 102 studio-recorded voices: the range most of them
// fall in (15th to 85th percentile). A voice inside the range is left alone; one outside it (muffled laptop, boomy room, tinny phone) is
// brought back towards the edge it is past.
const TONE = [
  { lo: 120, hi: 250, min: -9.3, max: -3.0 }, { lo: 250, hi: 500, min: -6.2, max: -2.9 }, { lo: 500, hi: 1000, min: -11.1, max: -4.3 },
  { lo: 1000, hi: 2000, min: -18.4, max: -9.9 }, { lo: 2000, hi: 4000, min: -24.1, max: -14.2 }, { lo: 4000, hi: 7000, min: -33.6, max: -22.8 },
  { lo: 7000, hi: 11000, min: -35.4, max: -20.2 },
];
/** dB of each TONE band relative to all of them, over the frames that hold speech. Null when there is too little speech. */
export function toneOf(x) {
  const N = 2048, step = Math.max(2400, Math.floor(x.length / 1500)), frames = [];
  for (let o = 0; o + N <= x.length; o += step) { let e = 0; for (let i = 0; i < N; i += 2) e += x[o + i] * x[o + i]; frames.push([o, e]); }
  const loud = frames.map((f) => f[1]).sort((a, b) => b - a)[Math.floor(frames.length * 0.05)] || 0;
  const use = frames.filter((f) => f[1] > loud * 0.003 && f[1] > 1e-7);
  if (use.length < 12) return null;
  const re = new Float64Array(N), im = new Float64Array(N), p = new Float64Array(N / 2);
  for (const [o] of use) {
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fftPow2(re, im);
    for (let k = 1; k < N / 2; k++) p[k] += re[k] * re[k] + im[k] * im[k];
  }
  const band = TONE.map(({ lo, hi }) => { let s = 0; for (let k = Math.ceil((lo * N) / FS); k < (hi * N) / FS; k++) s += p[k]; return s; });
  const all = band.reduce((a, b) => a + b, 0);
  return band.map((v) => 10 * Math.log10(Math.max(v, 1e-15) / all));
}
/** Corrects the tone in place. Returns the gains it used (dB per band). */
export function toneMatch(x, { amount = 0.7, maxDb = 7, margin = 1.5 } = {}) {
  const total = TONE.map(() => 0);
  if (amount <= 0) return total;
  for (let pass = 0; pass < 2; pass++) { // the bands overlap, so a second, smaller pass finishes the job
    const t = toneOf(x);
    if (!t) return total;
    const stages = [];
    TONE.forEach((b, i) => {
      let g = t[i] > b.max + margin ? b.max + margin - t[i] : t[i] < b.min - margin ? b.min - margin - t[i] : 0;
      if (g > 0 && t[i] < b.min - 22) g = 0; // nothing was recorded up there (a phone call): turning it up would only raise hiss
      const most = b.lo >= 2000 ? 1.5 : 4; // the least and the most: missing treble is a dull microphone, but plenty of it is often just a bright voice
      g = Math.max(-most - total[i], Math.min(maxDb - total[i], g * amount));
      if (Math.abs(g) < 0.4) return;
      total[i] += g;
      stages.push(i === TONE.length - 1 ? biquad("highshelf", 7500, 0.7071, g) : biquad("peaking", Math.sqrt(b.lo * b.hi), 1.1, g));
    });
    if (!stages.length) break;
    filterInPlace(x, stages);
  }
  return total;
}

// ------------------------------------------------------------------ pauses: what is left of the room between the words
/**
 * Turns the gaps between phrases down (never to silence, which sounds cut), after the noise model: a room's tail and faint breaths sit there.
 * It opens 12 ms before a word starts and closes slowly after it ends, so no consonant is clipped.
 */
export function quietPauses(x, { reduceDb = 12, belowDb = 30 } = {}) {
  const n = x.length, integ = integratedLufs(x);
  if (reduceDb <= 0 || !isFinite(integ)) return { quieted: 0 };
  const thr = dbToGain(integ - belowDb), soft = dbToGain(integ - belowDb - 14), floor = dbToGain(-reduceDb);
  const H = 48, blocks = Math.ceil(n / H), env = new Float32Array(blocks);
  let e = 0;
  const fall = Math.exp(-H / (0.03 * FS));
  for (let b = 0; b < blocks; b++) { let m = 0; for (let i = b * H; i < Math.min(n, (b + 1) * H); i++) { const v = Math.abs(x[i]); if (v > m) m = v; } e = m > e ? m : m + (e - m) * fall; env[b] = e; }
  const AHEAD = 12, open = Math.exp(-H / (0.004 * FS)), close = Math.exp(-H / (0.14 * FS));
  let g = 1, prev = 1, low = 0;
  for (let b = 0; b < blocks; b++) {
    let m = 0; for (let k = b; k <= Math.min(blocks - 1, b + AHEAD); k++) if (env[k] > m) m = env[k];
    const want = m >= thr ? 1 : m <= soft ? floor : floor * Math.pow(1 / floor, Math.log(m / soft) / Math.log(thr / soft));
    g = want + (g - want) * (want > g ? open : close);
    if (g < 0.7) low++;
    for (let i = 0; i < H && b * H + i < n; i++) x[b * H + i] *= prev + ((g - prev) * (i + 1)) / H;
    prev = g;
  }
  return { quieted: low / blocks };
}

// ------------------------------------------------------------------ compressor (density: the "close microphone" sound)
/** Gentle soft-knee compression of the words' own dynamics, relative to the speech's loudness. Returns the deepest reduction (dB). */
export function compress(x, { amount = 0.5 } = {}) {
  const integ = integratedLufs(x);
  if (amount <= 0 || !isFinite(integ)) return { maxReductionDb: 0 };
  const thr = integ + 2, slope = 0.5 * amount, knee = 8, att = Math.exp(-1 / (0.006 * FS)), rel = Math.exp(-1 / (0.11 * FS)), pw = Math.exp(-1 / (0.01 * FS));
  let p = 0, red = 0, deepest = 0, g = 1;
  for (let i = 0; i < x.length; i++) {
    p = x[i] * x[i] + (p - x[i] * x[i]) * pw;
    if ((i & 15) === 0) {
      const over = 10 * Math.log10(p + 1e-12) - thr, want = over <= -knee / 2 ? 0 : over >= knee / 2 ? over * slope : (slope * (over + knee / 2) ** 2) / (2 * knee);
      const c = want > red ? att : rel;
      red = want + (red - want) * c ** 16;
      if (red > deepest) deepest = red;
      g = dbToGain(-red);
    }
    x[i] *= g;
  }
  return { maxReductionDb: deepest };
}

// ------------------------------------------------------------------ de-esser
class Chain { // streaming biquad cascade: keeps its state between blocks
  constructor(stages) { this.st = stages; this.z = stages.map(() => [0, 0]); }
  run(src, dst, n) {
    for (let i = 0; i < n; i++) dst[i] = src[i];
    for (let s = 0; s < this.st.length; s++) {
      const { b0, b1, b2, a1, a2 } = this.st[s], z = this.z[s];
      let z1 = z[0], z2 = z[1];
      for (let i = 0; i < n; i++) { const v = dst[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; dst[i] = y; }
      z[0] = z1; z[1] = z2;
    }
  }
}
/**
 * Reduces harsh "s" / "sh" sounds only while they are stronger than they should be relative to the
 * voice body. The signal is split at 5 kHz with a Linkwitz-Riley crossover (the two halves add back to a
 * flat, only phase-shifted, copy of the original) and just the top half is turned down, smoothly.
 * Works block by block, so it needs almost no extra memory.
 */
export function deEss(x, { amount = 0.5 } = {}) {
  if (amount <= 0) return { maxReductionDb: 0 };
  const lowC = new Chain([biquad("lowpass", 5000, 0.7071), biquad("lowpass", 5000, 0.7071)]);
  const highC = new Chain([biquad("highpass", 5000, 0.7071), biquad("highpass", 5000, 0.7071)]);
  const sibC = new Chain([biquad("lowpass", 9500, 0.7071)]); // what we judge "sibilance" on: 5 – 9.5 kHz
  const bodyC = new Chain([biquad("highpass", 150, 0.7071), biquad("lowpass", 3500, 0.7071)]);
  const B = 65536, lo = new Float32Array(B), hi = new Float32Array(B), sb = new Float32Array(B), bd = new Float32Array(B);
  const aSm = Math.exp(-1 / (0.008 * FS)), rel = Math.exp(-1 / (0.05 * FS));
  const thr = Math.pow(10, -9 / 20) * (1 - 0.4 * amount), maxCut = Math.pow(10, (-9 * amount) / 20);
  let eS = 0, eB = 0, gcur = 1, deepest = 1;
  for (let o = 0; o < x.length; o += B) {
    const n = Math.min(B, x.length - o), blk = x.subarray(o, o + n);
    lowC.run(blk, lo, n); highC.run(blk, hi, n); sibC.run(hi, sb, n); bodyC.run(blk, bd, n);
    for (let i = 0; i < n; i++) {
      eS = aSm * eS + (1 - aSm) * sb[i] * sb[i];
      eB = aSm * eB + (1 - aSm) * bd[i] * bd[i];
      let want = 1;
      if (eB > 1e-8) { const ratio = Math.sqrt(eS / eB); if (ratio > thr) want = Math.max(maxCut, thr / ratio); }
      gcur = want < gcur ? want : want + (gcur - want) * rel;
      if (gcur < deepest) deepest = gcur;
      blk[i] = lo[i] + hi[i] * gcur; // bottom half untouched, top half turned down (the two halves sum back to a flat, only phase-shifted, signal)
    }
  }
  return { maxReductionDb: -gainToDb(deepest) };
}

// ------------------------------------------------------------------ hum removal
/** Finds 50 / 60 Hz mains hum (and harmonics) as narrow spectral peaks, and notches them. */
export function detectHum(x) {
  // Welch-style averaged spectrum at ~1.5 Hz resolution (32768-point FFT of 48 kHz)
  const N = 32768, hop = N, frames = Math.min(24, Math.floor(x.length / hop));
  if (frames < 2) return { hz: 0, harmonics: [] };
  const acc = new Float64Array(N / 2 + 1);
  const re = new Float64Array(N), im = new Float64Array(N);
  const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  // choose frames spread evenly across the file
  for (let f = 0; f < frames; f++) {
    const off = Math.floor(((x.length - N) * f) / Math.max(1, frames - 1));
    for (let i = 0; i < N; i++) { re[i] = x[off + i] * win[i]; im[i] = 0; }
    fftPow2(re, im);
    for (let k = 0; k <= N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
  }
  const binHz = FS / N, db = (k) => 10 * Math.log10(acc[k] / frames + 1e-20);
  const peakAt = (hz) => {
    const k0 = Math.round(hz / binHz); let best = -1e9, bk = k0;
    for (let k = k0 - 3; k <= k0 + 3; k++) if (db(k) > best) { best = db(k); bk = k; }
    // parabolic interpolation of the peak in dB: frequency accurate to a few hundredths of a hertz
    const al = db(bk - 1), be = db(bk), ga = db(bk + 1), den = al - 2 * be + ga;
    const delta = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (al - ga)) / den)) : 0;
    // local floor: median of the neighbourhood 12–40 bins away on both sides
    const side = []; for (let d = 12; d <= 40; d++) { side.push(db(bk - d)); side.push(db(bk + d)); } side.sort((a, b) => a - b);
    return { prominence: best - side[side.length >> 1], hz: (bk + delta) * binHz };
  };
  let result = { hz: 0, harmonics: [], score: 0 };
  for (const base of [50, 60]) {
    const hs = [];
    for (let h = 1; h * base < 1200; h++) { const p = peakAt(h * base); if (p.prominence > (h <= 2 ? 12 : 8) && Math.abs(p.hz - h * base) < 1.2) hs.push({ hz: p.hz, prominence: p.prominence }); }
    const score = hs.reduce((a, b) => a + b.prominence, 0);
    if (hs.length >= 2 && hs.some((h) => Math.abs(h.hz - base) < 1.5 || Math.abs(h.hz - 2 * base) < 1.5) && score > result.score) {
      // The mains frequency itself. Trust the strongest peak first, drop any harmonic that disagrees with it
      // (a speech harmonic next to a weak hum line can pull its estimate off), then fit what is left:
      // f0 = Σ w·h·f / Σ w·h², weighted by how far each peak stands out.
      const strongest = hs.reduce((a, b) => (b.prominence > a.prominence ? b : a));
      const f0Pre = strongest.hz / Math.round(strongest.hz / base);
      const kept = hs.filter((h) => Math.abs(h.hz - Math.round(h.hz / base) * f0Pre) < 0.08 + 0.03 * Math.round(h.hz / base));
      let num = 0, den = 0;
      for (const h of kept) { const k = Math.round(h.hz / base), w = h.prominence; num += w * k * h.hz; den += w * k * k; }
      result = { hz: base, f0: num / den, harmonics: hs, score };
    }
  }
  return result;
}
export function humRemove(x, mode = "auto") {
  if (mode === "off") return { hz: 0, harmonics: [] };
  const found = detectHum(x);
  if (!found.hz && mode === "auto") return found;
  const f0 = found.f0 || found.hz || 50;
  // a confirmed hum is a whole harmonic series: notch every harmonic up to 600 Hz, not only the ones loud enough to detect
  const list = []; for (let h = 1; h * f0 < 600; h++) list.push(h * f0);
  filterInPlace(x, list.map((f) => biquad("notch", f, Math.max(20, f / 2.5)))); // a constant ~2.5 Hz wide at every harmonic (tolerates mains drift): hum is exact lines, speech is not
  return found;
}
function fftPow2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

// ------------------------------------------------------------------ WAV export
/** Mono PCM WAV. 16-bit uses TPDF dither so very quiet detail survives the rounding. */
export function wavEncode(x, { bits = 16, sr = FS } = {}) {
  const bytes = bits / 8, dataLen = x.length * bytes;
  const buf = new ArrayBuffer(44 + dataLen), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + dataLen, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * bytes, true);
  v.setUint16(32, bytes, true); v.setUint16(34, bits, true); w(36, "data"); v.setUint32(40, dataLen, true);
  let o = 44;
  if (bits === 16) {
    let seed = 0x9e3779b9;
    const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    for (let i = 0; i < x.length; i++, o += 2) {
      const d = rnd() - rnd(); // triangular, ±1 LSB
      v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767 + d))), true);
    }
  } else {
    for (let i = 0; i < x.length; i++, o += 3) {
      const s = Math.max(-8388608, Math.min(8388607, Math.round(x[i] * 8388607)));
      v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255);
    }
  }
  return buf;
}
