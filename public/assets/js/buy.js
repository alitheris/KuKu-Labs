// buy.js — "Monthly plan": a short confirmation, then Stripe's secure checkout page.
// The price and what is bought are decided by the server; this page only asks it to start a checkout.
import { api, esc, fmtDate } from "./api.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";

/** Same calendar-month rule the server uses (Oct 4 + 1 month = Nov 4). */
function addMonth(ts) {
  const d = new Date(ts), day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

export function mount(view) {
  const href = contactHref();
  const active = !!(ctx.plan && ctx.plan.active);
  const ends = active ? ctx.plan.expiresAt : 0;
  const on = payEnabled();
  view.innerHTML = `
  <section class="sec-pad acct">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <div class="crumb">Plan</div>
      <h1 class="acct-h">Monthly plan</h1>
      <p class="acct-sub">One month of everything, for $10. It doesn’t renew by itself.</p>
    </div>
    <div class="card buy-card" data-r="1">
      ${on ? `
      <div class="buy-price"><b>$10</b><span>one payment · one month</span></div>
      <ul class="buy-list">
        <li>Unlimited on-device text to speech, up to 10,000 characters each</li>
        <li>Voice cloning, on your device and in the Cloud</li>
        <li>Cloud voices: 2 generations a day, up to 5,000 characters each</li>
        <li>Voice Enhancer: 30 a month, up to 30 minutes each</li>
      </ul>
      <p class="acct-note">${active ? `You’re on the plan until <b>${esc(fmtDate(ends))}</b>. Buying adds one more month, so it would run until <b>${esc(fmtDate(addMonth(ends)))}</b>.` : `Your plan switches on automatically as soon as the payment is confirmed: no waiting, nothing to send us.`}</p>
      <div class="acct-btns">
        <button class="btn-dark" id="pay" style="padding:14px 28px;font-size:16px">Pay $10 with Stripe</button>
        <a class="btn-ghost" href="#/account" style="padding:14px 24px;font-size:16px">Not now</a>
      </div>
      <div class="buy-err" id="payErr" role="alert" hidden></div>
      <p class="buy-fine">You’ll pay on Stripe’s secure page, which shows the payment methods available where you are. We never see or store your card details. By paying you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>`
      : `
      <div class="buy-price"><b>$10</b><span>one month</span></div>
      <p class="acct-note">Online payment isn’t available just yet. Please contact us and we’ll activate your plan.</p>
      <div class="acct-btns">${href ? `<a class="btn-dark" href="${esc(href)}" target="_blank" rel="noopener">Contact us</a>` : ""}<a class="btn-ghost" href="#/account">Back to my account</a></div>`}
    </div>
  </section>`;

  const btn = view.querySelector("#pay"), err = view.querySelector("#payErr");
  const reset = () => { if (btn) { btn.disabled = false; btn.textContent = "Pay $10 with Stripe"; } };
  if (btn) {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Taking you to Stripe…";
      err.hidden = true;
      try {
        try { sessionStorage.setItem("kuku_exp_before", String((ctx.plan && ctx.plan.expiresAt) || 0)); } catch (e) { /* private mode */ }
        const { url } = await api.post("/api/stripe/checkout");
        const u = new URL(url);
        if (u.protocol !== "https:" || !/(^|\.)stripe\.com$/.test(u.hostname)) throw new Error("Unexpected checkout address.");
        location.href = url;
      } catch (e) {
        err.textContent = e.message || "We couldn’t start the checkout. Please try again.";
        err.hidden = false;
        reset();
      }
    });
  }
  // pressing Back on Stripe's page restores this page as it was: put the button back
  const onShow = (e) => { if (e.persisted) reset(); };
  window.addEventListener("pageshow", onShow);
  return { destroy() { window.removeEventListener("pageshow", onShow); } };
}
