// onboard.js — the first visit to the Studio: three short steps that end with the person's first voiceover.
//
// Shown once, only to an account that has never generated anything (the server says so: /api/me → onboarding.needed), and only after
// the voice model has loaded, so pressing Generate at the end starts at once. It can be skipped at any step (the button, or Escape):
// the Studio then opens with the same script and voice filled in, so nothing is lost by skipping.
//   1. What are you making?   → kept on the account (server/routes/account.js): it picks the script and the three voices below
//   2. Pick a voice           → three to start with, each with its own sample
//   3. Hear your first voiceover → a short script for that use, ready to edit, and one button
import { api, esc } from "./api.js";
import { voiceById } from "./voice-catalog.js";
import { describeVoice } from "./voices.js";
import { STARTER } from "./my-voices.js";
import { toggleSample, onSampleState, sampleState, stopSample } from "./voice-sample.js";

// STARTER is: the two main voices (Amelia, Oscar), then two US women, two US men, two UK women, two UK men. Each use starts with a main voice and
// two others.
export const USE_CASES = [
  { id: "youtube", label: "YouTube video", voices: [1, 0, 9], script: "Most people give up a new habit in the second week, and it has nothing to do with willpower. In the next five minutes, I’ll show you the one change that makes it stick." },
  { id: "shorts", label: "Shorts, Reels or TikTok", voices: [0, 5, 6], script: "Your phone has had this trick for years, and almost nobody uses it. Hold the space bar, and watch what happens to your cursor." },
  { id: "podcast", label: "Podcast", voices: [1, 3, 8], script: "Welcome back to the show. Today we’re talking about why the best ideas usually arrive when you stop looking for them." },
  { id: "audiobook", label: "Audiobook", voices: [1, 7, 4], script: "The house at the end of Marlow Lane had been empty for eleven years. So when a light came on in the upstairs window, the whole street noticed." },
  { id: "ads", label: "Ads", voices: [0, 4, 6], script: "Your morning coffee shouldn’t take longer than your shower. Meet the kettle that boils in forty seconds." },
  { id: "course", label: "Course or lesson", voices: [0, 8, 5], script: "In this lesson, we’ll cover the three rules of a balanced budget. By the end, you’ll be able to build your own in under ten minutes." },
  { id: "testing", label: "Just testing", voices: [0, 1, 2], script: "Hello. This is a quick test of how this voice sounds with my own words." },
];
const byId = (id) => USE_CASES.find((u) => u.id === id) || USE_CASES[USE_CASES.length - 1];

/**
 * Opens the guide. `onFinish({ useCase, voiceId, text, generate })` is called once, when it closes: generate is true when the person
 * pressed Generate at the end, false when they skipped (the script and voice are filled in either way).
 */
export function startOnboarding({ onFinish }) {
  const startedAt = Date.now();
  let step = 1, use = null, voiceId = null, closed = false;
  const el = document.createElement("div");
  el.className = "ob";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-labelledby", "obTitle");
  document.body.appendChild(el);
  const before = document.activeElement;

  const voices = () => byId(use).voices.map((i) => voiceById(STARTER[i])).filter(Boolean);
  function paint() {
    const dots = `<div class="ob-dots" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i === step ? "on" : ""}"></i>`).join("")}</div>`;
    const head = (title, sub) => `${dots}<p class="ob-step">Step ${step} of 3</p><h2 id="obTitle" tabindex="-1">${title}</h2>${sub ? `<p class="ob-sub">${sub}</p>` : ""}`;
    let inner = "";
    if (step === 1) {
      inner = `${head("What are you making?", "It picks a starting script and three voices for you. You can change everything afterwards.")}
        <div class="ob-uses">${USE_CASES.map((u) => `<button type="button" class="ob-use" data-use="${u.id}">${esc(u.label)}</button>`).join("")}</div>`;
    } else if (step === 2) {
      const st = sampleState();
      inner = `${head("Pick a voice", "Three to start with. There are many more in the Voice Library.")}
        <div class="ob-voices">${voices().map((v) => `<div class="ob-voice"><div><b>${esc(v.name)}</b><span>${esc(describeVoice(v))}</span></div>
          <div class="ob-vacts"><button type="button" class="pillbtn" data-ob-smp="${esc(v.id)}">${st.id === v.id && st.state === "playing" ? "❚❚ Pause" : st.id === v.id && st.state === "loading" ? "Loading…" : "▶ Hear sample"}</button><button type="button" class="pillbtn dark" data-ob-pick="${esc(v.id)}">Choose ${esc(v.name)}</button></div></div>`).join("")}</div>
        <button type="button" class="linkbtn ob-back" data-ob-back>Back</button>`;
    } else {
      const v = voiceById(voiceId);
      inner = `${head("Hear your first voiceover", `Read by ${esc(v ? v.name : "your voice")}. Change the words if you like, then press the button.`)}
        <label class="lbl" for="obText">Your script</label>
        <textarea id="obText" class="inp ob-text" maxlength="500" spellcheck="true">${esc(byId(use).script)}</textarea>
        <button type="button" class="act" data-ob-go>Generate speech</button>
        <button type="button" class="linkbtn ob-back" data-ob-back>Back</button>`;
    }
    el.innerHTML = `<div class="ob-card">${inner}<button type="button" class="ob-skip" data-ob-skip>Skip, take me to the Studio</button></div>`;
    const h = el.querySelector("#obTitle");
    if (h) h.focus({ preventScroll: true });
  }

  function close(generate) {
    if (closed) return;
    closed = true;
    stopSample();
    off();
    document.removeEventListener("keydown", onKey, true);
    const text = (el.querySelector("#obText") && el.querySelector("#obText").value.trim()) || byId(use).script;
    el.remove();
    if (before && before.focus) { try { before.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    api.post("/api/account/onboarding", generate ? { useCase: byId(use).id, voiceId, seconds } : { skipped: true, useCase: use || undefined }).catch(() => {});
    onFinish({ useCase: use, voiceId, text, generate, seconds });
  }
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); close(false); return; }
    if (e.key !== "Tab") return; // keep the keyboard inside the guide while it is open
    const f = [...el.querySelectorAll("button, textarea, [tabindex]:not([tabindex='-1'])")];
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }
  el.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-ob-skip]")) return close(false);
    if (t.closest("[data-ob-back]")) { stopSample(); step = Math.max(1, step - 1); return paint(); }
    const u = t.closest("[data-use]");
    if (u) { use = u.dataset.use; step = 2; return paint(); }
    const s = t.closest("[data-ob-smp]");
    if (s) { const v = voiceById(s.dataset.obSmp); if (v) toggleSample(v); return; }
    const p = t.closest("[data-ob-pick]");
    if (p) { stopSample(); voiceId = p.dataset.obPick; step = 3; return paint(); }
    if (t.closest("[data-ob-go]")) return close(true);
  });
  const off = onSampleState(() => { if (step === 2 && !closed) paint(); });
  document.addEventListener("keydown", onKey, true);
  paint();
  return { close: () => close(false) };
}
