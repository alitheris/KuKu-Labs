// cloud.js — the premium cloud voices: the voice browser (Studio and Voice Library), Cloud Text to Speech, and Cloud Voice Cloning.
//
// Unlike the private tools, these send the text (and, for cloning, the recordings) to our cloud speech provider, through this site's server.
// Every cloud screen says so, and nothing is sent until the person presses the button. Anyone can browse the cloud voices and hear their
// samples; making audio with them, or cloning a voice in the cloud, comes with the Basic and Pro plans (a monthly character allowance).
import { api, esc, toast } from "./api.js";
import { ctx, payEnabled } from "./ctx.js";
import { offerPopup } from "./offer.js";
import { S } from "./state.js";
import { mountResult, stopAllPlayback } from "./results.js";
import { KEEP_RESULTS, saveResult, removeSaved, restoreInto } from "./saved-results.js";
import { SR, toInt16, wavBlob, peaks, decodeToMono24k } from "./audio.js";
import { track } from "./track.js";

const n = (x) => Number(x || 0).toLocaleString();
const GRAD = /^linear-gradient\(\d{1,3}deg,hsl\(\d{1,3} \d{1,3}% \d{1,3}%\),hsl\(\d{1,3} \d{1,3}% \d{1,3}%\)\)$/;
const grad = (v) => (v && GRAD.test(v.gradient) ? v.gradient : "linear-gradient(135deg,#a8c0ff,#ffc3d8)");
const gLabel = (g) => (g === "female" ? "Female" : g === "male" ? "Male" : "");
export const describeCloud = (v) => [v.language, v.accent && v.accent !== v.region ? `${v.accent} accent` : v.region, gLabel(v.gender), v.age].filter(Boolean).join(" · ");
const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { month: "long", day: "numeric" });

// ------------------------------------------------------------------------------------------------ the catalog
let catalog = null, pending = null;
/** { enabled, voices: [...], languages: [{ code, name }] } (asked once per page). */
export function loadCloudVoices() {
  if (catalog) return Promise.resolve(catalog);
  if (!pending) pending = api.get("/api/cloud/voices").then((j) => (catalog = j)).finally(() => { pending = null; });
  return pending;
}
export const cloudVoiceById = (id) => (catalog ? catalog.voices.find((v) => v.id === id) || null : null);

/** This month's cloud allowance, as the server last said ({ tier, limit, used, remaining, resetsAt, clones }), or null. */
export const cloudInfo = () => ctx.cloud || null;
/** A plan's cloud allowance (needed for cloud cloning). */
export const cloudPlan = () => !!(ctx.cloud && ctx.cloud.limit > 0);
/** No plan, but the one-time premium trial: { limit, used, remaining } (library voices only), or null. */
export const cloudTrial = () => (ctx.cloud && !(ctx.cloud.limit > 0) && ctx.cloud.trial) || null;
/** Cloud Text to Speech can be used now: a plan, or trial characters left. */
export const cloudActive = () => cloudPlan() || !!(cloudTrial() && cloudTrial().remaining > 0);
/** What Cloud Text to Speech may spend now: { limit, remaining, trial }. */
const allowance = () => { const t = cloudTrial(), c = ctx.cloud; return t ? { limit: t.limit, remaining: t.remaining, trial: true } : { limit: (c && c.limit) || 0, remaining: (c && c.remaining) || 0, trial: false }; };
async function refreshCloud() { if (!ctx.user) return null; try { ctx.cloud = (await api.get("/api/cloud/usage")).cloud; } catch (e) { /* keep what we had */ } return ctx.cloud; }

// ------------------------------------------------------------------------------------------------ samples (one plays at a time)
let audio = null, playing = { id: null, state: "idle" };
const emit = () => window.dispatchEvent(new CustomEvent("kuku:cloudsample", { detail: { ...playing } }));
export const cloudSampleState = () => playing;
export function stopCloudSample() { if (audio) { audio.pause(); audio = null; } playing = { id: null, state: "idle" }; emit(); }
export function toggleCloudSample(id) {
  if (playing.id === id && playing.state !== "idle") return stopCloudSample();
  stopCloudSample(); stopAllPlayback();
  playing = { id, state: "loading" }; emit();
  const a = new Audio(`/api/cloud/voices/${encodeURIComponent(id)}/sample`);
  audio = a;
  a.addEventListener("playing", () => { if (audio === a) { playing = { id, state: "playing" }; emit(); } });
  a.addEventListener("ended", () => { if (audio === a) stopCloudSample(); });
  a.addEventListener("error", () => { if (audio === a) { stopCloudSample(); toast("That sample isn’t available right now."); } });
  a.play().catch(() => { if (audio === a) { stopCloudSample(); toast("That sample couldn’t be played."); } });
}

// ------------------------------------------------------------------------------------------------ the voice browser (search, filters, cards)
const PAGE = 48;
/**
 * Draws the cloud voices into `root`. `onPick(voice)` runs when a card is chosen; `pickLabel(voice)` is its button's text.
 * Returns { select(id), destroy() }.
 */
export function mountCloudBrowser(root, { onPick, pickLabel = () => "Use this voice", selected = null, heading = "", toggle = null } = {}) {
  const st = { q: "", lang: "all", gender: "all", shown: PAGE, sel: selected };
  root.innerHTML = `<div class="cvb">${heading}
    <div class="cvb-filters">
      <input class="inp cvb-q" type="search" placeholder="Search name, accent or style: British, warm, deep…" aria-label="Search cloud voices" autocomplete="off">
      <select class="inp cvb-lang" aria-label="Language"><option value="all">All languages</option></select>
      <div class="lib-chips" role="group" aria-label="Voice type">${[["all", "Any"], ["female", "Female"], ["male", "Male"]].map(([id, l]) => `<button type="button" class="chip${id === "all" ? " on" : ""}" data-cg="${id}">${l}</button>`).join("")}</div>
    </div>
    <p class="cvb-count" aria-live="polite"></p>
    <div class="cvb-grid" role="list"></div>
    <div class="cvb-more"></div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const card = (v) => {
    const on = st.sel === v.id, ps = playing.id === v.id ? playing.state : "idle";
    return `<div class="cv${on ? " on" : ""}" role="listitem" data-cv="${esc(v.id)}">
      <span class="cv-dot" style="background:${grad(v)}" aria-hidden="true"></span>
      <div class="cv-t"><b>${esc(v.name)}</b><span class="cv-meta">${esc(describeCloud(v))}</span><p>${esc(v.description)}</p></div>
      <div class="cv-acts">${v.sample ? `<button type="button" class="smp" data-csmp="${esc(v.id)}" data-state="${ps}" aria-label="${ps === "playing" ? "Stop" : "Play"} the sample of ${esc(v.name)}">${ps === "playing" ? "❚❚ Stop" : ps === "loading" ? "Loading…" : "▶ Sample"}</button>` : ""}
        ${toggle ? `<button type="button" class="pillbtn${toggle.isOn(v) ? " dark" : ""}" data-ctog="${esc(v.id)}" aria-pressed="${toggle.isOn(v)}">${toggle.isOn(v) ? "✓ In my studio" : "+ Add to my studio"}</button>` : ""}
        ${onPick ? `<button type="button" class="pillbtn${on ? " dark" : ""}" data-cpick="${esc(v.id)}" aria-pressed="${on}">${esc(on ? "✓ Chosen" : pickLabel(v))}</button>` : ""}</div>
    </div>`;
  };
  const match = (v) => {
    if (st.lang !== "all" && v.lang !== st.lang) return false;
    if (st.gender !== "all" && v.gender !== st.gender) return false;
    if (!st.q) return true;
    const hay = `${v.name} ${v.language} ${v.accent} ${v.region} ${v.age} ${(v.style || []).join(" ")} ${v.description}`.toLowerCase();
    return st.q.split(/\s+/).every((w) => hay.includes(w));
  };
  function render() {
    if (!catalog) return;
    const list = catalog.voices.filter(match);
    $(".cvb-count").textContent = `${n(list.length)} voice${list.length === 1 ? "" : "s"}${st.lang !== "all" || st.gender !== "all" || st.q ? " match" : " in the cloud library"}`;
    $(".cvb-grid").innerHTML = list.slice(0, st.shown).map(card).join("") || `<p class="cvb-empty">No voice matches. Try fewer words, or another language.</p>`;
    $(".cvb-more").innerHTML = list.length > st.shown ? `<button type="button" class="btn-ghost" data-cmore>Show ${n(Math.min(PAGE, list.length - st.shown))} more</button>` : "";
  }
  loadCloudVoices().then((c) => {
    if (!root.isConnected) return;
    if (!c.enabled) { root.innerHTML = `<p class="cvb-empty">The premium cloud voices aren’t available just yet.</p>`; return; }
    const present = new Set(c.voices.map((v) => v.lang));
    const langs = c.languages.filter((l) => present.has(l.code));
    $(".cvb-lang").insertAdjacentHTML("beforeend", langs.map((l) => `<option value="${esc(l.code)}">${esc(l.name)} (${n(c.voices.filter((v) => v.lang === l.code).length)})</option>`).join(""));
    render();
  }, (e) => { if (root.isConnected) root.innerHTML = `<p class="cvb-empty">${esc(e.message || "The cloud voices couldn’t be loaded.")} <button type="button" class="linkbtn" data-cretry>Try again</button></p>`; });

  let qTimer = null;
  const onInput = (e) => { if (!e.target.classList.contains("cvb-q")) return; clearTimeout(qTimer); qTimer = setTimeout(() => { st.q = e.target.value.trim().toLowerCase(); st.shown = PAGE; render(); }, 150); };
  const onChange = (e) => { if (e.target.classList.contains("cvb-lang")) { st.lang = e.target.value; st.shown = PAGE; render(); } };
  const onClick = (e) => {
    const t = e.target;
    if (t.closest("[data-cretry]")) { catalog = null; return mountCloudBrowser(root, { onPick, pickLabel, selected: st.sel, heading }); }
    const s = t.closest("[data-csmp]"); if (s) { e.stopPropagation(); return toggleCloudSample(s.dataset.csmp); }
    const g = t.closest("[data-cg]"); if (g) { st.gender = g.dataset.cg; root.querySelectorAll("[data-cg]").forEach((b) => b.classList.toggle("on", b === g)); st.shown = PAGE; return render(); }
    if (t.closest("[data-cmore]")) { st.shown += PAGE; return render(); }
    const tg = t.closest("[data-ctog]"); if (tg && toggle) { const v = cloudVoiceById(tg.dataset.ctog); if (v) { toggle.flip(v); render(); } return; }
    const p = t.closest("[data-cpick]"); if (p && onPick) { const v = cloudVoiceById(p.dataset.cpick); if (v) { st.sel = v.id; render(); onPick(v); } }
  };
  const onSample = () => render();
  window.addEventListener("kuku:mycloud", onSample);
  root.addEventListener("input", onInput); root.addEventListener("change", onChange); root.addEventListener("click", onClick);
  window.addEventListener("kuku:cloudsample", onSample);
  return { select(id) { st.sel = id; render(); }, destroy() { window.removeEventListener("kuku:cloudsample", onSample); window.removeEventListener("kuku:mycloud", onSample); stopCloudSample(); } };
}

// ------------------------------------------------------------------------------------------------ my cloud voices (kept in this browser)
// Like the private voices: the Studio shows a short list, and more are added from the Voice Library. Only ids are kept, per account.
const MY = (uid) => `kuku_my_cloud_voices_v1:${uid || "guest"}`;
const VID = /^[A-Za-z0-9_.-]{1,80}$/;
const me = () => (ctx.user && ctx.user.id) || "guest";
/** A first list for a new studio: the provider's top English picks. */
const starter = () => (catalog ? catalog.voices.filter((v) => v.featured && v.lang === "en").slice(0, 8).map((v) => v.id) : []);
export function myCloudIds(uid = me()) {
  try {
    const raw = localStorage.getItem(MY(uid));
    if (raw != null) { const l = JSON.parse(raw); if (Array.isArray(l)) return [...new Set(l.filter((x) => typeof x === "string" && VID.test(x)))]; }
  } catch (e) { /* no storage */ }
  return starter();
}
function saveMy(uid, list) {
  try { localStorage.setItem(MY(uid), JSON.stringify(list)); } catch (e) { /* private mode */ }
  window.dispatchEvent(new CustomEvent("kuku:mycloud"));
}
export const inMyCloud = (id, uid = me()) => myCloudIds(uid).includes(id);
export function addMyCloud(id, uid = me()) { if (VID.test(id) && !inMyCloud(id, uid)) saveMy(uid, [...myCloudIds(uid), id]); }
export function removeMyCloud(id, uid = me()) { saveMy(uid, myCloudIds(uid).filter((x) => x !== id)); }

// cloud-cloned voices: the server keeps them; this browser keeps a copy of the list so they show at once
const CL = (uid) => `kuku_cloud_clones_v1:${uid}`;
function cachedClones() { try { const l = JSON.parse(localStorage.getItem(CL(me())) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
function keepClones(list) { S.cloud.clones = list; try { localStorage.setItem(CL(me()), JSON.stringify(list)); } catch (e) { /* private mode */ } }
async function loadClones() {
  if (!ctx.user) return [];
  try { const j = await api.get("/api/cloud/clones"); keepClones(j.clones); ctx.cloud = j.cloud; } catch (e) { /* keep the copy */ }
  return S.cloud.clones;
}

// ------------------------------------------------------------------------------------------------ helpers
function upsellPlans() {
  const go = !ctx.user ? `<a class="btn-dark" href="#/login">Create free account</a><a class="btn-ghost" href="/pricing#plans">See plans</a>`
    : payEnabled() ? `<a class="btn-dark" href="#/buy?plan=monthly">Get Basic</a><a class="btn-ghost" href="#/buy?plan=pro_monthly">Get Pro</a>` : `<a class="btn-dark" href="/pricing#plans">See plans</a>`;
  const t = cloudTrial(), used = t && t.remaining <= 0;
  const head = used ? "You’ve used your free premium trial." : !ctx.user ? "Create a free account to try the premium voices." : "Cloud voices come with Basic and Pro.";
  const sub = used ? `<span>Liked it? Basic includes ${n((ctx.config.cloud && ctx.config.cloud.limits && ctx.config.cloud.limits.basic) || 100000)} premium characters every month, in 48 languages.</span>` : !ctx.user ? `<span>Free accounts get ${n((ctx.config.cloud && ctx.config.cloud.trial) || 1000)} premium characters to try, once.</span>` : "";
  return `<div class="up-text"><b>${head}</b>${sub}</div><div class="up-acts">${go}</div>`;
}
function meterHtml(c) {
  const t = cloudTrial();
  if (t) {
    const tp = Math.max(0, Math.min(100, (t.remaining / t.limit) * 100));
    return `<div class="fm-top"><span><b>${n(t.remaining)}</b> of ${n(t.limit)} free premium characters left</span>${payEnabled() ? `<a href="#/buy?plan=monthly" data-pw="cloud_trial_meter">Get Basic</a>` : ""}</div>
    <div class="fm-bar ${t.remaining <= t.limit * 0.2 ? "low" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="${t.limit}" aria-valuenow="${t.remaining}" aria-label="Free premium characters left"><i style="width:${tp}%"></i></div>
    <div class="fm-sub">Your one-time free trial of the premium voices. Basic includes ${n((ctx.config.cloud && ctx.config.cloud.limits && ctx.config.cloud.limits.basic) || 100000)} a month.</div>`;
  }
  if (!c || !c.limit) return "";
  const pct = Math.max(0, Math.min(100, (c.remaining / c.limit) * 100));
  return `<div class="fm-top"><span><b>${n(c.remaining)}</b> of ${n(c.limit)} cloud characters left this month</span>${c.tier === "basic" && payEnabled() ? `<a href="#/buy?plan=pro_monthly">Get more</a>` : ""}</div>
    <div class="fm-bar ${c.remaining <= c.limit * 0.1 ? "low" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="${c.limit}" aria-valuenow="${c.remaining}" aria-label="Cloud characters left this month"><i style="width:${pct}%"></i></div>
    <div class="fm-sub">Resets ${esc(fmtDay(c.resetsAt))}.</div>`;
}

/** Splits a script at sentence ends into pieces of at most `max` characters (a very long sentence is split at a comma or a space). */
export function splitForCloud(text, max = 600) {
  const sentences = String(text).replace(/\r\n/g, "\n").match(/[^.!?…。！？\n]+(?:[.!?…。！？]+["'”’)\]]*|\n+|$)/g) || [String(text)];
  const out = [];
  let cur = "";
  const push = (s) => { s = s.trim(); if (s) out.push(s); };
  for (let s of sentences) {
    while (s.length > max) {
      let cut = Math.max(s.lastIndexOf(", ", max), s.lastIndexOf("; ", max));
      if (cut < max * 0.4) cut = s.lastIndexOf(" ", max);
      if (cut < max * 0.4) cut = max;
      if (cur) { push(cur); cur = ""; }
      push(s.slice(0, cut + 1)); s = s.slice(cut + 1);
    }
    if ((cur + s).length > max) { push(cur); cur = s; } else cur += s;
  }
  push(cur);
  return out;
}

async function toPcm24k(arrayBuffer) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  try {
    const buf = await ac.decodeAudioData(arrayBuffer);
    if (buf.sampleRate === SR && buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * SR)), SR);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0).slice();
  } finally { ac.close && ac.close(); }
}

const pitchLabel = (p) => (p === 0 ? "Natural" : p < 0 ? `Lower ${Math.abs(p)}%` : `Higher ${p}%`);
const CLONE_DOT = "linear-gradient(135deg,#a0c4ff,#0066FF)";

// ------------------------------------------------------------------------------------------------ Cloud Text to Speech
export function mountCloudTts(body, host) {
  const C = S.cloud;
  if (C.speed == null) Object.assign(C, { speed: 1, pitch: 0, loud: false });
  const key = `${me()}#cloud`; // its own place among the saved generations (the private ones are kept apart)
  const MAXG = (ctx.config.cloud || {}).maxPerGeneration || 10000;
  body.innerHTML = `
  <div class="sgrid">
    <div class="sg-main">
      <div class="card tt-text">
        <div class="free-meter" id="cMeter" hidden></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><label class="lbl" for="cTxt">Text</label><span id="cCount" style="font-size:13px;color:#6e6e73"></span></div>
        <textarea id="cTxt" class="inp" spellcheck="true" aria-describedby="cCount"></textarea>
      </div>
      <div class="tt-dock">
        <span class="tt-count" id="cDockCount" aria-hidden="true"></span>
        <button type="button" class="tt-voice" id="cSel" aria-label="Chosen voice. Press to see the voices."></button>
        <button class="act tt-go" id="cGo">Generate speech</button>
      </div>
      <div class="upsell" id="cUp" hidden></div>
      <div class="vsec-h res-head" id="cResHead" hidden>Your audio</div>
      <div class="tt-results" id="cResults"></div>
      <div class="card" id="cVoicesCard">
        <div class="vc-head"><div class="lbl" style="font-size:15px">Voices</div><a class="btn-ghost vc-browse" href="#/voices?tab=cloud" id="cBrowse">Browse all voices</a></div>
        <div class="vsec-h">My cloned voices</div>
        <div id="cClones" class="vgrid"></div>
        <div class="vsec-h">My voices</div>
        <div id="cMine" class="vgrid"><div class="empty">Loading voices…</div></div>
      </div>
    </div>
    <div class="sg-side">
      <div class="card" style="display:flex;flex-direction:column;gap:22px">
        <div class="lbl" style="font-size:15px">Settings</div>
        <div><div class="rowb"><span>Speed</span><span id="cSpv" class="rv"></span></div><input type="range" id="cSp" min="0.5" max="2" step="0.1" aria-label="Speed"></div>
        <div><div class="rowb"><span>Pitch</span><span id="cPiv" class="rv"></span></div><input type="range" id="cPi" min="-20" max="20" step="5" aria-label="Pitch"></div>
        <div><label class="lbl" for="cLang" style="display:block;margin-bottom:10px">Language</label><select id="cLang" class="inp"><option value="">The voice’s own</option></select></div>
        <label class="cc-check" style="margin:0"><input type="checkbox" id="cLoud"> <span>Even loudness</span></label>
      </div>
    </div>
  </div>`;
  const $ = (s) => body.querySelector(s);
  const txt = $("#cTxt"), go = $("#cGo"), results = $("#cResults");
  txt.value = C.text || "Welcome to KUKU Labs. Write anything here and turn it into natural speech.";
  const fit = () => { if (txt.scrollHeight > txt.clientHeight + 2) txt.style.height = Math.min(txt.scrollHeight + 4, Math.round(innerHeight * 0.75)) + "px"; };
  fit();
  $("#cSp").value = C.speed; $("#cPi").value = C.pitch; $("#cLoud").checked = !!C.loud;
  const live = new Map();
  if (!C.clones || !C.clones.length) C.clones = cachedClones();

  function selected() {
    const v = C.voice;
    if (!v) return null;
    if (v.kind === "clone") { const c = (C.clones || []).find((x) => x.id === v.id); return c ? { name: c.name, meta: `Cloned · ${c.language}`, gradient: CLONE_DOT } : null; }
    const lv = cloudVoiceById(v.id);
    return lv ? { name: lv.name, meta: describeCloud(lv), gradient: grad(lv) } : null;
  }
  function ensureVoice() {
    if (selected()) return;
    const mine = myCloudIds().map(cloudVoiceById).filter(Boolean);
    C.voice = mine.length ? { kind: "lib", id: mine[0].id } : (C.clones || []).length ? { kind: "clone", id: C.clones[0].id } : null;
  }
  function paintVoices() {
    const mine = myCloudIds().map(cloudVoiceById).filter(Boolean);
    const ps = cloudSampleState();
    const sample = (id, name) => `<span class="smp-row"><button class="smp" type="button" data-csmp="${esc(id)}" data-state="${ps.id === id ? ps.state : "idle"}" aria-label="Hear a sample of ${esc(name)}">${ps.id === id && ps.state === "playing" ? "❚❚ Pause" : ps.id === id && ps.state === "loading" ? "Loading…" : "▶ Sample"}</button></span>`;
    $("#cMine").innerHTML = catalog ? mine.map((v) => {
      const on = C.voice && C.voice.kind === "lib" && C.voice.id === v.id;
      return `<div class="voice ${on ? "on" : ""}" role="button" tabindex="0" data-cv="${esc(v.id)}"><button class="del" data-crm="${esc(v.id)}" aria-label="Remove ${esc(v.name)} from my voices" title="Remove from my voices">✕</button><span style="display:flex;align-items:center;gap:10px;padding-right:16px"><span class="dot" style="background:${grad(v)}"></span><span class="vname">${esc(v.name)}</span></span><span class="vsub">${esc(describeCloud(v))}</span>${v.sample ? sample(v.id, v.name) : ""}</div>`;
    }).join("") + `<a class="voice add" href="#/voices?tab=cloud"><span class="add-plus">+</span><span class="vname">Add voices</span><span class="vsub">from the library of ${n(catalog.voices.length)}</span></a>` : `<div class="empty">Loading voices…</div>`;
    const clones = C.clones || [];
    $("#cClones").innerHTML = clones.length ? clones.map((c) => {
      const on = C.voice && C.voice.kind === "clone" && C.voice.id === c.id;
      return `<div class="voice ${on ? "on" : ""}" role="button" tabindex="0" data-cclone="${esc(c.id)}"><span style="display:flex;align-items:center;gap:10px"><span class="dot" style="background:${CLONE_DOT}"></span><span class="vname">${esc(c.name)}</span></span><span class="vsub">Cloned · ${esc(c.language)}</span></div>`;
    }).join("") : `<div class="empty">No cloned voices yet. <button class="linkbtn" data-tool-link="cclone">Create a voice clone</button></div>`;
    if (catalog) $("#cBrowse").textContent = `Browse all ${n(catalog.voices.length)} voices`;
  }
  function paint() {
    const len = txt.value.length, c = cloudInfo(), active = cloudActive(), a = allowance(), shown = active || !!cloudTrial();
    const cap = active ? Math.min(MAXG, a.remaining) : MAXG;
    $("#cCount").textContent = `${n(len)} / ${n(cap)}`;
    $("#cDockCount").textContent = shown ? `${n(len)} characters · ${n(a.remaining)} ${a.trial ? "free trial characters left" : "left this month"}` : `${n(len)} characters`;
    const m = $("#cMeter"); m.hidden = !shown; m.innerHTML = meterHtml(c);
    const sv = selected(), sel = $("#cSel");
    sel.innerHTML = sv ? `<span class="dot" style="background:${sv.gradient}"></span><span class="tv-t"><span class="tv-name">${esc(sv.name)}</span><span class="tv-meta">${esc(sv.meta)}</span></span>` : `<span class="tv-none">Choose a voice</span>`;
    go.textContent = C.busy ? "Working…" : "Generate speech";
    go.style.opacity = sv && txt.value.trim() && !C.busy ? 1 : 0.4;
    $("#cSpv").textContent = `${Number(C.speed).toFixed(1)}×`;
    $("#cPiv").textContent = pitchLabel(Number(C.pitch));
    $("#cResHead").hidden = !C.results.length;
  }
  function showUp(html) { const el = $("#cUp"); el.innerHTML = html; el.hidden = !html; if (html) { el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); el.scrollIntoView({ behavior: "smooth", block: "nearest" }); } }

  // ---- events
  body.addEventListener("click", (e) => {
    const t = e.target;
    const smp = t.closest("[data-csmp]"); if (smp) { e.stopPropagation(); return toggleCloudSample(smp.dataset.csmp); }
    const rm = t.closest("[data-crm]"); if (rm) { e.stopPropagation(); if (C.voice && C.voice.id === rm.dataset.crm) C.voice = null; removeMyCloud(rm.dataset.crm); return; }
    const link = t.closest("[data-tool-link]"); if (link) { e.preventDefault(); return host.openTool(link.dataset.toolLink); }
    if (t.closest(".voice.add")) return;
    if (t.closest("#cSel")) { $("#cVoicesCard").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const v = t.closest("[data-cv]"); if (v) { C.voice = { kind: "lib", id: v.dataset.cv }; paintVoices(); return paint(); }
    const c = t.closest("[data-cclone]"); if (c) { C.voice = { kind: "clone", id: c.dataset.cclone }; paintVoices(); return paint(); }
  });
  body.addEventListener("keydown", (e) => { const v = e.target.closest && e.target.closest("[data-cv], [data-cclone]"); if (v && e.target === v && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); v.click(); } });
  txt.addEventListener("input", () => { C.text = txt.value; fit(); paint(); });
  $("#cSp").addEventListener("input", (e) => { C.speed = Number(e.target.value); paint(); });
  $("#cPi").addEventListener("input", (e) => { C.pitch = Number(e.target.value); paint(); });
  $("#cLoud").addEventListener("change", (e) => { C.loud = e.target.checked; });
  $("#cLang").addEventListener("change", (e) => { C.language = e.target.value; });
  const onMine = () => { if (body.isConnected) { ensureVoice(); paintVoices(); paint(); } };
  const onSample = () => { if (body.isConnected) paintVoices(); };
  window.addEventListener("kuku:mycloud", onMine);
  window.addEventListener("kuku:cloudsample", onSample);

  loadCloudVoices().then((cat) => {
    if (!body.isConnected) return;
    $("#cLang").insertAdjacentHTML("beforeend", cat.languages.map((l) => `<option value="${esc(l.code)}">${esc(l.name)}</option>`).join(""));
    $("#cLang").value = C.language || "";
    ensureVoice(); paintVoices(); paint();
  }).catch(() => { if (body.isConnected) $("#cMine").innerHTML = `<div class="empty">The voices couldn’t be loaded. Reload the page to try again.</div>`; });
  loadClones().then(() => { if (body.isConnected) { ensureVoice(); paintVoices(); paint(); } });

  // ---- results: the last five are kept in this browser, like the private ones
  const refresh = (r) => { const v = live.get(r.id); if (v) v.update(); };
  function drop(r) { removeSaved(key, r.id).catch(() => {}); live.get(r.id)?.remove(); live.delete(r.id); C.results = C.results.filter((x) => x.id !== r.id); if (r.url) URL.revokeObjectURL(r.url); paint(); }
  const withDelete = (r) => { r.onDelete = () => { if (confirm("Delete this audio? You can’t get it back.")) drop(r); }; return r; };
  C.results.forEach((r) => { withDelete(r); live.set(r.id, mountResult(results, r)); });
  restoreInto(C, key).then((added) => { added.forEach(withDelete); if (!results.isConnected) return; added.forEach((r) => live.set(r.id, mountResult(results, r))); paint(); });

  async function generate() {
    if (C.busy) return;
    const text = txt.value.trim();
    if (!text) return toast("Write something to generate first.");
    if (!selected()) return toast("Choose a voice first.");
    if (!ctx.user || !cloudActive()) { track("paywall_viewed", { reason: "cloud_voice", surface: "cloud_tts", price_shown: "" }); offerPopup(cloudTrial() ? "limit" : "paid", "cloud_tts"); return showUp(upsellPlans()); }
    await refreshCloud();
    const c = cloudInfo();
    if (!c.enabled) return toast("Cloud voices aren’t available right now. Please try again later.");
    if (text.length > MAXG) return showUp(`<div class="up-text"><b>This script is ${n(text.length)} characters. One generation can be up to ${n(MAXG)}.</b></div>`);
    const a = allowance();
    if (a.trial && text.length > a.remaining) { track("paywall_viewed", { reason: "cloud_trial_limit", surface: "cloud_tts", price_shown: "" }); return showUp(a.remaining > 0 ? `<div class="up-text"><b>This script is ${n(text.length)} characters; your free premium trial has ${n(a.remaining)} left.</b><span>Shorten it to try, or get Basic for ${n((ctx.config.cloud && ctx.config.cloud.limits && ctx.config.cloud.limits.basic) || 100000)} premium characters a month.</span></div>${payEnabled() ? `<div class="up-acts"><a class="btn-dark" href="#/buy?plan=monthly">Get Basic</a></div>` : ""}` : upsellPlans()); }
    if (!a.trial && text.length > c.remaining) return showUp(`<div class="up-text"><b>${c.remaining > 0 ? `This script is ${n(text.length)} characters; ${n(c.remaining)} are left this month.` : "You’ve used this month’s cloud characters."}</b><span>They come back on ${esc(fmtDay(c.resetsAt))}.</span></div>${c.tier === "basic" && payEnabled() ? `<div class="up-acts"><a class="btn-dark" href="#/buy?plan=pro_monthly">Get Pro</a></div>` : ""}`);
    showUp("");
    const cc = ctx.config.cloud || {};
    const pieces = splitForCloud(text, cc.maxPerRequest || 600);
    const voice = C.voice, sv = selected(), settings = { language: C.language || "", speed: C.speed, pitch: C.pitch, loudness: !!C.loud };
    C.busy = true;
    const r = withDelete({ id: `c${Date.now()}${Math.random().toString(36).slice(2, 6)}`, status: "gen", pct: 0.02, left: null, seed: Math.random() * 10, createdAt: Date.now(), voiceLabel: sv.name, cancelled: false, view: null, chars: text.length });
    r.onCancel = () => { r.cancelled = true; };
    C.results.unshift(r);
    live.set(r.id, mountResult(results, r, { prepend: true }));
    paint();
    const gap = new Int16Array(Math.round(SR * 0.18)), made = new Array(pieces.length);
    let done = 0, next = 0, failed = null;
    async function makePiece(i) {
      const res = await fetch("/api/cloud/speak", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: pieces[i], ...(voice.kind === "clone" ? { cloneId: voice.id } : { voiceId: voice.id }), ...settings, last: i === pieces.length - 1, total: text.length }) });
      if (r.cancelled) throw new Error("cancelled");
      if (!res.ok) { const j = await res.json().catch(() => ({})); if (j.cloud) ctx.cloud = j.cloud; const err = new Error(j.error || "The voice couldn’t make this audio. Please try again."); err.code = j.code; throw err; }
      const left = Number(res.headers.get("X-Cloud-Remaining"));
      if (ctx.cloud && Number.isFinite(left)) { if (res.headers.get("X-Cloud-Trial") && ctx.cloud.trial) ctx.cloud.trial.remaining = Math.min(ctx.cloud.trial.remaining, left); else ctx.cloud.remaining = Math.min(ctx.cloud.remaining, left); }
      made[i] = toInt16(await toPcm24k(await res.arrayBuffer()));
      done++; r.pct = Math.max(0.02, done / pieces.length); refresh(r); paint();
    }
    async function worker() {
      while (!failed && next < pieces.length) {
        if (r.cancelled) { failed = new Error("cancelled"); return; }
        const i = next++;
        try { await makePiece(i); } catch (e) { failed = failed || e; }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(cc.parallel || 3, pieces.length) }, worker));
      if (failed) throw failed;
      const parts = made.flatMap((p, i) => (i < made.length - 1 ? [p, gap] : [p]));
      const { blob, seconds } = wavBlob(parts, SR);
      Object.assign(r, { blob, url: URL.createObjectURL(blob), seconds, peaks: peaks(parts, 90), pct: 1, status: "done",
        filename: `kuku-${sv.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.wav` });
      refresh(r);
      saveResult(key, r).catch((e) => { if (e && e.name === "QuotaExceededError") toast("Your browser’s storage is full, so this one wasn’t kept. Download it now."); });
      offerPopup("generation", "cloud_tts"); // a trial user: the sale / the owner's code, if there is one
      // keep only the newest five on screen too, like the private ones
      while (C.results.length > KEEP_RESULTS) { const old = C.results[C.results.length - 1]; if (old.status !== "done") break; live.get(old.id)?.remove(); live.delete(old.id); C.results.pop(); if (old.url) URL.revokeObjectURL(old.url); }
    } catch (err) {
      drop(r);
      if (err.message === "cancelled") toast("Generation cancelled.");
      else if (err.code === "trial_used") { showUp(cloudTrial() && cloudTrial().remaining > 0 ? `<div class="up-text"><b>${esc(err.message)}</b></div>` : upsellPlans()); offerPopup("limit", "cloud_tts"); }
      else if (err.code === "cloud_limit" || err.code === "plan_required") showUp(`<div class="up-text"><b>${esc(err.message)}</b></div>`);
      else toast(err.message);
      refreshCloud().then(paint);
    } finally { C.busy = false; paint(); }
  }
  go.addEventListener("click", generate);
  paint();
  return {
    refresh() { paint(); },
    destroy() { window.removeEventListener("kuku:mycloud", onMine); window.removeEventListener("kuku:cloudsample", onSample); stopCloudSample(); stopAllPlayback(); live.forEach((v) => v.detach && v.detach()); },
  };
}

// ------------------------------------------------------------------------------------------------ Cloud Voice Cloning
/** Records from the microphone until stop() (or maxSeconds). Resolves to a Blob. */
function recorder(maxSeconds, onTick) {
  let rec, stream, timer, started;
  const done = new Promise(async (resolve, reject) => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false } });
      const chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
      rec.onstop = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); resolve(new Blob(chunks, { type: rec.mimeType || "audio/webm" })); };
      rec.start(); started = Date.now();
      timer = setInterval(() => { const s = (Date.now() - started) / 1000; onTick && onTick(s); if (s >= maxSeconds) rec.state === "recording" && rec.stop(); }, 200);
    } catch (e) { reject(new Error(e && e.name === "NotAllowedError" ? "The microphone wasn’t allowed. Allow it in your browser, or choose a file." : "The microphone couldn’t be started. Choose a file instead.")); }
  });
  return { done, stop: () => rec && rec.state === "recording" && rec.stop() };
}
async function toWavBase64(pcm) {
  const { blob } = wavBlob([toInt16(pcm)], SR);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const LOCALES = [["en-US", "English (US)"], ["en-GB", "English (UK)"], ["en-AU", "English (Australia)"], ["en-IN", "English (India)"], ["ur", "Urdu"], ["hi", "Hindi"], ["ar", "Arabic"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["pt", "Portuguese"], ["it", "Italian"], ["tr", "Turkish"], ["id", "Indonesian"], ["bn", "Bengali"], ["ru", "Russian"], ["zh", "Chinese"], ["ja", "Japanese"], ["ko", "Korean"], ["nl", "Dutch"], ["pl", "Polish"], ["fa", "Persian"], ["ta", "Tamil"], ["te", "Telugu"], ["mr", "Marathi"], ["gu", "Gujarati"], ["ms", "Malay"], ["vi", "Vietnamese"], ["th", "Thai"], ["uk", "Ukrainian"]];

export function mountCloudClone(body, host) {
  const C = S.cloud;
  const st = { sample: null, phrase: null, consent: null, busy: false };
  body.innerHTML = `
  <div class="cc-wrap">
    <div class="upsell" id="ccLock" hidden></div>
    <div class="card cc-form" id="ccForm">
      <div class="lbl" style="font-size:15px">Voice sample</div>
      <div class="cc-row"><button type="button" class="pillbtn dark" id="ccRec">● Record</button><label class="pillbtn cc-file">Choose a file<input type="file" id="ccFile" accept="audio/*,video/*" hidden></label><span class="cc-status" id="ccSampleStatus" aria-live="polite">10–60 seconds</span></div>
      <div class="cc-grid">
        <div><label class="lbl" for="ccName">Voice name</label><input id="ccName" class="inp" maxlength="40"></div>
        <div><label class="lbl" for="ccGender">Voice</label><select id="ccGender" class="inp"><option value="female">Female</option><option value="male">Male</option><option value="not_specified">Other</option></select></div>
        <div><label class="lbl" for="ccLocale">Language</label><select id="ccLocale" class="inp">${LOCALES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
      </div>
      <div class="lbl" style="font-size:15px;margin-top:22px">Consent</div>
      <div class="cc-row"><input id="ccFull" class="inp" maxlength="80" placeholder="Speaker’s full name" aria-label="Speaker’s full name" style="max-width:280px"><button type="button" class="pillbtn" id="ccPhraseBtn">Get the phrase</button></div>
      <div id="ccPhrase" class="cc-phrase" hidden></div>
      <div class="cc-row" id="ccConsentRow" hidden><button type="button" class="pillbtn dark" id="ccRec2">● Record the phrase</button><label class="pillbtn cc-file">Choose a file<input type="file" id="ccFile2" accept="audio/*" hidden></label><span class="cc-status" id="ccConsentStatus" aria-live="polite"></span></div>
      <label class="cc-check"><input type="checkbox" id="ccOk"> <span>This is my voice, or I have the speaker’s permission.</span></label>
      <div class="acct-btns"><button class="btn-dark" id="ccCreate" style="padding:14px 26px">Create voice</button></div>
      <p class="buy-err" id="ccErr" role="alert" hidden></p>
    </div>
    <div class="card" id="ccList"></div>
  </div>`;
  const $ = (s) => body.querySelector(s);
  const err = (m) => { const e = $("#ccErr"); e.hidden = !m; e.textContent = m || ""; };
  function paintLock() {
    const active = cloudPlan(); // cloud cloning needs a plan (the free trial is for the library voices)
    const lock = $("#ccLock");
    lock.hidden = active;
    if (!active) { lock.innerHTML = upsellPlans().replace("Cloud voices come", "Cloud voice cloning comes"); if (ctx.loaded) offerPopup("paid", "cloud_clone"); }
    $("#ccForm").classList.toggle("is-off", !active);
    $("#ccForm").querySelectorAll("input,select,button").forEach((x) => { x.disabled = !active || st.busy; });
  }
  function paintList() {
    const list = C.clones || [], c = cloudInfo();
    $("#ccList").innerHTML = `<div class="rowb"><span class="lbl" style="font-size:15px">My cloned voices</span><span class="rv">${c && c.clones.max ? `${list.length} of ${c.clones.max}` : ""}</span></div>${list.length ? `<div class="vgrid" style="margin-top:12px">${list.map((v) => `<div class="voice"><button class="del" data-ccdel="${esc(v.id)}" aria-label="Delete ${esc(v.name)}">✕</button><span style="display:flex;align-items:center;gap:10px;padding-right:16px"><span class="dot" style="background:${CLONE_DOT}"></span><span class="vname">${esc(v.name)}</span></span><span class="vsub">Cloned · ${esc(v.language)}</span><span class="smp-row"><button class="smp" type="button" data-ccuse="${esc(v.id)}">Use this voice</button></span></div>`).join("")}</div>` : `<div class="empty" style="margin-top:12px">None yet.</div>`}`;
  }
  async function takeAudio(fileOrBlob, min, max, statusEl) {
    statusEl.textContent = "Reading…";
    let pcm = await decodeToMono24k(fileOrBlob);
    let sec = pcm.length / SR;
    if (sec < min) throw new Error(`That’s ${sec.toFixed(1)} seconds. It needs at least ${min}.`);
    if (sec > max) { pcm = pcm.slice(0, max * SR); sec = max; }
    statusEl.textContent = `✓ ${sec.toFixed(1)} seconds`;
    return await toWavBase64(pcm);
  }
  function bindRecord(btnSel, fileSel, statusSel, min, max, set) {
    let rec = null;
    $(btnSel).addEventListener("click", async () => {
      const b = $(btnSel), s = $(statusSel);
      if (rec) { rec.stop(); return; }
      err("");
      rec = recorder(max, (sec) => { s.textContent = `Recording… ${sec.toFixed(0)} s`; });
      const label = b.textContent; b.textContent = "■ Stop";
      try { const blob = await rec.done; set(await takeAudio(blob, min, max, s)); } catch (e) { s.textContent = ""; err(e.message); } finally { rec = null; b.textContent = label; }
    });
    $(fileSel).addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = "";
      if (!f) return;
      err("");
      if (f.size > 50 * 1024 * 1024) return err("That file is too large. Use a recording under 50 MB.");
      try { set(await takeAudio(f, min, max, $(statusSel))); } catch (x) { $(statusSel).textContent = ""; err(x.message || "That file couldn’t be read. Try a WAV or MP3."); }
    });
  }
  bindRecord("#ccRec", "#ccFile", "#ccSampleStatus", 10, 60, (b64) => { st.sample = b64; });
  bindRecord("#ccRec2", "#ccFile2", "#ccConsentStatus", 5, 30, (b64) => { st.consent = b64; });

  $("#ccPhraseBtn").addEventListener("click", async () => {
    err("");
    const full = $("#ccFull").value.trim();
    if (full.length < 2) return err("Enter the speaker’s full name.");
    const b = $("#ccPhraseBtn"); b.disabled = true;
    try {
      const j = await api.post("/api/cloud/clones/challenge", { fullName: full });
      st.phrase = j; st.consent = null; $("#ccConsentStatus").textContent = "5–30 seconds";
      $("#ccPhrase").hidden = false;
      $("#ccPhrase").innerHTML = `<span class="lbl">Read this aloud</span><q>${esc(j.phrase)}</q>`;
      $("#ccConsentRow").hidden = false;
    } catch (e) { err(e.message); } finally { b.disabled = false; }
  });
  $("#ccCreate").addEventListener("click", async () => {
    err("");
    if (!st.sample) return err("Add the voice sample first.");
    if (!$("#ccName").value.trim()) return err("Give the voice a name.");
    if (!st.phrase) return err("Get the consent phrase first.");
    if (!st.consent) return err("Record the speaker reading the phrase.");
    if (!$("#ccOk").checked) return err("Tick the box to confirm you have permission.");
    st.busy = true; paintLock();
    const b = $("#ccCreate"); b.textContent = "Creating…";
    try {
      const j = await api.post("/api/cloud/clones", { challengeId: st.phrase.id, name: $("#ccName").value.trim(), gender: $("#ccGender").value, locale: $("#ccLocale").value, sample: st.sample, consentRecording: st.consent, consent: true });
      keepClones([j.clone, ...(C.clones || []).filter((x) => x.id !== j.clone.id)]); ctx.cloud = j.cloud;
      Object.assign(st, { sample: null, phrase: null, consent: null });
      $("#ccSampleStatus").textContent = "10–60 seconds"; $("#ccConsentStatus").textContent = ""; $("#ccPhrase").hidden = true; $("#ccConsentRow").hidden = true; $("#ccOk").checked = false; $("#ccName").value = "";
      toast(`“${j.clone.name}” is ready.`);
      paintList();
    } catch (e) {
      if (/phrase|consent/i.test((e.data && e.data.code) || "")) { st.phrase = null; st.consent = null; $("#ccPhrase").hidden = true; $("#ccConsentRow").hidden = true; }
      err(e.message);
    } finally { st.busy = false; b.textContent = "Create voice"; paintLock(); }
  });
  $("#ccList").addEventListener("click", async (e) => {
    const use = e.target.closest("[data-ccuse]"), del = e.target.closest("[data-ccdel]");
    if (use) { C.voice = { kind: "clone", id: use.dataset.ccuse }; host.openTool("ctts"); return; }
    if (del) {
      const c = (C.clones || []).find((x) => x.id === del.dataset.ccdel);
      if (!c || !confirm(`Delete “${c.name}”? It can’t be brought back.`)) return;
      del.disabled = true;
      try { const j = await api.del(`/api/cloud/clones/${encodeURIComponent(c.id)}`); keepClones(C.clones.filter((x) => x.id !== c.id)); if (C.voice && C.voice.id === c.id) C.voice = null; ctx.cloud = j.cloud; paintList(); paintLock(); }
      catch (x) { toast(x.message); del.disabled = false; }
    }
  });
  if (!C.clones || !C.clones.length) C.clones = cachedClones();
  paintLock(); paintList();
  loadClones().then(() => { if (body.isConnected) { paintList(); paintLock(); } });
  return { refresh() { paintLock(); }, destroy() {} };
}
