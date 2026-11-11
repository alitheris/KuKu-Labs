// track.js — the app's way to report a funnel event (see gtag.js, which sends it to Google Analytics and to the site's own log).
// Event names and their parameters are fixed: server/utils/events.js is the list, and the server drops anything not on it.
// An event carries figures only (characters, a voice id, a plan): never the text someone typed and never audio.
import { ctx } from "./ctx.js";

export function track(name, params = {}) {
  try { if (window.kukuTrack) window.kukuTrack(name, params); } catch (e) { /* measuring never breaks the app */ }
}

/** "paid" (a plan is active), "free" (signed in, no plan) or "guest". */
export const tier = () => (ctx.plan && ctx.plan.active ? "paid" : ctx.user ? "free" : "guest");

export const daysSinceSignup = () => (ctx.user && ctx.user.createdAt ? Math.max(0, Math.floor((Date.now() - ctx.user.createdAt) / 86400000)) : 0);

/** Runs `fn` at most once per `key` in this browser (per account when signed in). Without storage it runs each time: the server de-duplicates. */
export function once(key, fn) {
  const k = `kuku_ev:${key}:${ctx.user ? ctx.user.id : "guest"}`;
  try { if (localStorage.getItem(k)) return; localStorage.setItem(k, "1"); } catch (e) { /* private mode */ }
  fn();
}

/** A brand-new account's first screen: which page the visit started on (the server already counted the sign-up itself). */
export function reportSignUp(method = "google") {
  let entry = "";
  try { entry = sessionStorage.getItem("kuku_entry") || ""; } catch (e) { /* private mode */ }
  track("sign_up", { method, entry_page: entry || "/" });
}

/** Activation = an account's first generation AND first playback. Called when a finished generation starts playing. */
export function reportActivation() {
  if (!ctx.user) return;
  once("activation", () => track("activation", {}));
}

/** The free weekly allowance crossing 80% and running out: each reported once a week. */
export function reportFreeUsage(free) {
  if (!free || !ctx.user) return;
  const week = new Date(free.resetsAt).toISOString().slice(0, 10), used = free.weekly - free.remaining;
  const p = { chars_used: used, days_since_signup: daysSinceSignup() };
  if (free.remaining <= 0) once(`free_limit:${week}`, () => track("free_limit_reached", p));
  else if (used >= free.weekly * 0.8) once(`free_80:${week}`, () => track("free_usage_80", p));
}
