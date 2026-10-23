// results.js — one generated voice = one card. The card's equalizer is its
// progress bar while it's being made, and its player once it's done.
import { createEq, barCountFor } from "./eq.js";
import { placeholderBars } from "./audio.js";
import { fmtTime, esc, toast } from "./api.js";

const PLAY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>`;
const PAUSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>`;

let nowPlaying = null; // the one card allowed to play at a time

export function stopAllPlayback() {
  if (nowPlaying) nowPlaying.pause();
}

const resample = (arr, n) => Array.from({ length: n }, (_, i) => arr[Math.min(arr.length - 1, Math.floor((i / n) * arr.length))]);

/** Draws the card for result `r` into `container`. Returns the view. */
export function mountResult(container, r, { prepend = false } = {}) {
  const el = document.createElement("div");
  el.className = "card res";
  el.dataset.id = r.id;
  el.innerHTML = `
    <div class="res-head">
      <span class="lbl">Generated speech <span class="res-voice">· ${esc(r.voiceLabel)}</span></span>
      <span class="res-acts"></span>
    </div>
    <div class="res-row">
      <button class="play" aria-label="Play">${PLAY}</button>
      <div class="eq"></div>
      <span class="res-time"></span>
    </div>`;
  prepend ? container.prepend(el) : container.appendChild(el);

  const acts = el.querySelector(".res-acts");
  const play = el.querySelector(".play");
  const eqEl = el.querySelector(".eq");
  const timeEl = el.querySelector(".res-time");

  const n = barCountFor(eqEl);
  const heights = r.peaks ? resample(r.peaks, n) : placeholderBars(n, r.seed);
  const eq = createEq(eqEl, heights);
  eq.set(r.status === "done" ? 0 : r.pct);

  let raf = 0;
  let lastStatus = null;

  function paintActions() {
    if (r.status === "done") {
      acts.innerHTML = `<button class="pillbtn" data-a="dl">Download</button><button class="pillbtn" data-a="share">Share</button><button class="pillbtn pill-del" data-a="del" aria-label="Delete this audio">Delete</button>`;
    } else {
      acts.innerHTML = `<button class="pillbtn" data-a="cancel">Cancel</button>`;
    }
  }

  function tick() {
    const a = r.audio;
    if (!a) return;
    const total = r.seconds || a.duration || 0;
    eq.set(total ? a.currentTime / total : 0);
    timeEl.textContent = `${fmtTime(a.currentTime)} / ${fmtTime(total)}`;
    if (!a.paused) raf = requestAnimationFrame(tick);
  }

  function setPlaying(on) {
    play.innerHTML = on ? PAUSE : PLAY;
    play.setAttribute("aria-label", on ? "Pause" : "Play");
  }

  function ensureAudio() {
    if (r.audio) return r.audio;
    const a = new Audio(r.url);
    a.preload = "auto";
    a.addEventListener("play", () => {
      setPlaying(true);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    });
    a.addEventListener("pause", () => setPlaying(false));
    a.addEventListener("ended", () => {
      setPlaying(false);
      a.currentTime = 0;
      eq.set(0);
      timeEl.textContent = fmtTime(r.seconds);
    });
    r.audio = a;
    return a;
  }

  const view = {
    pause() {
      if (r.audio && !r.audio.paused) r.audio.pause();
    },
    /** Re-reads the result and updates everything that shows it. */
    update() {
      if (r.status !== lastStatus) {
        lastStatus = r.status;
        paintActions();
        play.disabled = r.status !== "done";
        eqEl.classList.toggle("busy", r.status !== "done");
        if (r.status === "done") {
          eq.setHeights(resample(r.peaks, eq.count));
          eq.set(1); // a full-black beat: "finished" ...
          timeEl.textContent = fmtTime(r.seconds);
          setTimeout(() => {
            // ... then the bars become the player, waiting at the start
            if (!r.audio || (r.audio.paused && r.audio.currentTime === 0)) eq.set(0);
          }, 900);
        }
      }
      if (r.status === "preparing") {
        timeEl.textContent = r.prep || "Preparing…";
      } else if (r.status === "gen") {
        eq.set(r.pct);
        timeEl.textContent = r.left == null ? "Estimating…" : `${fmtTime(r.left)} left`;
      }
    },
    remove() {
      cancelAnimationFrame(raf);
      view.pause();
      el.remove();
    },
    detach() {
      cancelAnimationFrame(raf);
      view.pause();
    },
  };

  play.addEventListener("click", () => {
    if (r.status !== "done") return;
    const a = ensureAudio();
    if (a.paused) {
      if (nowPlaying && nowPlaying !== view) nowPlaying.pause();
      nowPlaying = view;
      a.play().catch(() => toast("Couldn't play that audio."));
    } else a.pause();
  });

  eq.onSeek((f) => {
    if (r.status !== "done") return;
    const a = ensureAudio();
    a.currentTime = f * (r.seconds || a.duration || 0);
    eq.set(f);
    timeEl.textContent = `${fmtTime(a.currentTime)} / ${fmtTime(r.seconds)}`;
  });

  acts.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    if (b.dataset.a === "cancel") return r.onCancel && r.onCancel();
    if (b.dataset.a === "del") return r.onDelete && r.onDelete();
    if (b.dataset.a === "dl") {
      const a = document.createElement("a");
      a.href = r.url;
      a.download = r.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      r.downloaded = true;
    }
    if (b.dataset.a === "share") {
      const file = new File([r.blob], r.filename, { type: "audio/wav" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "KUKU Labs" }); r.downloaded = true; } catch (err) { /* cancelled */ }
      } else toast("Sharing isn’t available on this device — use Download.");
    }
  });

  view.update();
  return view;
}
