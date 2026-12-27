// live-player.js — plays speech while it is still being made: pieces are queued one after another on the audio clock. When the speech is finished the
// ordinary player takes over (results.js).
export class LivePlayer {
  constructor(rate = 24000) {
    this.rate = rate; this.chunks = []; this.seconds = 0; // what has been made so far
    this.ctx = null; this.playing = false; this.finished = false; this.wanted = false;
    this.queue = []; this.next = 0; this.at = 0; // scheduled pieces { t0, from, dur }, the next free moment on the clock, and where playback starts from
    this.onchange = null; this.ended = false;
  }
  /** Called inside a click, so the browser lets sound start a moment later. */
  prime() {
    if (this.ctx) return;
    try { const C = window.AudioContext || window.webkitAudioContext; this.ctx = new C(); this.ctx.resume().catch(() => {}); } catch (e) { this.ctx = null; }
  }
  push(pcm) {
    if (!pcm.length) return;
    this.chunks.push({ pcm, from: this.seconds });
    this.seconds += pcm.length / this.rate;
    if (this.playing) this._schedule(this.chunks[this.chunks.length - 1], 0);
  }
  /** Everything has been made. */
  end() { this.finished = true; if (this.playing) this._watchEnd(); }
  _schedule({ pcm, from }, skip) {
    const buf = this.ctx.createBuffer(1, pcm.length, this.rate), src = this.ctx.createBufferSource();
    buf.copyToChannel(pcm, 0);
    src.buffer = buf; src.connect(this.ctx.destination);
    const t0 = Math.max(this.next, this.ctx.currentTime + 0.06), dur = pcm.length / this.rate - skip;
    src.start(t0, skip);
    this.queue.push({ t0, from: from + skip, dur, src });
    this.next = t0 + dur;
  }
  play() {
    if (this.playing || this.ended) return;
    this.prime();
    if (!this.ctx) return;
    this.playing = true;
    this.ctx.resume().catch(() => {});
    this.next = 0; this.queue = [];
    for (const c of this.chunks) { const len = c.pcm.length / this.rate; if (c.from + len > this.at + 0.005) this._schedule(c, Math.max(0, this.at - c.from)); }
    if (this.finished) this._watchEnd();
    this._tell();
  }
  /** Seconds into the speech. */
  get time() {
    if (!this.playing) return this.at;
    const now = this.ctx.currentTime;
    let t = this.at;
    for (const q of this.queue) { if (now < q.t0) break; t = q.from + Math.min(q.dur, now - q.t0); }
    return t;
  }
  pause() {
    if (!this.playing) return;
    this.at = this.time;
    this._silence();
    this._tell();
  }
  _silence() { this.playing = false; clearTimeout(this._timer); this.queue.forEach((q) => { try { q.src.stop(); } catch (e) { /* already over */ } }); this.queue = []; }
  _watchEnd() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => { if (!this.playing) return; if (this.ctx.currentTime < this.next - 0.02) return this._watchEnd(); this._silence(); this.at = 0; this.ended = true; this._tell(); }, Math.max(30, (this.next - this.ctx.currentTime) * 1000));
  }
  _tell() { if (this.onchange) this.onchange(this); }
  /** Lets go of the sound device and the memory. */
  close() { this._silence(); this.ended = true; this.chunks = []; if (this.ctx) this.ctx.close().catch(() => {}); this.ctx = null; }
}
