// library.js — the Voice Library. Two pages:
//   #/voices          all private voices, with search and filters; hear a sample, use a voice at once or keep it in your studio
//   #/voices/<id>     a page for one voice: its description, a sample to hear, "Add to my studio", and similar voices
// Anyone can browse and listen. Adding a voice needs an account (and takes you back to the voice after you sign in).
import { esc, toast } from "./api.js";
import { ctx } from "./ctx.js";
import { S, GRADS } from "./state.js";
import { loadVoices, allVoices, voiceById, voicePage } from "./voice-catalog.js";
import { GROUPS, describeVoice, groupOf, matchesVoice, USES } from "./voices.js";
import { getMine, addVoice, removeVoice } from "./my-voices.js";
import { mountCloudBrowser, loadCloudVoices, inMyCloud, addMyCloud, removeMyCloud } from "./cloud.js";
import { toggleSample, onSampleState, sampleState, stopSample } from "./voice-sample.js";

const dotFor = (id) => GRADS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];
const PAGE = 60; // cards drawn at a time: the rest follow as you scroll, so a library of thousands opens as fast as a small one
const CREDIT = `Voices by <a href="https://huggingface.co/neuphonic/neutts-mini-1" target="_blank" rel="noopener">Neuphonic</a>, <a href="https://huggingface.co/gradium/phonon-voices" target="_blank" rel="noopener">Gradium</a> and people who gave theirs to the public domain. <a href="/credits">All credits</a>`;
const mmss = (t) => `${Math.floor((t || 0) / 60)}:${String(Math.floor((t || 0) % 60)).padStart(2, "0")}`;


export async function mount(view, { params } = {}) {
  view.innerHTML = '<div class="boot" aria-label="Loading"><span></span></div>';
  if (!ctx.loaded && ctx.pending) await ctx.pending;
  try { await loadVoices(); } catch (e) {
    view.innerHTML = `<section class="sec-pad lib"><h1 class="acct-h">Voice library</h1><p class="acct-sub">${esc(e.message || "The voice list couldn’t be loaded.")} <a href="#/voices">Try again</a></p></section>`;
    return null;
  }
  const id = params && params.get("id");
  if (!id && params && params.get("tab") === "cloud") return mountCloudList(view);
  return id ? mountDetail(view, id) : mountList(view, params && params.get("use"));
}

// ------------------------------------------------------------------------------------------------- shared: add / remove, samples
function bindShared(root, { onMineChange }) {
  const uid = () => (ctx.user && ctx.user.id) || "guest"; // without an account the list is kept for this browser, and comes along on signing in
  const paintAdd = () => {
    const mine = new Set(getMine(uid()));
    root.querySelectorAll("[data-add]").forEach((b) => {
      const inIt = mine.has(b.dataset.add);
      b.dataset.in = inIt ? "1" : "0";
      const wide = b.classList.contains("vd-add");
      b.textContent = inIt ? (wide ? "✓ In my studio" : "✓ Saved") : wide ? "+ Add to my studio" : "+ Save";
      b.title = inIt ? "Remove from my studio" : "Keep this voice in my studio";
      b.setAttribute("aria-pressed", String(inIt));
    });
  };
  const paintSamples = (st = sampleState()) => {
    root.querySelectorAll("[data-smp]").forEach((b) => {
      const s = st.id === b.dataset.smp ? st.state : "idle";
      b.dataset.state = s;
      const big = b.classList.contains("vd-play");
      b.textContent = s === "playing" ? (big ? "❚❚" : "❚❚ Pause") : s === "loading" ? (big ? "…" : "Loading…") : big ? "▶" : "▶ Sample";
      b.setAttribute("aria-label", `${s === "playing" ? "Pause" : "Play"} the sample`);
    });
    const bar = root.querySelector(".vd-bar i"), t = root.querySelector(".vd-time");
    if (bar && st.id && root.querySelector(`.vd-play[data-smp="${CSS.escape(st.id)}"]`)) {
      bar.style.width = st.duration ? `${Math.min(100, (st.time / st.duration) * 100)}%` : "0%";
      if (t) t.textContent = st.duration ? `${mmss(st.time)} / ${mmss(st.duration)}` : "";
    }
  };
  const onClick = (e) => {
    const smp = e.target.closest("[data-smp]");
    if (smp) { const v = voiceById(smp.dataset.smp); if (v) toggleSample(v); return; }
    const use = e.target.closest("[data-use]");
    if (use) { const v = voiceById(use.dataset.use); if (v) useVoice(uid(), v); return; }
    const add = e.target.closest("[data-add]");
    if (add) {
      const vid = add.dataset.add, v = voiceById(vid);
      if (getMine(uid()).includes(vid)) { removeVoice(uid(), vid); toast(`${v ? v.name : "Voice"} removed from your studio.`); }
      else { addVoice(uid(), vid); toast(`${v ? v.name : "Voice"} added to your studio.`); }
    }
  };
  const onMine = () => { paintAdd(); if (onMineChange) onMineChange(); };
  root.addEventListener("click", onClick);
  window.addEventListener("kuku:myvoices", onMine);
  const off = onSampleState((st) => { paintSamples(st); if (st.state === "error" && st.message) toast(st.message); });
  paintAdd(); paintSamples();
  return { paintAdd, paintSamples, destroy() { root.removeEventListener("click", onClick); window.removeEventListener("kuku:myvoices", onMine); off(); stopSample(); } };
}

/** Opens Text to Speech with this voice chosen. No account needed. */
function useVoice(uid, v) {
  addVoice(uid, v.id);
  S.voice = S.picked = { kind: "builtin", engine: v.engine || "phonon", name: v.id }; // (picked: the Studio clears everything when it opens for the first time, and puts this back)
  S.tool = "tts";
  location.hash = "#/studio";
}

// ------------------------------------------------------------------------------------------------- the list
function card(v) {
  return `<article class="lv" data-id="${esc(v.id)}">
    <div class="lv-top"><span class="dot" style="background:${dotFor(v.id)}"></span><div class="lv-id"><a class="lv-name" href="${voicePage(v)}">${esc(v.name)}</a><div class="lv-meta">${esc(describeVoice(v))}</div></div></div>
    <p class="lv-about">${esc(v.about)}</p>
    <div class="lv-act"><button class="smp" type="button" data-smp="${esc(v.id)}">▶ Sample</button><span class="lv-do"><button class="lv-save" type="button" data-add="${esc(v.id)}"></button><button class="lv-add" type="button" data-use="${esc(v.id)}">Use voice</button></span></div>
  </article>`;
}

function mountList(view, use) {
  const state = { q: "", group: "all", gender: "all", use: USES.some((u) => u.id === use) ? use : "all", onlyMine: false };
  const total = allVoices().length;
  view.innerHTML = `
  <section class="sec-pad lib">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <div class="crumb">Voices</div>
      <h1 class="acct-h">Voice library</h1>
      <p class="acct-sub">${total} voices that run on your own device. Hear a sample, press Use voice, and start writing.</p>
    </div>
    ${libTabs("private", total)}
    <div class="lib-bar" data-r="1">
      <input id="q" class="inp lib-q" type="search" placeholder="Search by name or style: calm, British, young, deep…" aria-label="Search voices" autocomplete="off">
      <div class="lib-chips" id="uses" role="group" aria-label="Good for">${[{ id: "all", label: "Good for anything" }, ...USES].map((u) => `<button type="button" class="chip${u.id === state.use ? " on" : ""}" data-usefor="${u.id}">${u.label}</button>`).join("")}</div>
      <div class="lib-filters">
        <div class="lib-chips" id="groups" role="group" aria-label="Language">${GROUPS.map((g) => `<button type="button" class="chip${g.id === "all" ? " on" : ""}" data-group="${g.id}">${g.label}</button>`).join("")}</div>
        <div class="lib-chips" id="genders" role="group" aria-label="Voice type">${[["all", "Any voice"], ["female", "Female"], ["male", "Male"]].map(([id, l]) => `<button type="button" class="chip${id === "all" ? " on" : ""}" data-gender="${id}">${l}</button>`).join("")}</div>
        <button type="button" class="chip" id="onlyMine" aria-pressed="false">My studio</button>
      </div>
      <div class="lib-meta"><span id="count"></span><a class="linkbtn" href="#/studio" id="toStudio"></a></div>
          </div>
    <div class="lib-grid" id="grid" data-r="2"></div>
    <div id="more" aria-hidden="true"></div>
    <p class="lib-fine">${CREDIT}</p>
  </section>`;
  const $ = (s) => view.querySelector(s);
  const grid = $("#grid");

  let list = [], shown = 0;
  function draw(n) { // the next n cards
    const next = list.slice(shown, shown + n);
    shown += next.length;
    grid.insertAdjacentHTML("beforeend", next.map(card).join(""));
    shared.paintAdd(); shared.paintSamples();
  }
  const more = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && shown < list.length) draw(PAGE); }, { rootMargin: "900px" });
  function render(keep = 0) {
    const mine = new Set(getMine((ctx.user && ctx.user.id) || "guest")); // without an account: this browser's own list
    list = allVoices().filter((v) => matchesVoice(v, { q: state.q, group: state.group, gender: state.gender, use: state.use, ids: state.onlyMine ? mine : null }));
    $("#count").textContent = `${list.length} of ${total} voices`;
    shown = 0;
    grid.innerHTML = list.length ? "" : `<div class="empty lib-empty">No voice matches. Try fewer words, or <button class="linkbtn" id="clear">clear the filters</button>.</div>`;
    const n = $("#toStudio"); if (n && mine) n.textContent = `My studio: ${mine.size} voice${mine.size === 1 ? "" : "s"}`;
    draw(Math.max(PAGE, keep));
    more.unobserve($("#more")); more.observe($("#more")); // (asks again whether the end is in view)
  }
  const shared = bindShared(view, { onMineChange: () => { if (state.onlyMine) render(shown); else { const n = $("#toStudio"), c = getMine((ctx.user && ctx.user.id) || "guest").length; n.textContent = `My studio: ${c} voice${c === 1 ? "" : "s"}`; } } });
  let timer;
  $("#q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value; render(); }, 120); });
  view.addEventListener("click", (e) => {
    const g = e.target.closest("[data-group]"), s = e.target.closest("[data-gender]"), u = e.target.closest("[data-usefor]");
    if (u) { state.use = u.dataset.usefor; view.querySelectorAll("[data-usefor]").forEach((b) => b.classList.toggle("on", b === u)); render(); }
    if (g) { state.group = g.dataset.group; view.querySelectorAll("[data-group]").forEach((b) => b.classList.toggle("on", b === g)); render(); }
    if (s) { state.gender = s.dataset.gender; view.querySelectorAll("[data-gender]").forEach((b) => b.classList.toggle("on", b === s)); render(); }
    if (e.target.closest("#onlyMine")) { state.onlyMine = !state.onlyMine; const b = $("#onlyMine"); b.classList.toggle("on", state.onlyMine); b.setAttribute("aria-pressed", String(state.onlyMine)); render(); }
    if (e.target.closest("#clear")) { Object.assign(state, { q: "", group: "all", gender: "all", use: "all", onlyMine: false }); $("#q").value = ""; view.querySelectorAll(".chip").forEach((b) => b.classList.toggle("on", [b.dataset.group, b.dataset.gender, b.dataset.usefor].includes("all"))); render(); }
    if (e.target.closest("#signin")) { try { sessionStorage.setItem("kuku_after_login", "#/voices"); } catch (er) { /* private mode */ } }
  });
  render();
  return { destroy() { clearTimeout(timer); more.disconnect(); shared.destroy(); } };
}

// ------------------------------------------------------------------------------------------------- the two parts of the library
function libTabs(on, privateCount) {
  return `<div class="lib-tabs" role="tablist" aria-label="Voice library">
    <a role="tab" href="#/voices" class="${on === "private" ? "on" : ""}" aria-selected="${on === "private"}">Private voices <span>${privateCount || ""}</span></a>
    <a role="tab" href="#/voices?tab=cloud" class="${on === "cloud" ? "on" : ""}" aria-selected="${on === "cloud"}">Premium cloud voices <span id="cloudCount"></span></a>
  </div>`;
}
function mountCloudList(view) {
  view.innerHTML = `
  <section class="sec-pad lib">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <div class="crumb">Voices</div>
      <h1 class="acct-h">Voice library</h1>
      <p class="acct-sub">Premium cloud voices in 48 languages. Hear a sample, then add the ones you like to your studio.</p>
    </div>
    ${libTabs("cloud", allVoices().length)}
    <div id="cloudLib" data-r="1"></div>
  </section>`;
  // like the private voices: add the ones you like to your studio, then use them in Cloud Text to Speech
  const b = mountCloudBrowser(view.querySelector("#cloudLib"), {
    toggle: {
      isOn: (v) => inMyCloud(v.id),
      flip: (v) => { if (inMyCloud(v.id)) { removeMyCloud(v.id); toast(`${v.name} removed from your studio.`); } else { addMyCloud(v.id); toast(`${v.name} added to your studio.`); } },
    },
  });
  loadCloudVoices().then((c) => { const el = view.querySelector("#cloudCount"); if (el && c.enabled) el.textContent = c.voices.length.toLocaleString(); }).catch(() => {});
  return { destroy() { b.destroy(); } };
}

// ------------------------------------------------------------------------------------------------- one voice
function mountDetail(view, id) {
  const v = voiceById(id);
  if (!v) {
    view.innerHTML = `<section class="sec-pad lib"><a class="vd-back" href="#/voices">← All voices</a><h1 class="acct-h" style="margin-top:18px">We couldn’t find that voice</h1><p class="acct-sub">It may have been removed from the library. <a href="#/voices">Browse all voices</a></p></section>`;
    return null;
  }
  const all = allVoices(), i = all.findIndex((x) => x.id === v.id);
  const prev = all[(i - 1 + all.length) % all.length], next = all[(i + 1) % all.length];
  const like = all.filter((x) => x.id !== v.id && x.locale === v.locale && x.gender === v.gender).slice(0, 4);
  view.innerHTML = `
  <section class="sec-pad lib vd">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <a class="vd-back" href="#/voices">← All voices</a>
      <div class="vd-head"><span class="dot vd-dot" style="background:${dotFor(v.id)}"></span><div><h1 class="acct-h" style="margin:0">${esc(v.name)}</h1><div class="lv-meta" style="font-size:15px">${esc(describeVoice(v))}</div></div></div>
    </div>
    <div class="card vd-card" data-r="1">
      <p class="vd-about">${esc(v.about)}</p>
      <div class="vd-player"><button class="vd-play" type="button" data-smp="${esc(v.id)}">▶</button><div class="vd-bar" aria-hidden="true"><i></i></div><span class="vd-time"></span></div>
      <p class="vd-fine">A short sample of this voice.</p>
      <div class="vd-actions"><button class="btn-dark" type="button" data-use="${esc(v.id)}">Use this voice</button><button class="btn-ghost vd-add" type="button" data-add="${esc(v.id)}"></button></div>
    </div>
    ${like.length ? `<h2 class="vd-h2" data-r="2">More like ${esc(v.name)}</h2><div class="lib-grid" data-r="2">${like.map(card).join("")}</div>` : ""}
    <div class="vd-nav" data-r="2"><a class="linkbtn" href="${voicePage(prev)}">← ${esc(prev.name)}</a><a class="linkbtn" href="${voicePage(next)}">${esc(next.name)} →</a></div>
    <p class="lib-fine">${v.recording ? "Studio sample supplied by KUKU Labs." : v.engine === "neutts" ? CREDIT : `Voice and sample by <a href="https://huggingface.co/gradium/phonon-voices" target="_blank" rel="noopener">Gradium</a> (Apache-2.0).`}</p>
  </section>`;
  const shared = bindShared(view, {});
  return { destroy() { shared.destroy(); } };
}
