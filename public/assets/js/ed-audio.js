// ed-audio.js — the Voice Editor's sound: reading files, playing the timeline, mixing it down for export, and analysing audio
// (waveforms, silences, peaks). All in the browser with the Web Audio API.
//
// The project's audio ("assets") is kept at 48 kHz, as Float32 channels. A clip is a window onto an asset:
//   { id, trackId, assetId, name, start (s, on the timeline), offset (s, into the asset), duration (s), gain (dB), fadeIn (s), fadeOut (s) }
// A track: { id, name, volume (dB), pan (-1…1), mute, solo }.

export const RATE = 48000;
export const dbToGain = (db) => (db <= -60 ? 0 : Math.pow(10, db / 20));
export const gainToDb = (g) => (g <= 0.001 ? -60 : 20 * Math.log10(g));
export const projectEnd = (p) => p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);

export class ReadError extends Error {}

/** Reads any audio file the browser understands (WAV, MP3, M4A, OGG, FLAC, or the sound of a video) into 48 kHz channels. */
export async function decodeFile(file) {
  const bytes = await file.arrayBuffer();
  const off = new OfflineAudioContext(2, 1, RATE);
  let audio;
  try { audio = await new Promise((res, rej) => off.decodeAudioData(bytes, res, rej)); }
  catch (e) { throw new ReadError(`“${file.name}” couldn’t be read. Try a WAV, MP3, M4A, OGG or FLAC file.`); }
  if (!audio.length) throw new ReadError(`“${file.name}” has no audio in it.`);
  if (audio.sampleRate !== RATE) audio = await resampleBuffer(audio, RATE);
  const n = Math.min(audio.numberOfChannels, 2);
  return { channels: Array.from({ length: n }, (_, i) => new Float32Array(audio.getChannelData(i))), sampleRate: RATE };
}

async function resampleBuffer(buf, rate) {
  const off = new OfflineAudioContext(Math.min(2, buf.numberOfChannels), Math.ceil(buf.duration * rate), rate);
  const s = off.createBufferSource(); s.buffer = buf; s.connect(off.destination); s.start();
  return off.startRendering();
}
/** Mono or stereo Float32 at any rate → 48 kHz channels. */
export async function toProjectRate(channels, rate) {
  if (rate === RATE) return channels;
  const off = new OfflineAudioContext(1, 1, rate), b = off.createBuffer(channels.length, channels[0].length, rate);
  channels.forEach((c, i) => b.copyToChannel(c, i));
  const r = await resampleBuffer(b, RATE);
  return Array.from({ length: r.numberOfChannels }, (_, i) => new Float32Array(r.getChannelData(i)));
}

// ------------------------------------------------------------------------------------------------ analysis
/** The loudest sample in every block of `block` samples (all channels): what the waveforms are drawn from. */
export function peaks(channels, block = 256) {
  const n = channels[0].length, out = new Float32Array(Math.ceil(n / block));
  for (let b = 0; b < out.length; b++) {
    let m = 0;
    const end = Math.min(n, (b + 1) * block);
    for (const c of channels) for (let i = b * block; i < end; i++) { const v = c[i] < 0 ? -c[i] : c[i]; if (v > m) m = v; }
    out[b] = m;
  }
  return out;
}
/** The loudest sample between two times (seconds into the asset). */
export function peakOf(channels, from, to) {
  const a = Math.max(0, Math.floor(from * RATE)), z = Math.min(channels[0].length, Math.ceil(to * RATE));
  let m = 0;
  for (const c of channels) for (let i = a; i < z; i++) { const v = c[i] < 0 ? -c[i] : c[i]; if (v > m) m = v; }
  return m;
}
/**
 * The parts of an asset that are not silence, between `from` and `to` (seconds): a pause quieter than `thresholdDb` for at least
 * `minSilence` seconds is removed, keeping `pad` seconds on each side so words aren't clipped. Returns [[start, end], …] in asset time.
 */
export function speechSegments(channels, from, to, { thresholdDb = -42, minSilence = 0.4, pad = 0.08 } = {}) {
  const win = Math.round(RATE * 0.01), a = Math.floor(from * RATE), z = Math.min(channels[0].length, Math.ceil(to * RATE));
  const thr = Math.pow(10, thresholdDb / 20), loud = [];
  for (let i = a; i < z; i += win) {
    let s = 0, k = 0;
    for (const c of channels) for (let j = i; j < Math.min(z, i + win); j++) { s += c[j] * c[j]; k++; }
    loud.push(Math.sqrt(s / Math.max(1, k)) > thr);
  }
  const segs = [];
  let cur = null, quiet = 0;
  const t = (w) => from + (w * win) / RATE;
  for (let w = 0; w < loud.length; w++) {
    if (loud[w]) {
      if (!cur) cur = [t(w), t(w + 1)];
      else if (quiet >= minSilence) { segs.push(cur); cur = [t(w), t(w + 1)]; } // a long pause ended: start a new segment
      cur[1] = t(w + 1); quiet = 0;
    } else if (cur) quiet += win / RATE;
  }
  if (cur) segs.push(cur);
  return segs.map(([s, e]) => [Math.max(from, s - pad), Math.min(to, e + pad)]).reduce((acc, s) => { // padding can make neighbours touch: join them
    const last = acc[acc.length - 1];
    if (last && s[0] <= last[1] + 0.001) last[1] = Math.max(last[1], s[1]); else acc.push(s);
    return acc;
  }, []);
}

// ------------------------------------------------------------------------------------------------ the graph (shared by playback and export)
/** Sets a clip's volume curve (gain and fades) on `param`, for a clip heard from `t0` seconds into it, starting at context time `when`. */
function envelope(param, clip, t0, when) {
  const base = dbToGain(clip.gain || 0), dur = clip.duration;
  const fi = Math.min(clip.fadeIn || 0, dur), fo = Math.min(clip.fadeOut || 0, dur - fi);
  const at = (t) => when + (t - t0);
  const level = (t) => base * Math.min(fi > 0 && t < fi ? t / fi : 1, fo > 0 && t > dur - fo ? (dur - t) / fo : 1);
  param.setValueAtTime(level(t0), when);
  if (fi > 0 && t0 < fi) param.linearRampToValueAtTime(base, at(fi));
  if (fo > 0) {
    if (t0 < dur - fo) param.setValueAtTime(base, at(dur - fo));
    param.linearRampToValueAtTime(0, at(dur));
  }
}
/** Builds the tracks' gain and pan nodes into `dest`. Muted tracks (or tracks left out by solo) get no node. */
function trackNodes(ac, tracks, dest) {
  const solo = tracks.some((t) => t.solo), out = new Map();
  for (const t of tracks) {
    if (t.mute || (solo && !t.solo)) continue;
    const g = ac.createGain(); g.gain.value = dbToGain(t.volume || 0);
    const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, t.pan || 0));
    g.connect(p).connect(dest);
    out.set(t.id, g);
  }
  return out;
}
/** Schedules every clip heard from timeline position `pos` (seconds) onwards, starting at context time `when`. Returns the sources. */
function schedule(ac, project, buffers, dest, pos, when, until = Infinity) {
  const tracks = trackNodes(ac, project.tracks, dest), srcs = [];
  for (const c of project.clips) {
    const tn = tracks.get(c.trackId), buf = buffers(c.assetId);
    if (!tn || !buf || c.start + c.duration <= pos || c.start >= until) continue;
    const t0 = Math.max(0, pos - c.start), at = when + Math.max(0, c.start - pos);
    const len = Math.min(c.duration - t0, until - Math.max(pos, c.start));
    if (len <= 0) continue;
    const s = ac.createBufferSource(); s.buffer = buf;
    const g = ac.createGain(); envelope(g.gain, c, t0, at);
    s.connect(g).connect(tn);
    s.start(at, c.offset + t0, len);
    srcs.push(s);
  }
  return srcs;
}

/**
 * Renders the project (or part of it) to channels, at any sample rate: the export. The browser's own resampler is used for other rates.
 * normalize: bring the loudest peak to -1 dBFS.
 */
export async function mixdown(project, buffers, { sampleRate = RATE, channels = 2, from = 0, to = projectEnd(project), normalize = false } = {}) {
  const len = Math.max(1, Math.ceil((to - from) * sampleRate));
  const ac = new OfflineAudioContext(channels, len, sampleRate);
  const master = ac.createGain(); master.gain.value = dbToGain(project.masterDb || 0); master.connect(ac.destination);
  schedule(ac, project, buffers, master, from, 0, to);
  const r = await ac.startRendering();
  const out = Array.from({ length: channels }, (_, i) => r.getChannelData(i));
  let peak = 0;
  for (const c of out) for (let i = 0; i < c.length; i++) { const v = c[i] < 0 ? -c[i] : c[i]; if (v > peak) peak = v; }
  const g = normalize && peak > 0 ? 0.891 / peak : peak > 1 ? 1 / peak : 1; // (never clips: anything over full scale is brought down)
  if (g !== 1) for (const c of out) for (let i = 0; i < c.length; i++) c[i] *= g;
  return { channels: out, peak };
}

// ------------------------------------------------------------------------------------------------ playback
export class Player {
  constructor() {
    this.ac = null; this.srcs = []; this.playing = false; this.startPos = 0; this.startAt = 0; this.preview = null;
    this.cache = new Map(); // assetId → AudioBuffer
  }
  ensure() {
    if (!this.ac) {
      this.ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
      this.master = this.ac.createGain();
      this.analyser = this.ac.createAnalyser(); this.analyser.fftSize = 2048;
      this.master.connect(this.analyser).connect(this.ac.destination);
    }
    if (this.ac.state === "suspended") this.ac.resume().catch(() => {});
    return this.ac;
  }
  /** An AudioBuffer for an asset (made once). */
  buffer(asset) {
    if (!asset) return null;
    let b = this.cache.get(asset.id);
    if (!b) {
      const ac = this.ensure();
      b = ac.createBuffer(asset.channels.length, asset.channels[0].length, asset.sampleRate || RATE);
      asset.channels.forEach((c, i) => b.copyToChannel(c, i));
      this.cache.set(asset.id, b);
    }
    return b;
  }
  forget(id) { this.cache.delete(id); }
  /** Plays the project from `pos` seconds. onEnd is called when it reaches the end. */
  play(project, assets, pos, onEnd) {
    this.stop();
    const ac = this.ensure();
    this.master.gain.value = dbToGain(project.masterDb || 0);
    const when = ac.currentTime + 0.05;
    this.srcs = schedule(ac, project, (id) => this.buffer(assets.get(id)), this.master, pos, when);
    this.playing = true; this.startPos = pos; this.startAt = when;
    const end = projectEnd(project);
    clearTimeout(this.endTimer);
    if (end > pos) this.endTimer = setTimeout(() => { if (this.playing) { this.stop(); onEnd && onEnd(); } }, (end - pos) * 1000 + 120);
    else { this.playing = false; onEnd && onEnd(); }
  }
  get position() { return this.playing ? this.startPos + Math.max(0, this.ac.currentTime - this.startAt) : this.startPos; }
  stop() {
    clearTimeout(this.endTimer);
    for (const s of this.srcs) { try { s.stop(); } catch (e) { /* already stopped */ } }
    if (this.playing) this.startPos = this.position;
    this.srcs = []; this.playing = false;
  }
  /** Hears one asset on its own (the media list's play buttons). */
  audition(asset, onEnd) {
    this.stopAudition();
    const ac = this.ensure(), s = ac.createBufferSource();
    s.buffer = this.buffer(asset); s.connect(this.master); s.start();
    s.onended = () => { if (this.preview === s) { this.preview = null; onEnd && onEnd(); } };
    this.preview = s;
  }
  stopAudition() { if (this.preview) { const p = this.preview; this.preview = null; try { p.stop(); } catch (e) { /* done */ } } }
  /** The current output level (0…1), for the meter. */
  level() {
    if (!this.analyser) return 0;
    const d = this.levelBuf || (this.levelBuf = new Float32Array(this.analyser.fftSize));
    this.analyser.getFloatTimeDomainData(d);
    let m = 0; for (let i = 0; i < d.length; i++) { const v = d[i] < 0 ? -d[i] : d[i]; if (v > m) m = v; }
    return m;
  }
}
