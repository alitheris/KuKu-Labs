// affiliate.js — #/affiliate: join the affiliate program, choose a coupon code, and follow clicks, sales and earnings.
// Every number on this page comes from the server's signed ledger; nothing here can change one.
import { api, esc, toast, fmtDate } from "./api.js";
import { ctx } from "./ctx.js";

const money = (c) => `$${(Number(c || 0) / 100).toFixed(2)}`;
const monthName = (t) => new Date(t).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
/** The 6-month program: progress towards it this month, or what it pays once it is on. */
const promoCard = (d) => {
  const p = d.promotion;
  if (!p) return "";
  if (d.sixMonth) return `<div class="card aff-promo aff-promo-on" data-r="2"><div class="lbl" style="font-size:15px">6-month program <span class="aff-tag">Active</span></div><p class="acct-note" style="margin:8px 0 0">${p.since ? `Unlocked on ${esc(fmtDate(p.since))}. ` : ""}Every customer you referred earns you <b>${money(d.commissionCents)} for each month they pay</b>, for up to ${p.months} months from their first payment (the first payment is month 1). If a customer cancels, their payments stop and so do yours; the months already paid stay yours.</p>${d.monthlyCents ? `<p class="acct-note" style="margin:8px 0 0">Earned from monthly payments so far: <b>${money(d.monthlyCents)}</b>.</p>` : ""}</div>`;
  const pct = Math.min(100, Math.round((p.sales / p.target) * 100));
  return `<div class="card aff-promo" data-r="2"><div class="lbl" style="font-size:15px">Unlock the 6-month program</div><div class="aff-bar" aria-hidden="true"><i style="width:${pct}%"></i></div><p class="acct-note" style="margin:8px 0 0"><b>${p.sales} of ${p.target}</b> sales this month · the count starts again on ${esc(monthName(p.resetsAt))}. Make ${p.target} sales in one calendar month and you move to the 6-month program automatically: you then earn ${money(d.commissionCents)} for every month a customer you referred keeps paying, for up to ${p.months} months.</p></div>`;
};
const copy = async (text, what) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied.`); } catch (e) { toast("Copy it by hand: select the text and press Ctrl+C."); } };

export async function mount(view) {
  view.innerHTML = '<div class="boot" aria-label="Loading"><span></span></div>';
  let d;
  try { d = await api.get("/api/affiliate"); } catch (e) {
    view.innerHTML = `<section class="sec-pad acct"><h1 class="acct-h">Affiliate program</h1><p class="acct-sub">${esc(e.message || "We couldn’t load this just now.")} <a href="#/affiliate">Try again</a></p></section>`;
    return null;
  }
  let alive = true;
  const head = (sub) => `<div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both;margin-bottom:24px"><div class="crumb"><a href="#/account" style="color:inherit">Account</a> / Affiliate</div><h1 class="acct-h">Affiliate program</h1><p class="acct-sub">${sub}</p></div>`;

  function paint() {
    if (!alive) return;
    if (d.status === "none") return paintIntro();
    if (d.status === "active" && !d.code) return paintCode();
    paintDashboard();
  }

  // ------------------------------------------------------------------------------------------ 1. not an affiliate yet
  function paintIntro(step = "intro") {
    if (step === "terms") {
      view.innerHTML = `<section class="sec-pad acct">${head("One last step.")}
      <div class="card aff-terms" data-r="1">
        <div class="lbl" style="font-size:16px">Affiliate Terms</div>
        <ul class="aff-rules">
          <li>You earn <b>$2</b> for each new subscriber who pays for the first time through your code or link. They save $2 on their first month, or $10 on their first year.</li>
          <li><b>Tampering with the affiliate data results in the permanent ban of your email address</b> and the loss of unpaid commissions.</li>
          <li>Make <b>50 sales in one calendar month</b> and you move to the <b>6-month program</b> automatically: you then earn $2 for each month a customer you referred keeps paying, for up to 6 months. If they cancel, payments for that customer stop.</li>
          <li>You can’t expect a payout before you have <b>$20</b> payable. Commissions become payable after a short holding period.</li>
          <li>Buying through your own code or link, fake accounts, bots and paid clicks are not allowed, and those sales earn nothing.</li>
          <li>Refunded or reversed sales are taken back. You must clearly say you earn a commission when you share your code or link.</li>
          <li>We keep a record of activity on affiliate accounts, and automatic safeguards can pause an account that shows signs of tampering.</li>
        </ul>
        <p class="acct-note">By pressing the button below you agree to our <a href="/affiliate-terms" target="_blank" rel="noopener">Affiliate Terms and Conditions</a>.</p>
        <div class="acct-btns"><button class="btn-dark" id="agree" style="padding:14px 28px;font-size:16px">I agree — activate my affiliate account</button><button class="btn-ghost" id="back" style="padding:14px 24px;font-size:16px">Not now</button></div>
        <div class="buy-err" id="err" role="alert" hidden></div>
      </div></section>`;
      view.querySelector("#back").onclick = () => paintIntro();
      view.querySelector("#agree").onclick = async (e) => {
        e.target.disabled = true;
        try { d = await api.post("/api/affiliate/activate", { accept: true }); await ctx.refresh(); paint(); toast("Your affiliate account is active."); }
        catch (er) { e.target.disabled = false; const b = view.querySelector("#err"); b.textContent = er.message; b.hidden = false; }
      };
      return;
    }
    view.innerHTML = `<section class="sec-pad acct">${head("Earn money by sharing KUKU Labs.")}
    <div class="card" data-r="1">
      <div class="aff-hero"><b>${money(d.commissionCents)}</b><span>for every person who subscribes through you</span></div>
      <ul class="aff-rules">
        <li>You get your own <b>coupon code</b> and your own <b>link</b>.</li>
        <li>Anyone who uses either pays <b>${money(1000 - d.discountCents.monthly)} instead of $10</b> for their first month, or <b>${money(10000 - d.discountCents.yearly)} instead of $100</b> for their first year.</li>
        <li>You earn <b>${money(d.commissionCents)}</b> for each new subscriber. Ten sales are $20.</li>
        <li>Make <b>${d.promoSales || 50} sales in one calendar month</b> and unlock the <b>6-month program</b>: ${money(d.commissionCents)} for every month a customer you referred keeps paying, for up to ${d.bonusMonths || 6} months.</li>
        <li>Request your payout once <b>${money(d.minPayoutCents)}</b> is payable.</li>
      </ul>
      <div class="acct-btns"><button class="btn-dark" id="start" style="padding:14px 28px;font-size:16px">Activate my affiliate account</button><a class="btn-ghost" href="/affiliate-program" style="padding:14px 24px;font-size:16px">Read more</a></div>
    </div></section>`;
    view.querySelector("#start").onclick = () => paintIntro("terms");
  }

  // ------------------------------------------------------------------------------------------ 2. choose the coupon code (once)
  function paintCode() {
    view.innerHTML = `<section class="sec-pad acct">${head("Choose your coupon code.")}
    <div class="card" data-r="1">
      <div class="lbl" style="font-size:16px">Your coupon code</div>
      <p class="acct-note" style="margin-top:6px">This is what people type to get $2 off. Choose one your audience will remember: 4 to 20 letters and numbers. Only you can have it. You can delete it later and choose a new one; your personal link stays the same.</p>
      <input id="code" class="inp aff-code" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="for example ALEX10" aria-label="Coupon code">
      <div class="acct-btns"><button class="btn-dark" id="make" style="padding:14px 28px;font-size:16px">Create my code and link</button></div>
      <div class="buy-err" id="err" role="alert" hidden></div>
    </div></section>`;
    const input = view.querySelector("#code"), err = view.querySelector("#err");
    input.addEventListener("input", () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); err.hidden = true; });
    view.querySelector("#make").onclick = async (e) => {
      if (!confirm(`Your code will be ${input.value.toUpperCase()}. Continue?`)) return;
      e.target.disabled = true;
      try { d = await api.post("/api/affiliate/coupon", { code: input.value }); paint(); toast("Your code and link are ready."); }
      catch (er) { e.target.disabled = false; err.textContent = er.message; err.hidden = false; }
    };
  }

  // ------------------------------------------------------------------------------------------ 3. the dashboard
  function paintDashboard() {
    const s = d.stats, ok = d.status === "active";
    const need = Math.max(0, d.minPayoutCents - s.payableCents), pct = Math.min(100, Math.round((s.payableCents / d.minPayoutCents) * 100));
    view.innerHTML = `<section class="sec-pad acct">${head("Your clicks, sales and earnings.")}
    ${d.status === "suspended" ? `<div class="aff-notice" role="status"><b>Your affiliate account is paused.</b> New sales aren’t counted and payouts are on hold while we look at it. Please contact us.</div>` : ""}
    ${d.underReview ? `<div class="aff-notice" role="status"><b>Your account is being reviewed.</b> Payouts are on hold for now. We’ll be in touch.</div>` : ""}
    <div class="aff-stats" data-r="1">
      <div class="card aff-stat"><span>Earnings</span><b>${money(s.earnedCents)}</b></div>
      <div class="card aff-stat"><span>Payable</span><b>${money(s.payableCents)}</b></div>
      <div class="card aff-stat"><span>Pending</span><b>${money(s.pendingCents)}</b>${d.holdDays ? `<i>Payable after ${d.holdDays} days</i>` : ""}</div>
      <div class="card aff-stat"><span>Paid out</span><b>${money(s.paidCents)}</b></div>
    </div>
    <div class="aff-stats aff-stats3" data-r="2">
      <div class="card aff-stat"><span>Link clicks</span><b>${s.clicks}</b></div>
      <div class="card aff-stat"><span>People who bought</span><b>${s.buyers}</b></div>
      <div class="card aff-stat"><span>Sales</span><b>${s.sales}</b></div>
    </div>
    ${promoCard(d)}
    <div class="card aff-share" data-r="3">
      <div class="lbl" style="font-size:15px">Your coupon code and link</div>
      <div class="aff-row"><span>Coupon code</span><code id="cCode">${esc(d.code)}</code><button class="pillbtn" data-copy="code">Copy</button><button class="pillbtn" id="delCode">Delete</button></div>
      <div class="aff-row"><span>Your link</span><code id="cLink">${esc(d.link)}</code><button class="pillbtn" data-copy="link">Copy</button></div>
      <p class="acct-note" style="margin:6px 0 0">People who use either one pay ${money(1000 - d.discountCents.monthly)} instead of $10 for their first month (or ${money(10000 - d.discountCents.yearly)} instead of $100 for their first year), and you earn ${money(d.commissionCents)} for each one. Please say clearly that you earn a commission when you share them.</p>
    </div>
    <div class="card aff-payout" data-r="4">
      <div class="lbl" style="font-size:15px">Payout</div>
      <div class="aff-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <p class="acct-note" style="margin:8px 0 14px">${d.request ? `Payout request <b>${esc(d.request.code)}</b> for ${money(d.request.amountCents)} is recorded. Email it to us so we can pay you, and we’ll mark it as paid here.`
        : s.payableCents >= d.minPayoutCents ? `You have ${money(s.payableCents)} ready to pay out.` : `The minimum payout is ${money(d.minPayoutCents)}. ${s.payableCents ? `You need ${money(need)} more.` : `Earnings become payable ${d.holdDays} days after each sale.`}`}</p>
      <div class="acct-btns" id="payBtns">
        ${d.request ? `<button class="btn-dark" id="wa" style="padding:12px 22px;font-size:15px">Email us your request</button>` : `<button class="btn-dark" id="ask" style="padding:12px 22px;font-size:15px" ${d.canRequest ? "" : "disabled"}>Request payout</button>`}
      </div>
      <div class="aff-waBox" id="waBox" hidden></div>
    </div>
    <div class="card" data-r="5">
      <div class="lbl" style="font-size:15px">Recent earnings</div>
      ${d.recent.length ? `<div class="aff-list">${d.recent.map((r) => `<div class="aff-li"><span>${esc(fmtDate(r.at))} · ${r.month > 1 ? `monthly payment, month ${r.month} of 6` : "new subscriber"}</span><span>${money(r.amountCents)}${r.releasesAt > Date.now() ? ` <em>payable ${esc(fmtDate(r.releasesAt))}</em>` : ""}</span></div>`).join("")}</div>` : `<div class="empty">No sales yet. Share your code or link to get started.</div>`}
      ${d.payouts.length ? `<div class="lbl" style="font-size:15px;margin-top:20px">Paid to you</div><div class="aff-list">${d.payouts.map((p) => `<div class="aff-li"><span>${esc(fmtDate(p.at))}</span><span>${money(p.amountCents)}</span></div>`).join("")}</div>` : ""}
    </div>
    <p class="buy-fine" style="margin-top:18px">By being an affiliate you agree to the <a href="/affiliate-terms" target="_blank" rel="noopener">Affiliate Terms</a>. ${ok ? "" : ""}</p></section>`;
    const del = view.querySelector("#delCode");
    if (del) del.onclick = async () => {
      if (!confirm(`Delete the code ${d.code}? It stops working right away and can’t be used by anyone again. You’ll choose a new code next; your link stays the same, and sales you already made still count.`)) return;
      del.disabled = true;
      try { d = await api.post("/api/affiliate/coupon/delete", {}); paint(); toast("Code deleted. Choose a new one."); }
      catch (er) { del.disabled = false; toast(er.message || "We couldn’t delete it. Please try again."); }
    };
    view.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => (b.dataset.copy === "code" ? copy(d.code, "Your code") : copy(d.link, "Your link"))));
    const showWa = (r) => {
      const box = view.querySelector("#waBox");
      box.hidden = false;
      const m = r.email;
      box.innerHTML = `<p class="acct-note" style="margin:0 0 10px">Your request <b>${esc(r.request.code)}</b> (${money(r.request.amountCents)}) is recorded. Email us this message${m.to ? ` at <b>${esc(m.to)}</b>` : ""}:</p><pre class="aff-msg">${esc(m.message)}</pre><div class="acct-btns">${m.url ? `<a class="btn-dark" href="${esc(m.url)}" style="padding:12px 22px;font-size:15px">Open email</a>` : ""}<button class="btn-ghost" id="cpm" style="padding:12px 22px;font-size:15px">Copy message</button></div>`;
      box.querySelector("#cpm").onclick = () => copy(m.message, "The message");
    };
    const request = async (btn) => {
      btn.disabled = true;
      try { const r = await api.post("/api/affiliate/payout-request", {}); d = await api.get("/api/affiliate"); paint(); showWa(r); toast("Payout requested."); }
      catch (er) { btn.disabled = false; toast(er.message || "We couldn’t record that. Please try again."); }
    };
    const ask = view.querySelector("#ask"), wa = view.querySelector("#wa");
    if (ask) ask.onclick = () => request(ask);
    if (wa) wa.onclick = () => request(wa); // (asking again returns the same request and the same message)
  }

  paint();
  return { destroy() { alive = false; } };
}
