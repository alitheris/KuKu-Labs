// ctx.js — the one shared bag of "who is signed in" state.
import { api } from "./api.js";

export const ctx = {
  user: null,
  plan: null,
  trial: null, // the free voice: { state: available | started | used | unavailable | n/a, maxChars }
  config: {},
  loaded: false,
  nav: () => {}, // set by app.js so pages can ask for the nav to be redrawn

  async refresh() {
    try {
      const j = await api.get("/api/me");
      ctx.user = j.user;
      ctx.plan = j.plan || null;
      ctx.trial = j.trial || null;
      ctx.config = j.config || {};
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
