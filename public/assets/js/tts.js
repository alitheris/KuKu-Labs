// tts.js — the Text to Speech tool.
import { engine, LANGUAGES } from "./engine.js";
import { S, MAX_CHARS, GRADS, CLONE_GRAD } from "./state.js";
import { track, tier, reportFreeUsage } from "./track.js";
import { isGuest, guestInfo, guestLeft, refreshGuest, comesBack, saveDraft, mayDownload, noteDownload, promptHtml, promptShown, promptClicked } from "./guest.js";
import { mountResult, stopAllPlayback, setDownloadGate } from "./results.js";
import { SR, splitText, calmSettings, calmLabel, stretch, toInt16, wavBlob, peaks } from "./audio.js";
import { api, esc, toast } from "./api.js";
import { deleteVoice } from "./voice-store.js";
import { regular, onSale } from "./prices.js";
import { offerPopup } from "./offer.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { phonon, friendlyError, loadProgress } from "./phonon.js";
import { ENGINE_PHONON, ENGINE_POCKET, engineOf, buildSections, stillOffered, defaultSelection, phononTemperature, describeVoice, phononLang, matchesVoice } from "./voices.js";
import { allVoices, loadVoices, voiceById, voiceFileUrl } from "./voice-catalog.js";
import { getMine, removeVoice } from "./my-voices.js";
import { toggleSample, onSampleState, sampleState } from "./voice-sample.js";
import { KEEP_RESULTS, saveResult, removeSaved, restoreInto } from "./saved-results.js";

const words = (t) => (t.trim().match(/\S+/g) || []).length;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const langLabel = () => (LANGUAGES.find((l) => l.id === S.language) || LANGUAGES[0]).label;
const MAX_RESULTS = KEEP_RESULTS; // the last five generations (the sixth removes the first)
const MAX_RESULT_BYTES = 400 * 1024 * 1024; // keep memory sane (a 10,000-character voice is ~40 MB)

// A generation can outlive the screen it started on (switch tools, come back).
// So the "what's on screen right now" registry lives at module level, and a
// running generation always updates whatever is currently mounted.
let liveViews = new Map();
let repaint = () => {};


const FREE_WEEKLY = 5000; // the free weekly allowance (the server keeps the count: /api/usage/free/reserve)
const fmtWeekday = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

export function mountTts(body, host) {
  // Without a plan: as many generations as you like, up to 5,000 characters a week in all (a bar shows what is left). With a plan: unlimited.
  const isFree = () => !(ctx.plan && ctx.plan.active);
  const guest = isGuest(); // no account: a few short voiceovers a day, counted by the server (/api/guest)
  const trial = isFree(); // a free account: the weekly bar is shown (cloned voices work too, within the same characters)
  const MAX = isFree() ? FREE_WEEKLY : MAX_CHARS;
  body.innerHTML = `
  <div class="sgrid">
    <div class="sg-main">
      <div class="card tt-text">
        ${trial ? `<div class="free-meter" id="freeMeter"></div>` : ""}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><span class="lbl">Text</span><span id="cc" style="font-size:13px;color:#86868b">0 / ${MAX}</span></div>
        <textarea id="txt" class="inp" maxlength="${MAX}" spellcheck="true" aria-label="Your text"></textarea>
      </div>
      <div class="tt-dock">
        <span class="tt-count" id="ccDock" aria-hidden="true"></span>
        <button type="button" class="tt-voice" id="selVoice" aria-label="Chosen voice. Press to see the voices."></button>
        <button class="act tt-go" id="go">Generate speech</button>
      </div>
      ${trial ? `<div class="upsell" id="upsell" hidden></div>` : ""}
      <div class="vsec-h res-head" id="resHead" hidden>Your audio</div>
      <div class="tt-results" id="results"></div>
      <div class="card" id="voicesCard">
        <div class="vc-head"><div class="lbl" style="font-size:15px">Voices</div><a class="btn-ghost vc-browse" href="#/voices">Browse all 102 voices</a></div>
        <div class="vc-err" id="fastErr" role="alert" hidden></div>
        <div class="vsec-h">My cloned voices</div>
        <div id="cloned" class="vgrid"></div>
        <div class="vsec-h"><span id="biTitle">My voices</span> <span id="biNote" class="vnote"></span></div>
        <div id="mineTools"></div>
        <div id="voices" class="vgrid"></div>
        <p class="cl-note vc-foot" id="classicNote"></p>
      </div>
    </div>
    <div class="sg-side">
      <div class="card" style="display:flex;flex-direction:column;gap:22px">
        <div class="lbl" style="font-size:15px">Settings</div>
        <div><div class="rowb"><span>Speed</span><span id="spv" class="rv"></span></div><input type="range" id="sp" min="0.5" max="2" step="0.1"></div>
        <div><div class="rowb"><span>Calmness</span><span id="cav" class="rv"></span></div><input type="range" id="ca" min="0" max="100" step="5"></div>
        <div id="langBox" hidden><div class="lbl" style="margin-bottom:10px">Language <span class="vnote">(classic voices)</span></div><select id="lang" class="inp">${LANGUAGES.map((l) => `<option value="${l.id}">${l.label}</option>`).join("")}</select></div>
        <p class="cl-note" id="engNote" style="margin:0" aria-live="polite"></p>
        <p class="cl-note" id="savedNote" style="margin:0">Your last 5 generations are kept in this browser, so a reload won’t lose them. The oldest is removed when you make a sixth.</p>
      </div>
    </div>
  </div>`;

  const $ = (id) => body.querySelector(id);
  const txt = $("#txt"), cc = $("#cc"), go = $("#go"), results = $("#results");
  txt.value = S.text;
  // The text box starts big (about 12 lines) and grows as you write, up to three quarters of the window, so editing never means scrolling inside a small strip.
  // It only ever grows by itself: if you drag its corner to make it larger, it stays as you left it.
  const fit = () => { if (txt.scrollHeight > txt.clientHeight + 2) txt.style.height = Math.min(txt.scrollHeight + 4, Math.round(innerHeight * 0.75)) + "px"; };
  fit();
  $("#sp").value = S.speed;
  $("#ca").value = S.calm;
  $("#lang").value = S.language;

  // ------------------------------------------------------------------ voices
  // ------------------------------------------------------------------ voices
  // The picker: "My cloned voices" first, then "My voices" — the library voices (all 102 Phonon voices) added to this studio, spoken by the fast
  // engine. Only when the fast engine can't run here, or the person asks for it (Italian, the older voices), the classic engine's own list is shown.
  const uid = () => (ctx.user && ctx.user.id) || "guest";
  let fastError = S.fastError || ""; // why the voice model couldn't be loaded (a message for the person), else ""
  let catalogState = allVoices().length ? "ready" : "loading"; // the library's voice list: loading | ready | error
  let catalogError = "";
  let mineQuery = "";
  const fastOn = () => phonon.supported() && !S.phononOff;
  const mode = () => (fastOn() ? "fast" : "classic");
  const dotFor = (id) => GRADS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];
  const cloneLang = (v) => (LANGUAGES.find((l) => l.id === v.language) || { label: "" }).label;
  const mineVoices = () => getMine(uid()).map((id) => voiceById(id)).filter(Boolean);

  function sectionsNow() {
    const classicReady = engine.ready && engine.language === S.language;
    return buildSections({ cloned: S.cloned, mine: mineVoices(), mode: mode(), classicNames: mode() === "classic" && classicReady ? engine.voices : [], language: S.language, canClone: true });
  }
  function ensureVoice() {
    if (mode() === "fast" && catalogState !== "ready") return; // the list is still loading: keep what was chosen
    const sections = sectionsNow();
    if (!S.voice || !stillOffered(S.voice, sections)) S.voice = defaultSelection(sections, mode() === "classic" ? engine.defaultVoice : null);
  }

  const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
  const progressText = (p) => loadProgress(p).text;
  function paintEngNote(state, info) {
    const el = $("#engNote");
    if (!el) return;
    const eng = engineOf(S.voice);
    if (state === "loading") el.textContent = progressText(info);
    else if (eng === ENGINE_POCKET) el.textContent = S.voice.kind === "cloned" ? "Cloned voices take longer to generate." : "Classic voice · takes longer.";
    else el.textContent = "";
  }

  /** The chosen voice, next to the Generate button. */
  function paintSelected() {
    const el = $("#selVoice");
    if (!el) return;
    const v = S.voice;
    let name = "", meta = "", dot = GRADS[0];
    if (!v) { el.innerHTML = `<span class="tv-none">Choose a voice</span>`; return; }
    if (v.kind === "cloned") { const c = S.cloned.find((x) => x.id === v.id); name = c ? c.name : "Cloned voice"; meta = `Cloned${c ? ` · ${cloneLang(c)}` : ""}`; dot = CLONE_GRAD; }
    else if (v.engine === ENGINE_PHONON) { const lv = voiceById(v.name); name = lv ? lv.name : "Voice"; meta = lv ? describeVoice(lv) : ""; dot = dotFor(v.name); }
    else { name = cap(v.name); meta = `Classic · ${langLabel()}`; }
    el.innerHTML = `<span class="dot" style="background:${dot}"></span><span class="tv-t"><span class="tv-name">${esc(name)}</span><span class="tv-meta">${esc(meta)}</span></span>`;
  }

  function paintSamples(st = sampleState()) {
    body.querySelectorAll("[data-smp]").forEach((b) => {
      const s = st.id === b.dataset.smp ? st.state : "idle";
      b.dataset.state = s;
      b.textContent = s === "playing" ? "❚❚ Pause" : s === "loading" ? "Loading…" : "▶ Sample";
    });
  }

  function renderVoices() {
    ensureVoice();
    const m = mode();
    const sections = sectionsNow();
    const bs = sections.find((x) => x.id === "builtin");
    const grid = $("#voices");
    const fe = $("#fastErr");
    if (fe) { fe.hidden = !fastError; fe.innerHTML = fastError ? `${esc(fastError)} <button class="linkbtn" data-act="retry-fast">Try again</button> · <button class="linkbtn" data-act="classic">Use classic voices instead</button>` : ""; }
    $("#biTitle").textContent = bs.title;
    $("#langBox").hidden = m !== "classic";
    if (m === "fast") {
      $("#biNote").textContent = "";
      const all = mineVoices();
      $("#mineTools").innerHTML = all.length > 12 ? `<input class="inp mv-q" id="mineQ" type="search" placeholder="Search my voices" value="${esc(mineQuery)}" aria-label="Search my voices">` : "";
      if (catalogState === "loading") grid.innerHTML = `<div class="empty">Loading voices…</div>`;
      else if (catalogState === "error") grid.innerHTML = `<div class="empty">${esc(catalogError)} <button class="linkbtn" data-act="retry-list">Try again</button></div>`;
      else {
        const list = all.filter((v) => matchesVoice(v, { q: all.length > 12 ? mineQuery : "" }));
        const add = `<a class="voice add" href="#/voices"><span class="add-plus">+</span><span class="vname">Add voices</span><span class="vsub">from the library of 102</span></a>`;
        grid.innerHTML = list.map((v) => {
          const on = S.voice && S.voice.kind === "builtin" && S.voice.engine === ENGINE_PHONON && S.voice.name === v.id;
          return `<div class="voice ${on ? "on" : ""}" role="button" tabindex="0" data-b="${esc(v.id)}" data-e="phonon"><button class="del" data-rm="${esc(v.id)}" aria-label="Remove ${esc(v.name)} from my voices" title="Remove from my voices">✕</button><span style="display:flex;align-items:center;gap:10px;padding-right:16px"><span class="dot" style="background:${dotFor(v.id)}"></span><span class="vname">${esc(v.name)}</span></span><span class="vsub">${esc(describeVoice(v))}</span><span class="smp-row"><button class="smp" type="button" data-smp="${esc(v.id)}" aria-label="Hear a sample of ${esc(v.name)}">▶ Sample</button><a class="smp-more" href="#/voices/${encodeURIComponent(v.id)}" aria-label="About ${esc(v.name)}">Details</a></span></div>`;
        }).join("") + (mineQuery && !list.length ? `<div class="empty">No voice in your studio matches “${esc(mineQuery)}”.</div>` : "") + add;
      }
      $("#classicNote").innerHTML = !phonon.supported() ? "" : `Need Italian, or the older voices? <button class="linkbtn" data-act="classic">Use classic voices</button> (they take longer).`;
    } else {
      $("#mineTools").innerHTML = "";
      $("#biNote").innerHTML = phonon.supported() ? `· Classic, takes longer · <button class="linkbtn" data-act="fast-again">Try the fast voices again</button>` : "· Classic, takes longer";
      $("#classicNote").textContent = "";
      grid.innerHTML = bs.voices.length
        ? bs.voices.map((cv, i) => {
            const name = cv.name, eng = ENGINE_POCKET, label = cap(name);
            const on = S.voice && S.voice.kind === "builtin" && S.voice.engine === eng && S.voice.name === name;
            return `<button class="voice ${on ? "on" : ""}" data-b="${esc(name)}" data-e="${eng}"><span style="display:flex;align-items:center;gap:10px"><span class="dot" style="background:${GRADS[i % GRADS.length]}"></span><span class="vname">${esc(label)}</span></span><span style="display:block;margin-top:8px;font-size:12.5px;color:#86868b">${langLabel()}</span></button>`;
          }).join("")
        : `<div class="empty">Loading voices…</div>`;
    }

    const cl = sections.find((x) => x.id === "cloned");
    if ($("#cloned") && cl) {
      $("#cloned").innerHTML = cl.voices.length
        ? cl.voices
            .map((cv) => {
              const v = S.cloned.find((x) => x.id === cv.id);
              const on = S.voice && S.voice.kind === "cloned" && S.voice.id === v.id;
              return `<div class="voice ${on ? "on" : ""}" role="button" tabindex="0" data-c="${esc(v.id)}"><button class="del" data-del="${esc(v.id)}" aria-label="Delete ${esc(v.name)}">✕</button><span style="display:flex;align-items:center;gap:10px;padding-right:16px"><span class="dot" style="background:${CLONE_GRAD}"></span><span style="font-size:15px;font-weight:600;color:#1d1d1f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.name)}</span></span><span style="display:block;margin-top:8px;font-size:12.5px;color:#86868b">Cloned · ${cloneLang(v)}</span></div>`;
            })
            .join("")
        : `<div class="empty">${esc(cl.empty)} <button class="linkbtn" data-act="clone">Create a voice clone</button></div>`;
    }
    paintSelected();
    paintSamples();
    paintEngNote();
  }

  body.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]");
    if (act) {
      const a = act.dataset.act;
      if (a === "clone") return host.openTool("clone");
      if (a === "retry-fast") { fastError = ""; S.fastError = ""; return host.retryFast ? host.retryFast().then(() => { renderVoices(); paintControls(); }) : renderVoices(); }
      if (a === "retry-list") { catalogState = "loading"; renderVoices(); return startList(); }
      if (a === "fast-again") { S.phononOff = false; S.voice = null; fastError = ""; renderVoices(); return paintControls(); }
      if (a === "classic") {
        S.phononOff = true; S.voice = null; fastError = "";
        renderVoices();
        if (await host.ensurePocket(S.language)) renderVoices();
        return paintControls();
      }
    }
    const smp = e.target.closest("[data-smp]");
    if (smp) { e.stopPropagation(); const lv = voiceById(smp.dataset.smp); if (lv) toggleSample(lv); return; }
    const rm = e.target.closest("[data-rm]");
    if (rm) { e.stopPropagation(); removeVoice(uid(), rm.dataset.rm); return; } // "kuku:myvoices" redraws the list
    if (e.target.closest(".smp-more, .voice.add")) return; // plain links: let them go
    if (e.target.closest("#selVoice")) { $("#voicesCard").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const del = e.target.closest("[data-del]");
    if (del) {
      e.stopPropagation();
      const v = S.cloned.find((x) => x.id === del.dataset.del);
      if (v && confirm(`Delete the cloned voice “${v.name}”?`)) {
        await deleteVoice(v.id);
        S.cloned = S.cloned.filter((x) => x.id !== v.id);
        if (S.voice && S.voice.id === v.id) S.voice = null;
        renderVoices();
      }
      return;
    }
    const b = e.target.closest("[data-b]");
    if (b) {
      S.voice = { kind: "builtin", engine: b.dataset.e || ENGINE_POCKET, name: b.dataset.b };
      renderVoices();
      return paintControls();
    }
    const c = e.target.closest("[data-c]");
    if (c) {
      S.voice = { kind: "cloned", id: c.dataset.c };
      renderVoices();
    }
  });
  body.addEventListener("keydown", (e) => {
    const c = e.target.closest && e.target.closest("[data-c], div[data-b]");
    if (c && e.target === c && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      c.click();
    }
  });

  // ---------------------------------------------------------------- the free weekly allowance
  /** Characters left this week (null with a plan: unlimited). */
  const freeLeft = () => (guest ? guestLeft() : isFree() ? (ctx.free ? ctx.free.remaining : FREE_WEEKLY) : null);
  // The free plan's upgrade card, shown only at the moments it helps: the week's characters are gone, a script is longer than what is
  // left, or (once) after a generation when most of the week is used. Never a pop-up: it sits under the Generate button and can be closed.
  let upsellShown = null, upsellClosed = false;
  const PAYWALL_REASON = { out: "weekly_limit_reached", over: "script_too_long", after: "usage_high" };
  // Without an account the same spot shows the "create a free account" card instead, and only at a moment of value: a second download,
  // a script longer than a guest's limit, today's tries used up. It is never a pop-up and never appears before the first audio.
  let promptOn = null; const promptClosed = new Set();
  function prompt(trigger, message) {
    const el = $("#upsell");
    if (!el) return;
    el.innerHTML = promptHtml(trigger, message);
    el.querySelector("[data-sp-go]").addEventListener("click", () => promptClicked(trigger, { text: txt.value, voice: S.voice }));
    el.querySelector("[data-sp-close]").addEventListener("click", () => { promptClosed.add(trigger); promptOn = null; el.hidden = true; if (trigger === "long_text") txt.focus(); });
    if (promptOn !== trigger) { el.hidden = false; el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); promptShown(trigger); }
    if (trigger === "guest_limit") offerPopup("limit", "tts_guest");
    promptOn = trigger;
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function upsell(kind, need = 0) {
    const el = $("#upsell");
    if (guest) return; // (a guest sees the sign-up card, above)
    if (!el || !isFree()) return;
    if (!kind || (upsellClosed && kind === "after")) { el.hidden = true; upsellShown = null; return; }
    const f = ctx.free || { weekly: FREE_WEEKLY, remaining: FREE_WEEKLY, resetsAt: Date.now() + 7 * 864e5 };
    const when = esc(fmtWeekday(f.resetsAt));
    const title = kind === "out" ? `You’ve used this week’s ${f.weekly.toLocaleString()} free characters.`
      : kind === "over" ? `This script is ${need.toLocaleString()} characters. You have ${f.remaining.toLocaleString()} left this week.`
      : `You’ve used ${(f.weekly - f.remaining).toLocaleString()} of your ${f.weekly.toLocaleString()} free characters this week.`;
    el.innerHTML = `<div class="up-text"><b>${title}</b><span>Basic removes the limit: whole scripts of up to 10,000 characters at once, with any voice, as often as you like. ${onSale("monthly") ? `${onSale("monthly")} a month on sale now` : `${regular("monthly")} a month`}, cancel any time.</span></div>
      <div class="up-acts"><a class="btn-dark" href="#/buy">Go unlimited</a>${kind === "out" ? `<span class="up-note">or wait until ${when}</span>` : `<button type="button" class="btn-ghost" id="upClose">${kind === "over" ? "I’ll shorten it" : "Not now"}</button>`}</div>`;
    el.querySelector("#upClose")?.addEventListener("click", () => { upsellClosed = true; el.hidden = true; upsellShown = null; if (kind === "over") txt.focus(); });
    if (kind === "out") offerPopup("limit", "tts"); // the owner's offer card (sale / code), if switched on
    if (upsellShown !== kind) { el.hidden = false; el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); track("paywall_viewed", { reason: PAYWALL_REASON[kind], surface: "tts_inline", price_shown: onSale("monthly") || regular("monthly") }); } // enters once per new message
    el.querySelector('a[href="#/buy"]').onclick = () => track("paywall_cta_clicked", { reason: PAYWALL_REASON[kind], surface: "tts_inline", price_shown: onSale("monthly") || regular("monthly") });
    upsellShown = kind;
  }
  function paintFree() {
    const el = $("#freeMeter");
    if (!el) return;
    if (guest) {
      const g = guestInfo(), pct = Math.max(0, Math.min(100, (g.generationsLeft / g.dailyGenerations) * 100));
      el.innerHTML = `<div class="fm-top"><span><b>${g.generationsLeft}</b> of ${g.dailyGenerations} free tries left today · no account needed</span><a href="#/login" data-sp-inline="meter">Create free account</a></div>
        <div class="fm-bar ${g.generationsLeft <= 1 ? "low" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="${g.dailyGenerations}" aria-valuenow="${g.generationsLeft}" aria-label="Tries left today"><i style="width:${pct}%"></i></div>
        <div class="fm-sub">${g.generationsLeft > 0 ? `Up to ${g.maxChars.toLocaleString()} characters each, with any voice. Download it as WAV or MP3.` : `You’ve used today’s tries. They come back ${esc(comesBack(g))}.`} A free account gives you 5,000 characters a week.</div>`;
      return;
    }
    const f = ctx.free || { weekly: FREE_WEEKLY, used: 0, remaining: FREE_WEEKLY, resetsAt: Date.now() + 7 * 864e5 };
    const pct = Math.max(0, Math.min(100, (f.remaining / f.weekly) * 100));
    el.innerHTML = `<div class="fm-top"><span><b>${f.remaining.toLocaleString()}</b> of ${f.weekly.toLocaleString()} free characters left this week</span><a href="#/buy" data-pw="free_meter">Go unlimited</a></div>
      <div class="fm-bar ${f.remaining <= f.weekly * 0.15 ? "low" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="${f.weekly}" aria-valuenow="${f.remaining}" aria-label="Free characters left this week"><i style="width:${pct}%"></i></div>
      <div class="fm-sub">${f.remaining > 0 ? "Generate as many voices as you like until it runs out." : "You’ve used this week’s free characters."} Resets ${esc(fmtWeekday(f.resetsAt))}.</div>`;
  }

  // ---------------------------------------------------------------- controls
  function paintControls() {
    cc.textContent = `${txt.value.length.toLocaleString()} / ${MAX}`;
    $("#spv").textContent = `${S.speed}×`;
    $("#cav").textContent = calmLabel(S.calm);
    const left = freeLeft(), spent = left !== null && left <= 0;
    if (spent) upsell("out"); else if (upsellShown === "out") upsell(null);
    if (guest && spent && promptOn !== "guest_limit" && !promptClosed.has("guest_limit")) prompt("guest_limit");
    const ready = !!S.voice && txt.value.trim().length > 0 && !S.busy && !spent;
    go.style.opacity = ready ? 1 : 0.4;
    go.disabled = spent;
    go.textContent = S.busy ? "Working…" : spent ? (guest ? "No tries left today" : "No free characters left this week") : "Generate speech";
    if (guest) cc.textContent = `${txt.value.length.toLocaleString()} / ${guestInfo().maxChars.toLocaleString()} characters`;
    else if (left !== null) cc.textContent = `${txt.value.length.toLocaleString()} / ${Math.min(MAX, Math.max(0, left)).toLocaleString()} left this week`;
    const cd = $("#ccDock"); if (cd) cd.textContent = guest ? `${txt.value.length.toLocaleString()} / ${guestInfo().maxChars.toLocaleString()} characters · ${guestInfo().generationsLeft} of ${guestInfo().dailyGenerations} tries left today` : left !== null ? `${txt.value.length.toLocaleString()} characters · ${Math.max(0, left).toLocaleString()} free left this week` : `${txt.value.length.toLocaleString()} / ${MAX.toLocaleString()} characters`;
    paintFree();
    paintSelected();
    const rh = $("#resHead"); if (rh) rh.hidden = !S.results.length;
  }
  body.addEventListener("input", (e) => {
    if (e.target && e.target.id === "mineQ") { mineQuery = e.target.value; const pos = e.target.selectionStart; renderVoices(); const q = $("#mineQ"); if (q) { q.focus(); q.setSelectionRange(pos, pos); } }
  });
  txt.addEventListener("input", () => {
    S.text = txt.value;
    fit();
    paintControls();
  });
  $("#sp").addEventListener("input", (e) => {
    S.speed = +e.target.value;
    paintControls();
  });
  $("#ca").addEventListener("input", (e) => {
    S.calm = +e.target.value;
    paintControls();
  });
  $("#lang").addEventListener("change", async (e) => {
    const ok = await host.switchLanguage(e.target.value);
    e.target.value = S.language;
    if (ok) renderVoices();
    paintControls();
  });

  // ----------------------------------------------------------------- results
  liveViews = new Map();
  repaint = paintControls;
  /** Gives a result its Delete action. Audio that was restored after a reload needs it as much as audio made just now. */
  const withDelete = (r) => { r.onDelete = () => { if (confirm("Delete this audio? You can’t get it back.")) drop(r); }; return r; };
  S.results.forEach((r) => { if (!r.onDelete) withDelete(r); liveViews.set(r.id, mountResult(results, r)); });
  // after a reload: bring back the last five generations kept in this browser (not for the free voice, which is never saved)
  {
    (host.ready || Promise.resolve()).then(() => restoreInto(S, uid())).then((added) => {
      added.forEach(withDelete); // (saved audio comes back without its actions)
      if (!results.isConnected) return;
      added.forEach((r) => liveViews.set(r.id, mountResult(results, r)));
    });
  }

  function drop(r) {
    removeSaved(uid(), r.id).catch(() => {});
    liveViews.get(r.id)?.remove();
    liveViews.delete(r.id);
    S.results = S.results.filter((x) => x.id !== r.id);
    if (r.url) URL.revokeObjectURL(r.url);
  }

  const refresh = (r) => {
    const v = liveViews.get(r.id);
    if (v) v.update();
  };

  // -------------------------------------------------------------- generation
  /** Loads the fast engine for this voice's language the first time it is needed (never twice), reporting real downloaded bytes, then the voice. */
  async function preparePhonon(r, lv) {
    const lang = phononLang(lv);
    r.prep = "Getting ready…";
    refresh(r);
    paintEngNote("loading", null);
    try {
      if (!phonon.isLoaded(lang)) await phonon.load({ lang, onProgress: (p) => { r.prep = progressText(p); refresh(r); paintEngNote("loading", p); } });
      r.prep = `Getting the voice “${lv.name}”…`;
      refresh(r);
      await phonon.ensureVoice({ id: lv.id, url: voiceFileUrl(lv) });
    } catch (e) {
      fastError = friendlyError(e); S.fastError = fastError;
      if (body.isConnected) renderVoices();
      throw new Error(fastError);
    }
    paintEngNote();
  }

  async function generate() {
    if (S.busy) return;
    const text = txt.value.trim();
    if (!text) return toast("Write something to generate first.");
    if (!S.voice) return toast("Choose a voice first.");
    if (!(await host.ensureAccess())) return;
    const left = freeLeft();
    if (guest) { // the limit is explained, with the next step, and the text stays where it is
      if (left <= 0) return prompt("guest_limit");
      if (text.length > guestInfo().maxChars) return prompt("long_text");
      if (promptOn === "long_text" || promptOn === "guest_limit") { $("#upsell").hidden = true; promptOn = null; }
    }
    if (!guest && left !== null && text.length > left) return upsell(left > 0 ? "over" : "out", text.length);
    if (upsellShown === "over") upsell(null);

    const voice = S.voice;
    const saved = voice.kind === "cloned" ? S.cloned.find((v) => v.id === voice.id) : null;
    if (voice.kind === "cloned" && !saved) return toast("That cloned voice is no longer saved.");
    const eng = engineOf(voice); // ENGINE_PHONON (fast, library voices) or ENGINE_POCKET (cloned voices, and the classic built-in voices)
    const lv = eng === ENGINE_PHONON ? voiceById(voice.name) : null;
    if (eng === ENGINE_PHONON && !lv) return toast("That voice isn’t in the library any more. Pick another one.");
    const want = saved ? saved.language : S.language; // the classic engine speaks a clone in the language it was cloned in

    // a free account takes the characters from this week's allowance first (the server decides; given back if it fails or is cancelled)
    let reservation = null;
    if (guest) { // no account: the server takes one of today's tries (it is given back if nothing is made)
      track("guest_generate_started", { voice_id: voice.name, chars: text.length, language: lv ? lv.lang : S.language });
      try { const rs = await api.post("/api/guest/reserve", { chars: text.length }); ctx.guest = rs.guest; reservation = rs.id || null; }
      catch (e) {
        if (e.data && e.data.guest) ctx.guest = e.data.guest;
        paintControls();
        if (e.data && (e.data.code === "guest_limit" || e.data.code === "address_limit")) return prompt("guest_limit", e.message);
        if (e.data && e.data.code === "too_long") return prompt("long_text");
        return toast(e.message || "We couldn’t check today’s free tries. Check your connection and press Generate again.");
      }
    } else if (left !== null) {
      try { const rs = await api.post("/api/usage/free/reserve", { chars: text.length }); if (rs.free !== undefined) ctx.free = rs.free; reservation = rs.id || null; reportFreeUsage(ctx.free); }
      catch (e) { if (e.data && e.data.free) { ctx.free = e.data.free; reportFreeUsage(ctx.free); } paintControls(); return toast(e.message || "Your free characters couldn’t be checked. Please try again."); }
    }

    S.busy = true;
    const pressedAt = performance.now();
    paintControls();

    const r = {
      id: `g${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      status: "preparing",
      pct: 0,
      left: null,
      seed: Math.random() * 10,
      createdAt: Date.now(),
      voiceLabel: saved ? saved.name : lv ? lv.name : cap(voice.name),
      cancelled: false,
      view: null,
    };
    withDelete(r);
    r.onCancel = () => {
      r.cancelled = true;
      if (eng === ENGINE_PHONON) phonon.stop();
      else engine.stop();
    };
    S.results.unshift(r);
    liveViews.set(r.id, mountResult(results, r, { prepend: true }));
    const cardEl = results.querySelector(`[data-id="${r.id}"]`);
    if (cardEl) cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });

    let wake = null;
    try { wake = await navigator.wakeLock?.request("screen"); } catch (e) {}

    try {
      if (eng === ENGINE_POCKET) {
        // the classic engine loads only now, when a cloned (or classic) voice is actually used
        if (!engine.ready || engine.language !== want) { r.prep = "Loading the classic voice engine…"; refresh(r); }
        if (!(await host.ensurePocket(want))) throw new Error("The voice engine didn’t start.");
        if (saved) await engine.useSaved(saved);
      } else {
        await preparePhonon(r, lv);
      }
      r.prep = null;
      if (r.cancelled) throw new Error("cancelled");

      const chunks = splitText(text);
      const total = chunks.reduce((a, c) => a + c.length, 0);
      const K = calmSettings(S.calm);
      if (eng === ENGINE_POCKET) engine.setParams(K);
      // One piece after another on ONE engine (the way it has always sounded best: each piece is spoken whole, in order).
      const synth = eng === ENGINE_PHONON
        ? async (chunk, cb) => { const st = await phonon.synth(chunk, { voice: voice.name, temperature: phononTemperature(S.calm) }, cb); if (st && st.cancelled) throw new Error("cancelled"); }
        : (chunk, cb) => engine.generate(chunk, voice.kind === "cloned" ? "custom" : voice.name, cb);
      const gap = new Int16Array(Math.round(SR * K.gap));
      const parts = [];
      let doneChars = 0, rawSec = 0, rawWords = 0, smoothLeft = null;
      const t0 = performance.now();
      let firstAudioMs = null; // from pressing Generate to the first piece of audio
      r.status = "gen";
      refresh(r);

      for (let i = 0; i < chunks.length; i++) {
        if (r.cancelled) throw new Error("cancelled");
        const bufs = [];
        let produced = 0;
        const nat = rawSec > 0 ? rawWords / (rawSec / 60) : 160;
        const expected = Math.max(1, words(chunks[i]) / (nat / 60));

        await synth(chunks[i], (data) => {
          if (firstAudioMs === null) firstAudioMs = Math.round(performance.now() - pressedAt);
          bufs.push(data);
          produced += data.length / SR;
          const within = Math.min(0.97, produced / expected);
          const p = Math.min(0.995, (doneChars + within * chunks[i].length) / total);
          r.pct = Math.max(r.pct, p);
          const elapsed = (performance.now() - t0) / 1000;
          if (elapsed > 1.5 && r.pct > 0.03) {
            const left = (elapsed * (1 - r.pct)) / r.pct;
            smoothLeft = smoothLeft == null ? left : smoothLeft * 0.7 + left * 0.3;
            r.left = smoothLeft;
          }
          refresh(r);
        });

        const len = bufs.reduce((a, b) => a + b.length, 0);
        const raw = new Float32Array(len);
        let o = 0;
        for (const b of bufs) { raw.set(b, o); o += b.length; }
        rawSec += len / SR;
        rawWords += words(chunks[i]);
        parts.push(toInt16(stretch(raw, Math.min(2, Math.max(0.5, S.speed)))));
        if (i < chunks.length - 1) parts.push(gap);
        doneChars += chunks[i].length;
        r.pct = Math.max(r.pct, doneChars / total);
        refresh(r);
      }
      if (r.cancelled) throw new Error("cancelled");

      const { blob, seconds } = wavBlob(parts);
      r.blob = blob;
      r.url = URL.createObjectURL(blob);
      r.seconds = seconds;
      r.peaks = peaks(parts, 90);
      r.filename = `kuku-${r.voiceLabel.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.wav`;
      r.pct = 1;
      r.status = "done";
      refresh(r);
      // tell the server it happened (just a count, for the Account page): never the text or the audio
      if (!guest) api.post("/api/usage/device", { id: reservation || r.id, chars: text.length, seconds: Math.round(seconds) }).catch(() => {});
      reservation = null; // (kept: it was used)
      r.chars = text.length;
      track("generate_completed", { voice_id: voice.kind === "cloned" ? "cloned" : voice.name, chars: text.length, ms_to_first_audio: firstAudioMs === null ? undefined : firstAudioMs, engine: eng === ENGINE_PHONON ? "phonon" : "pocket", tier: tier() });
      if (isFree() && ctx.free && ctx.free.remaining > 0 && ctx.free.remaining <= ctx.free.weekly * 0.4 && !upsellShown) upsell("after");
      offerPopup("generation", "tts"); // free users: the sale / the owner's code, if there is one (offer.js decides; nothing for plan holders) // most of the week is used: say what Basic changes, once
      // keep it in this browser (the last five), so a reload or a closed tab doesn't lose it
      {
        saveResult(uid(), r).catch((e) => { if (e && e.name === "QuotaExceededError") toast("Your browser’s storage is full, so this one wasn’t kept. Download it now."); });
      }
    } catch (err) {
      drop(r);
      if (reservation && guest) { api.post("/api/guest/release", { id: reservation }).then((x) => { ctx.guest = x.guest; repaint(); }).catch(() => {}); }
      else if (reservation) { api.post("/api/usage/free/release", { id: reservation }).then((x) => { ctx.free = x.free; repaint(); }).catch(() => {}); } // nothing was made: the characters come back
      if (r.cancelled || err.message === "cancelled") toast("Generation cancelled.");
      else toast(err.message || "Something went wrong while generating.");
    } finally {
      wake?.release?.();
      S.busy = false;
      // drop the oldest finished voices beyond the count / memory budget (never the newest)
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
  if (guest) {
    let draftTimer = null;
    txt.addEventListener("input", () => { clearTimeout(draftTimer); draftTimer = setTimeout(() => saveDraft({ text: txt.value, voice: S.voice }), 600); });
    body.addEventListener("click", (e) => { if (e.target.closest("[data-sp-inline]")) promptClicked("meter", { text: txt.value, voice: S.voice }); });
    setDownloadGate((format) => {
      if (!mayDownload(format)) { prompt("second_download"); return false; }
      noteDownload(format);
      return true;
    });
    refreshGuest().then(() => { if (body.isConnected) paintControls(); });
  } else setDownloadGate(null);

  // the library's voice list (a small file from this site), your studio's list changing, and a sample starting or stopping
  function startList() {
    loadVoices().then(
      () => { catalogState = "ready"; if (body.isConnected) { renderVoices(); paintControls(); } },
      (e) => { catalogState = "error"; catalogError = e.message || "The voice list couldn’t be loaded."; if (body.isConnected) renderVoices(); }
    );
  }
  const onMine = () => { if (body.isConnected) { renderVoices(); paintControls(); } };
  window.addEventListener("kuku:myvoices", onMine);
  const offSample = onSampleState((st) => { paintSamples(st); if (st.state === "error" && st.message) toast(st.message); });
  if (catalogState === "loading") startList();
  renderVoices();
  paintControls();

  return {
    refreshVoices() { renderVoices(); paintControls(); }, // the saved cloned voices finished loading
    generateNow: () => generate(), // (the first-visit guide presses Generate for the person)
    setText(v) { txt.value = v; S.text = v; fit(); paintControls(); },
    destroy() {
      setDownloadGate(null);
      offSample();
      window.removeEventListener("kuku:myvoices", onMine);
      stopAllPlayback();
      liveViews.forEach((v) => v.detach());
      liveViews = new Map();
      repaint = () => {};
    },
    refresh() {
      renderVoices();
      paintControls();
    },
  };
}
