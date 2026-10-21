// cloud.js — Text to Speech, Cloud mode, and the "On device | Cloud" switch.
//
// Cloud sends the text to our server, which asks OpenRouter (Fish Audio) for the speech: faster, with
// voice cloning and style control — but NOT private. Long text goes in small pieces (so nothing runs long,
// and you see real progress); the pieces are joined here into one WAV.
import { S, GRADS } from "./state.js";
import { api, esc, toast } from "./api.js";
import { mountResult, stopAllPlayback } from "./results.js";
import { toInt16, wavBlob, peaks, decodeToMono24k, bestWindow } from "./audio.js";
import { ctx } from "./ctx.js";
import { KEEP_RESULTS, saveResult, removeSaved, restoreInto } from "./saved-results.js";

const RATE = 44100; // cloud audio is kept at full quality
const GAP_SECONDS = 0.22; // a natural pause between pieces
const CONCURRENCY = 2;
const MAX_RESULTS = KEEP_RESULTS;
const MAX_RESULT_BYTES = 400 * 1024 * 1024;
const STYLES = [
  { id: "natural", label: "Natural", text: "" },
  { id: "warm", label: "Warm & friendly", text: "Speak in a warm and friendly tone." },
  { id: "calm", label: "Calm & soothing", text: "Speak slowly in a calm, soothing tone." },
  { id: "energetic", label: "Energetic", text: "Speak with energy and enthusiasm." },
  { id: "serious", label: "Serious", text: "Speak in a serious, professional newsreader tone." },
  { id: "whisper", label: "Whisper", text: "Whisper softly." },
];

const ICON_DEVICE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9.5 12l1.8 1.8 3.4-3.6"/></svg>`;
const ICON_CLOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 01-.6-8.96A6 6 0 0117.7 8.4 4.8 4.8 0 0117 18H7z"/></svg>`;

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  if (signal) signal.addEventListener("abort", () => { clearTimeout(t); reject(new Error("cancelled")); }, { once: true });
});
const fmtDay = (ts) => new Date(ts).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** "5:00 AM" in the person's own time zone: when today's cloud generations come back. */
const fmtClock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const num = (n) => Number(n).toLocaleString("en-US");

// ---------------------------------------------------------------------------------------- allowance
export async function loadCloudInfo(force = false) {
  if (S.cloudInfo && !force && Date.now() - S.cloudInfoAt < 20000) return S.cloudInfo;
  try {
    const j = await api.get("/api/cloud");
    S.cloudInfo = j.cloud;
    S.cloudCapacity = j.capacity || null;
    S.cloudInfoAt = Date.now();
  } catch (e) {
    S.cloudInfo = S.cloudInfo || null;
  }
  return S.cloudInfo;
}

/** Why Cloud can't be used right now ("" when it can). */
function lockReason(info) {
  if (!info) return "loading";
  if (!info.configured) return "unavailable";
  if (info.tier !== "paid") return "plan";
  return "";
}

// ---------------------------------------------------------------------------------------- the switch
const DEVICE_TEXT = `<b>Private and unlimited.</b> Everything runs on your own device, so nothing you type ever leaves it. Built-in voices are fast; cloned voices take longer, especially the first time and on phones.`;
function infoHtml(mode, info) {
  const why = lockReason(info);
  if (mode === "device") {
    const tail = why === "plan" ? ` <span class="cl-dim">Cloud voices (faster, 2 generations a day, coming very soon) come with the Basic plan.</span>` : "";
    return DEVICE_TEXT + tail;
  }
  if (why === "plan") return `<b>Cloud voices come with the Basic plan</b> and are coming very soon: 2 generations a day, up to 5,000 characters each.`;
  if (info && info.comingSoon) return `<b>Cloud voices are coming very soon.</b> You can look around and try the options, but generating is switched off for now. On device is unlimited and works today.`;
  if (why === "unavailable") return `<b>Cloud voices aren’t available right now.</b> On device is still unlimited.`;
  if (!info) return `<b>Fast, with voice cloning and style control.</b>`;
  return `<b>Faster, with voice cloning and style control.</b> Your text and any voice sample are sent to our cloud voice provider, which may use them to train its models — so Cloud is <b>not private</b>. <b>${info.remainingToday} of ${info.perDay}</b> generations left today, up to ${num(info.maxChars)} characters each.`;
}

/** Draws the switch into `box`. mode = which screen this is. Returns { refresh }. */
export function mountModeBar(box, mode, host, { locked = false } = {}) {
  box.className = "cl-modebar";
  const paint = () => {
    const info = S.cloudInfo;
    const why = locked ? "plan" : lockReason(info);
    const soon = !!(info && info.comingSoon) && !locked && why !== "plan"; // coming soon: open it and look around
    const cloudOff = why === "plan" || (why === "unavailable" && !soon);
    box.innerHTML = `
      <div class="cl-seg" role="tablist" aria-label="How to make speech">
        <button role="tab" type="button" data-mode="device" aria-selected="${mode === "device"}" class="${mode === "device" ? "on" : ""}">${ICON_DEVICE}On device</button>
        <button role="tab" type="button" data-mode="cloud" aria-selected="${mode === "cloud"}" class="${mode === "cloud" ? "on" : ""}" ${cloudOff ? "data-off=\"1\"" : ""}>${ICON_CLOUD}Cloud${why === "plan" ? `<span class="cl-badge">Plan</span>` : soon || why === "unavailable" ? `<span class="cl-badge">Soon</span>` : ""}</button>
      </div>
      <div class="cl-info" id="clInfo" aria-live="polite">${infoHtml(mode, locked ? { ...(info || {}), tier: "free", configured: true } : info)}</div>`;
  };
  paint();
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b || b.dataset.mode === mode) return;
    if (b.dataset.off) {
      // locked or unavailable: explain instead of switching
      const info = S.cloudInfo, why = locked ? "plan" : lockReason(info);
      toast(why === "unavailable" ? "Cloud voices aren’t available right now." : "Cloud voices come with the Basic plan.");
      const el = box.querySelector("#clInfo");
      if (el) { el.innerHTML = infoHtml("cloud", locked ? { tier: "free", configured: true } : info); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 900); }
      return;
    }
    host.setTtsMode(b.dataset.mode);
  });
  loadCloudInfo().then(() => { if (box.isConnected) paint(); });
  return { refresh: paint };
}

/** Two-column explanation, shown to people who don't have a plan yet. */
export function compareHtml() {
  return `<div class="cl-cmp">
    <div><h4>${ICON_DEVICE}On device</h4><ul><li>Unlimited with the Basic plan (your first voice is free)</li><li>Private: runs on your device</li><li>Fast built-in voices; cloned voices take longer</li></ul></div>
    <div><h4>${ICON_CLOUD}Cloud <span class="cl-badge">Coming very soon</span></h4><ul><li>2 generations a day, up to 5,000 characters each</li><li>Faster, with voice cloning and style control</li><li>Not private: your text is processed by a cloud voice provider</li></ul></div>
  </div>`;
}

// ---------------------------------------------------------------------------------------- text → pieces
function hardSplit(s, max) {
  const out = [];
  let rest = s;
  while (rest.length > max) {
    let cut = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf("; ", max), rest.lastIndexOf(": ", max), rest.lastIndexOf(" — ", max));
    if (cut < max * 0.4) cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.3) cut = max;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}
/** Cuts text into pieces of at most `max` characters, at sentence ends wherever possible. */
export function splitForCloud(input, max = 1000) {
  const text = String(input).replace(/\r\n?/g, "\n").trim();
  const sentences = text.split(/(?<=[.!?…。！？])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  let cur = "";
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (const s of sentences) {
    if (s.length > max) { flush(); out.push(...hardSplit(s, max)); continue; }
    if (cur && cur.length + 1 + s.length > max) flush();
    cur = cur ? `${cur} ${s}` : s;
  }
  flush();
  return out;
}

// ---------------------------------------------------------------------------------------- audio
async function decodePiece(arrayBuffer) {
  const live = new (window.AudioContext || window.webkitAudioContext)();
  let decoded;
  try { decoded = await live.decodeAudioData(arrayBuffer); } finally { live.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  return toInt16((await off.startRendering()).getChannelData(0));
}
const blobToDataUri = (blob) => new Promise((resolve, reject) => { const f = new FileReader(); f.onload = () => resolve(f.result); f.onerror = () => reject(new Error("Couldn’t read the sample.")); f.readAsDataURL(blob); });

/** The person's sample → a clean 12-second WAV (the clearest stretch), as a data URI. */
async function makeReference(file) {
  let pcm;
  try { pcm = await decodeToMono24k(file); } catch (e) { throw new Error("We couldn’t read that audio file. Try a WAV or MP3."); }
  if (pcm.length < 24000 * 3) throw new Error("That sample is too short. Use at least 10 seconds of clear speech.");
  const { pcm: clip } = bestWindow(pcm, 12);
  return blobToDataUri(wavBlob([toInt16(clip)]).blob);
}

// ---------------------------------------------------------------------------------------- talking to the server
class Cancelled extends Error { constructor() { super("cancelled"); this.cancelled = true; } }

async function fetchPiece(jobId, index, text, signal) {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new Cancelled();
    let res = null;
    try {
      res = await fetch("/api/cloud/speech", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, index, text }), signal });
    } catch (e) {
      if (signal.aborted) throw new Cancelled();
    }
    if (res && res.ok) return { audio: await res.arrayBuffer() };
    const data = res ? await res.json().catch(() => ({})) : {};
    const code = data.code || "network";
    if (code === "timeout" && text.length > 250) return { tooSlow: true }; // the caller will cut this piece in two
    const retry = !res || [429, 502, 504].includes(res.status);
    if (!retry || attempt >= 4) {
      const err = new Error(data.error || "We couldn’t reach the cloud voice. Check your connection and try again.");
      err.code = code;
      throw err;
    }
    const wait = Math.min(30, Number(data.retryAfter) || 1.5 * 2 ** attempt);
    try { await sleep(wait * 1000, signal); } catch (e) { throw new Cancelled(); }
  }
}

/** One piece of text → Int16 parts. A piece that is too slow is cut in two and retried. */
async function speak(jobId, index, text, signal) {
  const r = await fetchPiece(jobId, index, text, signal);
  if (r.audio) return [await decodePiece(r.audio)];
  const [a, b] = hardSplit(text, Math.ceil(text.length / 2) + 20);
  const out = [];
  for (const half of [a, b].filter(Boolean)) out.push(...(await speak(jobId, index, half, signal)));
  return out;
}

// ---------------------------------------------------------------------------------------- the screen
let liveViews = new Map();
let repaint = () => {};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function mountCloud(body, host) {
  const C = S.cloud;
  body.innerHTML = `
  <div id="modebar"></div>
  <div id="soonBar" class="cl-soonbar" hidden><span class="cl-badge">Coming very soon</span><div><b>Cloud voices aren’t switched on yet.</b> Look around and try the options: generating will start working as soon as they launch.</div></div>
  <div class="sgrid">
    <div class="sg-main">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><span class="lbl">Text</span><span id="cc" style="font-size:13px;color:#86868b">0 / 5,000</span></div>
        <textarea id="txt" class="inp" maxlength="5000" style="min-height:200px" spellcheck="true"></textarea>
        <div id="warn" class="cl-warn" hidden></div>

        <div class="lbl" style="margin-top:20px">Voice</div>
        <div class="cl-seg cl-seg-s" id="pick" role="tablist" aria-label="Voice source">
          <button type="button" role="tab" data-pick="voice">Voices</button>
          <button type="button" role="tab" data-pick="clone">Clone a voice</button>
        </div>
        <div id="paneVoice"><div id="voices" class="vgrid" style="margin-top:14px"></div></div>
        <div id="paneClone" hidden>
          <label class="upl cl-upl" id="upl">
            <input type="file" accept="audio/*" id="file" hidden>
            <span class="up-ico">↑</span>
            <span style="flex:1;min-width:0"><span id="upTitle" class="up-t">Upload a voice sample</span><span class="up-h">One person, clear speech, 10–30 seconds. MP3, WAV or M4A.</span></span>
            <span class="up-btn">Upload</span>
          </label>
          <div style="margin-top:14px"><div class="lbl" style="margin-bottom:8px">What does the sample say? <span class="cl-dim">(optional — helps accuracy)</span></div><textarea id="refText" class="inp" maxlength="1000" style="min-height:64px" placeholder="Type the words spoken in the sample"></textarea></div>
          <label class="consent" style="margin-top:14px"><input type="checkbox" id="consent">I own this voice or have permission to clone it.</label>
          <p class="cl-note">Your sample is sent to our cloud voice provider with each generation, and deleted from our servers when it finishes. Only clone voices you have the right to use. Never use cloned audio to mislead people.</p>
        </div>

        <div class="lbl" style="margin-top:22px">Style <span class="cl-dim">(optional)</span></div>
        <div class="cl-chips" id="chips">${STYLES.map((s) => `<button type="button" class="cl-chip" data-style="${s.id}">${esc(s.label)}</button>`).join("")}</div>
        <input id="style" class="inp" maxlength="300" style="margin-top:12px" placeholder="Or describe it: “Speak like a late-night radio host”" autocomplete="off">
      </div>
    </div>
    <div class="sg-side">
      <div class="card" style="display:flex;flex-direction:column;gap:20px">
        <div class="lbl" style="font-size:15px">Cloud generations</div>
        <div id="allow"></div>
        <button class="act" id="go">Generate with Cloud</button>
        <p class="cl-note" style="margin:0">Cloud isn’t private. Your text is processed by a cloud voice provider and may be used to train models. Switch to <b>On device</b> for private, unlimited speech.</p>
      </div>
    </div>
    <div class="sg-results" id="results"></div>
  </div>`;

  const $ = (id) => body.querySelector(id);
  const txt = $("#txt"), go = $("#go"), results = $("#results");
  txt.value = S.text;
  $("#style").value = C.style;
  $("#refText").value = C.refText;
  $("#consent").checked = C.consent;

  const modeBar = mountModeBar($("#modebar"), "cloud", host);
  const info = () => S.cloudInfo;

  // ---- voices
  function renderVoices() {
    const list = (info() && info().voices) || [];
    if (!list.some((v) => v.id === C.voice)) C.voice = list[0] ? list[0].id : "v0";
    $("#voices").innerHTML = list.length
      ? list.map((v, i) => `<button class="voice ${C.voice === v.id ? "on" : ""}" data-v="${esc(v.id)}"><span style="display:flex;align-items:center;gap:10px"><span class="dot" style="background:${GRADS[i % GRADS.length]}"></span><span style="font-size:15px;font-weight:600;color:#1d1d1f">${esc(v.name)}</span></span></button>`).join("")
      : `<div class="empty">Loading voices…</div>`;
    $("#pick").querySelectorAll("[data-pick]").forEach((b) => b.classList.toggle("on", b.dataset.pick === C.pick));
    $("#paneVoice").hidden = C.pick !== "voice";
    $("#paneClone").hidden = C.pick !== "clone";
    const cloningOff = info() && !info().cloning;
    const cloneBtn = $("#pick").querySelector('[data-pick="clone"]');
    cloneBtn.disabled = !!cloningOff;
    cloneBtn.title = cloningOff ? "Cloud voice cloning isn’t available right now" : "";
    if (cloningOff && C.pick === "clone") { C.pick = "voice"; renderVoices(); }
    $("#upTitle").textContent = C.file ? C.file.name : "Upload a voice sample";
  }
  $("#voices").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (b) { C.voice = b.dataset.v; renderVoices(); paintControls(); }
  });
  $("#pick").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (b && !b.disabled) { C.pick = b.dataset.pick; renderVoices(); paintControls(); }
  });
  $("#file").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) { toast("That file is too large (50 MB maximum)."); e.target.value = ""; return; }
    C.file = f; C.refUri = null; renderVoices(); paintControls();
  });
  $("#refText").addEventListener("input", (e) => { C.refText = e.target.value; });
  $("#consent").addEventListener("change", (e) => { C.consent = e.target.checked; paintControls(); });
  const upl = $("#upl");
  ["dragover", "dragenter"].forEach((ev) => upl.addEventListener(ev, (e) => { e.preventDefault(); upl.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => upl.addEventListener(ev, (e) => { e.preventDefault(); upl.classList.remove("drag"); }));
  upl.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) { C.file = f; C.refUri = null; renderVoices(); paintControls(); } });

  // ---- style
  function renderChips() {
    const cur = $("#style").value.trim();
    body.querySelectorAll("[data-style]").forEach((b) => {
      const s = STYLES.find((x) => x.id === b.dataset.style);
      b.classList.toggle("on", s.text === cur);
    });
  }
  $("#chips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-style]");
    if (!b) return;
    const s = STYLES.find((x) => x.id === b.dataset.style);
    $("#style").value = s.text; C.style = s.text; renderChips();
  });
  $("#style").addEventListener("input", (e) => { C.style = e.target.value; renderChips(); });

  // ---- allowance, warnings, button
  function paintAllowance() {
    const i = info(), el = $("#allow");
    if (!i) { el.innerHTML = `<div class="cl-dim">Checking your allowance…</div>`; return; }
    if (i.comingSoon) { el.innerHTML = `<div class="rowb"><span><b style="font-size:20px;letter-spacing:-.02em">Coming very soon</b></span></div><div class="cl-note" style="margin-top:10px">Cloud generations aren’t switched on yet. Basic will include 2 a day, up to ${num(i.maxChars)} characters each.</div>`; return; }
    const dayPct = i.perDay ? Math.max(0, Math.min(100, (i.remainingToday / i.perDay) * 100)) : 0;
    const monPct = i.monthCharLimit ? Math.max(0, Math.min(100, (i.monthCharsLeft / i.monthCharLimit) * 100)) : 0;
    const cap2 = S.cloudCapacity;
    el.innerHTML = `
      <div class="rowb"><span><b style="font-size:22px;letter-spacing:-.03em">${i.remainingToday}</b> <span class="cl-dim">of ${i.perDay} left today</span></span><span class="rv">back at ${fmtClock(i.resetsAt)}</span></div>
      <div class="cl-meter" role="progressbar" aria-label="Cloud generations left today" aria-valuemin="0" aria-valuemax="${i.perDay}" aria-valuenow="${i.remainingToday}"><i style="width:${dayPct}%"></i></div>
      <div class="rowb" style="margin-top:16px"><span><b style="font-size:17px;letter-spacing:-.02em">${num(i.monthCharsLeft)}</b> <span class="cl-dim">of ${num(i.monthCharLimit)} characters left this month</span></span></div>
      <div class="cl-meter" role="progressbar" aria-label="Cloud characters left this month" aria-valuemin="0" aria-valuemax="${i.monthCharLimit}" aria-valuenow="${i.monthCharsLeft}"><i style="width:${monPct}%"></i></div>
      <div class="cl-note" style="margin-top:10px">Up to ${num(i.maxChars)} characters per generation. Each press of Generate uses one; if it fails or you cancel, you get it back. The month resets on ${fmtDay(i.monthResetsAt)}.</div>
      ${cap2 ? `<div class="cl-note" style="margin-top:8px">Owner view: ${cap2.usedToday} of ${cap2.limitToday} provider requests used today (shared by everyone).</div>` : ""}`;
  }
  function paintControls() {
    const i = info(), len = txt.value.length;
    const soonBar = $("#soonBar"); if (soonBar) soonBar.hidden = !(i && i.comingSoon);
    $("#cc").textContent = `${len.toLocaleString()} / ${(i ? i.maxChars : 5000).toLocaleString()}`;
    const warn = $("#warn");
    if (i && len > i.recommendedChars) {
      warn.hidden = false;
      warn.innerHTML = `<b>Long text.</b> Above ${i.recommendedChars.toLocaleString()} characters the voice can drift, become unstable or sound faulty in places. This still uses one of your generations — and generating again uses another. Shorter texts give the best quality.`;
    } else warn.hidden = true;
    const cloneReady = C.pick !== "clone" || (C.file && C.consent);
    const ok = i && !i.comingSoon && i.configured && i.tier === "paid" && i.remainingToday > 0 && txt.value.trim().length <= i.monthCharsLeft && txt.value.trim().length > 0 && cloneReady && !S.busy;
    go.style.opacity = ok ? 1 : 0.4;
    go.textContent = S.busy ? "Working…" : i && i.comingSoon ? "Coming very soon" : i && i.tier === "paid" && i.remainingToday <= 0 ? "No generations left today" : "Generate with Cloud";
    paintAllowance();
    modeBar.refresh();
  }
  txt.addEventListener("input", () => { S.text = txt.value; paintControls(); });

  // ---- results
  liveViews = new Map();
  repaint = paintControls;
  S.results.forEach((r) => liveViews.set(r.id, mountResult(results, r)));
  if (ctx.user) restoreInto(S, ctx.user.id).then((added) => { if (results.isConnected) added.forEach((r) => liveViews.set(r.id, mountResult(results, r))); });
  const drop = (r) => {
    if (ctx.user) removeSaved(ctx.user.id, r.id).catch(() => {}); liveViews.get(r.id)?.remove(); liveViews.delete(r.id); S.results = S.results.filter((x) => x.id !== r.id); if (r.url) URL.revokeObjectURL(r.url); };
  const refresh = (r) => { const v = liveViews.get(r.id); if (v) v.update(); };

  // ---- generation
  async function generate() {
    if (S.busy) return;
    const text = txt.value.trim();
    const i = (await loadCloudInfo(true)) || info(); // always check the allowance fresh: it may have changed (midnight, another tab)
    paintControls();
    if (i && i.comingSoon) return toast("Cloud voices are coming very soon. On device is unlimited and works today.");
    if (!text) return toast("Write something to generate first.");
    if (!i || !i.configured) return toast("Cloud voices aren’t available right now.");
    if (i.tier !== "paid") return toast("Cloud voices come with the Basic plan.");
    if (i.remainingToday <= 0) return toast(`You’ve used today’s ${i.perDay} cloud generations. They come back at ${fmtClock(i.resetsAt)}, and On device is unlimited.`);
    if (text.length > i.monthCharsLeft) return toast(`That would go over this month’s cloud characters (${num(i.monthCharsLeft)} left). They reset on ${fmtDay(i.monthResetsAt)}.`);
    if (text.length > i.maxChars) return toast(`Cloud generations can be up to ${i.maxChars.toLocaleString()} characters.`);
    if (C.pick === "clone" && !C.file) return toast("Upload a voice sample first.");
    if (C.pick === "clone" && !C.consent) return toast("Please confirm you have permission to clone this voice.");
    if (text.length > i.recommendedChars && !confirm(`This text is longer than ${i.recommendedChars.toLocaleString()} characters. The voice may become unstable or faulty in places, and it will still use one of today’s ${i.remainingToday} remaining generations. Continue?`)) return;
    if (!(await host.ensureActive())) return;

    S.busy = true;
    paintControls();
    const voiceName = (i.voices.find((v) => v.id === C.voice) || { name: "Voice" }).name;
    const label = C.pick === "clone" ? "Cloud · Cloned voice" : `Cloud · ${cap(voiceName)}`;
    const ac = new AbortController();
    const r = { id: `c${Date.now()}${Math.random().toString(36).slice(2, 6)}`, status: "preparing", pct: 0, left: null, createdAt: Date.now(), seed: Math.random() * 10, voiceLabel: label, cancelled: false, view: null, source: "cloud" };
    r.onCancel = () => { r.cancelled = true; ac.abort(); };
    S.results.unshift(r);
    liveViews.set(r.id, mountResult(results, r, { prepend: true }));
    const cardEl = results.querySelector(`[data-id="${r.id}"]`);
    if (cardEl) cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });

    let jobId = null, outcome = "failed";
    let wake = null;
    try { wake = await navigator.wakeLock?.request("screen"); } catch (e) { /* not available */ }
    try {
      const payload = { chars: text.length, style: C.style.trim() };
      if (C.pick === "clone") {
        if (!C.refUri) C.refUri = await makeReference(C.file);
        Object.assign(payload, { reference: C.refUri, referenceText: C.refText.trim(), consent: true });
      } else payload.voice = C.voice;
      let started;
      try { started = await api.post("/api/cloud/start", payload); } catch (e) {
        if (e.data && e.data.cloud) S.cloudInfo = e.data.cloud;
        throw e;
      }
      jobId = started.jobId;
      S.cloudInfo = started.cloud; S.cloudInfoAt = Date.now();
      paintControls();
      if (r.cancelled) throw new Cancelled();

      const pieces = splitForCloud(text, started.chunkChars);
      const total = pieces.reduce((a, p) => a + p.length, 0) || 1;
      const out = new Array(pieces.length);
      let done = 0, next = 0;
      const t0 = performance.now();
      let smoothLeft = null;
      r.status = "gen";
      refresh(r);

      const worker = async () => {
        while (next < pieces.length) {
          if (r.cancelled) throw new Cancelled();
          const idx = next++;
          out[idx] = await speak(jobId, idx, pieces[idx], ac.signal);
          done += pieces[idx].length;
          r.pct = Math.max(r.pct, Math.min(0.97, done / total));
          const elapsed = (performance.now() - t0) / 1000;
          if (elapsed > 2 && r.pct > 0.04) {
            const left = (elapsed * (1 - r.pct)) / r.pct;
            smoothLeft = smoothLeft == null ? left : smoothLeft * 0.7 + left * 0.3;
            r.left = smoothLeft;
          }
          refresh(r);
        }
      };
      try {
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pieces.length) }, worker));
      } catch (e) {
        ac.abort(); // stop the other piece too
        throw e;
      }

      const gap = new Int16Array(Math.round(RATE * GAP_SECONDS));
      const parts = [];
      out.forEach((ps, k) => { parts.push(...ps); if (k < out.length - 1) parts.push(gap); });
      const { blob, seconds } = wavBlob(parts, RATE);
      r.blob = blob;
      r.url = URL.createObjectURL(blob);
      r.seconds = seconds;
      r.peaks = peaks(parts, 90);
      r.filename = `kuku-cloud-${(C.pick === "clone" ? "cloned" : voiceName).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.wav`;
      r.pct = 1;
      r.status = "done";
      outcome = "done";
      refresh(r);
      if (ctx.user) saveResult(ctx.user.id, r).catch(() => {});
    } catch (err) {
      drop(r);
      if (r.cancelled || err.cancelled || err.message === "cancelled") toast("Generation cancelled. Your cloud generation was given back.");
      else toast(err.message || "Something went wrong while generating. Your cloud generation was given back.");
    } finally {
      wake?.release?.();
      S.busy = false;
      if (jobId) {
        try {
          const fin = await api.post("/api/cloud/finish", { jobId, outcome });
          S.cloudInfo = fin.cloud; S.cloudInfoAt = Date.now();
        } catch (e) { /* the server also expires unfinished jobs by itself */ }
      }
      const bytes = () => S.results.reduce((a, x) => a + (x.blob ? x.blob.size : 0), 0);
      while (S.results.length > 1 && (S.results.length > MAX_RESULTS || bytes() > MAX_RESULT_BYTES)) {
        const old = S.results[S.results.length - 1];
        if (old.status !== "done") break;
        drop(old);
      }
      repaint();
    }
  }
  go.addEventListener("click", generate);

  renderVoices();
  renderChips();
  paintControls();
  loadCloudInfo(true).then(() => { if (body.isConnected) { renderVoices(); paintControls(); } });

  return {
    destroy() {
      stopAllPlayback();
      liveViews.forEach((v) => v.detach());
      liveViews = new Map();
      repaint = () => {};
    },
    refresh() { renderVoices(); paintControls(); },
  };
}
