// buy.js — subscribe to Basic or Pro: choose the plan and monthly or yearly, then Stripe's secure checkout page.
// (Coupon codes and referral discounts are for Basic; a sale can be for Basic, Pro or both.)
// The plan renews by itself every month (or year) until the person cancels it from their Account page. The price and length are decided by the
// server; this page only names the plan ("monthly" or "yearly") and asks it to start a checkout.
import { track } from "./track.js";
import { api, esc } from "./api.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { storedReferral } from "./referral.js";
import { pricing, money, saleSpan, saleLine, yearlySaving } from "./prices.js";
import { takeOfferCode } from "./offer.js";

const AFF_OFF = { monthly: 200, yearly: 1000 }; // an affiliate's code or link: off the first payment (the server holds the same amounts)
/** What each plan costs now (the owner's prices, and the sale if one is on), as the words this page uses. */
function plansNow() {
  const pr = pricing(), out = {};
  for (const [plan, unit] of [["monthly", "month"], ["yearly", "year"], ["pro_monthly", "month"], ["pro_yearly", "year"]]) {
    const pro = /^pro/.test(plan), monthKey = pro ? "pro_monthly" : "monthly";
    const cents = (pr[plan] || { cents: 0 }).cents, sale = pr[plan] ? pr[plan].saleCents : null;
    const yearSave = plan.endsWith("yearly") ? Math.max(0, (pr[monthKey] || { cents: 0 }).cents * 12 - cents) : 0;
    out[plan] = {
      cents, price: money(cents), per: `every ${unit}`, pay: `Subscribe · ${money(cents)} a ${unit}`, renew: `${money(cents)} every ${unit}`, then: `${money(cents)} every ${unit}`,
      firstFor: `your first ${unit}`, off: money(AFF_OFF[plan]), offCents: AFF_OFF[plan], first: money(Math.max(0, cents - AFF_OFF[plan])),
      sale: sale == null ? null : { cents: sale, price: money(sale), offCents: cents - sale, span: saleSpan(plan), forever: pr.sale.duration === "forever" },
      save: yearSave ? `Save ${money(yearSave)} · about ${money(Math.round(cents / 12))} a month` : "",
    };
  }
  return out;
}

export function mount(view, { params } = {}) {
  const PLANS = plansNow(); // the prices as they are now (they come with the page's config)
  const href = contactHref();
  const on = payEnabled();
  const sub = ctx.plan && ctx.plan.subscription;
  const subscribed = !!(sub && sub.live);
  let tier = /^pro/.test((params && params.get("plan")) || "") ? "pro" : "basic";
  let plan = /yearly$/.test((params && params.get("plan")) || "") ? "yearly" : "monthly";
  const key = () => (tier === "pro" ? `pro_${plan}` : plan); // what the server is asked for
  const cl = (ctx.config && ctx.config.cloud && ctx.config.cloud.limits) || { basic: 100000, pro: 2000000 };
  let parkedReferral = null; // a code or link waits here while Pro is shown (it is for Basic)
  let referral = null; // { via: "coupon", code } | { via: "link", ref }: only what the SERVER has just confirmed gives a discount

  // where this person stands on the free plan this week: the one thing Basic changes
  const f = ctx.free;
  const freeLine = f ? (f.remaining <= 0 ? `You’ve used all ${f.weekly.toLocaleString()} free characters this week.` : `You’ve used ${f.used.toLocaleString()} of your ${f.weekly.toLocaleString()} free characters this week.`) : "";
  const tick = `<svg width="15" height="15" viewBox="0 0 16 16" aria-label="Included"><path d="M3.5 8.4l2.9 2.9 6.1-6.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const k = (x) => x.toLocaleString();
  const rows = [
    ["Private text to speech", "5,000 characters a week", "<b>Unlimited</b>", "<b>Unlimited</b>"],
    ["Private voice cloning", "Within the weekly 5,000", "<b>Unlimited</b>", "<b>Unlimited</b>"],
    ["Premium cloud voices, 48 languages", `${k((ctx.config && ctx.config.cloud && ctx.config.cloud.trial) || 1000)} characters to try, once`, `<b>${k(cl.basic)}</b> characters a month`, `<b>${k(cl.pro)}</b> characters a month`],
    ["Cloud voice cloning", "—", "Within the cloud characters", "Within the cloud characters"],
    ["Voice Enhancer", `${tick} Unlimited`, `${tick} Unlimited`, `${tick} Unlimited`],
    ["MP3 and WAV downloads", tick, tick, tick],
  ];

  view.innerHTML = `
  <section class="sec-pad acct buy-wrap">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <div class="crumb">Plans</div>
      <h1 class="acct-h">Go unlimited.</h1>
      <p class="acct-sub">${freeLine ? `${esc(freeLine)} ` : ""}Both plans make private text to speech and voice cloning unlimited. They differ in how many premium cloud characters you get each month.</p>
    </div>
    <div class="buy-grid">
    <div class="card buy-card" data-r="1">
      ${subscribed ? `
      <p class="acct-note" style="margin-top:0">You already have a subscription. You can cancel it, or keep it going, from your account.</p>
      <div class="acct-btns"><a class="btn-dark" href="#/account" style="padding:14px 28px;font-size:16px">Go to my account</a></div>`
      : on ? `
      <div class="cl-seg buy-tier" id="tier" role="tablist" aria-label="Plan">
        <button type="button" role="tab" data-tier="basic">Basic</button>
        <button type="button" role="tab" data-tier="pro">Pro</button>
      </div>
      <div class="cl-seg" id="period" role="tablist" aria-label="Billing period" style="margin-top:10px">
        <button type="button" role="tab" data-plan="monthly">Monthly</button>
        <button type="button" role="tab" data-plan="yearly">Yearly <span class="mk-save" id="yrSave"></span></button>
      </div>
      ${pricing().sale ? `<div class="buy-sale" id="saleTag"></div>` : ""}
      <div class="buy-price" style="margin-top:20px"><b id="price"></b><s id="was" hidden></s><span id="per"></span></div>
      <div class="buy-save" id="save"></div>
      <ul class="buy-list" id="perks"></ul>
      <div class="buy-code" id="codeBox">
        <label class="lbl" for="codeIn" style="font-size:14px">Have a coupon code?</label>
        <div class="buy-code-row"><input id="codeIn" class="inp" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Coupon code"><button class="btn-ghost" id="codeApply" type="button">Apply</button></div>
        <div class="buy-code-msg" id="codeMsg" role="status" hidden></div>
      </div>
      <p class="acct-note" id="note"></p>
      <div class="acct-btns">
        <button class="btn-dark" id="pay" style="padding:14px 28px;font-size:16px"></button>
        <a class="btn-ghost" href="#/account" style="padding:14px 24px;font-size:16px">Not now</a>
      </div>
      <div class="buy-err" id="payErr" role="alert" hidden></div>
      <p class="buy-fine" id="fine"></p>`
      : `
      <div class="buy-price"><b>${money(pricing().monthly.cents)}</b><span>Basic, a month · ${money(pricing().yearly.cents)} a year</span></div>
      <div class="buy-price" style="margin-top:8px"><b>${money((pricing().pro_monthly || { cents: 5000 }).cents)}</b><span>Pro, a month · ${money((pricing().pro_yearly || { cents: 50000 }).cents)} a year</span></div>
      <p class="acct-note">Online payment isn’t available just yet. Please contact us and we’ll activate your plan.</p>
      <div class="acct-btns">${href ? `<a class="btn-dark" href="${esc(href)}" target="_blank" rel="noopener">Contact us</a>` : ""}<a class="btn-ghost" href="#/account">Back to my account</a></div>`}
    </div>
    <aside class="card buy-compare bc3" data-r="2" aria-label="Free, Basic and Pro compared">
      <div class="bc-head"><span></span><span>Free</span><span>Basic</span><span>Pro</span></div>
      ${rows.map(([what, free, basic, pro]) => `<div class="bc-row"><span>${what}</span><span>${free}</span><span>${basic}</span><span>${pro}</span></div>`).join("")}
      <ul class="bc-trust">
        <li>Secure checkout by Stripe. We never see your card.</li>
        <li>Cancel in two clicks from your Account page. You keep Basic until the end of the period you paid for.</li>
        <li>Private voices run on your device: your text and audio aren’t uploaded. Cloud voices send the text to our cloud voice provider, only when you use them.</li>
      </ul>
    </aside>
    </div>
  </section>`;

  const $ = (s) => view.querySelector(s);
  if (!on || subscribed) return { destroy() {} };
  const btn = $("#pay"), err = $("#payErr");
  // the sale applies unless one of the owner's codes is used; with an affiliate's code or link the bigger discount wins (as the server decides)
  const saleNow = () => { const p = PLANS[key()]; return p.sale && !(referral && referral.custom) && (!referral || p.sale.offCents >= p.offCents) ? p.sale : null; };
  function paint() {
    const p = PLANS[key()], sale = saleNow();
    view.querySelectorAll("#tier [data-tier]").forEach((b) => { const sel = b.dataset.tier === tier; b.classList.toggle("on", sel); b.setAttribute("aria-selected", String(sel)); });
    $("#codeBox").hidden = tier === "pro";
    const ys = PLANS[tier === "pro" ? "pro_yearly" : "yearly"], ym = PLANS[tier === "pro" ? "pro_monthly" : "monthly"];
    const yrSave = Math.max(0, ym.cents * 12 - ys.cents); $("#yrSave").textContent = yrSave ? `Save ${money(yrSave)}` : "";
    $("#perks").innerHTML = tier === "pro"
      ? `<li><b>${(cl.pro).toLocaleString()} premium cloud characters a month,</b> for cloud text to speech and cloud voice cloning.</li><li><b>Every premium cloud voice,</b> in 48 languages.</li><li><b>Unlimited private text to speech and voice cloning</b> on your device.</li><li><b>Up to 20 cloud-cloned voices.</b></li>`
      : `<li><b>Unlimited private text to speech:</b> no weekly limit, up to 10,000 characters at once.</li><li><b>Unlimited private voice cloning.</b></li><li><b>${(cl.basic).toLocaleString()} premium cloud characters a month</b>, for cloud voices and cloud cloning.</li><li><b>Unlimited generation in the Voice Editor.</b></li>`;
    $("#price").textContent = sale ? sale.price : p.price;
    $("#was").hidden = !sale; $("#was").textContent = sale ? p.price : "";
    if ($("#saleTag")) { $("#saleTag").hidden = !p.sale; $("#saleTag").textContent = p.sale ? `${saleLine()} · ${p.sale.price} ${p.sale.span}` : ""; }
    $("#per").textContent = p.per;
    $("#save").textContent = p.save;
    $("#save").hidden = !p.save;
    const c = referral && referral.custom; // one of the owner's coupons: its own price
    const cPrice = c ? (c.priceCents === 0 ? "$0" : `$${(c.priceCents / 100).toFixed(2).replace(/\.00$/, "")}`) : "";
    if (referral && typeof say === "function") say(c ? `Code applied: ${c.text}.` : sale ? `${referral.via === "link" ? "Referral" : "Code"} noted. The sale price is lower, so you get the sale.` : `${referral.via === "link" ? "Referral" : "Code"} applied: ${p.off} off ${p.firstFor}.`, true); // follows the plan you are looking at
    $("#note").innerHTML = c
      ? (c.duration === "forever" ? `You’ll pay <b>${cPrice}</b> ${plan === "yearly" ? "a year" : "a month"} until you cancel.${c.priceCents === 0 ? (c.cardRequired ? " Stripe asks for a card, but you won’t be charged." : " No card is needed.") : ""}`
        : c.duration === "once" && c.priceCents === 0 ? `<b>Free</b> for ${p.firstFor}. You won’t be charged today: Stripe asks for a card, and you’ll pay <b>${p.then}</b> after your free ${plan === "yearly" ? "year" : "month"} unless you cancel before it ends. You can cancel any time from your Account page.`
        : c.duration === "once" ? `You’ll pay <b>${cPrice}</b> for ${p.firstFor}, then <b>${p.then}</b> until you cancel.`
        : `You’ll pay <b>${cPrice}</b> a month for ${c.months} months, then <b>${p.then}</b> until you cancel.`)
      : sale ? (sale.forever ? `You’ll pay <b>${sale.price}</b> ${plan === "yearly" ? "every year" : "every month"} until you cancel: the sale price stays for as long as you stay.` : `You’ll pay <b>${sale.price}</b> ${sale.span}, then <b>${p.then}</b> until you cancel.`) + ` You can cancel at any time from your Account page.`
      : referral ? `You’ll pay <b>${p.first}</b> for ${p.firstFor}, then <b>${p.then}</b> until you cancel.` : `You’ll be charged <b>${p.renew}</b> until you cancel. You can cancel at any time from your Account page, and you keep your plan until the end of the period you’ve paid for.`;
    $("#fine").innerHTML = `You’ll pay on Stripe’s secure page. We never see or store your card details. By subscribing you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.`;
    if (!btn.disabled) btn.textContent = payLabel();
    view.querySelectorAll("#period [data-plan]").forEach((b) => { const sel = b.dataset.plan === plan; b.classList.toggle("on", sel); b.setAttribute("aria-selected", String(sel)); });
  }
  function payLabel() {
    const c = referral && referral.custom;
    if (c) return c.priceCents === 0 ? (c.cardRequired ? "Start free · $0 today" : "Subscribe · free today") : `Subscribe · $${(c.priceCents / 100).toFixed(2).replace(/\.00$/, "")} today`;
    const sale = saleNow();
    if (sale) return `Subscribe · ${sale.price} today`;
    return referral ? `Subscribe · ${PLANS[key()].first} today` : `${tier === "pro" ? "Get Pro" : "Get Basic"} · ${PLANS[key()].pay.replace(/^Subscribe · /, "")}`;
  }
  const reset = () => { btn.disabled = false; btn.textContent = payLabel(); };
  $("#period").addEventListener("click", (e) => {
    const b = e.target.closest("[data-plan]");
    if (!b || b.dataset.plan === plan) return;
    plan = b.dataset.plan;
    if (referral && referral.custom && referral.custom.plan !== plan) { referral = null; say(`That code is for the ${plan === "yearly" ? "monthly" : "yearly"} plan only.`, false); }
    try { history.replaceState(null, "", `#/buy?plan=${key()}`); } catch (er) { /* not important */ }
    paint();
  });
  $("#tier").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tier]");
    if (!b || b.dataset.tier === tier) return;
    tier = b.dataset.tier;
    if (tier === "pro") { parkedReferral = referral; referral = null; say("", false); } else if (parkedReferral) { referral = parkedReferral; parkedReferral = null; }
    try { history.replaceState(null, "", `#/buy?plan=${key()}`); } catch (er) { /* not important */ }
    paint();
  });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Taking you to Stripe…";
    err.hidden = true;
    try {
      try { sessionStorage.setItem("kuku_exp_before", String((ctx.plan && ctx.plan.expiresAt) || 0)); } catch (e) { /* private mode */ }
      const { url } = await api.post("/api/stripe/checkout", { plan: key(), ...(referral && tier === "basic" ? (referral.via === "coupon" ? { code: referral.code } : { ref: referral.ref }) : {}) });
      const u = new URL(url);
      if (u.protocol !== "https:" || !/(^|\.)stripe\.com$/.test(u.hostname)) throw new Error("Unexpected checkout address.");
      const pr = pricing()[key()];
      track("begin_checkout", { provider: "stripe", plan: tier, billing: plan, value: (pr.saleCents != null ? pr.saleCents : pr.cents) / 100 });
      location.href = url;
    } catch (e) {
      track("checkout_failed", { provider: "stripe", code: (e.data && e.data.code) || (e.status ? `http_${e.status}` : "client_error") });
      err.textContent = e.message || "We couldn’t start the checkout. Please try again.";
      err.hidden = false;
      reset();
    }
  });
  // coupon codes: the server says whether a code (or a remembered link) is real, still counts for this person, and what it is worth
  const msg = $("#codeMsg"), codeIn = $("#codeIn");
  const say = (text, good) => { msg.hidden = !text; msg.textContent = text || ""; msg.className = `buy-code-msg ${good ? "ok" : "no"}`; };
  const check = (body) => api.post("/api/affiliate/validate", body).catch((e) => ({ valid: false, message: e.message }));
  codeIn.addEventListener("input", () => { codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
  $("#codeApply").addEventListener("click", async () => {
    const raw = codeIn.value.trim();
    if (!raw) { referral = null; say("", false); return paint(); }
    const r = await check({ code: raw });
    if (r.valid) {
      referral = { via: "coupon", code: raw, custom: r.custom || null };
      if (r.custom && r.custom.plan !== plan) { plan = r.custom.plan; try { history.replaceState(null, "", `#/buy?plan=${plan}`); } catch (er) { /* fine */ } } // the code is for the other plan: show that one
    }
    else { referral = null; say(r.message || "That code isn’t valid.", false); }
    paint();
  });
  // a code from an offer pop-up (in the address, or kept while signing in): typed in and checked, as if the person had typed it
  const offered = String((params && params.get("code")) || takeOfferCode() || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 30);
  if (offered && tier !== "pro") { codeIn.value = offered; $("#codeApply").click(); }
  const link = storedReferral();
  if (link) check({ ref: link }).then((r) => { if (r.valid && !referral) { referral = { via: "link", ref: link }; paint(); } });
  paint();
  // pressing Back on Stripe's page restores this page as it was: put the button back
  const onShow = (e) => { if (e.persisted) reset(); };
  window.addEventListener("pageshow", onShow);
  return { destroy() { window.removeEventListener("pageshow", onShow); } };
}
