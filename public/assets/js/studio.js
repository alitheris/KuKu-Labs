// studio.js — the Studio: sidebar, header, and whichever tool is open.
// Responsible for the "Your model is loading" screen, for locking the Studio
// when a plan isn't active, and for noticing a plan ending while it's open.
import { bothPlans } from "./prices.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { engine } from "./engine.js";
import { overlay } from "./overlay.js";
import { api, esc, toast } from "./api.js";
import { S, TOOLS, resetForUser } from "./state.js";
import { listVoices } from "./voice-store.js";
import { phonon, friendlyError, loadProgress } from "./phonon.js";
import { mountTts } from "./tts.js";
import { mountClone } from "./clone.js";
import { mount as mountEnhance } from "./enhance.js";
import { soonBody } from "./soon.js";
import { mountAdmin } from "./admin.js";
import { mountCloudTts, mountCloudClone } from "./cloud.js";
import { offerPopup } from "./offer.js";
import { guestInfo, refreshGuest, takeDraft, promptCopy, promptShown, promptClicked } from "./guest.js";
import { adoptGuest } from "./saved-results.js";
import { addVoice, adoptGuestVoices } from "./my-voices.js";
import { ENGINE_PHONON } from "./voices.js";

let ownerId = null; // whose state S currently holds
const DEFAULT_TEXT = S.text; // the placeholder sentence the text box starts with
const POLL_MS = 45000;

const friendly = (e) => {
  const m = (e && e.message) || "Please check your connection and try again.";
  return /fetch|network|download|Couldn.t/i.test(m) ? `${m} Check your connection and try again.` : m;
};

/** The Voice Editor's card in the Studio: what it does, and the button that opens it in a new tab. */
function editorLaunchCard() {
  const desktop = window.innerWidth >= 1024 && !(matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches);
  const feats = [
    ["Multitrack timeline", "Arrange voices, music and recordings on as many tracks as you need."],
    ["Cut, trim and split", "Precise edits with snapping, fades, gain and undo."],
    ["Remove silences", "Tighten a voiceover in one click: long pauses and gaps disappear."],
    ["Generate inside", "Write a line, pick a voice, and it lands on the timeline."],
    ["Enhance any clip", "Remove noise and echo with the Voice Enhancer, right in your project."],
    ["Export your way", "MP3 or WAV, 16-bit to 32-bit float, 22 kHz to 96 kHz, mono or stereo."],
  ];
  return `<div class="ed-launch card" data-r="1">
    <div class="ed-launch-hero">
      <div class="ed-launch-art" aria-hidden="true">${Array.from({ length: 3 }, (_, r) => `<div class="ed-art-track">${Array.from({ length: 3 - (r % 2) }, (_, i) => `<span style="left:${8 + i * 31 + r * 6}%;width:${20 + ((i + r) % 3) * 6}%"></span>`).join("")}</div>`).join("")}<i class="ed-art-head"></i></div>
      <div>
        <div class="lbl" style="font-size:13px;color:#86868b">New · free to open</div>
        <h2 class="ed-launch-h">Your voice studio, in a tab of its own.</h2>
        <p class="acct-note" style="margin:8px 0 18px">A professional editor for everything you make here: line up several voices, trim and tidy them, enhance them, and export the finished audio. It opens in a new tab and works best on a computer.</p>
        ${desktop ? `<button class="btn-dark" id="launchEditor" style="padding:15px 30px;font-size:16px">Launch my studio</button>` : `<button class="btn-dark" id="launchEditor" disabled style="padding:15px 30px;font-size:16px;opacity:.5">Open it on a computer</button><p class="acct-note" style="margin-top:10px">The Voice Editor needs a larger screen and a mouse or trackpad.</p>`}
      </div>
    </div>
    <div class="ed-launch-feats">${feats.map(([t, d]) => `<div><b>${t}</b><span>${d}</span></div>`).join("")}</div>
    <p class="acct-note" style="margin:16px 0 0">${ctx.plan && ctx.plan.active ? "Your plan: unlimited voice generation. Enhancing is free and unlimited for everyone." : "Free: edit and export as much as you like. Enhancing is free and unlimited. Generating uses your 5,000 free characters a week. <a href=\"#/buy\">Basic</a> makes generation unlimited."}</p>
  </div>`;
}
/** Opens the Voice Editor in a new tab. The logo sound plays here, from the click (a new tab may not play sound by itself). */
async function launchEditor() {
  try { const { introSound } = await import("./brand-intro.js"); introSound({ delay: 0.25 }); } catch (e) { /* no sound: fine */ }
  const w = window.open("/editor", "_blank");
  if (!w) location.href = "/editor"; // a pop-up blocker: open it here instead
}

export function mount(view, { params } = {}) {
  // Without an account the Studio still opens: Text to Speech works (a few short voiceovers a day); the other tools ask for a free account.
  const guest = !ctx.user;
  const me = guest ? "guest" : ctx.user.id;
  if (ownerId !== me) {
    resetForUser();
    ownerId = me;
  }
  const asked = params && params.get("tool"); // a link from a public page can open a tool directly (#/studio?tool=ctts)
  if (asked === "enh" && guest) { // the Voice Enhancer needs a free account: sign in first, then come straight back to it
    try { sessionStorage.setItem("kuku_after_login", "#/studio?tool=enh"); } catch (e) { /* private mode */ }
    overlay.cancelLoading(); // (app.js put up the loading screen for the Studio: it isn't opening)
    location.replace("#/login");
    return null;
  }
  if (asked === "ctts" || asked === "tts" || asked === "enh") S.tool = asked;
  if (guest && !["tts", "ctts", "cclone"].includes(S.tool)) S.tool = "tts"; // (the cloud tools open for everyone: their voices can be heard without a plan)
  // Signing in after trying as a guest: what they made, the voices they added and what they had typed come along (all of it is in this browser).
  let ready = Promise.resolve();
  if (!guest) {
    ready = adoptGuest(ctx.user.id).catch(() => 0);
    adoptGuestVoices(ctx.user.id);
  }
  let carried = false; // this account arrived with work made as a guest (audio or a script): it doesn't need the first-visit guide
  ready.then((n) => { if (n > 0) carried = true; });
  const draft = takeDraft(!guest); // a guest keeps theirs (a reload doesn't lose the text); once signed in it is used and removed
  if (draft && !guest) carried = true;
  if (draft && (S.text === DEFAULT_TEXT || !guest)) { S.text = draft.text; if (draft.voice && !S.voice) S.voice = draft.voice; }
  let alive = true;
  let tool = null;
  let booting = false;
  let poll = null;

  view.innerHTML = `
  <section class="studio">
    <div class="studio-in">
      <aside class="side"><div class="side-h">STUDIO</div><div class="side-list" id="sideList"></div></aside>
      <div class="studio-main">
        <div class="studio-head" id="head"></div>
        <div id="body"></div>
      </div>
    </div>
  </section>`;
  const $ = (id) => view.querySelector(id);
  const body = $("#body");

  const active = () => !!(ctx.plan && ctx.plan.active);
  // Every signed-in account can use Text to Speech and Voice Cloning: free accounts within their weekly allowance (5,000 characters,
  // which speaking with a cloned voice uses too), plans without a limit.
  const canUse = () => !!ctx.user || S.tool === "tts";
  const toolOpen = () => canUse(); // may this tool load its engine for this account?
  const currentTool = () => (S.tool === "admin" ? { id: "admin", label: "Admin", desc: "Activate and continue people’s plans." } : TOOLS.find((t) => t.id === S.tool) || TOOLS[0]);

  // ------------------------------------------------------------------ chrome
  function paintSide() {
    // only the tools that work are listed (what is planned lives on its own public page, not in the navigation)
    const items = TOOLS.filter((t) => t.live).map((t) => {
      const b = `<button class="tool ${S.tool === t.id ? "on" : ""}" data-tool="${t.id}"><span class="ico"></span>${t.label}</button>`;
      // the Voice Library is its own page (a link, not a tool inside the Studio): it sits right after Text to Speech's neighbours
      return t.id === "cclone" ? b + `<a class="tool" href="#/voices"><span class="ico"></span>Voice Library</a>` : b;
    }).join("");
    const admin = ctx.user && ctx.user.isAdmin ? `<div class="side-sep"></div><button class="tool ${S.tool === "admin" ? "on" : ""}" data-tool="admin"><span class="ico"></span>Admin</button>` : "";
    $("#sideList").innerHTML = items + admin;
    // on a phone the tools are a sideways strip: keep the open one in view
    const on = $("#sideList .tool.on");
    if (on && window.innerWidth <= 900) { const list = $("#sideList"); list.scrollLeft = Math.max(0, on.offsetLeft - (list.clientWidth - on.offsetWidth) / 2); }
  }

  function badge() {
    if (S.tool === "ctts" || S.tool === "cclone") { // the cloud tools: what is left of this month's cloud characters
      const c = ctx.cloud;
      return c && c.limit ? `${c.tier === "pro" ? "Pro" : "Basic"} · ${c.remaining.toLocaleString()} cloud characters left` : guest ? "No account · samples only" : c && c.trial && c.trial.remaining > 0 && S.tool === "ctts" ? `Free trial · ${c.trial.remaining.toLocaleString()} premium characters left` : "Free · samples only";
    }
    if (guest) { const g = guestInfo(); return `No account · ${g.generationsLeft} of ${g.dailyGenerations} tries left today`; }
    const p = ctx.plan;
    if (p && p.active) return `${p.tier === "pro" ? "Pro" : "Basic"} · ${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} left`;
    if (p && p.everActive) return "Plan ended";
    const f = ctx.free;
    if (f) return f.remaining > 0 ? `Free · ${f.remaining.toLocaleString()} characters left this week` : "Free · this week’s characters used";
    return "Free account";
  }

  function paintHead() {
    const t = currentTool();
    const soon = t.id !== "admin" && !t.live;
    $("#head").innerHTML = `
      <div><div class="crumb">Studio / ${t.label}</div><h1>${t.label}</h1><p>${t.desc}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${soon ? `<span class="badge">Coming soon</span>` : ""}<span class="badge" id="planBadge">${badge()}</span>${guest ? `<a class="badge badge-up" href="#/login" data-sp-head>Create free account</a>` : ctx.plan && ctx.plan.active ? "" : `<a class="badge badge-up" href="#/buy" data-pw="studio_badge">Go unlimited</a>`}</div>`;
  }

  function lockedCard() {
    const href = contactHref();
    const ended = ctx.plan && ctx.plan.everActive;
    const lead = ended ? "Your subscription has ended." : "Your account is ready.";
    return `<div class="card locked">
      <div style="font-size:24px;font-weight:600;letter-spacing:-.03em">Your plan isn’t active</div>
      <p>${lead} ${payEnabled() ? (ended ? "Subscribe again to continue" : "Subscribe to the Basic plan") : `Contact us to ${ended ? "continue" : "activate"} your plan`} — ${bothPlans()}, for unlimited text to speech and unlimited voice cloning. The Voice Enhancer is free for everyone.</p>
      <div style="margin-top:26px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        ${payEnabled() ? `<a class="btn-dark" href="#/buy">${ended ? "Subscribe again" : "Subscribe to the Basic plan"}</a>` : ""}
        ${href ? `<a class="${payEnabled() ? "btn-ghost" : "btn-dark"}" href="${esc(href)}" target="_blank" rel="noopener">${payEnabled() ? "Questions? Contact us" : "Contact us"}</a>` : ""}
        <button class="btn-ghost" id="recheck">Check again</button>
      </div>
      <div style="margin-top:16px;font-size:13px;color:#86868b">Signed in as ${esc(ctx.user.email)}</div>
    </div>`;
  }

  // -------------------------------------------------------------------- body
  // The fast built-in voices (Phonon) need no model up front. The classic engine, which speaks cloned voices (and built-in voices in other
  // languages), is loaded only when something actually needs it: the Clone tool, a cloned voice being generated, or another language.
  const phononFirst = () => phonon.supported() && !S.phononOff; // library voices carry their own language: the fast engine serves them all
  const needsPocket = () => S.tool === "clone" || (S.tool === "tts" && !phononFirst());
  const needsFast = () => S.tool === "tts" && phononFirst();
  async function loadCloned() {
    S.cloned = guest ? [] : await listVoices(ctx.user.id).catch(() => []);
    if (tool && tool.refreshVoices) tool.refreshVoices();
  }

  const host = {
    ready, // (a guest's saved audio has been moved to this account: Text to Speech restores it after this)
    toast,
    ensureActive,
    ensureAccess,
    switchLanguage,
    ensurePocket,
    retryFast: async () => { S.fastError = ""; return (await bootFast()); },
    openTool(id) {
      S.tool = id;
      paintSide();
      paintHead();
      paintBody();
      if (toolOpen() && ((needsPocket() && !engine.ready) || (needsFast() && !phonon.isLoaded() && !S.fastError))) boot(); // each tool loads only what it needs
    },
  };

  function paintBody() {
    if (tool && tool.destroy) tool.destroy();
    tool = null;
    body.innerHTML = "";
    const t = currentTool();
    // a tool that needs a plan, opened by someone without one (and without premium trial characters left): the owner's offer card, if on
    if (t.id === "ctts" && !(ctx.plan && ctx.plan.active) && !(ctx.cloud && ctx.cloud.trial && ctx.cloud.trial.remaining > 0)) offerPopup("paid", "cloud_tts");

    if (t.id === "admin") {
      if (ctx.user && ctx.user.isAdmin) tool = mountAdmin(body, host);
      return;
    }
    // The cloud tools need no voice model on this device: they draw at once, for everyone (each explains what a plan adds).
    if (t.id === "ctts" || t.id === "cclone") {
      overlay.cancelLoading();
      tool = t.id === "ctts" ? mountCloudTts(body, host) : mountCloudClone(body, host);
      return;
    }
    if (guest && t.id !== "tts") {
      // a tool that needs an account: say why, in place (never a pop-up), and keep what they typed
      const trigger = t.id === "clone" ? "clone" : "save", c = promptCopy(trigger);
      body.innerHTML = `<div class="card locked">
        <div style="font-size:24px;font-weight:600;letter-spacing:-.03em">${esc(c.title)}</div>
        <p>${esc(c.text)}</p>
        <div style="margin-top:26px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
          <a class="btn-dark" href="#/login" id="gpGo">Create free account</a>
          <button class="btn-ghost" id="gpBack">Back to Text to Speech</button>
        </div>
      </div>`;
      promptShown(trigger);
      $("#gpGo").addEventListener("click", () => promptClicked(trigger, { text: S.text, voice: S.voice }));
      $("#gpBack").addEventListener("click", () => host.openTool("tts"));
      return;
    }
    if (!t.live) {
      body.innerHTML = soonBody(t.id);
      return;
    }
    // The Voice Editor opens in its own tab (it is free to open; what it does inside counts against the same allowances)
    if (t.id === "editor") {
      body.innerHTML = editorLaunchCard();
      body.querySelector("#launchEditor").addEventListener("click", launchEditor);
      return;
    }
    // The Voice Enhancer runs on its own small model and is free and unlimited for everyone signed in,
    // so it never waits for a plan or for the voice engine to load.
    if (t.id === "enh") {
      tool = mountEnhance(body, host);
      return;
    }
    if (!toolOpen(t.id)) {
      // (every tool is open to a signed-in account; this is only reached without one)
      body.innerHTML = lockedCard();
      $("#recheck")?.addEventListener("click", async () => {
        await ctx.refresh();
        if (canUse()) boot();
        else toast("Your plan isn’t active yet.");
        paintHead();
        paintBody();
      });
      return;
    }
    if ((!engine.ready && needsPocket()) || (needsFast() && !phonon.isLoaded() && !S.fastError)) return; // the loading screen is up; we'll be called again when it finishes
    tool = t.id === "tts" ? mountTts(body, host) : mountClone(body, host);
  }

  // ------------------------------------------------------------ the model
  async function bootEngine() {
    if (engine.ready) return true;
    overlay.loading(engine._pct || 0);
    try {
      await engine.start((p) => overlay.progress(p));
      await overlay.loaded();
      S.clone.language = engine.language;
      return true;
    } catch (e) {
      engine.terminate();
      if ((await overlay.error(friendly(e))) === "retry") return bootEngine();
      return false;
    }
  }

  /** Loads the Text to Speech voice model behind the loading screen (a real progress bar). False if the person gave up. */
  async function bootFast() {
    if (phonon.isLoaded("en")) { S.fastError = ""; overlay.cancelLoading(); return true; }
    overlay.loading(0);
    let best = 0;
    const show = (f, text) => { best = Math.max(best, f); overlay.progress(best, text); };
    // before the first byte arrives (the engine and the model's file list load first) the bar creeps forward, so it never looks stuck
    const creep = setInterval(() => { if (best < 0.06) show(best + 0.006, "Your model is loading…"); }, 250);
    try {
      await phonon.load({ lang: "en", onProgress: (p) => { const lp = loadProgress(p); show(lp.fraction, lp.text); } });
      clearInterval(creep);
      show(1, "Almost ready…");
      await overlay.loaded();
      S.fastError = "";
      return true;
    } catch (e) {
      clearInterval(creep);
      if ((await overlay.error(friendlyError(e))) === "retry") return bootFast();
      S.fastError = friendlyError(e);
      return false;
    }
  }

  async function boot() {
    if (booting || !canUse() || !toolOpen()) { overlay.cancelLoading(); return; }
    booting = true;
    try {
      await loadCloned();
      if (needsFast() && !S.fastError) { // Text to Speech: its voice model, then the screen (after a failure it is tried again on a fresh load, or with "Try again": not on every visit)
        await bootFast();
        if (alive) paintBody();
        if (alive) firstVisit();
        return;
      }
      if (!needsPocket() || needsFast()) { overlay.cancelLoading(); if (alive && !tool) paintBody(); return; } // (needsFast() here means it failed earlier: show the screen with its "Try again")
      const ok = await bootEngine();
      if (alive) paintBody();
      if (!ok && alive) toast("The voice engine didn’t start. Reload the page to try again.");
    } finally {
      booting = false;
    }
  }

  /** An account that has never generated anything gets a three-step guide to its first voiceover, once (skippable; see onboard.js). */
  let guided = false;
  async function firstVisit() {
    if (guided || guest || !ctx.onboarding || !ctx.onboarding.needed || S.tool !== "tts" || S.fastError || !tool) return;
    guided = true;
    ctx.onboarding.needed = false;
    if (carried) { api.post("/api/account/onboarding", { skipped: true }).catch(() => {}); return; } // their own script is already in the box
    const { startOnboarding, USE_CASES } = await import("./onboard.js");
    if (!alive) return;
    startOnboarding({
      onFinish({ useCase, voiceId, text, generate }) {
        if (!alive) return;
        const script = text || USE_CASES[USE_CASES.length - 1].script;
        if (voiceId) { addVoice(ctx.user.id, voiceId); S.voice = { kind: "builtin", engine: ENGINE_PHONON, name: voiceId }; }
        S.text = script;
        if (S.tool !== "tts") host.openTool("tts");
        if (tool && tool.setText) { tool.setText(script); tool.refresh(); if (generate && tool.generateNow) tool.generateNow(); }
      },
    });
  }

  /** The Text to Speech language: English uses the fast voices (nothing to load); another language loads the classic engine for it. */
  async function switchLanguage(lang) {
    if (lang === S.language) return true;
    const prev = S.language;
    S.language = lang;
    if (phononFirst()) return true;
    if (await ensurePocket(lang)) return true;
    S.language = prev;
    return false;
  }

  /** Makes sure the classic engine is loaded, in the given language (behind the loading screen). */
  async function ensurePocket(lang = S.language) {
    if (!engine.ready && !(await bootEngine())) return false;
    if (engine.language !== lang) return pocketSwitchLanguage(lang);
    return true;
  }

  async function pocketSwitchLanguage(lang) {
    if (lang === engine.language) return true;
    overlay.loading(0);
    try {
      await engine.setLanguage(lang, (p) => overlay.progress(p));
      await overlay.loaded();
      S.clone.language = engine.language;
      return true;
    } catch (e) {
      if ((await overlay.error(friendly(e))) === "retry") return pocketSwitchLanguage(lang);
      // A half-finished switch leaves the engine unusable — start fresh.
      engine.terminate();
      await bootEngine();
      if (alive) paintBody();
      return false;
    }
  }

  // ---------------------------------------------------------- plan lifecycle
  async function ensureActive() {
    if (guest) return false;
    await ctx.refresh();
    if (!ctx.user) {
      location.hash = "#/login";
      return false;
    }
    if (active()) return true;
    lockNow();
    return false;
  }

  /** Like ensureActive, but for Text to Speech: any signed-in account (free accounts within their weekly allowance). */
  async function ensureAccess() {
    if (guest) { // no account: today's tries (the server keeps the count)
      await refreshGuest();
      const gb = $("#planBadge");
      if (gb) gb.textContent = badge();
      return true;
    }
    await ctx.refresh();
    if (!ctx.user) {
      location.hash = "#/login";
      return false;
    }
    const b = $("#planBadge");
    if (b) b.textContent = badge();
    return true;
  }

  function lockNow(reason = "plan") {
    engine.terminate();
    phonon.dispose();
    overlay.hide();
    paintHead();
    paintBody();
    toast("Your plan has ended.");
  }

  async function check() {
    if (!alive || document.hidden) return;
    if (guest) { // signed in from another tab meanwhile? then this is their Studio now (what they typed is kept as a draft)
      await ctx.refresh();
      if (alive && ctx.user) location.reload();
      return;
    }
    const was = active();
    await ctx.refresh();
    if (!alive) return;
    if (!ctx.user) {
      location.hash = "#/login";
      return;
    }
    if (was && !active()) { // the plan ended: cloning locks, Text to Speech carries on as a free account
      paintHead(); paintBody(); toast("Your plan has ended. You can keep using 5,000 free characters a week.");
    } else if (!was && active()) {
      paintHead();
      paintBody();
      boot();
    } else {
      const b = $("#planBadge");
      if (b) b.textContent = badge();
    }
  }
  const onVisible = () => document.visibilityState === "visible" && check();
  document.addEventListener("visibilitychange", onVisible);
  if (!guest) poll = setInterval(check, POLL_MS);
  view.addEventListener("click", (e) => { if (e.target.closest("[data-sp-head]")) promptClicked("header", { text: S.text, voice: S.voice }); });

  // ------------------------------------------------------------------ events
  $("#sideList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tool]");
    if (!b || b.dataset.tool === S.tool) return;
    host.openTool(b.dataset.tool);
  });

  paintSide();
  paintHead();
  paintBody();
  loadCloned();
  boot();

  return {
    destroy() {
      alive = false;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      if (tool && tool.destroy) tool.destroy();
      // loading carries on in the background; just don't leave the screen up
      if (overlay.kind === "loading" || overlay.kind === "loaded" || overlay.kind === "error") overlay.hide(); // (an error screen must not stay up over the next page)
    },
  };
}
