// home.js — makes the home page work (the markup is home-view.js). Everything it plays is real output of this site's own tools.
//   • the example at the top: press play to hear it; change the words and the same button takes them to the Studio, which reads them out at once
//   • the voices start loading as soon as somebody shows interest (types, or points at a button that leads to the Studio), never before
import { homeHtml } from "./home-view.js";
import { DEMOS } from "./home-demos.js";
import { FACTS } from "./site-facts.js";
import { paintPrices } from "./prices.js";
import { saveDraft } from "./guest.js";
import { warmUp, warmOnIntent } from "./preload.js";
import { fmtTime, toast } from "./api.js";
import { S } from "./state.js";
import { addVoice } from "./my-voices.js";
import { ctx } from "./ctx.js";

export function mount(view) {
  view.innerHTML = homeHtml(FACTS, { signedIn: ctx.isIn() });
  const $ = (s) => view.querySelector(s);
  const text = $("#demoText"), play = $("#demoPlay"), label = $("#demoLabel"), time = $("#demoTime"), hint = $("#demoHint");
  let cur = 0, owner = null; // owner: which player on the page is using the sound now

  // ---- one sound at a time
  const audio = new Audio();
  audio.preload = "none";
  const icon = (btn, on, words) => { btn.firstElementChild.textContent = on ? "❚❚" : "▶"; if (words) btn.lastElementChild.textContent = on ? "Pause" : words; };
  const paintBars = (box, p) => { const b = box.children, n = Math.round(b.length * p); for (let i = 0; i < b.length; i++) b[i].classList.toggle("on", i < n); };
  function toggle(o, src) {
    if (owner === o && !audio.paused) return audio.pause();
    if (owner !== o) { if (owner) { audio.pause(); owner.paint(false, 0); } owner = o; audio.src = src; }
    else if (audio.ended) audio.currentTime = 0;
    audio.play().catch((e) => {
      if (e.name === "AbortError") return; // paused (or another clip chosen) before it had begun: nothing went wrong
      o.paint(false, 0);
      toast("That clip couldn’t be played. Check your connection and try again.");
    });
  }
  const now = () => (audio.duration && !audio.ended ? audio.currentTime / audio.duration : 0); // (finished: back to the start)
  const repaint = () => owner && owner.paint(!audio.paused, now());
  let raf = 0;
  const tick = () => { repaint(); raf = audio.paused ? 0 : requestAnimationFrame(tick); };
  audio.addEventListener("play", () => { if (!raf) tick(); });
  audio.addEventListener("pause", repaint);
  audio.addEventListener("ended", () => { const o = owner; if (o) { o.paint(false, 0); if (o.ended) o.ended(); } });

  // ---- the example at the top
  const changed = () => text.value.trim() !== DEMOS[cur].text;
  const demo = {
    paint(on, p) { icon(play, on, changed() ? "Read my text" : "Play"); paintBars($("#demoBars"), p); time.textContent = p ? fmtTime(audio.currentTime) : fmtTime(DEMOS[cur].seconds); },
    ended() { hint.textContent = "Now write your own words in the box above, and hear them."; },
  };
  function choose(i, go) {
    cur = i;
    const d = DEMOS[i];
    if (owner === demo) { audio.pause(); owner = null; }
    text.value = d.text;
    view.querySelectorAll("[data-demo]").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
    $("#demoBars").innerHTML = d.peaks.map((h) => `<i style="height:${h}%"></i>`).join("");
    paintMode();
    if (go) toggle(demo, d.src);
  }
  function paintMode() {
    const mine = changed() && !!text.value.trim();
    $("#demo").classList.toggle("mine", mine);
    if (mine && owner === demo) { audio.pause(); owner = null; }
    if (owner !== demo) demo.paint(false, 0);
    label.textContent = mine ? "Read my text" : !audio.paused && owner === demo ? "Pause" : "Play";
    hint.textContent = mine ? `${DEMOS[cur].name} will read it in the Studio. You don’t need an account.` : "Click the text and write your own words to hear them.";
  }
  play.addEventListener("click", () => {
    if (!changed() || !text.value.trim()) { if (!text.value.trim()) choose(cur); return toggle(demo, DEMOS[cur].src); }
    const voice = pickVoice(DEMOS[cur].voice);
    saveDraft({ text: text.value.trim(), voice, go: true });
    location.hash = "#/studio";
  });
  text.addEventListener("input", paintMode);
  text.addEventListener("focus", () => { warmUp(); if (!changed()) text.select(); });

  // ---- the voices
  function pickVoice(id) { // it is kept in the person's studio, and chosen when the Studio opens
    addVoice((ctx.user && ctx.user.id) || "guest", id);
    S.tool = "tts";
    return (S.voice = S.picked = { kind: "builtin", engine: "neutts", name: id });
  }
  view.querySelectorAll(".hv").forEach((el) => {
    const btn = el.querySelector(".hv-play"), o = { paint(on, p) { icon(btn, on); el.classList.toggle("on", on); el.style.setProperty("--p", `${p * 100}%`); } };
    btn.addEventListener("click", () => toggle(o, el.dataset.src));
    el.querySelector(".hv-use").addEventListener("click", () => { pickVoice(el.querySelector(".hv-use").dataset.usevoice); location.hash = "#/studio"; });
  });

  // ---- the before-and-after players
  view.querySelectorAll(".hp[data-clip]").forEach((el) => {
    const btn = el.querySelector(".hp-play"), o = { paint(on, p) { icon(btn, on); paintBars(el.querySelector(".hp-bars"), p); } };
    btn.addEventListener("click", () => toggle(o, el.dataset.src));
  });
  const ab = $("#ab"), abPlay = $("#abPlay");
  let side = "before";
  const abo = { paint(on, p) { icon(abPlay, on, "Play"); paintBars(ab.querySelector(`[data-for=${side}]`), p); }, ended() { if (side === "before") pick("after"); } };
  function pick(s) {
    side = s;
    ab.dataset.side = s;
    ab.querySelectorAll("[data-ab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ab === s)));
    if (owner !== abo) return;
    const at = audio.ended ? 0 : audio.currentTime, on = !audio.paused; // the same moment, in the other version
    audio.src = ab.dataset[s];
    audio.addEventListener("loadedmetadata", () => { audio.currentTime = at; if (on) audio.play().catch(() => {}); }, { once: true });
    audio.load();
  }
  ab.dataset.side = side;
  ab.addEventListener("click", (e) => { const b = e.target.closest("[data-ab]"); if (b && b.dataset.ab !== side) pick(b.dataset.ab); });
  abPlay.addEventListener("click", () => toggle(abo, ab.dataset[side]));

  view.addEventListener("click", (e) => { const b = e.target.closest("[data-demo]"); if (b) choose(+b.dataset.demo, true); });
  const off = warmOnIntent(view, "[data-cta], #demoText, .hv-use");
  paintPrices(view);
  window.kukuHome = true;
  const early = window.kukuReady ? window.kukuReady() : null; // a button pressed before this script had arrived
  if (early != null) { const b = view.querySelectorAll("button")[early]; if (b) b.click(); }

  return {
    // the sign-in answer arrives after the page is already on screen: only the words that depend on it change
    refresh() {
      paintPrices(view);
      view.querySelectorAll("[data-cta]").forEach((a) => (a.textContent = ctx.user ? "Open Studio" : "Start free"));
    },
    destroy() { off(); audio.pause(); audio.removeAttribute("src"); if (raf) cancelAnimationFrame(raf); },
  };
}
