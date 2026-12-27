// guest.js — using the Studio without an account.
//
// A visitor can open Text to Speech, pick any voice, and make a few short voiceovers a day with the real engine (it runs on their own
// device). The server counts the tries (/api/guest); this file holds what the page needs around that:
//   - the allowance as the server last reported it (ctx.guest)
//   - the inline "create a free account" card, shown only at a moment of value: never a pop-up, never before the first audio
//   - the draft: what was typed and which voice was chosen is kept in THIS browser across signing in, so nothing is lost
//   - how many files were downloaded without an account (one WAV and one MP3)
// Nothing here sends text or audio anywhere.
import { api, esc } from "./api.js";
import { ctx } from "./ctx.js";
import { track } from "./track.js";

export const isGuest = () => !ctx.user;

const defaults = () => ({ maxChars: 500, dailyGenerations: 3, dailyChars: 1500, ...((ctx.config && ctx.config.guest) || {}) });
/** The allowance: { maxChars, dailyGenerations, generationsLeft, charsLeft, resetsAt }. Before the server has answered: a full one. */
export function guestInfo() {
  const d = defaults();
  return ctx.guest || { ...d, generationsLeft: d.dailyGenerations, charsLeft: d.dailyChars, resetsAt: null };
}
export async function refreshGuest() {
  try { ctx.guest = (await api.get("/api/guest")).guest; } catch (e) { /* keep what we had */ }
  return guestInfo();
}
/** Characters the next voiceover may have (0 when today's tries are used). */
export function guestLeft() {
  const g = guestInfo();
  return g.generationsLeft > 0 ? Math.max(0, Math.min(g.maxChars, g.charsLeft)) : 0;
}
export function comesBack(g = guestInfo()) {
  if (!g.resetsAt) return "tomorrow";
  const h = Math.max(1, Math.ceil((g.resetsAt - Date.now()) / 3600000));
  return h >= 24 ? "tomorrow" : `in about ${h} hour${h === 1 ? "" : "s"}`;
}

// ---- the draft (this browser only)
const DRAFT = "kuku_draft";
/** go: read it out as soon as the Studio is open (somebody pressed "Read my text" on the home page). */
export function saveDraft({ text, voice, go }) {
  try { localStorage.setItem(DRAFT, JSON.stringify({ text: String(text || "").slice(0, 10000), voice: voice && voice.kind === "builtin" ? voice : null, go: !!go, at: Date.now() })); } catch (e) { /* private mode: nothing is kept */ }
}
/** The draft (removed when taken, unless remove is false). Older than a day: forgotten. */
export function takeDraft(remove = true) {
  try {
    const raw = localStorage.getItem(DRAFT);
    if (!raw) return null;
    if (remove) localStorage.removeItem(DRAFT);
    const d = JSON.parse(raw);
    return d && typeof d.text === "string" && d.text.trim() && Date.now() - d.at < 86400000 ? d : null;
  } catch (e) { return null; }
}

// ---- downloads without an account: one WAV and one MP3
const DL = (fmt) => `kuku_guest_dl:${fmt}`;
export function mayDownload(fmt) { try { return !localStorage.getItem(DL(fmt)); } catch (e) { return true; } }
export function noteDownload(fmt) { try { localStorage.setItem(DL(fmt), String(Date.now())); } catch (e) { /* private mode */ } }

// ---- the sign-up card
const n = (x) => Number(x).toLocaleString();
export function promptCopy(trigger, message) {
  const g = guestInfo(), free = "5,000";
  switch (trigger) {
    case "second_download": return { title: "Keep going with a free account.", text: `You’ve downloaded your free file in this format. Sign in and this voiceover is still here, with ${free} characters a week and every download format.` };
    case "long_text": return { title: `Long scripts are free with an account: ${free} characters a week.`, text: `Without an account one voiceover can be up to ${n(g.maxChars)} characters. Your text stays in the box while you sign in.` };
    case "clone": return { title: "Cloning needs an account, so your voice is tied to you and nobody else.", text: "It is free: a cloned voice stays in your browser and uses the same weekly characters." };
    case "save": return { title: "This tool is free with an account.", text: "The Voice Enhancer is free and unlimited, and the Voice Editor is free to open. Your text stays in the box while you sign in." };
    default: return { title: `You’ve used today’s ${n(g.dailyGenerations)} tries without an account.`, text: message || `They come back ${comesBack(g)}. A free account gives you ${free} characters a week, right now.` };
  }
}
/** The card's markup. `where` is only for the measurement (which part of the page showed it). */
export function promptHtml(trigger, message) {
  const c = promptCopy(trigger, message);
  return `<div class="up-text"><b>${esc(c.title)}</b><span>${esc(c.text)}</span></div>
    <div class="up-acts"><a class="btn-dark" href="#/login" data-sp-go="${esc(trigger)}">Create free account</a><button type="button" class="btn-ghost" data-sp-close="${esc(trigger)}">Not now</button></div>`;
}
const shown = new Set();
export function promptShown(trigger) { if (shown.has(trigger)) return; shown.add(trigger); track("signup_prompt_shown", { trigger }); }
/** The visitor chose to sign in from a card: keep their work and remember to come back to the Studio. */
export function promptClicked(trigger, draft) {
  track("signup_prompt_clicked", { trigger });
  if (draft) saveDraft(draft);
  try { sessionStorage.setItem("kuku_after_login", "#/studio"); } catch (e) { /* private mode */ }
}
