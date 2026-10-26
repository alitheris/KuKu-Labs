// studio.js — the Studio: sidebar, header, and whichever tool is open.
// Responsible for the "Your model is loading" screen, for locking the Studio
// when a plan isn't active, and for noticing a plan ending while it's open.
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { engine } from "./engine.js";
import { overlay } from "./overlay.js";
import { api, esc, toast } from "./api.js";
import { S, TOOLS, resetForUser } from "./state.js";
import { listVoices } from "./voice-store.js";
import { phonon, friendlyError } from "./phonon.js";
import { mountTts, mountTrialUsed } from "./tts.js";
import { mountClone } from "./clone.js";
import { mount as mountEnhance } from "./enhance.js";
import { soonBody } from "./soon.js";
import { mountAdmin } from "./admin.js";

let ownerId = null; // whose state S currently holds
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
    <p class="acct-note" style="margin:16px 0 0">${ctx.plan && ctx.plan.active ? "Your plan: unlimited voice generation, and up to 40 enhancements a month (the ones you don’t use in the Voice Enhancer can be used here)." : "Free: edit and export as much as you like. Generating and enhancing use your free allowance (your one free voice, and 5 enhancements a month). <a href=\"#/buy\">Basic</a> makes generation unlimited."}</p>
  </div>`;
}
/** Opens the Voice Editor in a new tab. The logo sound plays here, from the click (a new tab may not play sound by itself). */
async function launchEditor() {
  try { const { introSound } = await import("./brand-intro.js"); introSound({ delay: 0.25 }); } catch (e) { /* no sound: fine */ }
  const w = window.open("/editor", "_blank");
  if (!w) location.href = "/editor"; // a pop-up blocker: open it here instead
}

export function mount(view) {
  if (ownerId !== ctx.user.id) {
    resetForUser();
    ownerId = ctx.user.id;
  }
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
  // The free voice: available → started (claimed, engine delivered for an hour) → used.
  const trialState = () => (ctx.trial && ctx.trial.state) || "unavailable";
  const canUse = () => active() || trialState() === "started"; // may this account load the engine now?
  const currentTool = () => (S.tool === "admin" ? { id: "admin", label: "Admin", desc: "Activate and continue people’s plans." } : TOOLS.find((t) => t.id === S.tool) || TOOLS[0]);

  // ------------------------------------------------------------------ chrome
  function paintSide() {
    const items = TOOLS.map((t) => {
      const b = `<button class="tool ${S.tool === t.id ? "on" : ""}" data-tool="${t.id}"><span class="ico"></span>${t.label}${t.live ? "" : `<span class="soon">Soon</span>`}</button>`;
      // the Voice Library is its own page (a link, not a tool inside the Studio): it sits right after Text to Speech's neighbours
      return t.id === "clone" ? b + `<a class="tool" href="#/voices"><span class="ico"></span>Voice Library</a>` : b;
    }).join("");
    const admin = ctx.user.isAdmin ? `<div class="side-sep"></div><button class="tool ${S.tool === "admin" ? "on" : ""}" data-tool="admin"><span class="ico"></span>Admin</button>` : "";
    $("#sideList").innerHTML = items + admin;
  }

  function badge() {
    const p = ctx.plan;
    if (p && p.active) return `Active · ${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} left`;
    if (p && p.everActive) return "Plan ended";
    if (trialState() === "available") return "Free voice available";
    if (trialState() === "started") return "Free voice in progress";
    return "No active plan";
  }

  function paintHead() {
    const t = currentTool();
    const soon = t.id !== "admin" && !t.live;
    $("#head").innerHTML = `
      <div><div class="crumb">Studio / ${t.label}</div><h1>${t.label}</h1><p>${t.desc}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${soon ? `<span class="badge">Coming soon</span>` : ""}<span class="badge" id="planBadge">${badge()}</span></div>`;
  }

  function lockedCard() {
    const href = contactHref();
    const ended = ctx.plan && ctx.plan.everActive;
    const lead = ended ? "Your subscription has ended." : trialState() === "used" ? "You’ve used your free voice." : "Your account is ready.";
    return `<div class="card locked">
      <div style="font-size:24px;font-weight:600;letter-spacing:-.03em">Your plan isn’t active</div>
      <p>${lead} ${payEnabled() ? (ended ? "Subscribe again to continue" : "Subscribe to the Basic plan") : `Contact us to ${ended ? "continue" : "activate"} your plan`} — $10 a month, or $100 a year, for unlimited text to speech and voice cloning and 40 audio enhancements a month.</p>
      <div style="margin-top:26px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        ${payEnabled() ? `<a class="btn-dark" href="#/buy">${ended ? "Subscribe again" : "Subscribe to the Basic plan"}</a>` : ""}
        ${href ? `<a class="${payEnabled() ? "btn-ghost" : "btn-dark"}" href="${esc(href)}" target="_blank" rel="noopener">${payEnabled() ? "Questions? Contact us" : "Contact us"}</a>` : ""}
        <button class="btn-ghost" id="recheck">Check again</button>
      </div>
      <div style="margin-top:16px;font-size:13px;color:#86868b">Signed in as ${esc(ctx.user.email)}</div>
    </div>`;
  }

  function trialOfferCard() {
    const href = contactHref();
    const max = ((ctx.trial && ctx.trial.maxChars) || 5000).toLocaleString();
    return `<div class="card locked">
      <span class="trial-pill">Free</span>
      <div style="font-size:24px;font-weight:600;letter-spacing:-.03em">Make your free voice</div>
      <p>Your account includes <b>one free voice</b>: a single Text to Speech generation of up to ${max} characters. It isn’t saved, so you’ll download it as soon as it’s ready.</p>
      <div style="margin-top:26px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn-dark" id="startTrial">Start my free voice</button></div>
      <div class="trial-more">Want unlimited voices and voice cloning?${payEnabled() ? ` <a href="#/buy">Get the Basic plan</a> —` : href ? ` <a href="${esc(href)}" target="_blank" rel="noopener">Contact us</a> —` : ""} $10 a month, or $100 a year.</div>
    </div>`;
  }

  async function startTrial() {
    const b = $("#startTrial");
    if (b) b.disabled = true;
    try {
      const { trial } = await api.post("/api/trial/claim");
      ctx.trial = trial;
      paintHead();
      boot(); // loads the model behind the loading screen, then draws the Studio
    } catch (e) {
      toast(e.message);
      await ctx.refresh();
      paintHead();
      paintBody();
    }
  }

  // -------------------------------------------------------------------- body
  // The fast built-in voices (Phonon) need no model up front. The classic engine, which speaks cloned voices (and built-in voices in other
  // languages), is loaded only when something actually needs it: the Clone tool, a cloned voice being generated, or another language.
  const phononFirst = () => phonon.supported() && !S.phononOff; // library voices carry their own language: the fast engine serves them all
  const needsPocket = () => S.tool === "clone" || (S.tool === "tts" && !phononFirst());
  const needsFast = () => S.tool === "tts" && phononFirst();
  async function loadCloned() {
    S.cloned = await listVoices(ctx.user.id).catch(() => []);
    if (tool && tool.refreshVoices) tool.refreshVoices();
  }

  const host = {
    toast,
    ensureActive,
    ensureAccess,
    finishTrial,
    switchLanguage,
    ensurePocket,
    retryFast: async () => { S.fastError = ""; return (await bootFast()); },
    openTool(id) {
      S.tool = id;
      paintSide();
      paintHead();
      paintBody();
      if (active() && ((needsPocket() && !engine.ready) || (needsFast() && !phonon.isLoaded() && !S.fastError))) boot(); // each tool loads only what it needs
    },
  };

  function paintBody() {
    if (tool && tool.destroy) tool.destroy();
    tool = null;
    body.innerHTML = "";
    const t = currentTool();

    if (t.id === "admin") {
      if (ctx.user.isAdmin) tool = mountAdmin(body, host);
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
    // The Voice Enhancer runs on its own small model and has its own monthly allowance (free for everyone
    // signed in, bigger with a plan), so it never waits for a plan or for the voice engine to load.
    if (t.id === "enh") {
      tool = mountEnhance(body, host);
      return;
    }
    if (!active()) {
      // No plan. Text to Speech may still be open to the one free voice.
      if (t.id === "tts") {
        const ts = trialState();
        if (ts === "available") {
          body.innerHTML = trialOfferCard();
          $("#startTrial")?.addEventListener("click", startTrial);
          return;
        }
        if (ts === "started") {
          if ((!engine.ready && needsPocket()) || (needsFast() && !phonon.isLoaded() && !S.fastError)) return; // the loading screen is up; we'll be called again
          tool = mountTts(body, host, { trial: ctx.trial });
          return;
        }
        if (ts === "used" && (S.results.some((r) => r.trial) || S.trialDone)) {
          tool = mountTrialUsed(body, host); // the voice is still here: keep it in reach
          return;
        }
      }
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
    if (phonon.isLoaded("en")) { S.fastError = ""; return true; }
    overlay.loading(0);
    let best = 0;
    try {
      await phonon.load({ lang: "en", onProgress: (p) => { if (p.total) { best = Math.max(best, Math.min(0.98, p.loaded / p.total)); overlay.progress(best); } } });
      await overlay.loaded();
      S.fastError = "";
      return true;
    } catch (e) {
      if ((await overlay.error(friendlyError(e))) === "retry") return bootFast();
      S.fastError = friendlyError(e);
      return false;
    }
  }

  async function boot() {
    if (booting || !canUse()) return;
    booting = true;
    try {
      await loadCloned();
      if (needsFast() && !S.fastError) { // Text to Speech: its voice model, then the screen (after a failure it is tried again on a fresh load, or with "Try again": not on every visit)
        await bootFast();
        if (alive) paintBody();
        return;
      }
      if (!needsPocket() || needsFast()) { if (alive && !tool) paintBody(); return; } // (needsFast() here means it failed earlier: show the screen with its "Try again")
      const ok = await bootEngine();
      if (alive) paintBody();
      if (!ok && alive) toast("The voice engine didn’t start. Reload the page to try again.");
    } finally {
      booting = false;
    }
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
    await ctx.refresh();
    if (!ctx.user) {
      location.hash = "#/login";
      return false;
    }
    if (active()) return true;
    lockNow();
    return false;
  }

  /** Like ensureActive, but a free voice in progress counts too (used by Text to Speech). */
  async function ensureAccess() {
    await ctx.refresh();
    if (!ctx.user) {
      location.hash = "#/login";
      return false;
    }
    if (canUse()) return true;
    lockNow(trialState() === "used" ? "trial" : "plan");
    return false;
  }

  /** The free voice has been made: tell the server (closing the window for good) and free the model. */
  async function finishTrial() {
    try {
      await api.post("/api/trial/finish");
    } catch (e) {
      // If this fails, the one-hour window still runs out by itself.
    }
    await ctx.refresh();
    engine.terminate();
    phonon.dispose(); // the free voice is made: free the fast engine's memory too
    if (alive) paintHead();
  }

  function lockNow(reason = "plan") {
    engine.terminate();
    phonon.dispose();
    overlay.hide();
    paintHead();
    paintBody();
    toast(reason === "trial" ? "Your free voice has ended." : "Your plan has ended.");
  }

  async function check() {
    if (!alive || document.hidden) return;
    const was = canUse();
    const wasTrial = !active() && trialState() === "started";
    await ctx.refresh();
    if (!alive) return;
    if (!ctx.user) {
      location.hash = "#/login";
      return;
    }
    if (was && !canUse()) lockNow(wasTrial ? "trial" : "plan");
    else if (!was && canUse()) {
      paintHead();
      boot();
    } else {
      const b = $("#planBadge");
      if (b) b.textContent = badge();
    }
  }
  const onVisible = () => document.visibilityState === "visible" && check();
  document.addEventListener("visibilitychange", onVisible);
  poll = setInterval(check, POLL_MS);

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
