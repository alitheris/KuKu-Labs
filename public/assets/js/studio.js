// studio.js — the Studio: sidebar, header, and whichever tool is open.
// Responsible for the "Your model is loading" screen, for locking the Studio
// when a plan isn't active, and for noticing a plan ending while it's open.
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { engine, DEFAULT_LANGUAGE, POCKET18 } from "./engine.js";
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

export function mount(view) {
  if (ownerId !== ctx.user.id) {
    resetForUser();
    if (S.language === POCKET18 && DEFAULT_LANGUAGE !== POCKET18) { S.language = DEFAULT_LANGUAGE; S.clone.language = DEFAULT_LANGUAGE; } // (POCKET18=off: the older English model for everything)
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
      <p>${lead} ${payEnabled() ? (ended ? "Subscribe again to continue" : "Subscribe to the Basic plan") : `Contact us to ${ended ? "continue" : "activate"} your plan`} — $10 a month, or $100 a year, for unlimited text to speech and voice cloning and 30 voice enhancements a month.</p>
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
  /** `offset` and `share`: where this model's part of the loading bar starts and how much of it there is (two models share ONE bar). */
  async function bootEngine({ offset = 0, share = 1 } = {}) {
    if (engine.ready) return true;
    overlay.loading(offset + share * (engine._pct || 0));
    try {
      await engine.start((p) => overlay.progress(offset + share * p));
      await overlay.loaded();
      S.clone.language = engine.language;
      return true;
    } catch (e) {
      engine.terminate();
      if ((await overlay.error(friendly(e))) === "retry") return bootEngine({ offset, share });
      return false;
    }
  }

  /** Loads the Text to Speech voice model behind the loading screen (a real progress bar). False if the person gave up. */
  async function bootFast({ share = 1, more = false } = {}) {
    if (phonon.isLoaded("en")) { S.fastError = ""; return true; }
    overlay.loading(0);
    let best = 0;
    try {
      await phonon.load({ lang: "en", onProgress: (p) => { if (p.total) { best = Math.max(best, Math.min(0.98, p.loaded / p.total)); overlay.progress(best * share); } } });
      if (!more) await overlay.loaded(); // (when the other model follows, the loading screen stays up)
      S.fastError = "";
      return true;
    } catch (e) {
      if ((await overlay.error(friendlyError(e))) === "retry") return bootFast({ share, more });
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
        // Both voice models download when the Studio opens, one after the other (never both starting at once: that is what runs phones out of memory):
        // the fast one for the library voices, then the Pocket TTS 18M model for the donated voices and for cloning. They share one loading bar.
        // (Only for accounts with an active plan: a free voice loads the new model when it is first used.)
        const both = DEFAULT_LANGUAGE === POCKET18 && !!(ctx.plan && ctx.plan.active) && !engine.ready;
        const phononNeeded = !phonon.isLoaded("en");
        const ok = await bootFast({ share: both && phononNeeded ? 0.3 : 1, more: both && phononNeeded });
        if (ok && both) await bootEngine(phononNeeded ? { offset: 0.3, share: 0.7 } : {});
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
