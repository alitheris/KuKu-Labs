// tts.js — the Text to Speech tool.
import { engine, LANGUAGES } from "./engine.js";
import { S, MAX_CHARS, GRADS, CLONE_GRAD } from "./state.js";
import { mountResult, stopAllPlayback } from "./results.js";
import { SR, splitText, calmSettings, calmLabel, stretch, toInt16, wavBlob, peaks } from "./audio.js";
import { api, esc, toast } from "./api.js";
import { deleteVoice } from "./voice-store.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { mountModeBar } from "./cloud.js";

const words = (t) => (t.trim().match(/\S+/g) || []).length;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const langLabel = () => (LANGUAGES.find((l) => l.id === engine.language) || LANGUAGES[0]).label;
const MAX_RESULTS = 20;
const MAX_RESULT_BYTES = 400 * 1024 * 1024; // keep memory sane (a 10,000-character voice is ~40 MB)

// A generation can outlive the screen it started on (switch tools, come back).
// So the "what's on screen right now" registry lives at module level, and a
// running generation always updates whatever is currently mounted.
let liveViews = new Map();
let repaint = () => {};

// A free voice that hasn't been downloaded is lost when the page closes: warn before that.
let unloadGuard = false;
function guardUnload() {
  if (unloadGuard) return;
  unloadGuard = true;
  window.addEventListener("beforeunload", (e) => {
    if (S.results.some((r) => r.trial && r.status === "done" && !r.downloaded)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

const upgradeLine = () => {
  if (payEnabled()) return `To keep creating, <a href="#/buy">get the Monthly plan</a>: $10 for one month of unlimited on-device text to speech and voice cloning, 2 cloud generations a day and 30 voice enhancements.`;
  const href = contactHref();
  return `To keep creating, ${href ? `<a href="${href.replace(/"/g, "&quot;")}" target="_blank" rel="noopener">contact us</a> to` : "contact us to"} activate the Monthly plan: $10 for one month of unlimited on-device text to speech and voice cloning, 2 cloud generations a day and 30 voice enhancements.`;
};

export function mountTts(body, host, opts = {}) {
  const trial = opts.trial || null; // set while the person is making their one free voice
  const MAX = trial ? trial.maxChars : MAX_CHARS;
  body.innerHTML = `
  <div id="modebar"></div>
  <div class="sgrid">
    <div class="sg-main">
      <div class="card">
        ${trial ? `<div class="trial-banner"><b>Your free voice</b> — one generation, up to ${MAX.toLocaleString()} characters. It isn’t saved, so download it as soon as it’s ready.</div>` : ""}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><span class="lbl">Text</span><span id="cc" style="font-size:13px;color:#86868b">0 / ${MAX}</span></div>
        <textarea id="txt" class="inp" maxlength="${MAX}" style="min-height:200px" spellcheck="true"></textarea>
        <div class="lbl" style="margin-top:18px">Voice</div>
        <div id="voices" class="vgrid"></div>
        ${trial ? "" : `<div class="lbl" style="margin-top:24px">Cloned voices</div>
        <div id="cloned" class="vgrid"></div>`}
      </div>
      <div id="trialNote"></div>
    </div>
    <div class="sg-side">
      <div class="card" style="display:flex;flex-direction:column;gap:22px">
        <div class="lbl" style="font-size:15px">Settings</div>
        <div><div class="rowb"><span>Speed</span><span id="spv" class="rv"></span></div><input type="range" id="sp" min="0.5" max="2" step="0.1"></div>
        <div><div class="rowb"><span>Calmness</span><span id="cav" class="rv"></span></div><input type="range" id="ca" min="0" max="100" step="5"></div>
        <div><div class="lbl" style="margin-bottom:10px">Language</div><select id="lang" class="inp">${LANGUAGES.map((l) => `<option value="${l.id}">${l.label}</option>`).join("")}</select></div>
        <button class="act" id="go">Generate speech</button>
      </div>
    </div>
    <div class="sg-results" id="results"></div>
  </div>`;

  const $ = (id) => body.querySelector(id);
  // the On device | Cloud switch (the free voice is on device only: Cloud comes with the plan)
  const modeBar = mountModeBar($("#modebar"), "device", host, { locked: !!trial });
  const txt = $("#txt"), cc = $("#cc"), go = $("#go"), results = $("#results");
  txt.value = S.text;
  $("#sp").value = S.speed;
  $("#ca").value = S.calm;
  $("#lang").value = engine.language;

  // ------------------------------------------------------------------ voices
  function ensureVoice() {
    const sel = S.voice;
    const okBuiltin = sel && sel.kind === "builtin" && engine.voices.includes(sel.name);
    const okCloned = sel && sel.kind === "cloned" && S.cloned.some((v) => v.id === sel.id && v.language === engine.language);
    if (!okBuiltin && !okCloned) S.voice = engine.defaultVoice ? { kind: "builtin", name: engine.defaultVoice } : null;
  }

  function renderVoices() {
    ensureVoice();
    $("#voices").innerHTML = engine.voices
      .map((name, i) => {
        const on = S.voice && S.voice.kind === "builtin" && S.voice.name === name;
        return `<button class="voice ${on ? "on" : ""}" data-b="${esc(name)}"><span style="display:flex;align-items:center;gap:10px"><span class="dot" style="background:${GRADS[i % GRADS.length]}"></span><span style="font-size:15px;font-weight:600;color:#1d1d1f">${esc(cap(name))}</span></span><span style="display:block;margin-top:8px;font-size:12.5px;color:#86868b">${langLabel()}</span></button>`;
      })
      .join("");

    const mine = S.cloned.filter((v) => v.language === engine.language);
    if ($("#cloned")) $("#cloned").innerHTML = mine.length
      ? mine
          .map((v) => {
            const on = S.voice && S.voice.kind === "cloned" && S.voice.id === v.id;
            return `<div class="voice ${on ? "on" : ""}" role="button" tabindex="0" data-c="${esc(v.id)}"><button class="del" data-del="${esc(v.id)}" aria-label="Delete ${esc(v.name)}">✕</button><span style="display:flex;align-items:center;gap:10px;padding-right:16px"><span class="dot" style="background:${CLONE_GRAD}"></span><span style="font-size:15px;font-weight:600;color:#1d1d1f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.name)}</span></span><span style="display:block;margin-top:8px;font-size:12.5px;color:#86868b">Cloned · ${langLabel()}</span></div>`;
          })
          .join("")
      : `<div class="empty">Voices you clone appear here.</div>`;
  }

  body.addEventListener("click", async (e) => {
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
      S.voice = { kind: "builtin", name: b.dataset.b };
      return renderVoices();
    }
    const c = e.target.closest("[data-c]");
    if (c) {
      S.voice = { kind: "cloned", id: c.dataset.c };
      renderVoices();
    }
  });
  body.addEventListener("keydown", (e) => {
    const c = e.target.closest && e.target.closest("[data-c]");
    if (c && e.target === c && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      c.click();
    }
  });

  // ---------------------------------------------------------------- controls
  function paintControls() {
    cc.textContent = `${txt.value.length.toLocaleString()} / ${MAX}`;
    $("#spv").textContent = `${S.speed}×`;
    $("#cav").textContent = calmLabel(S.calm);
    const spent = !!(trial && S.trialDone);
    const ready = engine.ready && txt.value.trim().length > 0 && !S.busy && !spent;
    go.style.opacity = ready ? 1 : 0.4;
    go.disabled = spent;
    $("#lang").disabled = spent;
    go.textContent = S.busy ? "Working…" : spent ? "Free voice used" : trial ? "Generate my free voice" : "Generate speech";
  }
  txt.addEventListener("input", () => {
    S.text = txt.value;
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
    e.target.value = engine.language;
    if (ok) renderVoices();
    paintControls();
  });

  // ----------------------------------------------------------------- results
  liveViews = new Map();
  repaint = paintControls;
  S.results.forEach((r) => liveViews.set(r.id, mountResult(results, r)));

  function drop(r) {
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
  async function generate() {
    if (S.busy) return;
    const text = txt.value.trim();
    if (!text) return toast("Write something to generate first.");
    if (trial && S.trialDone) return toast("You’ve used your free voice.");
    if (trial && text.length > MAX) return toast(`Your free voice can be up to ${MAX.toLocaleString()} characters.`);
    if (!engine.ready) return toast("The model is still loading — one moment.");
    if (!S.voice) return toast("Choose a voice first.");
    if (trial && !confirm("This uses your one free voice, and it isn’t saved — you’ll download it right after. Continue?")) return;
    if (!(await host.ensureAccess())) return;

    const voice = S.voice;
    const saved = voice.kind === "cloned" ? S.cloned.find((v) => v.id === voice.id) : null;
    if (voice.kind === "cloned" && !saved) return toast("That cloned voice is no longer saved.");

    S.busy = true;
    paintControls();

    const r = {
      id: `g${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      status: "preparing",
      pct: 0,
      left: null,
      seed: Math.random() * 10,
      voiceLabel: saved ? saved.name : cap(voice.name),
      cancelled: false,
      view: null,
    };
    r.onCancel = () => {
      r.cancelled = true;
      engine.stop();
    };
    S.results.unshift(r);
    liveViews.set(r.id, mountResult(results, r, { prepend: true }));
    const cardEl = results.querySelector(`[data-id="${r.id}"]`);
    if (cardEl) cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });

    let wake = null;
    try { wake = await navigator.wakeLock?.request("screen"); } catch (e) {}

    try {
      if (saved) await engine.useSaved(saved);
      if (r.cancelled) throw new Error("cancelled");

      const chunks = splitText(text);
      const total = chunks.reduce((a, c) => a + c.length, 0);
      const K = calmSettings(S.calm);
      engine.setParams(K);
      const gap = new Int16Array(Math.round(SR * K.gap));
      const parts = [];
      let samples = 0, doneChars = 0, rawSec = 0, rawWords = 0, smoothLeft = null;
      const t0 = performance.now();
      r.status = "gen";
      refresh(r);

      for (let i = 0; i < chunks.length; i++) {
        if (r.cancelled) throw new Error("cancelled");
        const bufs = [];
        let produced = 0;
        const nat = rawSec > 0 ? rawWords / (rawSec / 60) : 160;
        const expected = Math.max(1, words(chunks[i]) / (nat / 60));

        await engine.generate(chunks[i], voice.kind === "cloned" ? "custom" : voice.name, (data) => {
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
        const out = toInt16(stretch(raw, Math.min(2, Math.max(0.5, S.speed))));
        parts.push(out);
        samples += out.length;
        if (i < chunks.length - 1) { parts.push(gap); samples += gap.length; }
        doneChars += chunks[i].length;
        r.pct = Math.max(r.pct, doneChars / total);
        refresh(r);
      }

      const { blob, seconds } = wavBlob(parts);
      r.blob = blob;
      r.url = URL.createObjectURL(blob);
      r.seconds = seconds;
      r.peaks = peaks(parts, 90);
      r.filename = `kuku-${r.voiceLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.wav`;
      r.pct = 1;
      r.status = "done";
      refresh(r);
      // tell the server it happened (just a count, for the Account page): never the text or the audio
      api.post("/api/usage/device", { id: r.id, chars: text.length, seconds: Math.round(seconds) }).catch(() => {});
      if (trial) {
        // That was the free voice: record it, show what to do next, and close the Studio's engine.
        r.trial = true;
        S.trialDone = true;
        guardUnload();
        showTrialNote();
        await host.finishTrial();
        paintControls();
      }
    } catch (err) {
      drop(r);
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

  function showTrialNote() {
    const el = $("#trialNote");
    if (!el) return;
    el.innerHTML = `<div class="card trial-done"><div class="lbl" style="font-size:15px">That was your free voice</div>
      <p class="acct-note" style="margin-top:10px"><b>Download it now</b> — free voices aren’t saved, and it will be gone when you leave this page. ${upgradeLine()}</p></div>`;
  }
  if (trial && S.trialDone) showTrialNote();

  renderVoices();
  paintControls();

  return {
    destroy() {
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


/** Shown once the free voice is used (or the account can't have one): the notice, plus the voice if it's still here. */
export function mountTrialUsed(body, host) {
  const mine = S.results.filter((r) => r.trial);
  body.innerHTML = `
  <div class="trial-wrap">
    <div class="card trial-done">
      <div style="font-size:22px;font-weight:600;letter-spacing:-.03em">${mine.length ? "That was your free voice" : "You’ve used your free voice"}</div>
      <p class="acct-note" style="margin-top:10px">${mine.some((r) => !r.downloaded) ? "<b>Download it now</b> — free voices aren’t saved, and it will be gone when you leave this page. " : ""}${upgradeLine()}</p>
    </div>
    <div class="trial-results" id="trialResults"></div>
  </div>`;
  const box = body.querySelector("#trialResults");
  liveViews = new Map();
  mine.forEach((r) => liveViews.set(r.id, mountResult(box, r)));
  return {
    destroy() {
      stopAllPlayback();
      liveViews.forEach((v) => v.detach());
      liveViews = new Map();
    },
  };
}
