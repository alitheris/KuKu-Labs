// dfn-core.js — DeepFilterNet3 speech enhancement, running on ONNX Runtime.
//
// DeepFilterNet3 (Schröter et al., MIT / Apache-2.0) is a state-of-the-art neural
// speech enhancer: it removes noise AND part of the room reverb from a recording at
// full 48 kHz bandwidth. The three neural networks come from the official release;
// everything around them (windowed STFT, ERB features with running normalisation, the
// mask + 5-tap "deep filter" across neighbouring frames, resynthesis) is reproduced
// here from the official reference implementation (libDF), and is verified against
// the official command-line program's output (see tests/enhancer.test.js).
//
// Pure JavaScript, no DOM: it runs in a Web Worker in the browser and in Node for tests.
// The caller supplies `ort` (onnxruntime-web or onnxruntime-node) and the three sessions.

export const SR = 48000;
export const HOP = 480; // 10 ms
const FFT_N = 960;
const NF = FFT_N / 2 + 1; // 481 frequency bins
const NB_ERB = 32;
const NB_DF = 96;
const DF_ORDER = 5;
const LOOKAHEAD = 2; // frames the networks look ahead
const ALPHA = 0.99; // running-normalisation smoothing (tau = 1 s, 10 ms hop)
const MIN_DB = -15; // below this local SNR: pure noise, mask to zero
const MAX_DB = 35; // above this: clean speech, leave untouched

// ------------------------------------------------------------------ ERB bands
const freq2erb = (f) => 9.265 * Math.log1p(f / (24.7 * 9.265));
const erb2freq = (n) => 24.7 * 9.265 * (Math.exp(n / 9.265) - 1);

export function erbBands(sr = SR, fft = FFT_N, nb = NB_ERB, minFreqs = 2) {
  const nyq = sr / 2, width = sr / fft;
  const low = freq2erb(0), high = freq2erb(nyq), step = (high - low) / nb;
  const erb = new Array(nb).fill(0);
  let prev = 0, over = 0;
  for (let i = 1; i <= nb; i++) {
    const fb = Math.round(erb2freq(low + i * step) / width);
    let n = fb - prev - over;
    if (n < minFreqs) { over = minFreqs - n; n = minFreqs; } else over = 0;
    erb[i - 1] = n;
    prev = fb;
  }
  erb[nb - 1] += 1;
  const tooLarge = erb.reduce((a, b) => a + b, 0) - (fft / 2 + 1);
  if (tooLarge > 0) erb[nb - 1] -= tooLarge;
  return erb;
}

// ------------------------------------------------------------------ FFT (n = 960 = 4·4·4·3·5)
function createFFT(N) {
  const factors = [];
  let m = N;
  for (const p of [4, 4, 4, 3, 5, 2]) while (m % p === 0 && m > 1) { factors.push(p); m /= p; }
  if (m !== 1) throw new Error("unsupported FFT size");
  const twr = new Float64Array(N), twi = new Float64Array(N);
  for (let j = 0; j < N; j++) { twr[j] = Math.cos((2 * Math.PI * j) / N); twi[j] = -Math.sin((2 * Math.PI * j) / N); }
  const small = {};
  for (const p of new Set(factors)) {
    const r = new Float64Array(p * p), i = new Float64Array(p * p);
    for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) { r[a * p + b] = Math.cos((2 * Math.PI * a * b) / p); i[a * p + b] = -Math.sin((2 * Math.PI * a * b) / p); }
    small[p] = { r, i };
  }
  const tr = new Float64Array(8), ti = new Float64Array(8);
  const yr = new Float64Array(N), yi = new Float64Array(N);

  function rec(xr, xi, xo, xs, yo, n, fi) {
    if (n === 1) { yr[yo] = xr[xo]; yi[yo] = xi[xo]; return; }
    const p = factors[fi], mm = n / p;
    for (let q = 0; q < p; q++) rec(xr, xi, xo + q * xs, xs * p, yo + q * mm, mm, fi + 1);
    const step = N / n, { r: sr, i: si } = small[p];
    for (let k = 0; k < mm; k++) {
      for (let q = 0; q < p; q++) {
        const idx = yo + q * mm + k, w = q * k * step, a = yr[idx], b = yi[idx];
        tr[q] = a * twr[w] - b * twi[w];
        ti[q] = a * twi[w] + b * twr[w];
      }
      for (let r = 0; r < p; r++) {
        let ar = 0, ai = 0;
        for (let q = 0; q < p; q++) { const c = sr[r * p + q], s = si[r * p + q]; ar += tr[q] * c - ti[q] * s; ai += tr[q] * s + ti[q] * c; }
        yr[yo + k + r * mm] = ar; yi[yo + k + r * mm] = ai;
      }
    }
  }
  return function fft(re, im, outRe, outIm) {
    rec(re, im, 0, 1, 0, N, 0);
    outRe.set(yr); outIm.set(yi);
  };
}

// ------------------------------------------------------------------ the enhancer
export class DfnEnhancer {
  /** @param {{enc, erbDec, dfDec}} sessions  three ONNX Runtime sessions; @param ort the runtime module */
  constructor(ort, sessions) {
    this.ort = ort;
    this.s = sessions;
    this.erb = erbBands();
    this.fft = createFFT(FFT_N);
    this.win = new Float32Array(FFT_N);
    for (let i = 0; i < FFT_N; i++) {
      const s = Math.sin((0.5 * Math.PI * (i + 0.5)) / (FFT_N / 2));
      this.win[i] = Math.sin(0.5 * Math.PI * s * s);
    }
    this.wnorm = 1 / ((FFT_N * FFT_N) / (2 * HOP));
    this.re = new Float64Array(FFT_N); this.im = new Float64Array(FFT_N);
    this.oRe = new Float64Array(FFT_N); this.oIm = new Float64Array(FFT_N);
  }

  /**
   * Enhances `pcm` (Float32, mono, 48 kHz). Works in independent segments so memory stays small
   * even for very long recordings; each segment gets a few seconds of context on both sides.
   * @param {object} o
   * @param {number} o.mix        0..1, how much of the ORIGINAL to blend back (0 = full enhancement)
   * @param {number} o.segFrames  frames per segment core (default 1500 = 15 s)
   * @param {number} o.leadFrames context before each segment (default 300 = 3 s), for state warm-up
   * @param {(p:number)=>void} o.onProgress
   * @param {()=>boolean} o.cancelled
   */
  async process(pcm, o = {}) {
    const { mix = 0, segFrames = 1500, leadFrames = 300, onProgress, cancelled } = o;
    const n = pcm.length;
    const out = new Float32Array(n);
    const totalFrames = Math.ceil(n / HOP);
    const XFADE = 480; // 10 ms cross-fade between neighbouring segments
    const tail = 12; // frames of future context after a segment's core

    for (let f0 = 0; f0 < totalFrames; f0 += segFrames) {
      if (cancelled && cancelled()) throw new Error("cancelled");
      const f1 = Math.min(totalFrames, f0 + segFrames);
      const lead = Math.min(leadFrames, f0);
      const a = (f0 - lead) * HOP; // first sample fed in
      const b = Math.min(n, (f1 + tail) * HOP);
      const seg = await this._segment(pcm.subarray(a, b), mix);
      // seg[k] corresponds to input sample a + k. Neighbouring segments overlap by 2·X samples around
      // their join; each is weighted by a linear ramp (down for the earlier one, up for the later one),
      // so the weights always add up to exactly 1 and the join cannot click.
      const coreStart = f0 * HOP, coreEnd = Math.min(n, f1 * HOP);
      const first = f0 === 0, last = f1 >= totalFrames;
      const from = first ? coreStart : coreStart - XFADE, to = last ? coreEnd : Math.min(n, coreEnd + XFADE);
      for (let i = from; i < to; i++) {
        const wIn = first ? 1 : Math.min(1, Math.max(0, (i - (coreStart - XFADE) + 0.5) / (2 * XFADE)));
        const wOut = last ? 1 : 1 - Math.min(1, Math.max(0, (i - (coreEnd - XFADE) + 0.5) / (2 * XFADE)));
        out[i] += seg[i - a] * wIn * wOut;
      }
      onProgress && onProgress(f1 / totalFrames);
      await new Promise((r) => setTimeout(r, 0)); // let the worker breathe (messages, cancel)
    }
    return out;
  }

  /** One independent run: STFT → features → networks → mask + deep filter → iSTFT. */
  async _segment(x, mix) {
    const { ort } = this;
    const n = x.length;
    const T = Math.ceil(n / HOP) + LOOKAHEAD + 2; // + frames to flush the lookahead and the STFT delay
    const spec = new Float32Array(T * NF * 2); // interleaved re, im
    const featErb = new Float32Array(T * NB_ERB);
    const featSpec = new Float32Array(2 * T * NB_DF);

    // ---- analysis + features (running normalisation states start from the reference's initial values)
    const meanState = new Float32Array(NB_ERB);
    for (let i = 0; i < NB_ERB; i++) meanState[i] = -60 + (i * (-90 - -60)) / (NB_ERB - 1);
    const unitState = new Float32Array(NB_DF);
    for (let i = 0; i < NB_DF; i++) unitState[i] = 0.001 + (i * (0.0001 - 0.001)) / (NB_DF - 1);
    const mem = new Float32Array(FFT_N - HOP);
    const { win, re, im, oRe, oIm, erb } = this;
    for (let t = 0; t < T; t++) {
      for (let i = 0; i < FFT_N - HOP; i++) re[i] = mem[i] * win[i];
      for (let i = 0; i < HOP; i++) {
        const s = t * HOP + i < n ? x[t * HOP + i] : 0;
        re[FFT_N - HOP + i] = s * win[FFT_N - HOP + i];
        mem[i] = s; // (the 50 % overlap: the new hop becomes the next frame's first half)
      }
      im.fill(0);
      this.fft(re, im, oRe, oIm);
      const base = t * NF * 2;
      for (let k = 0; k < NF; k++) { spec[base + 2 * k] = oRe[k] * this.wnorm; spec[base + 2 * k + 1] = oIm[k] * this.wnorm; }
      // ERB band energies in dB, mean-normalised
      let k0 = 0;
      for (let b = 0; b < NB_ERB; b++) {
        const w = erb[b];
        let e = 0;
        for (let j = 0; j < w; j++) { const r = spec[base + 2 * (k0 + j)], q = spec[base + 2 * (k0 + j) + 1]; e += (r * r + q * q) / w; }
        k0 += w;
        const db = Math.log10(e + 1e-10) * 10;
        meanState[b] = db * (1 - ALPHA) + meanState[b] * ALPHA;
        featErb[t * NB_ERB + b] = (db - meanState[b]) / 40;
      }
      // first 96 complex bins, unit-normalised
      for (let f = 0; f < NB_DF; f++) {
        const r = spec[base + 2 * f], q = spec[base + 2 * f + 1];
        unitState[f] = Math.hypot(r, q) * (1 - ALPHA) + unitState[f] * ALPHA;
        const d = Math.sqrt(unitState[f]);
        featSpec[t * NB_DF + f] = r / d;
        featSpec[T * NB_DF + t * NB_DF + f] = q / d;
      }
    }

    // ---- the three networks, over the whole segment
    const T3 = (d, dims) => new ort.Tensor("float32", d, dims);
    const enc = await this.s.enc.run({ feat_erb: T3(featErb, [1, 1, T, NB_ERB]), feat_spec: T3(featSpec, [1, 2, T, NB_DF]) });
    const dec = await this.s.erbDec.run({ emb: enc.emb, e3: enc.e3, e2: enc.e2, e1: enc.e1, e0: enc.e0 });
    const dfo = await this.s.dfDec.run({ emb: enc.emb, c0: enc.c0 });
    const lsnr = enc.lsnr.data, gains = dec.m.data, coefs = dfo.coefs.data;

    // ---- apply: mask (stage 1) + deep filtering (stage 2), then resynthesis
    // The networks only see the past; the reference gets its look-ahead by applying the decision
    // made at frame k + 2 to the audio of frame k. So frame k reads the network output at index k + LOOKAHEAD.
    const K = T - LOOKAHEAD;
    const synth = new Float32Array(K * HOP);
    const synMem = new Float32Array(FFT_N - HOP);
    const frame = new Float32Array(NF * 2);
    for (let k = 0; k < K; k++) {
      const d = k + LOOKAHEAD; // index into the network outputs
      const l = lsnr[d];
      const nb = k * NF * 2;
      let stage = 2; // 0 = leave noisy, 1 = zero, 2 = mask + DF
      if (l < MIN_DB) stage = 1;
      else if (l > MAX_DB) stage = 0;

      if (stage === 0) {
        for (let i = 0; i < NF * 2; i++) frame[i] = spec[nb + i];
      } else if (stage === 1) {
        frame.fill(0);
      } else {
        // 1) ERB gains on the noisy frame
        let k0 = 0;
        for (let b = 0; b < NB_ERB; b++) {
          const g = gains[d * NB_ERB + b], w = erb[b];
          for (let j = 0; j < w; j++) { frame[2 * (k0 + j)] = spec[nb + 2 * (k0 + j)] * g; frame[2 * (k0 + j) + 1] = spec[nb + 2 * (k0 + j) + 1] * g; }
          k0 += w;
        }
        // 2) deep filter on the lowest 96 bins: a learned complex 5-tap filter across frames k-2 … k+2
        for (let f = 0; f < NB_DF; f++) {
          let ar = 0, ai = 0;
          for (let o = 0; o < DF_ORDER; o++) {
            const tt = k - 2 + o;
            if (tt < 0 || tt >= T) continue;
            const sr = spec[tt * NF * 2 + 2 * f], si = spec[tt * NF * 2 + 2 * f + 1];
            const c = (d * NB_DF + f) * (DF_ORDER * 2) + o * 2;
            const cr = coefs[c], ci = coefs[c + 1];
            ar += sr * cr - si * ci;
            ai += sr * ci + si * cr;
          }
          frame[2 * f] = ar; frame[2 * f + 1] = ai;
        }
      }
      if (mix > 0) for (let i = 0; i < NF * 2; i++) frame[i] = frame[i] * (1 - mix) + spec[nb + i] * mix;

      // inverse FFT (Hermitian), window, overlap-add
      re[0] = frame[0]; im[0] = 0;
      re[FFT_N / 2] = frame[2 * (FFT_N / 2)]; im[FFT_N / 2] = 0;
      for (let q = 1; q < FFT_N / 2; q++) {
        re[q] = frame[2 * q]; im[q] = -frame[2 * q + 1]; // conjugate in → real part of forward FFT = inverse
        re[FFT_N - q] = frame[2 * q]; im[FFT_N - q] = frame[2 * q + 1];
      }
      this.fft(re, im, oRe, oIm);
      for (let i = 0; i < HOP; i++) synth[k * HOP + i] = oRe[i] * win[i] + synMem[i];
      for (let i = 0; i < HOP; i++) synMem[i] = oRe[HOP + i] * win[HOP + i];
    }
    // The STFT pipeline delays the signal by one hop: drop it so the output lines up with the input.
    return synth.subarray(HOP, HOP + n);
  }
}
