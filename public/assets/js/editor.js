// editor.js — the KUKU Labs Voice Editor (/editor): a multitrack audio editor that runs entirely in the browser.
//
// Free to open for anyone signed in. Generating speech and enhancing audio inside it use the same allowances as the rest of the Studio
// (see ed-generate.js and /api/enhance with source "editor"); editing and exporting are free and unlimited.
// Desktop only (a large screen and a mouse or trackpad). Projects and their audio are kept in this browser (ed-store.js).
import { api, esc, toast } from "./api.js";
import { ctx } from "./ctx.js";
import { mark } from "./logo.js";
import { playIntro } from "./brand-intro.js";
import { RATE, dbToGain, gainToDb, projectEnd, decodeFile, toProjectRate, peaks, peakOf, speechSegments, mixdown, Player, ReadError } from "./ed-audio.js";
import * as store from "./ed-store.js";
import { generate as generateSpeech, allowance, cancel as cancelGeneration, MAX_CHARS } from "./ed-generate.js";
import { loadVoices, allVoices, voiceById } from "./voice-catalog.js";
import { getMine } from "./my-voices.js";
import { describeVoice } from "./voices.js";
import { listVoices as listCloned } from "./voice-store.js";
import { listSaved } from "./saved-results.js";
import { EnhanceEngine, PRESETS } from "./enhance-engine.js";
import { readWav, wavFromChannels, mp3FromChannels, saveBlob, MP3_RATES } from "./encode.js";
import { calmLabel } from "./audio.js";

// ------------------------------------------------------------------------------------------------ constants and little helpers
const HEAD_W = 208; // the track headers' width (px)
const TRACK_H = 92;
const COLORS = ["#5b8def", "#e8689a", "#33b48a", "#f0a33c", "#9b6cf0", "#3fb3d6"];
const MIN_PPS = 2, MAX_PPS = 900;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const $ = (s, el = document) => el.querySelector(s);
const fmtClock = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t % 1) * 1000); return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`; };
const fmtDur = (t) => (t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}` : `${t.toFixed(t < 10 ? 1 : 0)} s`);
const fmtMB = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
const slug = (s) => String(s || "kuku-project").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "kuku-project";
const isTyping = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;

const I = { // icons (24×24, stroke = currentColor)
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/></svg>',
  start: '<svg viewBox="0 0 24 24"><path d="M6 5v14M18 6.2v11.6a.8.8 0 0 1-1.25.66L9.4 13.3a1.6 1.6 0 0 1 0-2.6l7.35-5.16A.8.8 0 0 1 18 6.2Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  split: '<svg viewBox="0 0 24 24"><path d="M12 3v18M7 7l-3 5 3 5M17 7l3 5-3 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.8A.8.8 0 0 1 9.8 4h4.4a.8.8 0 0 1 .8.8V7m3 0-.8 12a2 2 0 0 1-2 1.9H8a2 2 0 0 1-2-1.9L5.2 7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  magnet: '<svg viewBox="0 0 24 24"><path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M6 8h4M14 8h4" stroke="currentColor" stroke-width="1.7"/></svg>',
  gaps: '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="6" height="8" rx="1.5" fill="currentColor"/><rect x="15" y="8" width="6" height="8" rx="1.5" fill="currentColor"/><path d="M10.5 12h3m-1.5-2 2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  silence: '<svg viewBox="0 0 24 24"><path d="M3 12h2m2-5v10m3-7v4m4-9v14m3-10v6m3-3h1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  zoomIn: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m16 16 4 4M8.5 11h5M11 8.5v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  zoomOut: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m16 16 4 4M8.5 11h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  fit: '<svg viewBox="0 0 24 24"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 16V4m-5 5 5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  wand: '<svg viewBox="0 0 24 24"><path d="m4 20 11-11m2-5v3m-1.5-1.5h3M19 11v2m-1-1h2M9 3v2M8 4h2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="m13.5 7.5 3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  level: '<svg viewBox="0 0 24 24"><path d="M4 18h16M7 14V9m5 5V5m5 9v-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

// ------------------------------------------------------------------------------------------------ state
const P = { id: null, name: "Untitled project", tracks: [], clips: [], media: [], masterDb: 0 }; // the open project
const assets = new Map(); // assetId → { id, name, sampleRate, channels, peaks, duration, source }
const view = { pps: 60, playhead: 0, scroll: 0, snap: true, sel: null, track: null, tab: "media" };
const history = { undo: [], redo: [] };
const player = new Player();
const enhancer = new EnhanceEngine();
let saveTimer = 0, dirty = false, busyMsg = "";
let savedResults = []; // the Text to Speech generations kept in this browser, not yet in the project

const snapshot = () => JSON.stringify({ name: P.name, tracks: P.tracks, clips: P.clips, media: P.media, masterDb: P.masterDb });
function restore(s) {
  const o = JSON.parse(s);
  Object.assign(P, o);
  if (view.sel && !P.clips.some((c) => c.id === view.sel)) view.sel = null;
  if (view.track && !P.tracks.some((t) => t.id === view.track)) view.track = P.tracks[0] && P.tracks[0].id;
}
/** Every change goes through here: it is remembered for Undo, saved shortly after, and drawn. */
function change(fn, { redraw = "all" } = {}) {
  const before = snapshot();
  const r = fn();
  if (snapshot() === before) return r;
  history.undo.push(before);
  if (history.undo.length > 150) history.undo.shift();
  history.redo = [];
  touch();
  render(redraw);
  return r;
}
function undo() { if (!history.undo.length) return; history.redo.push(snapshot()); restore(history.undo.pop()); touch(); render(); }
function redo() { if (!history.redo.length) return; history.undo.push(snapshot()); restore(history.redo.pop()); touch(); render(); }
function touch() { dirty = true; clearTimeout(saveTimer); paintSave("Saving…"); saveTimer = setTimeout(save, 700); }
async function save() {
  if (!ctx.user || !P.id) return;
  try {
    await store.saveProject({ id: P.id, userId: ctx.user.id, name: P.name, updatedAt: Date.now(), data: JSON.parse(snapshot()) });
    dirty = false; paintSave("Saved in this browser");
  } catch (e) { paintSave("Couldn’t save (browser storage is full or off)"); }
}

const clipById = (id) => P.clips.find((c) => c.id === id);
const trackById = (id) => P.tracks.find((t) => t.id === id);
const trackColor = (t) => COLORS[P.tracks.indexOf(t) % COLORS.length];
const selClip = () => (view.sel ? clipById(view.sel) : null);
const assetOf = (c) => assets.get(c.assetId);

function newTrack(name) {
  const t = { id: uid(), name: name || `Track ${P.tracks.length + 1}`, volume: 0, pan: 0, mute: false, solo: false };
  P.tracks.push(t);
  return t;
}

// ------------------------------------------------------------------------------------------------ assets
async function addAsset({ name, channels, sampleRate = RATE, source = "import", fromResult = null }) {
  const a = { id: uid(), name: name || "Audio", sampleRate, channels, source, fromResult, createdAt: Date.now() };
  prepare(a);
  assets.set(a.id, a);
  P.media.push(a.id);
  if (ctx.user) store.saveAsset({ id: a.id, userId: ctx.user.id, name: a.name, sampleRate, channels, source, fromResult, createdAt: a.createdAt }).catch(() => toast("This audio couldn’t be kept in your browser’s storage (it may be full). It works until you close the tab."));
  return a;
}
function prepare(a) { a.duration = a.channels[0].length / (a.sampleRate || RATE); a.peaks = peaks(a.channels); return a; }

async function importFiles(files, at) {
  const list = [...files].filter(Boolean);
  if (!list.length) return [];
  const made = [];
  for (const f of list) {
    busy(`Reading “${f.name}”…`);
    try {
      if (f.size > 1024 * 1024 * 1024) throw new ReadError(`“${f.name}” is over 1 GB.`);
      const d = await decodeFile(f);
      made.push(await addAsset({ name: f.name.replace(/\.[^.]+$/, ""), channels: d.channels, source: "import" }));
    } catch (e) { toast(e instanceof ReadError ? e.message : `“${f.name}” couldn’t be imported.`); }
  }
  busy("");
  if (at) for (const a of made) { const c = placeAsset(a, at.trackId, at.time); at.time = c.start + c.duration; }
  render();
  if (made.length) toast(made.length === 1 ? `“${made[0].name}” imported.` : `${made.length} files imported.`);
  return made;
}

/** Puts an asset on the timeline (a new clip). Without a track: the selected one, or a new track. */
function placeAsset(a, trackId, time) {
  return change(() => {
    let t = trackById(trackId) || trackById(view.track);
    if (!t) t = newTrack();
    let start = Math.max(0, time == null ? view.playhead : time);
    // never on top of another clip: move along to the first free space
    const overlaps = (s) => P.clips.some((c) => c.trackId === t.id && s < c.start + c.duration - 1e-6 && s + a.duration > c.start + 1e-6);
    if (overlaps(start)) start = P.clips.filter((c) => c.trackId === t.id && c.start + c.duration > start).reduce((m, c) => Math.max(m, c.start + c.duration), start);
    const c = { id: uid(), trackId: t.id, assetId: a.id, name: a.name, start, offset: 0, duration: a.duration, gain: 0, fadeIn: 0, fadeOut: 0 };
    P.clips.push(c);
    view.sel = c.id; view.track = t.id;
    return c;
  });
}

// ------------------------------------------------------------------------------------------------ editing operations
function splitAt(t = view.playhead) {
  const targets = selClip() ? [selClip()] : P.clips.filter((c) => (!view.track || c.trackId === view.track) && t > c.start + 0.01 && t < c.start + c.duration - 0.01);
  const hit = targets.filter((c) => t > c.start + 0.01 && t < c.start + c.duration - 0.01);
  if (!hit.length) return toast("Put the playhead over a clip to split it.");
  change(() => {
    for (const c of hit) {
      const left = t - c.start;
      const b = { ...c, id: uid(), start: t, offset: c.offset + left, duration: c.duration - left, fadeIn: 0 };
      c.duration = left; c.fadeOut = 0;
      P.clips.push(b);
      view.sel = b.id;
    }
  });
}
function deleteSel() {
  const c = selClip();
  if (!c) return;
  change(() => { P.clips = P.clips.filter((x) => x.id !== c.id); view.sel = null; });
}
function duplicateSel() {
  const c = selClip();
  if (!c) return;
  change(() => {
    const end = c.start + c.duration;
    const blocked = P.clips.some((x) => x.trackId === c.trackId && x.id !== c.id && x.start < end + c.duration && x.start + x.duration > end);
    const d = { ...c, id: uid(), start: blocked ? projectEnd(P) : end };
    P.clips.push(d); view.sel = d.id;
  });
}
/** Closes the empty space between clips on a track (the first clip stays where it is). */
function closeGaps(trackId = view.track) {
  const list = P.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
  if (list.length < 2) return toast("There is no space to close on this track.");
  let saved = 0;
  change(() => { let at = list[0].start + list[0].duration; for (const c of list.slice(1)) { saved += Math.max(0, c.start - at); c.start = at; at += c.duration; } });
  toast(saved > 0.01 ? `Closed ${fmtDur(saved)} of empty space.` : "There was no empty space on this track.");
}
/** Removes the pauses inside a clip: it becomes several clips, back to back; everything after it on the track moves up. */
function removeSilences(c, opts) {
  const a = assetOf(c);
  if (!a) return;
  const segs = speechSegments(a.channels, c.offset, c.offset + c.duration, opts);
  if (!segs.length) return toast("No speech found in this clip at that threshold.");
  const kept = segs.reduce((s, [x, y]) => s + (y - x), 0), removed = c.duration - kept;
  if (segs.length === 1 && removed < 0.05) return toast("No pauses long enough to remove.");
  change(() => {
    const oldEnd = c.start + c.duration;
    P.clips = P.clips.filter((x) => x.id !== c.id);
    let at = c.start;
    segs.forEach(([x, y], i) => {
      const n = { ...c, id: uid(), start: at, offset: x, duration: y - x, fadeIn: i === 0 ? c.fadeIn : 0.006, fadeOut: i === segs.length - 1 ? c.fadeOut : 0.006 };
      P.clips.push(n); at += n.duration;
      if (i === 0) view.sel = n.id;
    });
    for (const x of P.clips) if (x.trackId === c.trackId && x.start >= oldEnd - 1e-6) x.start -= removed; // ripple: keep the rest in place relative to the cut
  });
  toast(`Removed ${segs.length - 1 || ""} ${segs.length - 1 === 1 ? "pause" : "pauses"} · ${fmtDur(removed)} shorter.`.replace("  ", " "));
}
function normalizeClip(c) {
  const a = assetOf(c);
  const pk = a ? peakOf(a.channels, c.offset, c.offset + c.duration) : 0;
  if (!pk) return toast("This clip is silent.");
  change(() => { c.gain = Math.round((gainToDb(0.891 / pk)) * 10) / 10; });
  toast(`Gain set to ${c.gain > 0 ? "+" : ""}${c.gain} dB (peak at −1 dB).`);
}

// ------------------------------------------------------------------------------------------------ enhancing a clip (uses the month's allowance)
async function enhanceClip(c, presetKey) {
  const a = assetOf(c);
  if (!a || busyMsg) return;
  const info = ctx.enhance;
  if (info && info.editorRemaining <= 0) return toast("You’ve used this month’s enhancements. They reset on the 1st.");
  if (info && c.duration > info.maxSeconds + 2) return toast(`Clips up to ${Math.round(info.maxSeconds / 60)} minutes can be enhanced${info.tier === "free" ? " on the free allowance" : ""}. Split it first.`);
  // the clip's audio, mono, 48 kHz (what the enhancer works on)
  const from = Math.floor(c.offset * RATE), n = Math.max(1, Math.floor(c.duration * RATE)), pcm = new Float32Array(n);
  for (const ch of a.channels) for (let i = 0; i < n; i++) pcm[i] += (ch[from + i] || 0) / a.channels.length;
  let usageId = null;
  try {
    busy("Enhancing: checking your allowance…");
    const started = await api.post("/api/enhance/start", { seconds: c.duration, source: "editor" });
    usageId = started.id; ctx.enhance = started.enhance; paintStatus();
    busy(enhancer.ready ? "Enhancing…" : "Downloading the enhancer (first time only)…");
    await enhancer.load((p) => busy(`Downloading the enhancer (first time only)… ${Math.round(p * 100)}%`));
    const o = PRESETS[presetKey] || PRESETS.podcast;
    const r = await enhancer.run(pcm, { strength: o.strength / 100, clarity: o.clarity / 100, deEss: o.deEss / 100, leveler: o.leveler, loudness: o.loudness === "off" ? null : Number(o.loudness), hum: o.hum, bits: 24 }, (stage, p) => {
      busy(stage === "analyze" ? "Enhancing: listening…" : stage === "enhance" ? `Enhancing: removing noise and echo… ${Math.round(p * 100)}%` : stage === "polish" ? "Enhancing: polishing…" : "Enhancing: saving…");
    });
    const out = readWav(r.wav);
    if (!out) throw new Error("The enhanced audio couldn’t be read.");
    const chs = await toProjectRate(out.channels, out.sampleRate);
    const na = await addAsset({ name: `${c.name} (enhanced)`, channels: chs, source: "enhanced" });
    change(() => { c.assetId = na.id; c.offset = 0; c.duration = Math.min(c.duration, na.duration); c.name = na.name; });
    usageId = null;
    toast("Enhanced. Undo brings the original back.");
    await ctx.refresh(); paintStatus();
  } catch (e) {
    if (usageId) { try { const r = await api.post("/api/enhance/cancel", { id: usageId }); ctx.enhance = r.enhance; } catch (_) { /* fixed on the next refresh */ } }
    if (e.data && e.data.enhance) ctx.enhance = e.data.enhance;
    toast(e.code === "silent" ? "No speech was found in this clip." : e.message || "The clip couldn’t be enhanced. Your allowance wasn’t used.");
  } finally { busy(""); paintStatus(); }
}

// ------------------------------------------------------------------------------------------------ transport
function play() {
  if (player.playing) return pause();
  if (!P.clips.length) return toast("Add some audio to the timeline first.");
  if (view.playhead >= projectEnd(P) - 0.01) view.playhead = 0;
  player.stopAudition();
  player.play(P, assets, view.playhead, () => { view.playhead = projectEnd(P); paintTransport(); });
  paintTransport();
  loop();
}
function pause() { player.stop(); view.playhead = player.position; paintTransport(); renderPlayhead(); }
function stop() { player.stop(); view.playhead = 0; player.startPos = 0; paintTransport(); renderPlayhead(); followPlayhead(true); }
function seek(t) {
  const was = player.playing;
  if (was) player.stop();
  view.playhead = Math.max(0, t); player.startPos = view.playhead;
  if (was) player.play(P, assets, view.playhead, () => { view.playhead = projectEnd(P); paintTransport(); });
  renderPlayhead(); paintClock(); paintInspector();
}
let raf = 0;
function loop() {
  cancelAnimationFrame(raf);
  const step = () => {
    if (player.playing) { view.playhead = player.position; renderPlayhead(); paintClock(); followPlayhead(); }
    paintMeter();
    if (player.playing || meterLevel > 0.002) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}
let meterLevel = 0;
function paintMeter() {
  const m = $("#meter"); if (!m) return;
  meterLevel = Math.max(player.level(), meterLevel * 0.86);
  const db = gainToDb(meterLevel), pct = clamp((db + 60) / 60, 0, 1);
  m.style.transform = `scaleX(${pct})`;
  m.classList.toggle("hot", db > -3);
}
function followPlayhead(force) {
  const sc = $("#tlScroll"); if (!sc) return;
  const x = view.playhead * view.pps, w = sc.clientWidth - HEAD_W;
  if (force || x < sc.scrollLeft || x > sc.scrollLeft + w - 40) sc.scrollLeft = Math.max(0, x - (force ? 0 : w * 0.15));
}

// ------------------------------------------------------------------------------------------------ the page
function shell() {
  document.body.insertAdjacentHTML("afterbegin", `
  <div class="ed-bg" aria-hidden="true"><i></i><i></i><i></i></div>
  <div class="ed-app">
    <header class="ed-top glass">
      <a class="ed-brand" href="/#/studio" title="Back to the Studio">${mark(20)}<b>KUKU Labs</b><span>Voice Editor</span></a>
      <div class="ed-proj">
        <input id="projName" class="ed-projname" maxlength="80" aria-label="Project name" spellcheck="false">
        <button class="ed-ib" id="projBtn" aria-haspopup="menu" title="Projects">${I.chev}</button>
        <div class="ed-menu glass" id="projMenu" role="menu" hidden></div>
      </div>
      <div class="ed-transport">
        <button class="ed-ib" id="tStart" title="Go to start (Home)">${I.start}</button>
        <button class="ed-playbtn" id="tPlay" title="Play / Pause (Space)">${I.play}</button>
        <button class="ed-ib" id="tStop" title="Stop">${I.stop}</button>
        <div class="ed-clock" id="clock">00:00.000</div>
        <div class="ed-meter" title="Output level"><i id="meter"></i></div>
      </div>
      <div class="ed-top-r">
        <button class="ed-ib" id="undoBtn" title="Undo (⌘Z)">${I.undo}</button>
        <button class="ed-ib" id="redoBtn" title="Redo (⇧⌘Z)">${I.redo}</button>
        <button class="ed-export" id="exportBtn">${I.up}<span>Export</span></button>
      </div>
    </header>

    <aside class="ed-left glass">
      <div class="ed-tabs" role="tablist"><button role="tab" data-tab="media">Media</button><button role="tab" data-tab="gen">Generate</button></div>
      <div class="ed-pane" id="paneMedia"></div>
      <div class="ed-pane" id="paneGen" hidden></div>
    </aside>

    <main class="ed-center">
      <div class="ed-tools glass">
        <div class="ed-tgroup">
          <button class="ed-tb" id="bSplit" title="Split at the playhead (S)">${I.split}<span>Split</span></button>
          <button class="ed-tb" id="bDup" title="Duplicate (⌘D)">${I.dup}<span>Duplicate</span></button>
          <button class="ed-tb" id="bDel" title="Delete (⌫)">${I.trash}<span>Delete</span></button>
        </div>
        <div class="ed-tgroup">
          <button class="ed-tb" id="bSilence" title="Remove the pauses in the selected clip">${I.silence}<span class="keep">Remove silences</span></button>
          <button class="ed-tb" id="bGaps" title="Close the empty space between clips on the selected track">${I.gaps}<span class="keep">Close gaps</span></button>
        </div>
        <div class="ed-tgroup ed-tright">
          <button class="ed-tb ed-toggle" id="bSnap" title="Snap to clips and the playhead">${I.magnet}<span>Snap</span></button>
          <button class="ed-ib" id="bZoomOut" title="Zoom out (−)">${I.zoomOut}</button>
          <input type="range" id="zoom" min="0" max="1000" aria-label="Zoom">
          <button class="ed-ib" id="bZoomIn" title="Zoom in (+)">${I.zoomIn}</button>
          <button class="ed-ib" id="bFit" title="Fit the project in view">${I.fit}</button>
        </div>
      </div>
      <div class="ed-tl" id="tl">
        <div class="tl-scroll" id="tlScroll"><div class="tl-inner" id="tlInner"></div></div>
        <div class="tl-busy" id="busy" hidden><span class="ed-spin"></span><span id="busyText"></span></div>
      </div>
    </main>

    <aside class="ed-right glass" id="insp"></aside>

    <footer class="ed-status"><span id="stSave">Saved in this browser</span><span id="stProj"></span><span id="stQuota"></span><span class="ed-keys">Space play · S split · ⌫ delete · ⌘Z undo · ⌘/Ctrl + scroll to zoom</span></footer>
  </div>
  <div class="ed-modal" id="modal" hidden></div>
  <div id="toast" class="toast" role="status"></div>`);
  wire();
}

function busy(msg) {
  busyMsg = msg;
  const b = $("#busy"); if (!b) return;
  b.hidden = !msg; $("#busyText").textContent = msg;
}
function paintSave(t) { const el = $("#stSave"); if (el) el.textContent = t; }
function paintStatus() {
  const end = projectEnd(P);
  $("#stProj").textContent = `${P.tracks.length} track${P.tracks.length === 1 ? "" : "s"} · ${P.clips.length} clip${P.clips.length === 1 ? "" : "s"} · ${fmtDur(end)}`;
  const e = ctx.enhance, a = allowance();
  $("#stQuota").textContent = `${a.unlimited ? "Generation: unlimited" : a.ok ? "Generation: 1 free voice" : "Generation: Basic plan"}${e ? ` · Enhancements left: ${e.editorRemaining}` : ""}`;
}
function paintTransport() {
  $("#tPlay").innerHTML = player.playing ? I.pause : I.play;
  $("#tPlay").classList.toggle("on", player.playing);
  $("#undoBtn").disabled = !history.undo.length; $("#redoBtn").disabled = !history.redo.length;
  paintClock();
}
function paintClock() { const c = $("#clock"); if (c) c.textContent = fmtClock(view.playhead); }

// ------------------------------------------------------------------------------------------------ rendering: timeline
function render(what = "all") {
  $("#projName").value === P.name || ($("#projName").value = P.name);
  renderTimeline();
  paintInspector();
  paintMedia();
  paintTransport();
  paintStatus();
  paintRanges();
}
function laneWidth() { const sc = $("#tlScroll"); return Math.max(400, (sc ? sc.clientWidth : 1000) - HEAD_W); }
function contentWidth() { return Math.max(laneWidth(), (Math.max(projectEnd(P), view.playhead) + 30) * view.pps); }

function renderTimeline() {
  const inner = $("#tlInner"), W = contentWidth();
  inner.style.width = HEAD_W + W + "px";
  const tracks = P.tracks.map((t) => {
    const col = trackColor(t), on = view.track === t.id;
    const clips = P.clips.filter((c) => c.trackId === t.id).map((c) => {
      const a = assetOf(c), sel = view.sel === c.id;
      return `<div class="tl-clip${sel ? " sel" : ""}${a ? "" : " missing"}" data-c="${c.id}" style="left:${c.start * view.pps}px;width:${Math.max(2, c.duration * view.pps)}px;--c:${col}">
        <canvas class="tl-wave"></canvas>
        <span class="tl-cname">${esc(c.name)}${c.gain ? ` <em>${c.gain > 0 ? "+" : ""}${c.gain} dB</em>` : ""}</span>
        <i class="tl-fade in" data-h="fi" style="width:${(c.fadeIn || 0) * view.pps}px"></i><i class="tl-fade out" data-h="fo" style="width:${(c.fadeOut || 0) * view.pps}px"></i>
        <b class="tl-fh in" data-h="fi" style="left:${Math.max(0, (c.fadeIn || 0) * view.pps - 5)}px" title="Fade in"></b><b class="tl-fh out" data-h="fo" style="right:${Math.max(0, (c.fadeOut || 0) * view.pps - 5)}px" title="Fade out"></b>
        <b class="tl-edge l" data-h="l"></b><b class="tl-edge r" data-h="r"></b>
      </div>`;
    }).join("");
    return `<div class="tl-track${on ? " on" : ""}" data-t="${t.id}" style="--c:${col}">
      <div class="tl-head" data-t="${t.id}">
        <div class="tl-hrow"><i class="tl-dot"></i><input class="tl-tname" data-t="${t.id}" value="${esc(t.name)}" maxlength="40" aria-label="Track name" spellcheck="false"><button class="tl-x" data-act="deltrack" data-t="${t.id}" title="Delete track">${I.close}</button></div>
        <div class="tl-hrow"><button class="tl-ms${t.mute ? " on" : ""}" data-act="mute" data-t="${t.id}" title="Mute">M</button><button class="tl-ms solo${t.solo ? " on" : ""}" data-act="solo" data-t="${t.id}" title="Solo">S</button>
          <input type="range" class="tl-vol" data-t="${t.id}" min="-36" max="12" step="0.5" value="${t.volume}" title="Volume ${t.volume} dB" aria-label="Track volume"></div>
        <div class="tl-hrow tl-panrow"><span>L</span><input type="range" class="tl-pan" data-t="${t.id}" min="-1" max="1" step="0.05" value="${t.pan}" title="Pan" aria-label="Pan"><span>R</span></div>
      </div>
      <div class="tl-lane" data-t="${t.id}" style="width:${W}px">${clips}</div>
    </div>`;
  }).join("");
  inner.innerHTML = `
    <div class="tl-ruler-row"><div class="tl-corner">${P.tracks.length ? "Tracks" : ""}</div><div class="tl-ruler" id="ruler" style="width:${W}px"><canvas id="rulerCv"></canvas></div></div>
    <div class="tl-tracks">${tracks}
      <div class="tl-addrow"><button class="tl-add" data-act="addtrack">${I.plus}<span>Add track</span></button></div>
      ${P.clips.length ? "" : `<div class="tl-empty"><b>Your timeline is empty.</b><span>Drag audio here from your computer or from the Media list, or generate a voice in the Generate tab.</span><button class="ed-btn" data-act="import">Import audio</button></div>`}
    </div>
    <div class="tl-playhead" id="playhead"><i></i></div>`;
  $("#zoom").value = String(Math.round((Math.log(view.pps / MIN_PPS) / Math.log(MAX_PPS / MIN_PPS)) * 1000));
  $("#bSnap").classList.toggle("on", view.snap);
  renderPlayhead();
  drawCanvases();
}
function renderPlayhead() {
  const ph = $("#playhead"); if (!ph) return;
  ph.style.transform = `translateX(${HEAD_W + view.playhead * view.pps}px)`;
  if (contentWidth() + HEAD_W > parseFloat($("#tlInner").style.width) + 1) { $("#tlInner").style.width = HEAD_W + contentWidth() + "px"; }
}

/** Draws the ruler and the waveforms, only for what is on screen (a canvas can't be millions of pixels wide). */
function drawCanvases() {
  const sc = $("#tlScroll"); if (!sc) return;
  const dpr = window.devicePixelRatio || 1, vx0 = sc.scrollLeft, vw = laneWidth();
  // ruler
  const rc = $("#rulerCv");
  if (rc) {
    rc.style.left = vx0 + "px"; rc.style.width = vw + "px";
    rc.width = Math.round(vw * dpr); rc.height = Math.round(28 * dpr);
    const g = rc.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, vw, 28);
    const steps = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const major = steps.find((s) => s * view.pps >= 80) || 600, minor = steps.filter((s) => s < major).reverse().find((s) => s * view.pps >= 10) || major;
    g.font = "500 10.5px 'Hanken Grotesk', system-ui, sans-serif"; g.fillStyle = "#86868b"; g.strokeStyle = "rgba(0,0,0,.18)"; g.lineWidth = 1;
    const t0 = vx0 / view.pps, t1 = (vx0 + vw) / view.pps;
    for (let t = Math.floor(t0 / minor) * minor; t <= t1; t += minor) {
      const x = Math.round(t * view.pps - vx0) + 0.5, isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      g.beginPath(); g.moveTo(x, isMajor ? 12 : 21); g.lineTo(x, 28); g.stroke();
      if (isMajor) g.fillText(major < 1 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}` : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`, x + 4, 10);
    }
  }
  // waveforms
  document.querySelectorAll(".tl-clip").forEach((el) => {
    const c = clipById(el.dataset.c), a = c && assetOf(c), cv = el.querySelector("canvas");
    if (!c || !a || !cv) return;
    const cx = c.start * view.pps, cw = c.duration * view.pps, from = Math.max(0, vx0 - cx), to = Math.min(cw, vx0 + vw - cx);
    if (to <= from) { cv.width = 0; return; }
    const w = Math.ceil(to - from), h = TRACK_H - 22;
    cv.style.left = from + "px"; cv.style.width = w + "px"; cv.style.height = h + "px";
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext("2d"); g.scale(dpr, dpr);
    const col = getComputedStyle(el).getPropertyValue("--c").trim() || "#5b8def";
    g.fillStyle = col;
    const gain = dbToGain(c.gain || 0), mid = h / 2, perPx = 1 / view.pps, block = 256 / RATE, pk = a.peaks;
    for (let x = 0; x < w; x++) {
      const t = (from + x) * perPx; // seconds into the clip
      const i0 = Math.floor((c.offset + t) / block), i1 = Math.max(i0 + 1, Math.floor((c.offset + t + perPx) / block));
      let m = 0; for (let i = i0; i < i1 && i < pk.length; i++) if (pk[i] > m) m = pk[i];
      let env = 1; if (c.fadeIn && t < c.fadeIn) env = t / c.fadeIn; if (c.fadeOut && t > c.duration - c.fadeOut) env = Math.min(env, (c.duration - t) / c.fadeOut);
      const v = Math.min(1, m * gain * env) * (mid - 2);
      g.fillRect(x, mid - v, 1, Math.max(1, v * 2));
    }
  });
}

// ------------------------------------------------------------------------------------------------ rendering: side panels
function paintInspector() {
  const el = $("#insp"), c = selClip();
  if (!c) {
    const end = projectEnd(P);
    el.innerHTML = `<div class="in-h">Project</div>
      <label class="in-f"><span>Name</span><input class="ed-inp" id="iProj" value="${esc(P.name)}" maxlength="80"></label>
      <div class="in-f"><span>Master volume <em id="iMasterV">${P.masterDb > 0 ? "+" : ""}${P.masterDb} dB</em></span><input type="range" id="iMaster" min="-24" max="12" step="0.5" value="${P.masterDb}"></div>
      <div class="in-stats"><div><b>${fmtDur(end)}</b><span>Length</span></div><div><b>${P.tracks.length}</b><span>Tracks</span></div><div><b>${P.clips.length}</b><span>Clips</span></div></div>
      <div class="in-tip"><b>Tip</b> Select a clip to change its volume, add fades, remove its pauses or enhance it. Click the ruler to move the playhead.</div>`;
    $("#iProj").addEventListener("change", (e) => change(() => { P.name = e.target.value.trim() || "Untitled project"; }));
    const mv = $("#iMaster");
    mv.addEventListener("input", () => { // heard at once; one undo step when the slider is let go
      $("#iMasterV").textContent = `${+mv.value > 0 ? "+" : ""}${mv.value} dB`;
      if (view.__mo === undefined) view.__mo = P.masterDb;
      P.masterDb = +mv.value; if (player.master) player.master.gain.value = dbToGain(P.masterDb);
    });
    mv.addEventListener("change", () => { const v = +mv.value; if (view.__mo !== undefined) P.masterDb = view.__mo; view.__mo = undefined; change(() => { P.masterDb = v; }); });
    return;
  }
  const a = assetOf(c), maxFade = Math.max(0.05, Math.min(10, c.duration / 2)), info = ctx.enhance;
  el.innerHTML = `<div class="in-h">Clip</div>
    <label class="in-f"><span>Name</span><input class="ed-inp" id="iName" value="${esc(c.name)}" maxlength="80"></label>
    <div class="in-two"><div><span>Starts</span><b>${fmtClock(c.start)}</b></div><div><span>Length</span><b>${fmtClock(c.duration)}</b></div></div>
    <div class="in-f"><span>Volume <em id="iGainV">${c.gain > 0 ? "+" : ""}${c.gain} dB</em></span><input type="range" id="iGain" min="-24" max="18" step="0.5" value="${c.gain}"></div>
    <div class="in-f"><span>Fade in <em id="iFiV">${(c.fadeIn || 0).toFixed(2)} s</em></span><input type="range" id="iFi" min="0" max="${maxFade}" step="0.01" value="${c.fadeIn || 0}"></div>
    <div class="in-f"><span>Fade out <em id="iFoV">${(c.fadeOut || 0).toFixed(2)} s</em></span><input type="range" id="iFo" min="0" max="${maxFade}" step="0.01" value="${c.fadeOut || 0}"></div>
    <div class="in-row"><button class="ed-btn" id="iSplit">${I.split}Split</button><button class="ed-btn" id="iNorm">${I.level}Normalize</button><button class="ed-btn ed-danger" id="iDel" title="Delete">${I.trash}</button></div>

    <div class="in-h">Remove silences</div>
    <div class="in-f"><span>Quieter than <em id="iThrV">−42 dB</em></span><input type="range" id="iThr" min="-65" max="-20" step="1" value="-42"></div>
    <div class="in-f"><span>Pauses longer than <em id="iMinV">0.40 s</em></span><input type="range" id="iMin" min="0.15" max="2" step="0.05" value="0.4"></div>
    <button class="ed-btn ed-wide" id="iSil">${I.silence}Remove silences <em id="iSilN"></em></button>

    <div class="in-h">Enhance <span class="in-q">${info ? `${info.editorRemaining} left this month` : ""}</span></div>
    <select class="ed-inp" id="iPreset">${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join("")}</select>
    <button class="ed-btn ed-wide ed-primary" id="iEnh" ${info && info.editorRemaining <= 0 ? "disabled" : ""}>${I.wand}Enhance this clip</button>
    <p class="in-note">${info && info.editorRemaining <= 0 ? "You’ve used this month’s enhancements. They reset on the 1st." : "Removes noise and echo and evens out the volume, on your device. Uses one enhancement."}${a ? "" : " (This clip’s audio is missing.)"}</p>`;
  $("#iName").addEventListener("change", (e) => change(() => { c.name = e.target.value.trim() || "Clip"; }));
  const live = (id, vid, f, fmt) => { const s = $(id); s.addEventListener("input", () => { $(vid).textContent = fmt(+s.value); f(+s.value, false); }); s.addEventListener("change", () => f(+s.value, true)); };
  const setLive = (key) => (v, commit) => { if (commit) { const old = view.__orig; c[key] = old; change(() => { c[key] = v; }); view.__orig = undefined; } else { if (view.__orig === undefined) view.__orig = c[key]; c[key] = v; drawCanvases(); } };
  live("#iGain", "#iGainV", setLive("gain"), (v) => `${v > 0 ? "+" : ""}${v} dB`);
  live("#iFi", "#iFiV", setLive("fadeIn"), (v) => `${v.toFixed(2)} s`);
  live("#iFo", "#iFoV", setLive("fadeOut"), (v) => `${v.toFixed(2)} s`);
  $("#iSplit").onclick = () => splitAt(); $("#iNorm").onclick = () => normalizeClip(c); $("#iDel").onclick = deleteSel;
  const silOpts = () => ({ thresholdDb: +$("#iThr").value, minSilence: +$("#iMin").value, pad: 0.08 });
  const preview = () => { if (!a) return; const s = speechSegments(a.channels, c.offset, c.offset + c.duration, silOpts()); const cut = c.duration - s.reduce((x, [p, q]) => x + (q - p), 0); $("#iSilN").textContent = s.length > 1 || cut > 0.05 ? `· ${fmtDur(Math.max(0, cut))} shorter` : "· none found"; };
  ["#iThr", "#iMin"].forEach((id) => $(id).addEventListener("input", () => { $("#iThrV").textContent = `−${Math.abs($("#iThr").value)} dB`; $("#iMinV").textContent = `${(+$("#iMin").value).toFixed(2)} s`; clearTimeout(view.__pv); view.__pv = setTimeout(preview, 120); }));
  preview();
  $("#iSil").onclick = () => removeSilences(c, silOpts());
  $("#iEnh").onclick = () => enhanceClip(c, $("#iPreset").value);
}

function paintMedia() {
  const el = $("#paneMedia");
  const items = P.media.map((id) => assets.get(id)).filter(Boolean);
  const used = new Set(P.clips.map((c) => c.assetId));
  const tts = savedResults.filter((r) => !P.media.some((id) => assets.get(id) && assets.get(id).fromResult === r.id));
  el.innerHTML = `
    <div class="md-drop" id="drop" tabindex="0" role="button" aria-label="Import audio files">${I.up}<b>Import audio</b><span>Drop files here or click · WAV, MP3, M4A, OGG, FLAC</span></div>
    <input type="file" id="fileIn" accept="audio/*,video/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.flac,.webm,.mp4" multiple hidden>
    <div class="md-h">In this project <span>${items.length}</span></div>
    ${items.length ? `<div class="md-list">${items.map((a) => `<div class="md-item" draggable="true" data-a="${a.id}" title="Drag onto the timeline">
        <button class="md-play" data-act="aud" data-a="${a.id}" aria-label="Listen">${I.play}</button>
        <span class="md-t"><b>${esc(a.name)}</b><i>${fmtDur(a.duration)} · ${a.source === "generated" ? "Generated" : a.source === "enhanced" ? "Enhanced" : a.source === "tts" ? "Text to Speech" : "Imported"}${used.has(a.id) ? "" : " · not used"}</i></span>
        <button class="md-add" data-act="place" data-a="${a.id}" title="Add at the playhead">${I.plus}</button>
        ${used.has(a.id) ? "" : `<button class="md-add" data-act="rm" data-a="${a.id}" title="Remove from the project">${I.close}</button>`}
      </div>`).join("")}</div>` : `<p class="md-empty">Nothing yet. Import files, use your Text to Speech audio below, or generate a voice.</p>`}
    <div class="md-h">From Text to Speech <span>${tts.length}</span></div>
    ${tts.length ? `<div class="md-list">${tts.map((r) => `<div class="md-item"><span class="md-ico">${I.level}</span><span class="md-t"><b>${esc(r.voiceLabel || "Generated speech")}</b><i>${fmtDur(r.seconds || 0)} · ${new Date(r.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</i></span><button class="md-add" data-act="tts" data-r="${esc(r.id)}" title="Add to this project">${I.plus}</button></div>`).join("")}</div>`
      : `<p class="md-empty">Your last five Text to Speech generations appear here. <a href="/#/studio" target="_blank" rel="noopener">Make one</a></p>`}`;
}

let voicesReady = false, clonedVoices = [];
function paintGen() {
  const el = $("#paneGen"), a = allowance();
  const mine = ctx.user ? getMine(ctx.user.id).map((id) => voiceById(id)).filter(Boolean) : [];
  const all = allVoices().filter((v) => !mine.includes(v));
  const opt = (v) => `<option value="lib:${esc(v.id)}">${esc(v.name)} — ${esc(describeVoice(v))}</option>`;
  const planOn = !!(ctx.plan && ctx.plan.active);
  el.innerHTML = `
    <div class="gen-q ${a.ok ? "" : "off"}">${esc(a.note)}${a.ok ? "" : ` <a href="/#/buy" target="_blank" rel="noopener">See Basic</a>`}</div>
    <label class="in-f"><span>Voice</span><select class="ed-inp" id="gVoice" ${voicesReady ? "" : "disabled"}>
      ${voicesReady ? `${planOn && clonedVoices.length ? `<optgroup label="My cloned voices">${clonedVoices.map((v) => `<option value="cl:${esc(v.id)}">${esc(v.name)} — cloned</option>`).join("")}</optgroup>` : ""}
      ${mine.length ? `<optgroup label="My voices">${mine.map(opt).join("")}</optgroup>` : ""}<optgroup label="All voices">${all.map(opt).join("")}</optgroup>` : "<option>Loading voices…</option>"}
    </select></label>
    <label class="in-f"><span>Text <em id="gCount">0 / ${(a.max || MAX_CHARS).toLocaleString()}</em></span><textarea class="ed-inp" id="gText" rows="7" maxlength="${a.max || MAX_CHARS}" placeholder="Write what the voice should say…"></textarea></label>
    <div class="in-f"><span>Speed <em id="gSpV">1×</em></span><input type="range" id="gSpeed" min="0.5" max="2" step="0.05" value="1"></div>
    <div class="in-f"><span>Style <em id="gCaV">${calmLabel(40)}</em></span><input type="range" id="gCalm" min="0" max="100" value="40"></div>
    <label class="gen-chk"><input type="checkbox" id="gPlace" checked> Add it to the timeline at the playhead</label>
    <button class="ed-btn ed-wide ed-primary" id="gGo" ${a.ok ? "" : "disabled"}>Generate voice</button>
    <div class="gen-prog" id="gProg" hidden><div class="gen-bar"><i id="gBar"></i></div><span id="gMsg"></span><button class="ed-btn" id="gStop">Cancel</button></div>`;
  const txt = $("#gText"), count = () => ($("#gCount").textContent = `${txt.value.length.toLocaleString()} / ${(a.max || MAX_CHARS).toLocaleString()}`);
  txt.addEventListener("input", count);
  $("#gSpeed").addEventListener("input", (e) => ($("#gSpV").textContent = `${(+e.target.value).toFixed(2).replace(/0$/, "")}×`));
  $("#gCalm").addEventListener("input", (e) => ($("#gCaV").textContent = calmLabel(+e.target.value)));
  $("#gStop").onclick = () => cancelGeneration();
  $("#gGo").onclick = async () => {
    const pick = $("#gVoice").value;
    const voice = pick.startsWith("cl:") ? { kind: "cloned", saved: clonedVoices.find((v) => `cl:${v.id}` === pick) } : { kind: "library", lv: voiceById(pick.slice(4)) };
    if ((voice.kind === "library" && !voice.lv) || (voice.kind === "cloned" && !voice.saved)) return toast("Choose a voice first.");
    if (a.free && !confirm("This uses your one free voice (it can only be made once). Continue?")) return;
    const go = $("#gGo"); go.disabled = true; $("#gProg").hidden = false;
    try {
      const r = await generateSpeech({ text: txt.value, voice, speed: +$("#gSpeed").value, calm: +$("#gCalm").value, onStatus: (m, p) => { $("#gMsg").textContent = m; $("#gBar").style.transform = `scaleX(${clamp(p, 0.02, 1)})`; } });
      const label = voice.kind === "cloned" ? voice.saved.name : voice.lv.name;
      const as = await addAsset({ name: `${label}: ${txt.value.trim().slice(0, 32)}${txt.value.trim().length > 32 ? "…" : ""}`, channels: r.channels, source: "generated" });
      if ($("#gPlace").checked) placeAsset(as, view.track, view.playhead); else render();
      toast(`Generated ${fmtDur(r.seconds)} with ${label}.`);
    } catch (e) {
      if (!/cancelled/.test(e.message || "")) toast(e.message || "The voice couldn’t be generated.");
    } finally {
      await ctx.refresh().catch(() => {});
      paintGen(); paintStatus();
    }
  };
}

// ------------------------------------------------------------------------------------------------ export
function openExport() {
  if (!P.clips.length) return toast("There is nothing to export yet.");
  const c = selClip(), end = projectEnd(P);
  const m = $("#modal");
  m.hidden = false;
  m.innerHTML = `<div class="ed-dialog glass" role="dialog" aria-modal="true" aria-labelledby="exH">
    <div class="ex-head"><h2 id="exH">Export audio</h2><button class="ed-ib" data-x title="Close">${I.close}</button></div>
    <div class="ex-grid">
      <div class="in-f"><span>Format</span><div class="seg" id="exFmt"><button data-v="mp3" class="on">MP3</button><button data-v="wav">WAV</button></div></div>
      <div class="in-f" id="exQ"></div>
      <label class="in-f"><span>Sample rate</span><select class="ed-inp" id="exRate">${[22050, 24000, 32000, 44100, 48000, 88200, 96000].map((r) => `<option value="${r}" ${r === 48000 ? "selected" : ""}>${(r / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 })} kHz</option>`).join("")}</select></label>
      <div class="in-f"><span>Channels</span><div class="seg" id="exCh"><button data-v="1">Mono</button><button data-v="2" class="on">Stereo</button></div></div>
      <label class="in-f"><span>What to export</span><select class="ed-inp" id="exRange"><option value="all">The whole project (${fmtDur(end)})</option>${c ? `<option value="clip">The selected clip’s time (${fmtDur(c.duration)})</option>` : ""}<option value="ph">From the playhead to the end (${fmtDur(Math.max(0, end - view.playhead))})</option></select></label>
      <label class="in-f"><span>File name</span><input class="ed-inp" id="exName" value="${esc(slug(P.name))}"></label>
    </div>
    <label class="gen-chk"><input type="checkbox" id="exNorm" checked> Normalize (loudest peak at −1 dB)</label>
    <div class="ex-foot"><span id="exInfo"></span><button class="ed-btn" data-x>Cancel</button><button class="ed-btn ed-primary" id="exGo">${I.up}Export</button></div>
    <div class="gen-prog" id="exProg" hidden><div class="gen-bar"><i id="exBar"></i></div><span id="exMsg"></span></div>
  </div>`;
  let fmt = "mp3", ch = 2;
  const q = () => {
    $("#exQ").innerHTML = fmt === "mp3"
      ? `<span>Quality</span><select class="ed-inp" id="exKb">${[128, 192, 256, 320].map((k) => `<option value="${k}" ${k === 256 ? "selected" : ""}>${k} kbps${k === 320 ? " · best" : k === 128 ? " · smallest" : ""}</option>`).join("")}</select>`
      : `<span>Bit depth</span><select class="ed-inp" id="exBits"><option value="16">16-bit · CD quality</option><option value="24" selected>24-bit · studio</option><option value="32">32-bit float · mastering</option></select>`;
    const rate = +$("#exRate").value, range = $("#exRange").value, secs = range === "clip" && c ? c.duration : range === "ph" ? Math.max(0, end - view.playhead) : end;
    const bytes = fmt === "mp3" ? (secs * (+($("#exKb") || {}).value || 256) * 1000) / 8 : secs * rate * ch * (+($("#exBits") || {}).value || 24) / 8;
    $("#exInfo").textContent = `About ${fmtMB(bytes)}${fmt === "mp3" && rate > 48000 ? " · MP3 is made at 48 kHz" : ""}`;
    $("#exQ").querySelector("select").onchange = q;
  };
  q();
  const seg = (id, set) => $(id).querySelectorAll("button").forEach((b) => (b.onclick = () => { $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); set(b.dataset.v); q(); }));
  seg("#exFmt", (v) => (fmt = v)); seg("#exCh", (v) => (ch = +v));
  $("#exRate").onchange = q; $("#exRange").onchange = q;
  const close = () => { m.hidden = true; m.innerHTML = ""; };
  m.querySelectorAll("[data-x]").forEach((b) => (b.onclick = close));
  m.onclick = (e) => { if (e.target === m) close(); };
  $("#exGo").onclick = async () => {
    const go = $("#exGo"); go.disabled = true; $("#exProg").hidden = false;
    const msg = (t, p) => { $("#exMsg").textContent = t; $("#exBar").style.transform = `scaleX(${clamp(p, 0.02, 1)})`; };
    try {
      const range = $("#exRange").value, from = range === "clip" && c ? c.start : range === "ph" ? view.playhead : 0, to = range === "clip" && c ? c.start + c.duration : end;
      const rate = +$("#exRate").value;
      msg("Mixing your tracks…", 0.1);
      player.stop(); paintTransport();
      const mix = await mixdown(P, (id) => player.buffer(assets.get(id)), { sampleRate: fmt === "mp3" ? Math.min(rate, 48000) : rate, channels: ch, from, to, normalize: $("#exNorm").checked });
      const name = ($("#exName").value.trim() || slug(P.name)).replace(/[\\/:*?"<>|]+/g, "-");
      let blob;
      if (fmt === "mp3") { msg("Encoding MP3…", 0.4); blob = await mp3FromChannels(mix.channels, Math.min(rate, 48000), +$("#exKb").value, (p) => msg(`Encoding MP3… ${Math.round(p * 100)}%`, 0.4 + p * 0.58)); }
      else { msg("Writing WAV…", 0.7); await new Promise((r) => setTimeout(r, 20)); blob = wavFromChannels(mix.channels, rate, +$("#exBits").value); }
      msg("Done", 1);
      saveBlob(blob, `${name}.${fmt}`);
      toast(`Exported ${name}.${fmt} (${fmtMB(blob.size)}).`);
      setTimeout(close, 400);
    } catch (e) {
      toast(e.message || "The export didn’t work. Try WAV, or a shorter range.");
      go.disabled = false; $("#exProg").hidden = true;
    }
  };
}

// ------------------------------------------------------------------------------------------------ projects
async function loadProject(id) {
  player.stop();
  const p = id ? await store.getProject(id).catch(() => null) : null;
  assets.clear(); player.cache.clear();
  history.undo = []; history.redo = [];
  if (p && p.userId === ctx.user.id) {
    Object.assign(P, { id: p.id, name: p.name, tracks: [], clips: [], media: [], masterDb: 0 }, p.data, { id: p.id });
    for (const aid of P.media) {
      const a = await store.getAsset(aid).catch(() => null);
      if (a) assets.set(a.id, prepare({ ...a }));
    }
    P.media = P.media.filter((aid) => assets.has(aid));
  } else {
    Object.assign(P, { id: uid(), name: "Untitled project", tracks: [], clips: [], media: [], masterDb: 0 });
    newTrack("Voice"); newTrack("Music");
  }
  view.sel = null; view.track = P.tracks[0] && P.tracks[0].id; view.playhead = 0; player.startPos = 0;
  try { localStorage.setItem(`kuku_ed_last:${ctx.user.id}`, P.id); } catch (e) { /* fine */ }
  render();
  requestAnimationFrame(() => { fitZoom(); });
  if (!p) save();
}
async function paintProjects() {
  const menu = $("#projMenu");
  const list = await store.listProjects(ctx.user.id).catch(() => []);
  menu.innerHTML = `<button data-pm="new">${I.plus}New project</button>
    ${list.length ? `<div class="pm-h">Your projects</div>${list.slice(0, 20).map((p) => `<div class="pm-row${p.id === P.id ? " on" : ""}"><button data-pm="open" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><i>${new Date(p.updatedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</i></button>${p.id === P.id ? "" : `<button class="pm-del" data-pm="del" data-id="${esc(p.id)}" title="Delete">${I.trash}</button>`}</div>`).join("")}` : ""}
    <div class="pm-note">Projects are kept in this browser.</div>`;
}

// ------------------------------------------------------------------------------------------------ zoom
function setZoom(pps, anchorX) {
  const sc = $("#tlScroll"), old = view.pps;
  view.pps = clamp(pps, MIN_PPS, MAX_PPS);
  const ax = anchorX == null ? sc.clientWidth / 2 : anchorX;
  const t = (sc.scrollLeft + ax - HEAD_W) / old;
  renderTimeline();
  sc.scrollLeft = Math.max(0, t * view.pps - (ax - HEAD_W));
  drawCanvases();
}
function fitZoom() { const end = Math.max(10, projectEnd(P)); setZoom((laneWidth() - 60) / end); $("#tlScroll").scrollLeft = 0; drawCanvases(); }

// ------------------------------------------------------------------------------------------------ pointer work on the timeline
function timeAt(clientX) { const r = $("#tlInner").getBoundingClientRect(); return Math.max(0, (clientX - r.left - HEAD_W) / view.pps); }
function trackAt(clientY) { const el = document.elementsFromPoint(innerWidth / 2, clientY).find((e) => e.classList && e.classList.contains("tl-track")); return el ? el.dataset.t : null; }
function snapTime(t, ignoreId, edges = [0]) {
  if (!view.snap) return t;
  const thr = 8 / view.pps;
  const cands = [0, view.playhead, ...P.clips.filter((c) => c.id !== ignoreId).flatMap((c) => [c.start, c.start + c.duration])];
  let best = null;
  for (const e of edges) for (const x of cands) { const d = x - (t + e); if (Math.abs(d) <= thr && (best === null || Math.abs(d) < Math.abs(best))) best = d; }
  return best === null ? t : t + best;
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  const clipEl = e.target.closest(".tl-clip"), ruler = e.target.closest(".tl-ruler, .tl-corner"), lane = e.target.closest(".tl-lane");
  if (ruler || (!clipEl && lane)) { // move the playhead (drag along the ruler to scrub)
    if (lane && !ruler) { view.sel = null; view.track = lane.dataset.t; }
    seek(timeAt(e.clientX));
    if (lane && !ruler) render("none");
    const move = (ev) => seek(timeAt(ev.clientX));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
    return;
  }
  if (!clipEl) return;
  const c = clipById(clipEl.dataset.c);
  if (!c) return;
  e.preventDefault();
  const handle = e.target.dataset.h || "move";
  if (view.sel !== c.id || view.track !== c.trackId) { view.sel = c.id; view.track = c.trackId; document.querySelectorAll(".tl-clip.sel").forEach((x) => x.classList.remove("sel")); clipEl.classList.add("sel"); document.querySelectorAll(".tl-track").forEach((x) => x.classList.toggle("on", x.dataset.t === c.trackId)); paintInspector(); }
  const before = snapshot(), x0 = e.clientX, orig = { ...c }, a = assetOf(c), assetLen = a ? a.duration : c.offset + c.duration;
  let moved = false;
  const move = (ev) => {
    const dt = (ev.clientX - x0) / view.pps;
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true;
    if (handle === "move") {
      c.start = Math.max(0, snapTime(orig.start + dt, c.id, [0, c.duration]));
      const t = trackAt(ev.clientY); if (t && t !== c.trackId) c.trackId = t;
    } else if (handle === "l") {
      const ns = clamp(snapTime(orig.start + dt, c.id), Math.max(0, orig.start - orig.offset), orig.start + orig.duration - 0.02);
      c.offset = orig.offset + (ns - orig.start); c.duration = orig.duration - (ns - orig.start); c.start = ns;
    } else if (handle === "r") {
      const ne = clamp(snapTime(orig.start + orig.duration + dt, c.id), orig.start + 0.02, orig.start + (assetLen - orig.offset));
      c.duration = ne - c.start;
    } else if (handle === "fi") c.fadeIn = clamp(orig.fadeIn + dt, 0, c.duration - (c.fadeOut || 0));
    else if (handle === "fo") c.fadeOut = clamp(orig.fadeOut - dt, 0, c.duration - (c.fadeIn || 0));
    renderTimeline();
  };
  const up = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up);
    if (moved && snapshot() !== before) { history.undo.push(before); history.redo = []; touch(); render(); }
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up);
}

// ------------------------------------------------------------------------------------------------ wiring
/** The filled part of every slider (WebKit draws it from --p). */
function paintRanges(root = document) {
  root.querySelectorAll('input[type="range"]').forEach((r) => { const min = +r.min || 0, max = +r.max || 100; r.style.setProperty("--p", `${((+r.value - min) / (max - min)) * 100}%`); });
}
function wire() {
  addEventListener("input", (e) => { if (e.target.type === "range") paintRanges(e.target.parentNode); });
  let rq = 0; new MutationObserver(() => { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => paintRanges()); }).observe(document.body, { childList: true, subtree: true }); // panels redraw often: keep their sliders filled
  const sc = $("#tlScroll");
  sc.addEventListener("pointerdown", onPointerDown);
  sc.addEventListener("scroll", () => requestAnimationFrame(drawCanvases), { passive: true });
  sc.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const r = sc.getBoundingClientRect();
    setZoom(view.pps * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left);
  }, { passive: false });
  addEventListener("resize", () => { renderTimeline(); });

  // track header controls
  sc.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const t = trackById(b.dataset.t), act = b.dataset.act;
    if (act === "mute" && t) change(() => { t.mute = !t.mute; }), restartIfPlaying();
    else if (act === "solo" && t) change(() => { t.solo = !t.solo; }), restartIfPlaying();
    else if (act === "addtrack") change(() => { view.track = newTrack().id; });
    else if (act === "deltrack" && t) {
      const n = P.clips.filter((c) => c.trackId === t.id).length;
      if (n && !confirm(`Delete “${t.name}” and its ${n} clip${n === 1 ? "" : "s"}?`)) return;
      change(() => { P.tracks = P.tracks.filter((x) => x.id !== t.id); P.clips = P.clips.filter((c) => c.trackId !== t.id); if (view.track === t.id) view.track = P.tracks[0] && P.tracks[0].id; });
    } else if (act === "import") $("#fileIn").click();
  });
  sc.addEventListener("change", (e) => {
    const t = trackById(e.target.dataset.t); if (!t) return;
    if (e.target.classList.contains("tl-tname")) change(() => { t.name = e.target.value.trim() || "Track"; });
    if (e.target.classList.contains("tl-vol")) change(() => { t.volume = +e.target.value; }), restartIfPlaying();
    if (e.target.classList.contains("tl-pan")) change(() => { t.pan = +e.target.value; }), restartIfPlaying();
  });

  // dropping onto the timeline: media items, or files from the computer
  sc.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; const l = e.target.closest(".tl-lane"); document.querySelectorAll(".tl-lane.drop").forEach((x) => x !== l && x.classList.remove("drop")); l && l.classList.add("drop"); });
  sc.addEventListener("dragleave", (e) => { if (!sc.contains(e.relatedTarget)) document.querySelectorAll(".tl-lane.drop").forEach((x) => x.classList.remove("drop")); });
  sc.addEventListener("drop", async (e) => {
    e.preventDefault();
    document.querySelectorAll(".tl-lane.drop").forEach((x) => x.classList.remove("drop"));
    const lane = e.target.closest(".tl-lane"), time = snapTime(timeAt(e.clientX)), trackId = lane ? lane.dataset.t : null;
    const aid = e.dataTransfer.getData("application/x-kuku-asset");
    if (aid && assets.get(aid)) return void placeAsset(assets.get(aid), trackId, time);
    if (e.dataTransfer.files.length) await importFiles(e.dataTransfer.files, { trackId: trackId || (change(() => newTrack().id)), time });
  });

  // media panel
  const left = $(".ed-left");
  left.addEventListener("click", async (e) => {
    const tab = e.target.closest("[data-tab]");
    if (tab) { view.tab = tab.dataset.tab; left.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === view.tab))); $("#paneMedia").hidden = view.tab !== "media"; $("#paneGen").hidden = view.tab !== "gen"; if (view.tab === "gen") paintGen(); return; }
    if (e.target.closest("#drop")) return void $("#fileIn").click();
    const b = e.target.closest("[data-act]"); if (!b) return;
    const a = assets.get(b.dataset.a);
    if (b.dataset.act === "aud" && a) {
      if (b.classList.contains("on")) { player.stopAudition(); b.classList.remove("on"); b.innerHTML = I.play; return; }
      left.querySelectorAll(".md-play.on").forEach((x) => { x.classList.remove("on"); x.innerHTML = I.play; });
      player.stop(); paintTransport();
      player.audition(a, () => { b.classList.remove("on"); b.innerHTML = I.play; });
      b.classList.add("on"); b.innerHTML = I.stop; loop();
    } else if (b.dataset.act === "place" && a) placeAsset(a, view.track, view.playhead);
    else if (b.dataset.act === "rm" && a) change(() => { P.media = P.media.filter((id) => id !== a.id); });
    else if (b.dataset.act === "tts") {
      const r = savedResults.find((x) => x.id === b.dataset.r);
      const pcm = r && readWav(r.data);
      if (!pcm) return toast("That audio couldn’t be read.");
      const na = await addAsset({ name: r.voiceLabel || "Generated speech", channels: await toProjectRate(pcm.channels, pcm.sampleRate), source: "tts", fromResult: r.id });
      placeAsset(na, view.track, view.playhead);
    }
  });
  left.addEventListener("change", (e) => { if (e.target.id === "fileIn") { importFiles(e.target.files); e.target.value = ""; } });
  left.addEventListener("dragstart", (e) => { const it = e.target.closest && e.target.closest(".md-item[data-a]"); if (it) { e.dataTransfer.setData("application/x-kuku-asset", it.dataset.a); e.dataTransfer.effectAllowed = "copy"; } });
  left.addEventListener("dragover", (e) => { if (e.target.closest("#drop")) { e.preventDefault(); $("#drop").classList.add("over"); } });
  left.addEventListener("dragleave", (e) => { if (e.target.closest("#drop")) $("#drop").classList.remove("over"); });
  left.addEventListener("drop", (e) => { if (e.target.closest("#drop") && e.dataTransfer.files.length) { e.preventDefault(); $("#drop").classList.remove("over"); importFiles(e.dataTransfer.files); } });
  left.addEventListener("keydown", (e) => { if (e.target.id === "drop" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); $("#fileIn").click(); } });

  // toolbar and header
  $("#tPlay").onclick = play; $("#tStop").onclick = stop; $("#tStart").onclick = () => { seek(0); followPlayhead(true); };
  $("#undoBtn").onclick = undo; $("#redoBtn").onclick = redo;
  $("#bSplit").onclick = () => splitAt(); $("#bDup").onclick = duplicateSel; $("#bDel").onclick = deleteSel;
  $("#bSilence").onclick = () => { const c = selClip(); if (!c) return toast("Select a clip first."); removeSilences(c, { thresholdDb: -42, minSilence: 0.4, pad: 0.08 }); };
  $("#bGaps").onclick = () => closeGaps();
  $("#bSnap").onclick = () => { view.snap = !view.snap; $("#bSnap").classList.toggle("on", view.snap); };
  $("#bZoomIn").onclick = () => setZoom(view.pps * 1.5); $("#bZoomOut").onclick = () => setZoom(view.pps / 1.5); $("#bFit").onclick = fitZoom;
  $("#zoom").addEventListener("input", (e) => setZoom(MIN_PPS * Math.pow(MAX_PPS / MIN_PPS, +e.target.value / 1000)));
  $("#exportBtn").onclick = openExport;
  $("#projName").addEventListener("change", (e) => change(() => { P.name = e.target.value.trim() || "Untitled project"; }));
  $("#projBtn").onclick = async (e) => {
    e.stopPropagation();
    const m = $("#projMenu");
    if (!m.hidden) { m.hidden = true; return; }
    await paintProjects(); m.hidden = false;
    const close = (ev) => { if (!ev.target.closest(".ed-proj")) { m.hidden = true; removeEventListener("click", close, true); } };
    setTimeout(() => addEventListener("click", close, true));
  };
  $("#projMenu").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pm]"); if (!b) return;
    if (dirty) await save();
    if (b.dataset.pm === "new") { $("#projMenu").hidden = true; await loadProject(null); toast("New project."); }
    else if (b.dataset.pm === "open") { $("#projMenu").hidden = true; await loadProject(b.dataset.id); }
    else if (b.dataset.pm === "del") { if (!confirm("Delete this project? This can’t be undone.")) return; await store.deleteProject(b.dataset.id).catch(() => {}); await paintProjects(); tidyStorage(); }
  });

  // the keyboard
  addEventListener("keydown", (e) => {
    if (isTyping(e) || !$("#modal").hidden) { if (e.key === "Escape" && !$("#modal").hidden) { $("#modal").hidden = true; $("#modal").innerHTML = ""; } return; }
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (k === " ") { e.preventDefault(); play(); }
    else if (mod && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === "y") { e.preventDefault(); redo(); }
    else if (mod && k === "d") { e.preventDefault(); duplicateSel(); }
    else if (mod && k === "e") { e.preventDefault(); openExport(); }
    else if (k === "s" && !mod) { e.preventDefault(); splitAt(); }
    else if (k === "delete" || k === "backspace") { e.preventDefault(); deleteSel(); }
    else if (k === "home" || k === "enter") { e.preventDefault(); seek(0); followPlayhead(true); }
    else if (k === "end") { e.preventDefault(); seek(projectEnd(P)); followPlayhead(); }
    else if (k === "=" || k === "+") setZoom(view.pps * 1.5);
    else if (k === "-") setZoom(view.pps / 1.5);
    else if (k === "escape") { view.sel = null; render(); }
    else if (k === "arrowleft" || k === "arrowright") { e.preventDefault(); const c = selClip(), d = (k === "arrowleft" ? -1 : 1) * (e.shiftKey ? 1 : 0.1); if (c && e.altKey) change(() => { c.start = Math.max(0, c.start + d); }); else seek(view.playhead + d); }
  });
  addEventListener("beforeunload", () => { if (dirty) save(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && dirty) save(); });
}
function restartIfPlaying() { if (player.playing) { const t = player.position; player.stop(); view.playhead = t; player.play(P, assets, t, () => { view.playhead = projectEnd(P); paintTransport(); }); } }

/** Deletes stored audio that no project uses any more. */
async function tidyStorage() {
  try {
    const keep = new Set();
    for (const meta of await store.listProjects(ctx.user.id)) { const p = await store.getProject(meta.id); (p && p.data && p.data.media || []).forEach((id) => keep.add(id)); }
    P.media.forEach((id) => keep.add(id));
    await store.pruneAssets(ctx.user.id, keep);
  } catch (e) { /* storage unavailable: nothing to tidy */ }
}

// ------------------------------------------------------------------------------------------------ start
function gate(title, text, action = "") {
  document.body.innerHTML = `<div class="ed-bg" aria-hidden="true"><i></i><i></i><i></i></div><div class="ed-gate"><div class="ed-gate-card glass">${mark(36)}<h1>${title}</h1><p>${text}</p>${action}</div></div>`;
}
const isDesktop = () => innerWidth >= 1024 && innerHeight >= 560 && !(matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches);

(async function boot() {
  if (!isDesktop()) return gate("The Voice Editor is made for a computer.", "It needs a larger screen and a mouse or trackpad for precise editing. Open kukulabs.online/editor on a laptop or desktop. Everything else in the Studio works on your phone.", `<a class="ed-btn ed-primary" href="/#/studio">Back to the Studio</a>`);
  const intro = playIntro({ mode: "loading", subtitle: "Opening your studio…", until: new Promise((r) => (window.__edReady = r)) });
  try {
    await ctx.refresh();
    if (!ctx.user) { intro.close(); return gate("Sign in to open your studio.", "The Voice Editor is free to open with a KUKU Labs account. Sign in with Google and come back here.", `<a class="ed-btn ed-primary" href="/#/login">Sign in</a>`); }
    intro.setProgress(0.3);
    shell();
    $(".ed-left [data-tab=media]").setAttribute("aria-selected", "true");
    const [, cl, saved] = await Promise.all([
      loadVoices().then(() => { voicesReady = true; }).catch(() => {}),
      listCloned(ctx.user.id).catch(() => []),
      listSaved(ctx.user.id).catch(() => []),
    ]);
    clonedVoices = cl; savedResults = saved;
    intro.setProgress(0.7);
    let last = null; try { last = localStorage.getItem(`kuku_ed_last:${ctx.user.id}`); } catch (e) { /* fine */ }
    await loadProject(last);
    intro.setProgress(1);
    tidyStorage();
    loop();
  } catch (e) {
    console.error(e);
    toast("Something went wrong while opening the editor. Reload the page to try again.");
  } finally { window.__edReady && window.__edReady(); }
})();
