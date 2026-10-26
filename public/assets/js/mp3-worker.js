// mp3-worker.js — makes an MP3 from Float32 channels, off the main thread (see encode.js). Uses lamejs (LGPL-3.0), served from this site.
import { Mp3Encoder } from "/assets/vendor/lamejs-1.2.7/lamejs.min.js";

const BLOCK = 1152 * 16;
const toInt16 = (f, from, to) => {
  const out = new Int16Array(to - from);
  for (let i = from; i < to; i++) { const s = Math.max(-1, Math.min(1, f[i])); out[i - from] = s < 0 ? s * 0x8000 : s * 0x7fff; }
  return out;
};

self.onmessage = ({ data }) => {
  try {
    const { channels, sampleRate, kbps } = data;
    const stereo = channels.length > 1, n = channels[0].length;
    const enc = new Mp3Encoder(stereo ? 2 : 1, sampleRate, kbps);
    const parts = [];
    let last = 0;
    for (let i = 0; i < n; i += BLOCK) {
      const end = Math.min(n, i + BLOCK);
      const out = stereo ? enc.encodeBuffer(toInt16(channels[0], i, end), toInt16(channels[1], i, end)) : enc.encodeBuffer(toInt16(channels[0], i, end));
      if (out.length) parts.push(new Uint8Array(out));
      const p = end / n;
      if (p - last > 0.02) { last = p; self.postMessage({ type: "progress", value: p }); }
    }
    const tail = enc.flush();
    if (tail.length) parts.push(new Uint8Array(tail));
    self.postMessage({ type: "done", parts });
  } catch (e) {
    self.postMessage({ type: "error", message: String((e && e.message) || e) });
  }
};
