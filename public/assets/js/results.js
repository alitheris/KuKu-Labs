// results.js — one generated voice = one card. The card's equalizer is its
// progress bar while it's being made, and its player once it's done.
import { track, tier, reportActivation } from "./track.js";
import { createEq, barCountFor } from "./eq.js";
import { placeholderBars } from "./audio.js";
import { fmtTime, esc, toast } from "./api.js";
import { readWav, mp3FromChannels, saveBlob } from "./encode.js";
import { toSrt } from "./subtitles.js";

const PLAY = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>`;
const PAUSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>`;

let nowPlaying = null; // the one card allowed to play at a time

// The screen showing the results may put a condition on downloading (without an account: one WAV and one MP3). It returns false to refuse,
// after telling the person why. With no condition every download goes ahead.
let downloadGate = null;
export function setDownloadGate(fn) { downloadGate = typeof fn === "function" ? fn : null; }
const mayDownloadNow = (format) => !downloadGate || downloadGate(format) !== false;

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
      acts.innerHTML = `<span class="dl-wrap"><button class="pillbtn" data-a="dl" aria-haspopup="menu" aria-expanded="false">Download</button><span class="dl-menu glass" role="menu" hidden><button role="menuitem" data-a="dl-mp3"><b>MP3</b><i>Smaller file · plays everywhere</i></button><button role="menuitem" data-a="dl-wav"><b>WAV</b><i>Full quality · for editing</i></button>${r.words && r.words.length ? `<button role="menuitem" data-a="dl-srt"><b>SRT</b><i>Subtitles, timed to the voice</i></button>` : ""}</span></span><button class="pillbtn" data-a="share">Share</button><button class="pillbtn pill-del" data-a="del" aria-label="Delete this audio">Delete</button>`;
    } else {
      acts.innerHTML = `<button class="pillbtn" data-a="cancel">Cancel</button>`;
    }
  }

  /** Is the speech being heard while it is still being made (or was, until it ends)? */
  const live = () => !!(r.live && r.live.playing);
  function followLive() {
    if (!r.live) return;
    r.live.onchange = (l) => {
      setPlaying(l.playing);
      cancelAnimationFrame(raf);
      if (l.playing) { reportActivation(); if (nowPlaying && nowPlaying !== view) nowPlaying.pause(); nowPlaying = view; raf = requestAnimationFrame(tickLive); }
      else if (r.status === "done") handOver(l.time);
    };
  }
  function tickLive() {
    if (!live()) return;
    const t = r.live.time;
    if (r.status === "done") { eq.set(r.seconds ? t / r.seconds : 0); timeEl.textContent = `${fmtTime(t)} / ${fmtTime(r.seconds)}`; }
    else timeEl.textContent = `${fmtTime(t)} · making the rest…`;
    raf = requestAnimationFrame(tickLive);
  }
  /** The finished file takes over from the live sound, from the same moment. */
  function handOver(at) {
    if (r.live) { r.live.onchange = null; r.live.close(); r.live = null; }
    const a = ensureAudio();
    a.currentTime = at;
    eq.set(r.seconds ? at / r.seconds : 0);
    timeEl.textContent = at ? `${fmtTime(at)} / ${fmtTime(r.seconds)}` : fmtTime(r.seconds);
    return a;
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
      reportActivation(); // an account's first generation that was also played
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
      if (live()) r.live.pause();
      if (r.audio && !r.audio.paused) r.audio.pause();
    },
    /** Re-reads the result and updates everything that shows it. */
    update() {
      if (r.status !== lastStatus) {
        lastStatus = r.status;
        paintActions();
        play.disabled = r.status !== "done";
        if (r.live && !r.live.onchange) followLive();
        eqEl.classList.toggle("busy", r.status !== "done");
        if (r.status === "done") {
          eq.setHeights(resample(r.peaks, eq.count));
          if (live()) return; // it is being listened to: the bars go on following it
          if (r.live) handOver(r.live.time);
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
        play.disabled = !(r.live && r.live.seconds > 0.4); // what has been made can already be heard
        if (live()) return;
        timeEl.textContent = r.left == null ? "Estimating…" : `${fmtTime(r.left)} left`;
      }
    },
    remove() {
      cancelAnimationFrame(raf);
      view.pause();
      if (r.live) { r.live.onchange = null; r.live.close(); r.live = null; }
      el.remove();
    },
    detach() {
      view.pause();
      cancelAnimationFrame(raf);
      if (r.live) r.live.onchange = null; // (the next screen that shows this card follows it)
    },
  };

  play.addEventListener("click", () => {
    if (r.live && (r.status === "gen" || live())) return live() ? r.live.pause() : r.live.play();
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
    const was = live();
    if (r.live) r.live.onchange = null;
    const a = r.live ? handOver(0) : ensureAudio();
    if (was) a.play().catch(() => {});
    a.currentTime = f * (r.seconds || a.duration || 0);
    eq.set(f);
    timeEl.textContent = `${fmtTime(a.currentTime)} / ${fmtTime(r.seconds)}`;
  });

  acts.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    if (b.dataset.a === "cancel") return r.onCancel && r.onCancel();
    if (b.dataset.a === "del") return r.onDelete && r.onDelete();
    if (b.dataset.a === "dl") { // choose the format first
      const menu = acts.querySelector(".dl-menu"), open = menu.hidden;
      menu.hidden = !open; b.setAttribute("aria-expanded", String(open));
      if (open) { const close = (ev) => { if (!ev.target.closest || !ev.target.closest(".dl-wrap")) { menu.hidden = true; b.setAttribute("aria-expanded", "false"); document.removeEventListener("click", close, true); } }; setTimeout(() => document.addEventListener("click", close, true)); }
      return;
    }
    if (b.dataset.a === "dl-srt") {
      acts.querySelector(".dl-menu").hidden = true; acts.querySelector('[data-a="dl"]').setAttribute("aria-expanded", "false");
      saveBlob(new Blob([toSrt(r.words)], { type: "application/x-subrip" }), r.filename.replace(/\.wav$/i, "") + ".srt");
      return track("download_clicked", { format: "srt", tier: tier(), chars: r.chars });
    }
    if (b.dataset.a === "dl-wav" || b.dataset.a === "dl-mp3") {
      const dl = acts.querySelector('[data-a="dl"]');
      acts.querySelector(".dl-menu").hidden = true; dl.setAttribute("aria-expanded", "false");
      if (!mayDownloadNow(b.dataset.a === "dl-wav" ? "wav" : "mp3")) return;
      if (b.dataset.a === "dl-wav") { saveBlob(r.blob, r.filename); r.downloaded = true; track("download_clicked", { format: "wav", tier: tier(), chars: r.chars }); return; }
      if (dl.disabled) return;
      dl.disabled = true;
      try {
        if (!r.mp3) { // made once, then kept with the result
          const pcm = readWav(await r.blob.arrayBuffer());
          if (!pcm) throw new Error("This audio can’t be turned into an MP3.");
          r.mp3 = await mp3FromChannels(pcm.channels, pcm.sampleRate, 128, (p) => { dl.textContent = `MP3 ${Math.round(p * 100)}%`; });
        }
        saveBlob(r.mp3, r.filename.replace(/\.wav$/i, "") + ".mp3");
        r.downloaded = true;
        track("download_clicked", { format: "mp3", tier: tier(), chars: r.chars });
      } catch (err) { toast(err.message || "The MP3 couldn’t be made. Try WAV."); }
      finally { dl.disabled = false; dl.textContent = "Download"; }
      return;
    }
    if (b.dataset.a === "share") {
      track("share_clicked", { surface: "result" });
      const file = new File([r.blob], r.filename, { type: "audio/wav" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "KUKU Labs" }); r.downloaded = true; } catch (err) { /* cancelled */ }
      } else toast("Sharing isn’t available on this device — use Download.");
    }
  });

  view.update();
  return view;
}
