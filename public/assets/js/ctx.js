// ctx.js — the one shared bag of "who is signed in" state.
import { api } from "./api.js";
import { configureEngine } from "./engine.js";

export const ctx = {
  user: null,
  plan: null,
  enhance: null, // the Voice Enhancer's monthly allowance: { tier, limit, used, remaining, maxSeconds, resetsAt }
  trial: null, // the free voice: { state: available | started | used | unavailable | n/a, maxChars }
  config: {},
  loaded: false,
  pending: null, // the first sign-in check, while it is still running
  // "this browser was signed in last time": lets the top bar draw correctly on the very first paint,
  // before the server has answered. It is only a hint; the server's answer always wins.
  hint: (() => { try { return localStorage.getItem("kuku_in") === "1"; } catch (e) { return false; } })(),
  setHint(v) { ctx.hint = !!v; try { v ? localStorage.setItem("kuku_in", "1") : localStorage.removeItem("kuku_in"); } catch (e) { /* private mode: fine */ } },
  /** Is someone signed in — the server's answer once we have it, the remembered hint until then. */
  isIn() { return ctx.loaded ? !!ctx.user : ctx.hint; },
  nav: () => {}, // set by app.js so pages can ask for the nav to be redrawn

  async refresh() {
    try {
      const j = await api.get("/api/me");
      ctx.user = j.user;
      ctx.plan = j.plan || null;
      ctx.trial = j.trial || null;
      ctx.enhance = j.enhance || null;
      ctx.config = j.config || {};
      configureEngine(ctx.config);
      ctx.setHint(!!j.user);
    } catch (e) {
      // keep whatever we had — a failed check shouldn't sign anyone out
    }
    ctx.loaded = true;
    ctx.nav();
    return ctx;
  },
};

/** Only allows safe link schemes for the owner-configured contact link. */
export function contactHref() {
  const c = (ctx.config && ctx.config.supportContact) || "";
  return /^(mailto:|https?:\/\/|tel:)/i.test(c) ? c : "";
}

/** True when people can pay for a plan online (the server has Stripe set up). */
export function payEnabled() {
  return !!(ctx.config && ctx.config.paymentsEnabled);
}
