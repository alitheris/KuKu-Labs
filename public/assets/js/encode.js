// encode.js — turns audio into a file people can download: WAV (16-bit, 24-bit or 32-bit float) or MP3.
// Everything happens in the browser. MP3 is made in a worker (assets/js/mp3-worker.js, with the lamejs encoder) so the page stays responsive,
// and the encoder is only downloaded the first time someone asks for an MP3.

/** Sample rates an MP3 can have. Anything else is resampled to the nearest one at or below it (48 kHz at most). */
export const MP3_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
/** The highest bitrate each kind of MP3 allows: 160 kbps below 32 kHz (MPEG-2/2.5), 320 kbps from 32 kHz (MPEG-1). */
export const mp3MaxKbps = (rate) => (rate >= 32000 ? 320 : 160);
export const mp3RateFor = (rate) => [...MP3_RATES].reverse().find((r) => r <= rate) || 8000;

/** A WAV file from one or more channels of Float32 samples (-1…1). `bits` is 16, 24 or 32 (32 = floating point). */
export function wavFromChannels(channels, sampleRate, bits = 16) {
  const ch = channels.length, n = channels[0].length, bytes = bits / 8, float = bits === 32;
  const buf = new ArrayBuffer(44 + n * ch * bytes);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * ch * bytes, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * bytes, true); v.setUint16(32, ch * bytes, true); v.setUint16(34, bits, true);
  str(36, "data"); v.setUint32(40, n * ch * bytes, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i] || 0));
      if (float) v.setFloat32(o, s, true);
      else if (bits === 24) { const x = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff); v.setUint8(o, x & 255); v.setUint8(o + 1, (x >> 8) & 255); v.setUint8(o + 2, (x >> 16) & 255); }
      else v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += bytes;
    }
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** Reads a PCM WAV file (8/16/24-bit or 32-bit float, any channel count) into Float32 channels. Returns null for anything else. */
export function readWav(arrayBuffer) {
  const v = new DataView(arrayBuffer);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (arrayBuffer.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let o = 12, fmt = null;
  while (o + 8 <= arrayBuffer.byteLength) {
    const id = tag(o), size = v.getUint32(o + 4, true), body = o + 8;
    if (id === "fmt ") fmt = { format: v.getUint16(body, true), ch: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    if (id === "data" && fmt) {
      const { ch, bits } = fmt, float = fmt.format === 3, step = bits / 8, n = Math.floor(Math.min(size, arrayBuffer.byteLength - body) / (step * ch));
      if (!(fmt.format === 1 || float || fmt.format === 0xfffe) || ![8, 16, 24, 32].includes(bits)) return null;
      const out = Array.from({ length: ch }, () => new Float32Array(n));
      let p = body;
      for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, p += step) {
        out[c][i] = float && bits === 32 ? v.getFloat32(p, true) : bits === 16 ? v.getInt16(p, true) / 32768 : bits === 24 ? ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608) : bits === 32 ? v.getInt32(p, true) / 2147483648 : (v.getUint8(p) - 128) / 128;
      }
      return { channels: out, sampleRate: fmt.rate };
    }
    o = body + size + (size & 1);
  }
  return null;
}

/** Changes the sample rate and/or the number of channels, with the browser's own high-quality resampler. */
export async function render(channels, fromRate, toRate, toChannels = channels.length) {
  if (fromRate === toRate && toChannels === channels.length) return channels;
  const n = channels[0].length, len = Math.max(1, Math.ceil((n * toRate) / fromRate));
  const ctx = new OfflineAudioContext(toChannels, len, toRate);
  const src = ctx.createBufferSource();
  const b = ctx.createBuffer(channels.length, n, fromRate);
  channels.forEach((c, i) => b.copyToChannel(c, i));
  src.buffer = b;
  src.connect(ctx.destination);
  src.start();
  const r = await ctx.startRendering();
  return Array.from({ length: toChannels }, (_, i) => r.getChannelData(i));
}

/** An MP3 file. Resamples first if the rate isn't one an MP3 can have. onProgress(0…1) while it encodes. */
export async function mp3FromChannels(channels, sampleRate, kbps = 192, onProgress) {
  const rate = mp3RateFor(sampleRate);
  const chs = (await render(channels, sampleRate, rate, Math.min(2, channels.length))).map((c) => new Float32Array(c)); // copies: they are handed to the worker
  const bitrate = Math.min(kbps, mp3MaxKbps(rate));
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./mp3-worker.js", import.meta.url), { type: "module" });
    w.onmessage = ({ data }) => {
      if (data.type === "progress") { if (onProgress) onProgress(data.value); return; }
      w.terminate();
      if (data.type === "done") resolve(new Blob(data.parts, { type: "audio/mpeg" }));
      else reject(new Error(data.message || "The MP3 couldn’t be made."));
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || "The MP3 encoder couldn’t start.")); };
    w.postMessage({ channels: chs, sampleRate: rate, kbps: bitrate }, chs.map((c) => c.buffer));
  });
}

/** Saves a Blob as a file. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
