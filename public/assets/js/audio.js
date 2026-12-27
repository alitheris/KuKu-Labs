// audio.js — the audio maths around the voice engine.
// (Chunking, time-stretch and WAV writing follow the VoiceForge reference app.)

export const SR = 24000; // the engine's native sample rate
const CHUNK = 350;

/** Splits text into sentence-sized pieces (at most `max` characters) the engine can handle in one go. */
export function splitText(input, max = CHUNK) {
  const text = input.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  const sentences = text.match(/[^.!?…\n]+[.!?…]*["'”’)\]]*\s*|\n+/g) || [text];
  const out = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = "";
  };
  for (let x of sentences) {
    x = x.replace(/\n+/g, " ");
    while (x.length > max) {
      let i = x.lastIndexOf(",", max);
      if (i < Math.min(80, max / 3)) i = x.lastIndexOf(" ", max);
      if (i < 1) i = max;
      if ((cur + x.slice(0, i)).length > max) push();
      cur += x.slice(0, i + 1);
      push();
      x = x.slice(i + 1);
    }
    if ((cur + x).length > max) push();
    cur += x;
  }
  push();
  return out;
}

/** Calmness (0–100) → engine settings: higher = steadier, longer pauses. */
export function calmSettings(calm) {
  const c = calm / 100;
  return { temperature: 0.95 - 0.65 * c, gap: 0.15 + 0.6 * c };
}

export const calmLabel = (v) => (v < 25 ? "Expressive" : v < 60 ? "Balanced" : v < 85 ? "Calm" : "Very calm");

/** Changes speed without changing pitch (waveform-similarity overlap-add). */
export function stretch(x, r) {
  if (Math.abs(r - 1) < 0.02 || x.length < 4096) return x;
  const N = 1024, H = 512, T = 160;
  const w = new Float32Array(N), wf = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    wf[i] = i < H ? 1 : w[i];
  }
  const n = Math.ceil(x.length / r);
  const y = new Float32Array(n + N);
  let prev = 0;
  for (let o = 0, first = true; ; o += H) {
    let a = Math.round(o * r);
    if (!first) {
      const nat = prev + H;
      let best = a, bs = -1e30;
      for (let d = -T; d <= T; d += 2) {
        const s = a + d;
        if (s < 0 || s + N > x.length) continue;
        let c = 0;
        for (let i = 0; i < H; i += 8) c += x[s + i] * x[nat + i];
        if (c > bs) { bs = c; best = s; }
      }
      a = best;
    }
    if (a + N > x.length || o + N > y.length) break;
    const ww = first ? wf : w;
    for (let i = 0; i < N; i++) y[o + i] += x[a + i] * ww[i];
    prev = a;
    first = false;
  }
  return y.subarray(0, n);
}

export function toInt16(f) {
  const out = new Int16Array(f.length);
  for (let k = 0; k < f.length; k++) {
    const v = Math.max(-1, Math.min(1, f[k]));
    out[k] = v < 0 ? v * 32768 : v * 32767;
  }
  return out;
}

/** Builds a 16-bit mono WAV from a list of Int16Array pieces. */
export function wavBlob(parts, sampleRate = SR) {
  const samples = parts.reduce((a, p) => a + p.length, 0);
  const bytes = samples * 2;
  const h = new DataView(new ArrayBuffer(44));
  const str = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); h.setUint32(4, 36 + bytes, true); str(8, "WAVEfmt ");
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, sampleRate, true); h.setUint32(28, sampleRate * 2, true);
  h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  str(36, "data"); h.setUint32(40, bytes, true);
  return { blob: new Blob([h.buffer, ...parts], { type: "audio/wav" }), seconds: samples / sampleRate };
}

/**
 * Bar heights (14–100) that follow the real loudness of the audio.
 * Walks the pieces in place — long generations are ~100 MB, so no big copies.
 */
export function peaks(parts, bars) {
  let total = 0;
  for (const p of parts) total += p.length;
  const per = Math.max(1, Math.floor(total / bars));
  const sum = new Float64Array(bars);
  const cnt = new Uint32Array(bars);
  let offset = 0;
  for (const p of parts) {
    for (let i = 0; i < p.length; i += 4) {
      let b = Math.floor((offset + i) / per);
      if (b >= bars) b = bars - 1;
      sum[b] += p[i] * p[i];
      cnt[b]++;
    }
    offset += p.length;
  }
  const rms = Array.from(sum, (v, b) => Math.sqrt(v / Math.max(1, cnt[b])));
  const max = Math.max(...rms, 1);
  return rms.map((v) => Math.round(14 + 86 * Math.pow(v / max, 0.7)));
}

export function placeholderBars(n, seed) {
  return Array.from({ length: n }, (_, i) =>
    Math.min(100, Math.round(18 + Math.abs(Math.sin(i * 0.5 + seed) * 44 + Math.sin(i * 1.3 + seed * 2) * 26)))
  );
}

/** Decodes any browser-readable audio file to mono 24 kHz samples. */
export async function decodeToMono24k(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  } finally {
    ctx.close();
  }
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * SR)), SR);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  return (await offline.startRendering()).getChannelData(0).slice();
}

/**
 * The engine learns a voice from about 10 seconds of speech. Given a longer
 * recording, pick the clearest 10 seconds (most speech, least silence).
 */
export function bestWindow(pcm, seconds = 10) {
  const win = seconds * SR;
  const frame = SR / 10;
  const frames = Math.floor(pcm.length / frame);
  const rms = [];
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * frame; i < (f + 1) * frame; i += 2) s += pcm[i] * pcm[i];
    rms.push(Math.sqrt(s / (frame / 2)));
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
  const gate = Math.max(0.005, loud * 0.25);
  const voiced = rms.map((v) => (v > gate ? v : 0));
  const voicedSeconds = voiced.filter(Boolean).length / 10;
  if (voicedSeconds < 2) throw new Error("We couldn't hear enough speech in that recording. Try a clearer, longer sample.");

  if (pcm.length <= win) return { pcm, voicedSeconds };
  const w = win / frame;
  let sum = voiced.slice(0, w).reduce((a, b) => a + b, 0);
  let best = sum, bestAt = 0;
  for (let s = 1; s + w <= voiced.length; s++) {
    sum += voiced[s + w - 1] - voiced[s - 1];
    if (sum > best) { best = sum; bestAt = s; }
  }
  return { pcm: pcm.slice(bestAt * frame, bestAt * frame + win), voicedSeconds };
}
