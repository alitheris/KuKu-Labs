// brand-intro.js — the KUKU Labs logo animation: the bar draws in, the four wings fly in and lock, a soft burst, then the wordmark.
// Used as the Voice Editor's loading screen and as the welcome after a new account is made. Pure SVG + the Web Animations API (a few KB,
// sharp at any size), and its sound is made live with the Web Audio API (no audio file to download).
//
// Browsers only allow sound after the visitor has clicked something on the page, so introSound() is called from a click when there is one
// (the "Launch my studio" button). Without a click the animation simply plays silently. Reduced motion: the final frame, no movement, no sound.

const VIEWBOX = "-12 -12 789 869";
const PIECES = [ // the five shapes of the mark (the same geometry as logo.js), each with where it flies in from
  { d: "M273 0L492 0L492 845L273 845Z", bar: true },
  { d: "M107 142L240 259L240 477L0 265Z", from: [-150, -120, -38] },
  { d: "M658 143L763 262L524 474L524 260Z", from: [150, -120, 38] },
  { d: "M240 511L240 724L106 842L1 722Z", from: [-150, 120, 38] },
  { d: "M524 509L765 721L658 843L524 726Z", from: [150, 120, -38] },
];
const SPRING = "cubic-bezier(.2,1.35,.35,1)"; // a gentle overshoot, like something settling into place
const OUT = "cubic-bezier(.16,1,.3,1)";
const LOCK_AT = 1180; // ms: when the last wing locks (the burst and the chime)
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ------------------------------------------------------------------------------------------------ sound
let audio = null;
function ctxForSound() {
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
  if (audio.state === "suspended") audio.resume().catch(() => {});
  return audio;
}
/** A short room reverb, generated (decaying noise), so the chime has air around it. */
function reverb(ac, seconds = 2.2) {
  const n = Math.floor(ac.sampleRate * seconds), b = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
  const conv = ac.createConvolver(); conv.buffer = b; return conv;
}
/**
 * The intro's sound: a soft air sweep as the pieces fly in, four quiet clicks as they lock, then a warm two-note chime.
 * `delay` (seconds) lines it up with an animation that starts a little later (for example in a tab that is still opening).
 */
export function introSound({ delay = 0, volume = 0.9 } = {}) {
  if (reduced()) return;
  const ac = ctxForSound();
  if (!ac) return;
  const t0 = ac.currentTime + 0.03 + delay;
  const master = ac.createGain(); master.gain.value = volume;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
  master.connect(comp).connect(ac.destination);
  const wet = ac.createGain(); wet.gain.value = 0.32; const rv = reverb(ac); wet.connect(rv).connect(master);

  // 1. the air sweep (filtered noise, rising)
  const nlen = Math.floor(ac.sampleRate * 1.3), nb = ac.createBuffer(1, nlen, ac.sampleRate), nd = nb.getChannelData(0);
  for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;
  const noise = ac.createBufferSource(); noise.buffer = nb;
  const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(380, t0); bp.frequency.exponentialRampToValueAtTime(3200, t0 + 1.1);
  const ng = ac.createGain(); ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.05, t0 + 0.7); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.25);
  noise.connect(bp).connect(ng); ng.connect(master); ng.connect(wet);
  noise.start(t0); noise.stop(t0 + 1.3);

  // 2. the wings locking: four soft, woody clicks
  [0.86, 0.93, 1.0, 1.07].forEach((at, i) => {
    const o = ac.createOscillator(), g = ac.createGain(), t = t0 + at;
    o.type = "sine"; o.frequency.setValueAtTime(1500 + i * 90, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.05);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g); g.connect(master); g.connect(wet); o.start(t); o.stop(t + 0.08);
  });

  // 3. the chime: E5 + B5 (a fifth), each with soft bell partials, and a low warm body underneath
  const tc = t0 + LOCK_AT / 1000;
  [[659.25, 0.07, 0], [987.77, 0.05, 0.06]].forEach(([f, amp, off]) => {
    [[1, 1], [2.01, 0.28], [3.98, 0.08]].forEach(([mult, rel]) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = tc + off;
      o.type = "sine"; o.frequency.value = f * mult;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp * rel, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4 / mult);
      o.connect(g); g.connect(master); g.connect(wet); o.start(t); o.stop(t + 2.6);
    });
  });
  const body = ac.createOscillator(), bg = ac.createGain();
  body.type = "sine"; body.frequency.setValueAtTime(196, tc); body.frequency.exponentialRampToValueAtTime(165, tc + 0.5);
  bg.gain.setValueAtTime(0.0001, tc); bg.gain.exponentialRampToValueAtTime(0.06, tc + 0.02); bg.gain.exponentialRampToValueAtTime(0.0001, tc + 0.9);
  body.connect(bg).connect(master); body.start(tc); body.stop(tc + 1);
}

/** A single soft confirmation chime (for a button press). */
export function chime() {
  if (reduced()) return;
  const ac = ctxForSound();
  if (!ac) return;
  const t = ac.currentTime + 0.02, out = ac.createGain(); out.gain.value = 0.8; out.connect(ac.destination);
  [[880, 0.05], [1318.5, 0.035]].forEach(([f, a], i) => {
    const o = ac.createOscillator(), g = ac.createGain(), s = t + i * 0.05;
    o.type = "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(a, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.9);
    o.connect(g).connect(out); o.start(s); o.stop(s + 1);
  });
}

// ------------------------------------------------------------------------------------------------ the animation
/**
 * Plays the intro over the whole page.
 *   mode "loading": shows `subtitle` and a progress bar (setProgress(0…1)) until `until` settles, then fades away.
 *   mode "welcome": shows `title` / `subtitle` and a "Start creating" button; closes on the button, Escape or after `autoClose` ms.
 * Returns { done: Promise, setProgress(p), setSubtitle(text), close() }.
 */
export function playIntro({ mode = "loading", title = "KUKU Labs", subtitle = "", until = null, sound = false, autoClose = 6500, cta = "Start creating" } = {}) {
  const el = document.createElement("div");
  el.className = "bi";
  el.setAttribute("role", mode === "welcome" ? "dialog" : "status");
  el.setAttribute("aria-label", mode === "welcome" ? title : "Loading");
  el.innerHTML = `
    <div class="bi-stage">
      <div class="bi-disc"></div>
      <svg class="bi-ring" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="98"/></svg>
      <div class="bi-rays" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<i style="--a:${i * 30}deg"></i>`).join("")}</div>
      <svg class="bi-mark" viewBox="${VIEWBOX}" aria-hidden="true">${PIECES.map((p) => `<path d="${p.d}"/>`).join("")}</svg>
    </div>
    <div class="bi-word">${esc(title)}</div>
    <div class="bi-sub">${esc(subtitle)}</div>
    <div class="bi-extra">${mode === "welcome" ? `<button class="bi-cta" type="button">${esc(cta)}</button>` : `<div class="bi-bar"><i></i></div>`}</div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s), paths = [...el.querySelectorAll(".bi-mark path")];
  let closed = false, resolveDone;
  const done = new Promise((r) => (resolveDone = r));
  const anim = (node, frames, opts) => (node.animate ? node.animate(frames, { fill: "both", ...opts }) : null);

  if (sound) introSound();
  if (reduced()) {
    el.classList.add("bi-static");
  } else {
    anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    anim($(".bi-disc"), [{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "scale(1)" }], { duration: 900, delay: 120, easing: OUT });
    anim($(".bi-ring circle"), [{ strokeDashoffset: 616, opacity: 0.9 }, { strokeDashoffset: 0, opacity: 0.9 }], { duration: 1000, delay: 160, easing: "cubic-bezier(.65,0,.35,1)" });
    // the bar: a thin horizontal line that turns upright and grows into the bar (as in the original film)
    anim(paths[0], [{ transform: "rotate(-90deg) scale(.06,.55)", opacity: 0 }, { transform: "rotate(-90deg) scale(.06,.55)", opacity: 1, offset: 0.15 }, { transform: "rotate(0deg) scale(1)", opacity: 1 }], { duration: 900, delay: 60, easing: SPRING });
    // the wings fly in, one after another, and settle with a little overshoot
    paths.slice(1).forEach((p, i) => {
      const [x, y, r] = PIECES[i + 1].from;
      anim(p, [{ transform: `translate(${x}%, ${y}%) rotate(${r}deg) scale(.6)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 760, delay: 420 + i * 70, easing: SPRING });
    });
    // the lock: a soft pulse, the rays burst out, the circle steps back
    anim($(".bi-mark"), [{ transform: "scale(1)" }, { transform: "scale(1.07)", offset: 0.35 }, { transform: "scale(1)" }], { duration: 520, delay: LOCK_AT - 60, easing: "cubic-bezier(.3,0,.2,1)" });
    el.querySelectorAll(".bi-rays i").forEach((r, i) => anim(r, [{ opacity: 0, transform: "rotate(var(--a)) translateY(-58px) scaleY(.2)" }, { opacity: 1, transform: "rotate(var(--a)) translateY(-86px) scaleY(1)", offset: 0.35 }, { opacity: 0, transform: "rotate(var(--a)) translateY(-112px) scaleY(.3)" }], { duration: 700, delay: LOCK_AT + (i % 2) * 30, easing: OUT }));
    anim($(".bi-ring"), [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.18)" }], { duration: 700, delay: LOCK_AT + 40, easing: OUT });
    anim($(".bi-disc"), [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.86)" }], { duration: 650, delay: LOCK_AT + 120, easing: OUT, fill: "forwards" }); // (forwards only: it must not cover the fade-in before it starts)
    // the mark rises a little and the wordmark arrives underneath it
    anim($(".bi-stage"), [{ transform: "translateY(0) scale(1)" }, { transform: "translateY(-26px) scale(.8)" }], { duration: 850, delay: LOCK_AT + 300, easing: OUT });
    anim($(".bi-word"), [{ opacity: 0, transform: "translateY(16px)", filter: "blur(8px)", letterSpacing: ".18em" }, { opacity: 1, transform: "none", filter: "blur(0)", letterSpacing: "-.03em" }], { duration: 950, delay: LOCK_AT + 380, easing: OUT });
    anim($(".bi-sub"), [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 800, delay: LOCK_AT + 700, easing: OUT });
    anim($(".bi-extra"), [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 800, delay: LOCK_AT + 850, easing: OUT });
  }

  const introDone = new Promise((r) => setTimeout(r, reduced() ? 0 : LOCK_AT + 1300));
  function close() {
    if (closed) return;
    closed = true;
    const fade = anim(el, [{ opacity: 1, transform: "scale(1)", filter: "blur(0)" }, { opacity: 0, transform: "scale(1.03)", filter: "blur(6px)" }], { duration: reduced() ? 1 : 520, easing: "cubic-bezier(.4,0,.2,1)" });
    const end = () => { el.remove(); resolveDone(); };
    if (fade) fade.onfinish = end; else end();
  }
  if (mode === "welcome") {
    const btn = $(".bi-cta");
    btn.addEventListener("click", () => { chime(); close(); });
    const onKey = (e) => { if (e.key === "Escape") { document.removeEventListener("keydown", onKey); close(); } };
    document.addEventListener("keydown", onKey);
    introDone.then(() => { if (!closed) btn.focus({ preventScroll: true }); });
    if (autoClose) setTimeout(close, autoClose);
  } else {
    Promise.all([introDone, Promise.resolve(until).catch(() => {})]).then(close);
  }
  return {
    done,
    close,
    setProgress(p) { const bar = $(".bi-bar i"); if (bar) bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, p))})`; },
    setSubtitle(t) { $(".bi-sub").textContent = t; },
  };
}
