// offer.js — the owner's offer pop-up for free users (switched on and written on the admin page: "Offer pop-ups").
//
// offerPopup(reason) shows a small card at the bottom of the screen for anyone without an active plan:
//   "generation"  after each voiceover (only when there is something to offer: a sale, a code or a message)
//   "limit"       when the free limit is reached (weekly characters, the no-account tries, the premium trial)
//   "paid"        when a tool that needs a plan is opened (the premium cloud voices, cloud voice cloning)
// The owner chooses which of these are on. The card shows the sale (if one is on), the owner's message and their coupon code, with a button
// to the payment page that has the code filled in. Closing it rests the after-generation card for a while, so it helps rather than nags.
import { ctx } from "./ctx.js";
import { esc, toast } from "./api.js";
import { pricing, money, saleTiers, saleEnds } from "./prices.js";
import { track } from "./track.js";

const SNOOZE_KEY = "kuku_offer_snooze";
const SNOOZE_MS = 15 * 60 * 1000; // closed by hand: no after-generation card for 15 minutes
const shownOnce = new Set(); // "limit" and "paid" cards: once per surface per visit
let el = null, timer = null;

const hasPlan = () => !!(ctx.plan && ctx.plan.active);
const snoozed = () => { try { return Number(sessionStorage.getItem(SNOOZE_KEY) || 0) > Date.now(); } catch (e) { return false; } };
const snooze = () => { try { sessionStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)); } catch (e) { /* private mode */ } };

/** The words for the sale, if one is on: "50% off Basic: $5 for your first month" (Basic monthly when it is on sale, else the first plan on sale). */
function saleWords() {
  const pr = pricing(), s = pr.sale;
  if (!s) return null;
  const plan = s.plans.includes("monthly") ? "monthly" : s.plans[0];
  const p = pr[plan];
  if (!p || p.saleCents == null) return null;
  const unit = /yearly$/.test(plan) ? "year" : "month";
  const span = s.duration === "once" ? `for your first ${unit}` : s.duration === "repeating" ? `a month for ${s.months} months` : `a ${unit} for as long as you stay`;
  const ends = saleEnds();
  return { title: `${s.label ? `${s.label}: ` : ""}${s.percent}% off ${saleTiers(s.plans)}`, line: `${money(p.saleCents)} instead of ${money(p.cents)} ${span}${ends ? ` · ${ends}` : ""}.`, plan };
}

function close(byHand) {
  clearTimeout(timer);
  if (!el) return;
  const old = el; el = null;
  old.classList.add("out");
  setTimeout(() => old.remove(), 220);
  if (byHand && old.dataset.reason === "generation") snooze();
}

/**
 * Shows the offer card for this moment, if the owner switched it on and this person has no plan. `surface` keeps "limit" / "paid" cards
 * to once per place per visit (e.g. "tts", "cloud_tts").
 */
export function offerPopup(reason, surface = "") {
  if (hasPlan()) return false;
  const promo = pricing().promo;
  if (!promo) return false;
  if ((reason === "generation" && !promo.afterGeneration) || (reason === "limit" && !promo.onLimit) || (reason === "paid" && !promo.onPaidPages)) return false;
  const sale = saleWords(), code = promo.code, message = promo.message;
  if (reason === "generation") {
    if (!sale && !code && !message) return false; // nothing to offer: say nothing
    if (snoozed()) return false;
  } else {
    const key = `${reason}:${surface}`;
    if (shownOnce.has(key)) return false;
    shownOnce.add(key);
  }
  const plan = code ? (promo.codePlan || "monthly") : sale ? sale.plan : "monthly";
  const pr = pricing();
  const title = reason === "limit" ? "You’ve reached your free limit."
    : reason === "paid" ? "This comes with Basic and Pro."
    : sale ? sale.title : code ? `A code for you: ${code}` : "Go unlimited.";
  const lines = [];
  if (reason !== "generation" || !sale) { if (sale) lines.push(`<b>${esc(sale.title)}</b>: ${esc(sale.line)}`); }
  else lines.push(esc(sale.line));
  if (message) lines.push(esc(message));
  if (!sale && !message) lines.push(esc(`Basic is ${money(pr.monthly.cents)} a month: unlimited private text to speech and voice cloning, plus ${Number((ctx.config.cloud && ctx.config.cloud.limits && ctx.config.cloud.limits.basic) || 100000).toLocaleString()} premium characters a month.`));
  const href = `#/buy?plan=${encodeURIComponent(plan)}${code ? `&code=${encodeURIComponent(code)}` : ""}`;
  const cta = code ? `Use code ${code}` : sale ? `Get it for ${money(pr[sale.plan].saleCents)}` : "See plans";

  close(false);
  el = document.createElement("div");
  el.className = "offer-pop";
  el.dataset.reason = reason;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Offer");
  el.innerHTML = `<button type="button" class="offer-x" aria-label="Close">×</button>
    <div class="offer-h">${esc(title)}</div>
    ${lines.map((l) => `<p class="offer-t">${l}</p>`).join("")}
    ${code ? `<div class="offer-code"><span>Code</span><b>${esc(code)}</b><button type="button" class="offer-copy">Copy</button></div>` : ""}
    <div class="offer-acts"><a class="btn-dark" href="${href}" data-offer-go>${esc(cta)}</a><button type="button" class="btn-ghost offer-later">Not now</button></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el && el.classList.add("in"));
  el.querySelector(".offer-x").addEventListener("click", () => close(true));
  el.querySelector(".offer-later").addEventListener("click", () => close(true));
  el.querySelector(".offer-copy")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(code); toast(`Copied ${code}.`); } catch (e) { toast(`Your code is ${code}.`); }
  });
  el.querySelector("[data-offer-go]").addEventListener("click", () => {
    track("paywall_cta_clicked", { reason: `offer_${reason}`, surface: surface || reason, price_shown: cta });
    if (code) { try { sessionStorage.setItem("kuku_offer_code", code); } catch (e) { /* private mode */ } } // kept through signing in
    close(false);
  });
  track("paywall_viewed", { reason: `offer_${reason}`, surface: surface || reason, price_shown: sale ? sale.line : code || "" });
  if (reason === "generation") timer = setTimeout(() => close(false), 14000); // a small note, not a wall: it goes away by itself
  return true;
}

/** The code an offer card handed over (the payment page fills it in once), or "". */
export function takeOfferCode() {
  try { const c = sessionStorage.getItem("kuku_offer_code") || ""; sessionStorage.removeItem("kuku_offer_code"); return c; } catch (e) { return ""; }
}
