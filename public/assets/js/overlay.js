// overlay.js — the full-screen white loading screens.
//   loading()  "Your model is loading, please wait" + a real progress bar
//   loaded()   "Loading complete" + a check mark, then fades away
//   cloning()  "Cloning your voice" + an Apple-style activity spinner
//   cloned()   check mark, then fades away
import { mark } from "./logo.js";
import { esc } from "./api.js";

const el = () => document.getElementById("overlay");
const SPOKES = Array.from({ length: 12 }, (_, i) => `<i style="transform:rotate(${i * 30}deg);animation-delay:${(-1.2 + i * 0.1).toFixed(1)}s"></i>`).join("");
const CHECK = `<svg class="ovl-check" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="15"/><path d="M8.5 15.5l4.2 4.2 8.8-9.4"/></svg>`;

let kind = null;
let hideTimer = null;
let pendingError = null; // the code waiting on an error screen's buttons: if the screen is dismissed some other way it is told "close", never left waiting

function show(html, which) {
  clearTimeout(hideTimer);
  kind = which;
  const o = el();
  o.innerHTML = `<div class="ovl-in">
    <div class="ovl-k">${mark(46)}</div>
    ${html}
  </div>`;
  o.classList.add("on");
  document.documentElement.style.overflow = "hidden";
  // The screen is fully opaque white, so the page underneath never needs
  // painting. Skipping it keeps the loading animation smooth on slow phones.
  document.documentElement.classList.add("ovl-open");
}

function hide() {
  clearTimeout(hideTimer);
  if (pendingError) { const done = pendingError; pendingError = null; done("close"); }
  kind = null;
  document.documentElement.classList.remove("ovl-open"); // page paints again as the screen fades
  el().classList.remove("on");
  document.documentElement.style.overflow = "";
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const overlay = {
  get kind() {
    return kind;
  },

  loading(pct = 0) {
    show(
      `<div class="ovl-title">Your model is loading,<br> please wait.</div>
       <div class="ovl-sub" id="ovlSub">${Math.round(pct * 100)}%</div>
       <div class="ovl-track"><div class="ovl-fill" id="ovlFill" style="width:${Math.max(2, pct * 100)}%"></div></div>
       <div class="ovl-note" id="ovlNote">Your model is loading…</div>`,
      "loading"
    );
  },

  /** Takes the loading screen away again (it was put up early, and nothing needs loading after all). */
  cancelLoading() {
    if (kind === "loading") hide();
  },

  /** Moves the bar; `label` (optional) says what is happening, e.g. "Downloading the voice model… 12.4 MB". */
  progress(pct, label) {
    if (kind !== "loading") return;
    const fill = document.getElementById("ovlFill");
    const sub = document.getElementById("ovlSub");
    if (fill) fill.style.width = `${Math.max(2, Math.min(100, pct * 100))}%`;
    if (sub) sub.textContent = `${Math.min(100, Math.round(pct * 100))}%`;
    const note = document.getElementById("ovlNote");
    if (note && label !== undefined) note.textContent = label || "";
  },

  /** Shows "Loading complete", holds for a moment, then fades out. */
  async loaded() {
    if (kind !== "loading") return;
    show(`<div class="ovl-title">Loading complete</div><div style="margin-top:22px">${CHECK}</div>`, "loaded");
    await wait(1300);
    if (kind === "loaded") hide();
  },

  cloning() {
    show(
      `<div class="ovl-title">Cloning your voice</div>
       <div class="ovl-sub">This takes some time.</div>
       <div class="spinner" style="margin-top:34px" role="progressbar" aria-label="Cloning your voice">${SPOKES}</div>`,
      "cloning"
    );
  },

  async cloned(name) {
    show(
      `<div class="ovl-title">Voice cloned</div>
       <div class="ovl-sub">${esc(name)}</div>
       <div style="margin-top:22px">${CHECK}</div>`,
      "cloned"
    );
    await wait(1500);
    if (kind === "cloned") hide();
  },

  /** An error with a way out. Resolves "retry" or "close". */
  error(message, { retry = true } = {}) {
    return new Promise((resolve) => {
      pendingError = resolve;
      show(
        `<div class="ovl-title">Something went wrong</div>
         <div class="ovl-sub" style="max-width:340px;line-height:1.45;white-space:normal">${esc(message)}</div>
         <div style="display:flex;gap:10px;margin-top:6px">
           ${retry ? `<button class="ovl-btn" id="ovlRetry">Try again</button>` : ""}
           <button class="ovl-btn" id="ovlClose" style="background:#f5f5f7;color:#1d1d1f">Close</button>
         </div>`,
        "error"
      );
      document.getElementById("ovlRetry")?.addEventListener("click", () => { pendingError = null; resolve("retry"); });
      document.getElementById("ovlClose").addEventListener("click", () => {
        hide();
        resolve("close");
      });
    });
  },

  hide,
};
