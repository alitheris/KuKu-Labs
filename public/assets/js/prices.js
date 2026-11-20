// prices.js — what the plans cost right now, as text. The numbers come from the server (/api/me → config.pricing): the owner sets the
// regular prices and the sale in the admin page, so no screen has a price written into it.
import { ctx } from "./ctx.js";

const BUILT_IN = { monthly: { cents: 1000, saleCents: null }, yearly: { cents: 10000, saleCents: null }, pro_monthly: { cents: 5000, saleCents: null }, pro_yearly: { cents: 50000, saleCents: null }, sale: null };
export const pricing = () => (ctx.config && ctx.config.pricing) || BUILT_IN;

/** "$10", "$9.50", "$100". */
export const money = (cents) => `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
/** The regular price of a plan: "$10". */
export const regular = (plan) => money(pricing()[plan].cents);
/** The sale price of a plan ("$7"), or null when there is no sale on it. */
export const onSale = (plan) => (pricing()[plan].saleCents == null ? null : money(pricing()[plan].saleCents));
/** What a year saves against twelve months, in cents (0 if nothing). */
export const yearlySaving = () => Math.max(0, pricing().monthly.cents * 12 - pricing().yearly.cents);

/** How long the sale price lasts, said plainly for a plan: "for your first month", "for 3 months", "every month". */
export function saleSpan(plan) {
  const s = pricing().sale;
  if (!s) return "";
  const unit = /yearly$/.test(plan) ? "year" : "month";
  return s.duration === "once" ? `for your first ${unit}` : s.duration === "repeating" ? `for ${s.months} months` : `every ${unit}, for as long as you stay`;
}
/** "ends 30 November" (or ""). */
export const saleEnds = () => { const s = pricing().sale; return s && s.endsAt ? `ends ${new Date(s.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}` : ""; };

/** Which plans a sale is for, in words: "Basic", "Pro monthly", "Basic and Pro". */
export function saleTiers(plans) {
  const has = (k) => plans.includes(k), out = [];
  if (has("monthly") || has("yearly")) out.push(`Basic${has("monthly") && has("yearly") ? "" : has("monthly") ? " monthly" : " yearly"}`);
  if (has("pro_monthly") || has("pro_yearly")) out.push(`Pro${has("pro_monthly") && has("pro_yearly") ? "" : has("pro_monthly") ? " monthly" : " yearly"}`);
  return out.join(" and ");
}

/** One line about the sale for banners: "Black Friday: 30% off Basic · ends 30 November". Empty when there is no sale. */
export function saleLine() {
  const s = pricing().sale;
  if (!s) return "";
  const which = saleTiers(s.plans);
  const ends = saleEnds();
  return `${s.label ? s.label + ": " : ""}${s.percent}% off ${which}${ends ? ` · ${ends}` : ""}`;
}

/** "$10 a month, or $100 a year" with sale prices where they apply ("$7 a month (was $10)…"). */
export function bothPlans() {
  const one = (plan, per) => (onSale(plan) ? `${onSale(plan)} ${per} (was ${regular(plan)})` : `${regular(plan)} ${per}`);
  return `${one("monthly", "a month")}, or ${one("yearly", "a year")}`;
}

/**
 * Fills in the prices on a page that was drawn before (or without) the config: every [data-price="monthly|yearly"] shows the price now
 * (the sale price with the regular one struck through), and every [data-sale-pill] appears with the sale's line while a sale is on.
 */
export function paintPrices(root) {
  const pr = pricing();
  root.querySelectorAll("[data-price]").forEach((el) => {
    const plan = el.getAttribute("data-price");
    if (!pr[plan]) return;
    el.innerHTML = onSale(plan) ? `${onSale(plan)}<s>${regular(plan)}</s>` : regular(plan);
  });
  root.querySelectorAll("[data-sale-pill]").forEach((el) => {
    el.hidden = !pr.sale;
    if (pr.sale) el.innerHTML = `<b>Sale</b> ${saleLine().replace(/[<>&]/g, "")} →`;
  });
  root.querySelectorAll("[data-sale-hide]").forEach((el) => { el.hidden = !!pr.sale; }); // what the sale pill takes the place of
}
