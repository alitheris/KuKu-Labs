// buy.js — "Basic plan": choose monthly or yearly, then Stripe's secure checkout page.
// The price and length are decided by the server; this page only names the plan ("monthly" or "yearly") and asks it to start a checkout.
import { api, esc, fmtDate } from "./api.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";

const PLANS = {
  monthly: { months: 1, price: "$10", per: "one payment · one month", button: "Pay $10 with Stripe", save: "" },
  yearly: { months: 12, price: "$100", per: "one payment · twelve months", button: "Pay $100 with Stripe", save: "Save $20 · about $8.33 a month" },
};

/** Same calendar-month rule the server uses (Oct 4 + 1 month = Nov 4). */
function addMonths(ts, n) {
  const d = new Date(ts), day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

export function mount(view, { params } = {}) {
  const href = contactHref();
  const active = !!(ctx.plan && ctx.plan.active);
  const ends = active ? ctx.plan.expiresAt : 0;
  const on = payEnabled();
  let plan = params && params.get("plan") === "yearly" ? "yearly" : "monthly";

  view.innerHTML = `
  <section class="sec-pad acct">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <div class="crumb">Plan</div>
      <h1 class="acct-h">Basic plan</h1>
      <p class="acct-sub">Pay for the time you want. Nothing renews by itself.</p>
    </div>
    <div class="card buy-card" data-r="1">
      ${on ? `
      <div class="cl-seg" id="period" role="tablist" aria-label="Billing period">
        <button type="button" role="tab" data-plan="monthly">Monthly</button>
        <button type="button" role="tab" data-plan="yearly">Yearly <span class="mk-save">Save $20</span></button>
      </div>
      <div class="buy-price" style="margin-top:20px"><b id="price"></b><span id="per"></span></div>
      <div class="buy-save" id="save"></div>
      <ul class="buy-list">
        <li>Unlimited on-device text to speech, up to 10,000 characters each</li>
        <li>Voice cloning on your device</li>
        <li>Voice Enhancer: 30 a month, up to 30 minutes each</li>
        <li>Your last 5 generations kept in your browser</li>
        <li>Cloud voices, coming very soon: 2 generations a day, 5,000 characters each</li>
      </ul>
      <p class="acct-note" id="note"></p>
      <div class="acct-btns">
        <button class="btn-dark" id="pay" style="padding:14px 28px;font-size:16px"></button>
        <a class="btn-ghost" href="#/account" style="padding:14px 24px;font-size:16px">Not now</a>
      </div>
      <div class="buy-err" id="payErr" role="alert" hidden></div>
      <p class="buy-fine">You’ll pay on Stripe’s secure page, which shows the payment methods available where you are. We never see or store your card details. By paying you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>. Looking for more? <a href="/pricing#plans">Pro is coming soon</a>.</p>`
      : `
      <div class="buy-price"><b>$10</b><span>a month · $100 a year</span></div>
      <p class="acct-note">Online payment isn’t available just yet. Please contact us and we’ll activate your plan.</p>
      <div class="acct-btns">${href ? `<a class="btn-dark" href="${esc(href)}" target="_blank" rel="noopener">Contact us</a>` : ""}<a class="btn-ghost" href="#/account">Back to my account</a></div>`}
    </div>
  </section>`;

  const $ = (s) => view.querySelector(s);
  const btn = $("#pay"), err = $("#payErr");
  function paint() {
    if (!on) return;
    const p = PLANS[plan];
    $("#price").textContent = p.price;
    $("#per").textContent = p.per;
    $("#save").textContent = p.save;
    $("#save").hidden = !p.save;
    $("#note").innerHTML = active
      ? `You’re on the plan until <b>${esc(fmtDate(ends))}</b>. This adds ${p.months === 1 ? "one month" : "twelve months"}, so it would run until <b>${esc(fmtDate(addMonths(ends, p.months)))}</b>.`
      : `Your plan switches on automatically as soon as the payment is confirmed: no waiting, nothing to send us.`;
    if (!btn.disabled) btn.textContent = p.button;
    view.querySelectorAll("#period [data-plan]").forEach((b) => { const sel = b.dataset.plan === plan; b.classList.toggle("on", sel); b.setAttribute("aria-selected", String(sel)); });
  }
  const reset = () => { if (btn) { btn.disabled = false; btn.textContent = PLANS[plan].button; } };
  if (on) {
    $("#period").addEventListener("click", (e) => {
      const b = e.target.closest("[data-plan]");
      if (!b || b.dataset.plan === plan) return;
      plan = b.dataset.plan;
      try { history.replaceState(null, "", `#/buy?plan=${plan}`); } catch (er) { /* not important */ }
      paint();
    });
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Taking you to Stripe…";
      err.hidden = true;
      try {
        try { sessionStorage.setItem("kuku_exp_before", String((ctx.plan && ctx.plan.expiresAt) || 0)); } catch (e) { /* private mode */ }
        const { url } = await api.post("/api/stripe/checkout", { plan });
        const u = new URL(url);
        if (u.protocol !== "https:" || !/(^|\.)stripe\.com$/.test(u.hostname)) throw new Error("Unexpected checkout address.");
        location.href = url;
      } catch (e) {
        err.textContent = e.message || "We couldn’t start the checkout. Please try again.";
        err.hidden = false;
        reset();
      }
    });
    paint();
  }
  // pressing Back on Stripe's page restores this page as it was: put the button back
  const onShow = (e) => { if (e.persisted) reset(); };
  window.addEventListener("pageshow", onShow);
  return { destroy() { window.removeEventListener("pageshow", onShow); } };
}
