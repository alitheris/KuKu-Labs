// admin.js — the owner's panel: activate a month, continue it, or end it.
import { regular, pricing } from "./prices.js";
import { api, esc, toast, fmtDate } from "./api.js";

const DAY = 864e5;

function status(u) {
  if (u.active) {
    const d = Math.max(1, Math.ceil((u.expiresAt - Date.now()) / DAY));
    return { tag: "on", text: `Active · ${d} day${d === 1 ? "" : "s"} left`, sub: `Until ${fmtDate(u.expiresAt)}` };
  }
  if (u.expiresAt) return { tag: "exp", text: "Expired", sub: `Ended ${fmtDate(u.expiresAt)}` };
  return { tag: "off", text: "No plan", sub: u.hasSignedIn ? "Signed in" : "Hasn’t signed in yet" };
}

export function mountAdmin(body) {
  body.innerHTML = `
  <div style="display:flex;flex-direction:column;gap:20px">
    <div class="card" id="fnCard">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div class="lbl" style="font-size:15px">Funnel <span style="color:#86868b;font-weight:500">· people at each step</span></div>
        <div class="fn-days" role="group" aria-label="Period">${[7, 30, 90].map((d) => `<button type="button" class="pillbtn${d === 30 ? " dark" : ""}" data-fn-days="${d}" aria-pressed="${d === 30}">${d} days</button>`).join("")}</div>
      </div>
      <div id="fnBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card">
      <div class="lbl" style="font-size:15px">Activate someone’s plan</div>
      <p class="adm-p">Enter their Google email. They get one month from now — it works even if they haven’t signed in yet.</p>
      <form id="addForm" class="adm-add">
        <input id="addEmail" class="inp" type="email" placeholder="name@gmail.com" autocomplete="off" required>
        <button class="act" style="width:auto;padding:13px 24px" type="submit">Activate 1 month</button>
      </form>
    </div>
    <div class="card" id="payCard">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div class="lbl" style="font-size:15px">Payments</div><span id="payMode"></span></div>
      <div id="payBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card" id="prCard">
      <div class="lbl" style="font-size:15px">Prices and sale <span style="color:#86868b;font-weight:500">· only you can see this</span></div>
      <p class="adm-p">Change what Basic and Pro cost, or start a sale on any of them. A sale shows on the home page, the pricing page, the payment page and the free users’ offer pop-ups, and Stripe charges the sale price automatically. A new price is for new subscribers: people who already pay keep their price.</p>
      <div id="prBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card" id="cpCard">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div class="lbl" style="font-size:15px">Coupon codes <span style="color:#86868b;font-weight:500">· only you can see this</span></div></div>
      <p class="adm-p">Make a code with your own price for the Basic plan, from full price down to free. Give it to someone; they type it on the payment page. Delete it when you’re done and it stops working at once (anyone who already used it keeps their price).</p>
      <div id="cpBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card" id="ofCard">
      <div class="lbl" style="font-size:15px">Offer pop-ups for free users <span style="color:#86868b;font-weight:500">· only you can see this</span></div>
      <p class="adm-p">A small card for people without a plan: after each voiceover, when they reach the free limit, and when they open a tool that needs a plan. It shows your sale (if one is on), your message and, if you choose, one of your coupon codes with a button to the payment page that has the code typed in.</p>
      <div id="ofBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card" id="affCard">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div class="lbl" style="font-size:15px">Affiliates</div><input class="inp" id="affQ" type="search" placeholder="Search email, code or request ID" style="max-width:280px;padding:8px 12px" aria-label="Search affiliates"></div>
      <div id="affBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card" id="inCard">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div class="lbl" style="font-size:15px">Interested free users <span style="color:#86868b;font-weight:500">· the people most likely to buy</span></div>
        <div class="fn-days" role="group" aria-label="Period">${[7, 30, 90].map((d) => `<button type="button" class="pillbtn${d === 30 ? " dark" : ""}" data-in-days="${d}" aria-pressed="${d === 30}">${d} days</button>`).join("")}</div>
      </div>
      <p class="adm-p">People without a plan, ranked by how much and how often they use the site. Hitting the free limit, looking at the plans and starting a checkout count the most. Pick some and email them an offer: a sale, or one of your coupon codes.</p>
      <div id="inBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card" id="emCard">
      <div class="lbl" style="font-size:15px">Send an email</div>
      <div id="emBody"><div class="empty">Loading…</div></div>
    </div>
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px">
        <div class="lbl" style="font-size:15px">People <span id="count" style="color:#86868b;font-weight:500"></span></div>
        <div class="adm-btns" style="align-items:center">
          <button type="button" class="pillbtn" id="paidOnly" aria-pressed="false">Paid only</button>
          <input id="month" class="inp" type="month" aria-label="Usage month" style="width:auto;padding:9px 12px">
          <input id="q" class="inp" type="search" placeholder="Search name or email" style="max-width:260px;padding:10px 14px">
        </div>
      </div>
      <div class="adm-total" id="total" hidden></div>
      <div id="list" class="adm-list"><div class="empty">Loading…</div></div>
    </div>
    <div class="card"><div class="lbl" style="font-size:15px">Recent activity</div><div id="log" class="adm-log"><div class="empty">Loading…</div></div></div>
  </div>`;
  const $ = (id) => body.querySelector(id);
  mountFunnel(body.querySelector("#fnCard"));
  let users = [];
  let timer = null;
  let showAll = false; // false: the newest 200; true: everyone
  let paidOnly = false; // true: only people with an active plan
  const thisMonth = () => new Date().toISOString().slice(0, 7);
  $("#month").value = thisMonth(); $("#month").max = thisMonth();
  const k = (x) => Number(x || 0).toLocaleString();
  const monthName = (key) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  /** What this person used in the chosen month: private voices, and cloud characters against their plan's allowance. */
  function usageLine(u) {
    const g = u.usage; if (!g) return "";
    const priv = `Private TTS <b>${k(g.privateChars)}</b> chars${g.privateGenerations ? ` · ${k(g.privateGenerations)} voiceover${g.privateGenerations === 1 ? "" : "s"}` : ""}`;
    const pct = g.cloudLimit ? Math.min(100, Math.round((g.cloudChars / g.cloudLimit) * 100)) : 0;
    const cloud = g.cloudLimit ? `Cloud <b>${k(g.cloudChars)}</b> of ${k(g.cloudLimit)} (${pct}%)` : `Cloud <b>${k(g.cloudChars)}</b> chars`;
    const trial = g.trialChars ? ` · Trial ${k(g.trialChars)}` : "";
    return `<div class="adm-use">${priv}<span aria-hidden="true"> · </span>${cloud}${trial}${g.cloudLimit ? `<i class="adm-usebar${pct >= 90 ? " hi" : ""}"><i style="width:${pct}%"></i></i>` : ""}</div>`;
  }

  function row(u) {
    const s = status(u);
    const label = u.active ? "Add 1 month" : u.expiresAt ? "Continue 1 month" : "Activate 1 month";
    return `<div class="adm-row" data-id="${esc(u.id)}">
      <div class="adm-who"><div class="adm-name">${esc(u.name || u.email)}</div><div class="adm-mail">${esc(u.email)}</div><div class="adm-sub">Joined ${u.createdAt ? esc(fmtDate(u.createdAt)) : "—"}</div>${usageLine(u)}</div>
      <div class="adm-st"><span class="tag ${s.tag}">${s.text}${u.active && u.tier ? ` · ${u.tier === "pro" ? "Pro" : "Basic"}` : ""}</span><div class="adm-sub">${s.sub}</div></div>
      <div class="adm-btns">
        <button class="pillbtn dark" data-act="activate">${label}</button>
        ${u.active ? `<button class="pillbtn" data-act="revoke">End now</button>` : ""}
      </div>
    </div>`;
  }

  async function load() {
    try {
      const q = $("#q").value.trim();
      const qs = new URLSearchParams(); if (q) qs.set("q", q); if (showAll) qs.set("all", "1"); if (paidOnly) qs.set("paid", "1");
      if ($("#month").value && $("#month").value !== thisMonth()) qs.set("month", $("#month").value);
      const j = await api.get(`/api/admin/users${qs.toString() ? `?${qs}` : ""}`);
      users = j.users;
      $("#count").textContent = `· ${j.total.toLocaleString()} in total`;
      const tot = $("#total");
      tot.hidden = false;
      tot.innerHTML = `<div class="adm-stats"><div><b>${j.total.toLocaleString()}</b><span>accounts</span></div><div><b>${j.paying.toLocaleString()}</b><span>with an active plan</span></div><div><b>${(j.total - j.paying).toLocaleString()}</b><span>free</span></div><div><b>${k(j.monthTotals.privateChars)}</b><span>private TTS chars · ${esc(monthName(j.month))}</span></div><div><b>${k(j.monthTotals.cloudChars)}</b><span>cloud chars · ${esc(monthName(j.month))}</span></div></div>
        <div class="adm-btns">
          <span class="adm-sub">${j.paid ? `${users.length.toLocaleString()} with an active plan · ` : ""}${q ? `${users.length.toLocaleString()} match${users.length === 1 ? "es" : ""}` : j.all ? `Showing all ${users.length.toLocaleString()}` : `Showing the newest ${users.length.toLocaleString()}`}</span>
          ${!j.all && !j.paid && j.total > users.length ? `<button class="pillbtn dark" id="showAll">Show all ${j.total.toLocaleString()} people</button>` : ""}
          ${j.all && !q ? `<button class="pillbtn" id="showNew">Show newest only</button>` : ""}
          <button class="pillbtn" id="copyMails">Copy emails</button>
          <button class="pillbtn" id="csv">Download list (CSV)</button>
        </div>`;
      tot.querySelector("#showAll")?.addEventListener("click", () => { showAll = true; $("#list").innerHTML = `<div class="empty">Loading everyone…</div>`; load(); });
      tot.querySelector("#showNew")?.addEventListener("click", () => { showAll = false; load(); });
      tot.querySelector("#copyMails").addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(users.map((u) => u.email).join("\n")); toast(`Copied ${users.length.toLocaleString()} email address${users.length === 1 ? "" : "es"}.`); }
        catch (e) { toast("Your browser didn’t allow copying."); }
      });
      tot.querySelector("#csv").addEventListener("click", () => {
        const cell = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
        const lines = [["Name", "Email", "Joined", "Last sign-in", "Plan", "Plan ends", `Private TTS chars ${j.month}`, `Private TTS voiceovers ${j.month}`, `Cloud chars ${j.month}`, "Cloud allowance", "Trial chars (all time)"].map(cell).join(",")].concat(users.map((u) => [u.name || "", u.email, u.createdAt ? new Date(u.createdAt).toISOString().slice(0, 10) : "", u.lastLogin ? new Date(u.lastLogin).toISOString().slice(0, 10) : "", u.active ? (u.tier || "active") : "free", u.expiresAt ? new Date(u.expiresAt).toISOString().slice(0, 10) : "", u.usage.privateChars, u.usage.privateGenerations, u.usage.cloudChars, u.usage.cloudLimit, u.usage.trialChars].map(cell).join(",")));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
        a.download = `kuku-labs-people-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      });
      $("#list").innerHTML = users.length ? users.map(row).join("") : `<div class="empty">${q ? "No one matches that." : "No one has signed in yet."}</div>`;
    } catch (e) {
      $("#list").innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }

  async function loadLog() {
    try {
      const { log } = await api.get("/api/admin/log");
      $("#log").innerHTML = log.length
        ? log
            .slice(0, 12)
            .map((l) => `<div class="adm-logrow"><span>${l.action === "revoke" ? "Ended" : l.action === "stripe_payment" ? `Paid online (${l.months} month${l.months === 1 ? "" : "s"}) for` : l.action === "stripe_renewal" ? `Renewed online (${l.months} month${l.months === 1 ? "" : "s"}) for` : l.action === "stripe_cancel" ? "Subscription ended for" : l.action === "stripe_refund" ? `Refunded online, ${Math.abs(l.months)} month${Math.abs(l.months) === 1 ? "" : "s"} taken off, for` : `Activated ${l.months} month${l.months === 1 ? "" : "s"} for`} <b>${esc(l.userEmail || "—")}</b></span><span class="adm-sub">${l.expiresAfter ? `until ${fmtDate(l.expiresAfter)} · ` : ""}${fmtDate(l.createdAt)}</span></div>`)
            .join("")
        : `<div class="empty">Nothing yet.</div>`;
    } catch (e) {
      $("#log").innerHTML = "";
    }
  }

  $("#addForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#addEmail").value.trim();
    if (!email) return;
    try {
      const { user } = await api.post("/api/admin/users/activate", { email, months: 1 });
      toast(`Activated ${user.email} until ${fmtDate(user.expiresAt)}.`);
      $("#addEmail").value = "";
      load();
      loadLog();
    } catch (err) {
      toast(err.message);
    }
  });

  $("#list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const u = users.find((x) => x.id === b.closest("[data-id]").dataset.id);
    if (!u) return;
    b.disabled = true;
    try {
      if (b.dataset.act === "revoke") {
        if (!confirm(`End ${u.email}’s plan right now?`)) return (b.disabled = false);
        await api.post("/api/admin/users/revoke", { userId: u.id });
        toast(`Ended ${u.email}’s plan.`);
      } else {
        const { user } = await api.post("/api/admin/users/activate", { userId: u.id, months: 1 });
        toast(`${user.email} is active until ${fmtDate(user.expiresAt)}.`);
      }
      load();
      loadLog();
    } catch (err) {
      toast(err.message);
      b.disabled = false;
    }
  });

  $("#q").addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(load, 250);
  });
  $("#month").addEventListener("change", load);
  $("#paidOnly").addEventListener("click", (e) => { paidOnly = !paidOnly; e.currentTarget.classList.toggle("dark", paidOnly); e.currentTarget.setAttribute("aria-pressed", String(paidOnly)); load(); });

  load();
  loadLog();
  loadPayments();
  loadAffiliates();
  mountPricing(document.querySelector("#prBody"));
  mountCoupons(document.querySelector("#cpBody"));
  mountPromo(document.querySelector("#ofBody"));
  const email = mountEmail($("#emBody"));
  mountInterested(body.querySelector("#inCard"), (emails) => { email.prefill(emails); body.querySelector("#emCard").scrollIntoView({ behavior: "smooth", block: "start" }); });
  return { destroy: () => { clearTimeout(timer); email.destroy(); } };
}


// ---------------------------------------------------------------------------- payments (Stripe)
// The funnel: how many PEOPLE reached each step in the period, the share that came from the step before, and the period before it.
// (Counted from the site's own event log, so ad blockers don't hide it; "Paid" is written by the server when Stripe confirms a first payment.)
function mountFunnel(card) {
  const box = card.querySelector("#fnBody");
  async function load(days) {
    try {
      const j = await api.get(`/api/admin/funnel?days=${days}`);
      const max = Math.max(1, ...j.steps.map((s) => s.people));
      box.innerHTML = `<div class="fn-rows">${j.steps.map((s) => {
        const diff = s.people - s.previousPeople;
        return `<div class="fn-row"><span class="fn-name">${esc(s.label)}</span><span class="fn-bar" aria-hidden="true"><i style="width:${Math.max(s.people ? 2 : 0, (s.people / max) * 100)}%"></i></span><b>${s.people.toLocaleString()}</b><span class="fn-rate">${s.fromPrevious === null ? "" : s.fromPrevious + "% of the step before"}</span><span class="fn-prev">${s.previousPeople.toLocaleString()} before${diff ? ` (${diff > 0 ? "+" : "−"}${Math.abs(diff).toLocaleString()})` : ""}</span></div>`;
      }).join("")}</div><p class="adm-p" style="margin:12px 0 0">The last ${j.days} days, next to the ${j.days} days before them. Targets: guest generations ≥ 25% of visitors, sign-ups ≥ 20% of guests, activated ≥ 60% of sign-ups, paid ≥ 8% of activated. Guest generations stay at 0 until trying without an account is switched on.</p>`;
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message || "The funnel couldn’t be loaded.")}</div>`; }
  }
  card.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fn-days]");
    if (!b) return;
    card.querySelectorAll("[data-fn-days]").forEach((x) => { x.classList.toggle("dark", x === b); x.setAttribute("aria-pressed", String(x === b)); });
    load(Number(b.dataset.fnDays));
  });
  load(30);
}

async function loadPayments() {
  const box = document.querySelector("#payBody");
  if (!box) return;
  try {
    const d = await api.get("/api/admin/payments");
    const money = (c, cur = "usd") => `${cur && cur.toLowerCase() !== "usd" ? cur.toUpperCase() + " " : "$"}${(c / 100).toFixed(2)}`;
    const sum = (t) => { const p = t.paid || { n: 0, cents: 0 }, r = t.refunded || { n: 0, cents: 0 }; return `${p.n} paid · ${money(p.cents)}${r.n ? ` · ${r.n} refunded (${money(r.cents)})` : ""}`; };
    document.querySelector("#payMode").innerHTML = d.enabled
      ? `<span class="us-pill ${d.mode === "live" ? "" : "off"}">${d.mode === "live" ? "LIVE payments" : d.mode === "test" ? "TEST mode (no real money)" : "Payments on"}</span>`
      : `<span class="us-pill off">Payments not set up</span>`;
    const label = { paid: "Paid", refunded: "Refunded", review: "Needs review", orphan: "No account" };
    box.innerHTML = `
      ${d.needsReview ? `<div class="pay-banner late" style="margin:12px 0 4px"><div><b>${d.needsReview} payment${d.needsReview === 1 ? "" : "s"} need${d.needsReview === 1 ? "s" : ""} your attention.</b> Someone paid, but nothing was switched on automatically (the amount didn’t match the plan, or the account no longer exists). Check it in Stripe, then activate or refund it.</div></div>` : ""}
      <div class="adm-p" style="margin:10px 0 4px"><b>Live:</b> ${sum(d.totals.live)}<br><b>Test:</b> ${sum(d.totals.test)}</div>
      <div class="adm-log">${d.payments.length ? d.payments.map((p) => `<div class="adm-logrow"><span><b>${esc(p.email || "—")}</b> · ${money(p.amount || 0, p.currency)} for ${p.months} month${p.months === 1 ? "" : "s"} ${p.live ? "" : `<span class="us-pill off" style="font-size:11px;padding:1px 7px">TEST</span> `}<span class="us-pill ${p.status === "paid" ? "" : "off"}" style="font-size:11px;padding:1px 7px">${esc(label[p.status] || p.status)}</span></span><span>${esc(fmtDate(p.at))}</span></div>`).join("") : `<div class="empty">No payments yet.</div>`}</div>`;
  } catch (e) { box.innerHTML = `<div class="empty">Couldn’t load payments.</div>`; }
}

// ---------------------------------------------------------------------------- plan prices and the sale
function mountPricing(box) {
  if (!box) return;
  const m$ = (c) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;
  const dollars = (c) => (c / 100).toFixed(2).replace(/\.00$/, "");
  const PLANS4 = [["monthly", "Basic monthly", "#psM"], ["yearly", "Basic yearly", "#psY"], ["pro_monthly", "Pro monthly", "#psPM"], ["pro_yearly", "Pro yearly", "#psPY"]];
  const BUILT = { monthly: 1000, yearly: 10000, pro_monthly: 5000, pro_yearly: 50000 };
  const pname = (p) => (PLANS4.find((x) => x[0] === p) || [p, p])[1];
  let d = null;
  async function load() {
    try { d = await api.get("/api/admin/pricing"); } catch (e) { box.innerHTML = `<div class="empty">Couldn’t load prices.</div>`; return; }
    paint();
  }
  function saleText(s) {
    const span = s.duration === "once" ? "the first payment" : s.duration === "repeating" ? `the first ${s.months} months` : "every payment, for as long as they stay";
    const plans = s.plans.map(pname).join(", ");
    return `${s.label ? `<b>${esc(s.label)}</b> · ` : ""}${s.percent}% off ${plans}, for ${span}${s.endsAt ? ` · ends ${esc(fmtDate(s.endsAt))}` : " · no end date"}`;
  }
  function paint() {
    const live = d.sale;
    box.innerHTML = `
      <div class="pr-grid">
        <div class="pr-col">
          <div class="lbl" style="font-size:13.5px;margin-bottom:8px">Regular prices</div>
          ${PLANS4.map(([p, name]) => `<form class="pr-price" data-plan="${p}"><span>${name}</span><div class="cp-price"><b>$</b><input class="inp" type="number" min="${d.limits[p][0] / 100}" max="${d.limits[p][1] / 100}" step="0.01" value="${dollars(d[p].cents)}" aria-label="${name} price in dollars"></div><button class="pillbtn dark" type="submit">Save</button></form>`).join("")}
          <p class="adm-sub" style="white-space:normal;margin-top:8px">${PLANS4.some(([p]) => d[p].cents !== BUILT[p]) ? `<button class="linkbtn" id="prReset" type="button">Back to $10 / $100 and $50 / $500</button> · ` : ""}Basic yearly saves ${m$(Math.max(0, d.monthly.cents * 12 - d.yearly.cents))}, Pro yearly saves ${m$(Math.max(0, d.pro_monthly.cents * 12 - d.pro_yearly.cents))} against 12 months.</p>
        </div>
        <div class="pr-col">
          <div class="lbl" style="font-size:13.5px;margin-bottom:8px">Sale ${live ? `<span class="us-pill" style="font-size:11px;padding:1px 8px">On now</span>` : ""}</div>
          ${live ? `<div class="pr-live"><div>${saleText(live)}</div><div class="adm-sub" style="white-space:normal;margin-top:4px">${live.plans.map((p) => `${pname(p)}: ${m$(d[p].saleCents)} instead of ${m$(d[p].cents)}`).join(" · ")}</div><button class="pillbtn" id="prEnd" style="margin-top:10px;color:#c4302b">End the sale now</button></div>` : ""}
          ${d.payments ? `<form class="pr-sale" id="prSale">
            <label class="cp-f"><span>Discount</span><div class="cp-price"><input class="inp" id="psPct" type="number" min="1" max="95" step="1" value="${live ? live.percent : 30}"><b>%</b></div></label>
            <div class="cp-f"><span>Plans</span><div class="pr-checks">${PLANS4.map(([p, name, id]) => `<label><input type="checkbox" id="${id.slice(1)}" ${live ? (live.plans.includes(p) ? "checked" : "") : /^pro/.test(p) ? "" : "checked"}> ${name}</label>`).join("")}</div></div>
            <label class="cp-f"><span>Sale price lasts for</span><select class="inp" id="psDur"><option value="once">The first payment</option><option value="repeating">A number of months (monthly plans only)</option><option value="forever">Every payment, for as long as they stay</option></select></label>
            <label class="cp-f" id="psMonthsF" hidden><span>Months</span><input class="inp" id="psMonths" type="number" min="2" max="36" value="3"></label>
            <label class="cp-f"><span>Ends on (optional)</span><input class="inp" id="psEnd" type="date"></label>
            <label class="cp-f"><span>Name (optional, shown to visitors)</span><input class="inp" id="psLabel" maxlength="40" placeholder="e.g. Black Friday"></label>
            <div class="cp-go"><span id="psSum"></span><button class="act" style="width:auto;padding:12px 22px" type="submit">${live ? "Replace the sale" : "Start the sale"}</button></div>
          </form>` : `<div class="empty">Online payment isn’t set up, so a sale can’t be started.</div>`}
        </div>
      </div>`;
    box.querySelectorAll(".pr-price").forEach((f) => f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const plan = f.dataset.plan, cents = Math.round(+f.querySelector("input").value * 100), b = f.querySelector("button");
      if (cents === d[plan].cents) return toast("That is already the price.");
      if (!confirm(`Change the ${pname(plan)} price to ${m$(cents)}? New subscribers pay this; people who already subscribed keep their price.`)) return;
      b.disabled = true;
      try { d = { ...d, ...(await api.post("/api/admin/pricing/price", { plan, cents })) }; toast(`The ${pname(plan)} price is now ${m$(d[plan].cents)}.`); paint(); }
      catch (er) { toast(er.message); b.disabled = false; }
    }));
    box.querySelector("#prReset")?.addEventListener("click", async () => {
      if (!confirm("Put the prices back to Basic $10 a month / $100 a year and Pro $50 a month / $500 a year (for new subscribers)?")) return;
      try { for (const [p] of PLANS4) d = { ...d, ...(await api.post("/api/admin/pricing/price", { plan: p, cents: null })) }; toast("Prices are back to the built-in ones."); paint(); }
      catch (er) { toast(er.message); }
    });
    box.querySelector("#prEnd")?.addEventListener("click", async () => {
      if (!confirm("End the sale now? The sale price disappears from the site at once. People who already bought at the sale price keep it for as long as the sale said.")) return;
      try { d = { ...d, ...(await api.post("/api/admin/pricing/sale/end", {})) }; toast("The sale has ended."); paint(); } catch (er) { toast(er.message); }
    });
    const f = box.querySelector("#prSale");
    if (!f) return;
    const sum = () => {
      const pct = Math.max(0, Math.min(95, Math.round(+f.querySelector("#psPct").value || 0))), dur = f.querySelector("#psDur").value;
      f.querySelector("#psMonthsF").hidden = dur !== "repeating";
      const plans = PLANS4.filter(([, , id]) => f.querySelector(id).checked).map(([p]) => p);
      const span = dur === "once" ? "for the first payment" : dur === "repeating" ? `for ${+f.querySelector("#psMonths").value || 3} months` : "for every payment";
      f.querySelector("#psSum").textContent = plans.length && pct ? plans.map((p) => `${pname(p)} ${m$(d[p].cents - Math.round((d[p].cents * pct) / 100))} instead of ${m$(d[p].cents)}`).join(" · ") + ` ${span}.` : "Choose a discount and at least one plan.";
    };
    f.addEventListener("input", sum); f.addEventListener("change", sum); sum();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const end = f.querySelector("#psEnd").value;
      const body = {
        percent: Math.round(+f.querySelector("#psPct").value), duration: f.querySelector("#psDur").value, months: +f.querySelector("#psMonths").value || null,
        plans: PLANS4.filter(([, , id]) => f.querySelector(id).checked).map(([p]) => p),
        endsAt: end ? new Date(end + "T23:59:59").getTime() : null, label: f.querySelector("#psLabel").value.trim(),
      };
      if (!confirm(`${live ? "Replace the current sale with this one" : "Start this sale"}? It shows on the site at once.\n\n${f.querySelector("#psSum").textContent}`)) return;
      const b = f.querySelector('button[type="submit"]'); b.disabled = true;
      try { d = { ...d, ...(await api.post("/api/admin/pricing/sale", body)) }; toast("The sale is on."); paint(); }
      catch (er) { toast(er.message); b.disabled = false; }
    });
  }
  load();
}

// ---------------------------------------------------------------------------- offer pop-ups for free users
function mountPromo(box) {
  if (!box) return;
  let d = null;
  async function load() {
    try { d = await api.get("/api/admin/pricing/promo"); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    paint();
  }
  function paint() {
    const sale = pricing().sale;
    box.innerHTML = `<form id="ofForm" class="pr-sale" style="margin-top:12px">
      <label class="of-switch"><input type="checkbox" id="ofOn" ${d.enabled ? "checked" : ""}> <b>Show offer pop-ups</b></label>
      <div class="cp-f"><span>When</span><div class="pr-checks">
        <label><input type="checkbox" id="ofGen" ${d.afterGeneration ? "checked" : ""}> After each voiceover</label>
        <label><input type="checkbox" id="ofLim" ${d.onLimit ? "checked" : ""}> When they reach the free limit</label>
        <label><input type="checkbox" id="ofPaid" ${d.onPaidPages ? "checked" : ""}> When they open a paid tool</label></div></div>
      <label class="cp-f"><span>Coupon code to show (optional: one of your codes above)</span><input class="inp" id="ofCode" maxlength="30" placeholder="e.g. WELCOME50" value="${esc(d.code || "")}"></label>
      ${d.code && !d.codeOk ? `<div class="em-warn" style="margin-top:8px"><b>This code can’t be used right now</b> (${esc(d.codeProblem || "")}), so the pop-ups don’t show it.</div>` : ""}
      <label class="cp-f"><span>Message (optional, up to 140 characters)</span><input class="inp" id="ofMsg" maxlength="140" placeholder="e.g. Unlimited voiceovers for your next video." value="${esc(d.message || "")}"></label>
      <p class="adm-sub" style="white-space:normal;margin-top:8px">${sale ? `Your sale is on now, so the pop-ups show it.` : `No sale is on. Start one in “Prices and sale” and the pop-ups show it automatically.`} After each voiceover the card only appears when there is something to offer: a sale, a code or a message.</p>
      <div class="cp-go"><span></span><button class="act" style="width:auto;padding:12px 22px" type="submit">Save</button></div>
    </form>`;
    box.querySelector("#ofForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = e.target.querySelector('button[type="submit"]'); b.disabled = true;
      const body = { enabled: box.querySelector("#ofOn").checked, afterGeneration: box.querySelector("#ofGen").checked, onLimit: box.querySelector("#ofLim").checked, onPaidPages: box.querySelector("#ofPaid").checked, code: box.querySelector("#ofCode").value.trim(), message: box.querySelector("#ofMsg").value.trim() };
      try { d = await api.post("/api/admin/pricing/promo", body); toast(d.enabled ? "Offer pop-ups saved and on." : "Saved. The pop-ups are off."); paint(); }
      catch (er) { toast(er.message); b.disabled = false; }
    });
  }
  load();
}

// ---------------------------------------------------------------------------- the owner's coupon codes
function mountCoupons(box) {
  if (!box) return;
  const full = { monthly: pricing().monthly.cents / 100, yearly: pricing().yearly.cents / 100 }; // the regular prices now
  const form = () => `
    <form class="cp-form" id="cpForm">
      <label class="cp-f"><span>Code</span><input class="inp" id="cpCode" maxlength="20" placeholder="Leave empty for a random one" autocomplete="off" spellcheck="false"></label>
      <label class="cp-f"><span>Plan</span><select class="inp" id="cpPlan"><option value="monthly">Monthly (${regular("monthly")})</option><option value="yearly">Yearly (${regular("yearly")})</option></select></label>
      <label class="cp-f"><span>Their price</span><div class="cp-price"><b>$</b><input class="inp" id="cpPrice" type="number" min="0" max="9.99" step="0.01" value="0" required></div><i id="cpPriceHint">$0 = free · up to $9.99</i></label>
      <label class="cp-f"><span>For how long</span><select class="inp" id="cpDur"><option value="once">The first month</option><option value="repeating">A number of months</option><option value="forever">Every month, for as long as they stay</option></select></label>
      <label class="cp-f" id="cpMonthsF" hidden><span>Months</span><input class="inp" id="cpMonths" type="number" min="2" max="36" value="3"></label>
      <label class="cp-f"><span>How many people can use it</span><input class="inp" id="cpMax" type="number" min="1" max="10000" value="1" placeholder="No limit"></label>
      <label class="cp-f"><span>Ends on (optional)</span><input class="inp" id="cpEnd" type="date"></label>
      <label class="cp-f"><span>Note for yourself (optional)</span><input class="inp" id="cpNote" maxlength="120" placeholder="e.g. for Sara"></label>
      <label class="cp-check" id="cpCardF"><input type="checkbox" id="cpCard" checked><span><b>Ask for their card</b> — they aren’t charged now; Stripe charges the full price when the free time ends, unless they cancel first.</span></label>
      <div class="cp-go"><span id="cpSum"></span><button class="act" style="width:auto;padding:12px 22px" type="submit">Create coupon</button></div>
    </form>
    <div id="cpList" class="adm-log" style="margin-top:14px"></div>`;
  let ready = false;
  const summary = () => {
    const plan = box.querySelector("#cpPlan").value, price = Math.max(0, +box.querySelector("#cpPrice").value || 0), dur = box.querySelector("#cpDur").value, m = +box.querySelector("#cpMonths").value || 3;
    const unit = plan === "yearly" ? "year" : "month";
    box.querySelector("#cpPriceHint").textContent = `$0 = free · up to $${(full[plan] - 0.01).toFixed(2)}`;
    box.querySelector("#cpPrice").max = String(full[plan] - 0.01);
    box.querySelector("#cpMonthsF").hidden = dur !== "repeating";
    const durSel = box.querySelector("#cpDur");
    durSel.options[0].textContent = `The first ${unit}`; durSel.options[2].textContent = `Every ${unit}, for as long as they stay`;
    durSel.options[1].disabled = plan === "yearly"; if (plan === "yearly" && dur === "repeating") durSel.value = "once";
    const p = price === 0 ? "free" : `$${price.toFixed(2).replace(/\.00$/, "")}`;
    const span = durSel.value === "once" ? `for the first ${unit}, then $${full[plan]}` : durSel.value === "forever" ? `every ${unit}` : `for ${m} months, then $${full[plan]}`;
    const free = price === 0, card = box.querySelector("#cpCard");
    box.querySelector("#cpCardF").hidden = !free; // a price always needs a card
    if (free && durSel.value !== "forever") card.checked = true; // a free start that becomes paid always needs one
    card.disabled = free && durSel.value !== "forever";
    box.querySelector("#cpSum").textContent = `They pay ${p} ${span}.${free ? (card.checked ? " Card required." : " No card needed.") : ""}`;
  };
  async function load() {
    let d;
    try { d = await api.get("/api/admin/coupons"); } catch (e) { box.innerHTML = `<div class="empty">Couldn’t load coupons.</div>`; return; }
    if (!d.payments) { box.innerHTML = `<div class="empty">Online payment isn’t set up, so coupons can’t be made. To give someone a plan for free, use “Activate 1 month” above.</div>`; return; }
    if (!ready) { box.innerHTML = form(); ready = true; wire(); summary(); }
    const list = box.querySelector("#cpList");
    list.innerHTML = d.coupons.length ? d.coupons.map((c) => `<div class="adm-logrow cp-row">
      <span><b class="cp-code">${esc(c.code)}</b> · ${esc(c.text)} · ${c.plan}${c.priceCents === 0 ? (c.cardRequired ? " · card required" : " · no card") : ""}${c.mode === "test" ? ` <span class="us-pill off" style="font-size:11px;padding:1px 7px">TEST</span>` : ""}
        <span class="us-pill ${c.unusable ? "off" : ""}" style="font-size:11px;padding:1px 7px">${c.unusable ? esc(c.unusable.replace(/^That code (has )?/, "").replace(/\.$/, "")) : "Active"}</span><br>
        <span style="color:#86868b">Used ${c.uses}${c.maxUses ? ` of ${c.maxUses}` : ""} · made ${esc(fmtDate(c.createdAt))}${c.expiresAt ? ` · ends ${esc(fmtDate(c.expiresAt))}` : ""}${c.note ? ` · ${esc(c.note)}` : ""}</span></span>
      <span class="cp-acts"><button class="pillbtn" data-cp-copy="${esc(c.code)}">Copy</button><button class="pillbtn" data-cp-del="${esc(c.id)}" data-code="${esc(c.code)}" style="color:#c4302b">Delete</button></span>
    </div>`).join("") : `<div class="empty">No coupons yet.</div>`;
  }
  function wire() {
    const f = box.querySelector("#cpForm");
    f.addEventListener("input", (e) => { if (e.target.id === "cpCode") e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); summary(); });
    f.addEventListener("change", summary);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = f.querySelector('button[type="submit"]');
      const end = f.querySelector("#cpEnd").value;
      const body = {
        code: f.querySelector("#cpCode").value.trim(), plan: f.querySelector("#cpPlan").value,
        priceCents: Math.round((+f.querySelector("#cpPrice").value || 0) * 100), duration: f.querySelector("#cpDur").value,
        months: +f.querySelector("#cpMonths").value || null, maxUses: f.querySelector("#cpMax").value === "" ? null : +f.querySelector("#cpMax").value,
        expiresAt: end ? new Date(end + "T23:59:59").getTime() : null, note: f.querySelector("#cpNote").value.trim(),
        cardRequired: f.querySelector("#cpCard").checked,
      };
      b.disabled = true;
      try {
        const r = await api.post("/api/admin/coupons", body);
        f.querySelector("#cpCode").value = ""; f.querySelector("#cpNote").value = "";
        try { await navigator.clipboard.writeText(r.coupon.code); toast(`Coupon ${r.coupon.code} made and copied.`); } catch (er) { toast(`Coupon ${r.coupon.code} made.`); }
        await load();
      } catch (er) { toast(er.message); }
      b.disabled = false;
    });
    box.addEventListener("click", async (e) => {
      const cp = e.target.closest("[data-cp-copy]"), del = e.target.closest("[data-cp-del]");
      if (cp) { try { await navigator.clipboard.writeText(cp.dataset.cpCopy); toast("Code copied."); } catch (er) { toast(cp.dataset.cpCopy); } }
      if (del) {
        if (!confirm(`Delete the coupon ${del.dataset.code}? It stops working at once. People who already used it keep their price.`)) return;
        del.disabled = true;
        try { await api.post(`/api/admin/coupons/${encodeURIComponent(del.dataset.cpDel)}/delete`, {}); toast("Coupon deleted."); await load(); } catch (er) { toast(er.message); del.disabled = false; }
      }
    });
  }
  load();
}

// ---------------------------------------------------------------------------- affiliates
const cash = (c) => `$${(Number(c || 0) / 100).toFixed(2)}`;
let affList = [];
function affRows(q) {
  const t = String(q || "").trim().toLowerCase();
  return affList.filter((a) => !t || [a.email, a.name, a.code, a.openRequest && a.openRequest.code].some((x) => String(x || "").toLowerCase().includes(t)));
}
async function loadAffiliates() {
  const box = document.querySelector("#affBody");
  if (!box) return;
  try {
    const d = await api.get("/api/admin/affiliates");
    affList = d.affiliates;
    box.innerHTML = `<div class="adm-p" style="margin:10px 0 4px">${d.totals.people} affiliate${d.totals.people === 1 ? "" : "s"} · <b>${cash(d.totals.payableCents)}</b> payable · ${cash(d.totals.pendingCents)} on hold (${d.holdDays} days) · ${cash(d.totals.paidCents)} paid out · <b>${d.totals.openRequests}</b> payout request${d.totals.openRequests === 1 ? "" : "s"}</div>
      ${d.secretConfigured ? "" : `<div class="pay-banner late" style="margin:8px 0"><div><b>AFFILIATE_SECRET isn’t set.</b> The affiliate money records are being signed with a key that is in the source code, so the signatures prove very little. Set AFFILIATE_SECRET (or SESSION_SECRET) in your site’s settings and redeploy. Never change it afterwards.</div></div>`}
      ${d.totals.tampered ? `<div class="pay-banner late" style="margin:8px 0"><div><b>${d.totals.tampered} affiliate${d.totals.tampered === 1 ? "" : "s"} with figures that don’t match their signature.</b> Someone changed data outside the app. Payouts for them are frozen until you have looked into it.</div></div>` : ""}
      <div id="affList"></div>`;
    paintAff();
  } catch (e) { box.innerHTML = `<div class="empty">Couldn’t load affiliates.</div>`; }
}
function paintAff() {
  const list = document.querySelector("#affList");
  if (!list) return;
  const rows = affRows(document.querySelector("#affQ") && document.querySelector("#affQ").value);
  list.innerHTML = rows.length ? rows.map((a) => `<div class="adm-aff" data-id="${esc(a.id)}" style="padding:14px 0;border-top:1px solid rgba(0,0,0,.07)">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>${esc(a.email)}</b> <span class="us-pill ${a.status === "active" ? "" : "off"}" style="font-size:11px;padding:1px 7px">${esc(a.status)}</span>
        ${a.openRequest ? `<span class="us-pill" style="font-size:11px;padding:1px 8px;background:#fff4d6;color:#7a4b00">Payout requested ${esc(a.openRequest.code)} · ${cash(a.openRequest.amountCents)}</span>` : ""}
        ${a.tampered ? `<span class="us-pill off" style="font-size:11px;padding:1px 7px;color:#8a2b1f">⚠ figures changed</span>` : ""}
        ${a.bonus ? `<span class="us-pill off" style="font-size:11px;padding:1px 7px">6-month</span>` : ""}</div>
      <div class="adm-sub" style="margin:4px 0">${esc(a.name || "")} · code <b>${esc(a.code || "not chosen yet")}</b> · ${a.clicks} click${a.clicks === 1 ? "" : "s"} · ${a.buyers} buyer${a.buyers === 1 ? "" : "s"} · ${a.sales} sale${a.sales === 1 ? "" : "s"}</div>
      <div style="font-size:14px">Earned <b>${cash(a.earnedCents)}</b> · on hold ${cash(a.pendingCents)} · payable <b>${cash(a.payableCents)}</b> · paid ${cash(a.paidCents)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="pillbtn" data-aff="pay" ${a.payableCents > 0 && !a.tampered ? "" : "disabled"}>Mark ${cash(a.payableCents)} as paid</button><button class="pillbtn" data-aff="open">Details</button></div>
      <div class="adm-aff-detail" hidden></div></div>`).join("") : `<div class="empty">No affiliates${document.querySelector("#affQ") && document.querySelector("#affQ").value ? " match" : " yet"}.</div>`;
}
async function affDetail(row) {
  const box = row.querySelector(".adm-aff-detail"), id = row.dataset.id;
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false; box.innerHTML = `<div class="empty">Loading…</div>`;
  try {
    const d = await api.get(`/api/admin/affiliates/${encodeURIComponent(id)}`), a = d.affiliate;
    box.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button class="pillbtn" data-aff="bonus" data-on="${a.bonus ? 1 : 0}">6-month program: ${a.bonus ? "ON — turn off" : "OFF — turn on"}</button>
        ${a.status !== "active" ? `<button class="pillbtn" data-aff="status" data-to="active">${a.status === "banned" ? "Lift the ban" : "Reinstate"}</button>` : `<button class="pillbtn" data-aff="status" data-to="suspended">Suspend</button>`}
        ${a.status !== "banned" ? `<button class="pillbtn" data-aff="status" data-to="banned" style="color:#8a2b1f">Ban permanently</button>` : ""}</div>
      <div class="adm-sub">Link code ${esc(a.linkCode || "—")} · tampering strikes ${a.strikes} · terms ${esc(a.termsVersion || "—")} · joined ${esc(fmtDate(a.createdAt))}</div>
      <div class="lbl" style="font-size:13px;margin:12px 0 4px">Sales</div>
      <div class="adm-log">${d.commissions.length ? d.commissions.map((c) => `<div class="adm-logrow"><span>${esc(c.buyer)} · ${cash(c.amountCents)} · ${esc(c.kind)} ${c.seq}${c.status === "reversed" ? " · <b>reversed</b>" : ""}${c.valid ? "" : " · <b>⚠ signature mismatch</b>"}</span><span>${esc(fmtDate(c.at))}</span></div>`).join("") : `<div class="empty">No sales.</div>`}</div>
      <div class="lbl" style="font-size:13px;margin:12px 0 4px">Payouts</div>
      <div class="adm-log">${d.payouts.length ? d.payouts.map((p) => `<div class="adm-logrow"><span>${cash(p.amountCents)} · by ${esc(p.by || "—")}${p.note ? ` · ${esc(p.note)}` : ""}${p.valid ? "" : " · <b>⚠ signature mismatch</b>"}</span><span>${esc(fmtDate(p.at))}</span></div>`).join("") : `<div class="empty">Nothing paid yet.</div>`}</div>
      <div class="lbl" style="font-size:13px;margin:12px 0 4px">Activity</div>
      <div class="adm-log">${d.events.map((e) => `<div class="adm-logrow"><span>${esc(e.action)}${e.by ? ` · ${esc(e.by)}` : e.actor === "system" ? " · system" : ""}${e.detail ? ` · ${esc(String(e.detail).slice(0, 120))}` : ""}</span><span>${esc(fmtDate(e.at))}</span></div>`).join("") || `<div class="empty">Nothing yet.</div>`}</div>`;
  } catch (e) { box.innerHTML = `<div class="empty">Couldn’t load the details.</div>`; }
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest && e.target.closest("[data-aff]");
  if (!b) return;
  const row = b.closest(".adm-aff");
  if (!row) return;
  const id = row.dataset.id, a = affList.find((x) => x.id === id);
  try {
    if (b.dataset.aff === "open") return affDetail(row);
    if (b.dataset.aff === "pay") {
      if (!confirm(`Mark ${cash(a.payableCents)} as PAID to ${a.email}?\n\nDo this only after you have actually paid them. It cannot be undone.`)) return;
      b.disabled = true; await api.post(`/api/admin/affiliates/${encodeURIComponent(id)}/pay`, {}); toast("Marked as paid."); return loadAffiliates();
    }
    if (b.dataset.aff === "bonus") { await api.post(`/api/admin/affiliates/${encodeURIComponent(id)}/bonus`, { enabled: b.dataset.on !== "1" }); toast("Saved."); await loadAffiliates(); return; }
    if (b.dataset.aff === "status") {
      const to = b.dataset.to, reason = to === "active" ? "" : prompt(`Reason for ${to === "banned" ? "the permanent ban" : "suspending"} ${a.email}? (kept in their record)`, "") ;
      if (reason === null) return;
      if (to === "banned" && !confirm(`Ban ${a.email} permanently? They are signed out at once and can’t sign in again.`)) return;
      await api.post(`/api/admin/affiliates/${encodeURIComponent(id)}/status`, { status: to, reason }); toast("Saved."); return loadAffiliates();
    }
  } catch (er) { toast(er.message || "That didn’t work."); }
});
document.addEventListener("input", (e) => { if (e.target && e.target.id === "affQ") paintAff(); });

// ---------------------------------------------------------------------------- email everyone
// Compose an update, send yourself a test, then send it to everyone who has signed in. Sending runs in
// small batches (so it works on any host) with a progress bar; the page can be closed and the campaign
// continued later from "Recent emails".
function mountEmail(box) {
  let st = null, sending = false, gone = false;
  const draft = { audience: "all", subject: "", body: "", emails: "" };
  const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;
  /** The typed / picked addresses: { good, bad } (cleaned, no duplicates). */
  const parsed = () => { const all = [...new Set(draft.emails.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))]; return { good: all.filter((e) => EMAIL_RE.test(e)), bad: all.filter((e) => !EMAIL_RE.test(e)) }; };
  const howMany = () => (draft.audience === "custom" ? parsed().good.length : st.audiences[draft.audience] || 0);

  async function load() {
    try {
      st = await api.get("/api/admin/email/status");
      const hist = await api.get("/api/admin/email/campaigns");
      st.campaigns = hist.campaigns;
    } catch (e) {
      box.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
      return;
    }
    if (!gone) paint();
  }

  function paint() {
    const n = howMany();
    box.innerHTML = `
      <p class="adm-p">Send an update — a new feature, a follow-up, anything — from <b>${st.configured ? esc(st.from) : "your own email address"}</b> to a group, or to specific people you choose or type in. Everyone gets their own copy with a one-click unsubscribe link, and anyone who unsubscribed is left out automatically.</p>
      ${st.configured ? "" : `<div class="em-warn"><b>Email isn’t set up yet.</b> In your site’s settings add <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> and <code>EMAIL_FROM</code> (your email provider gives you these; the README shows how for Gmail and Brevo), redeploy, then come back here.</div>`}
      <div class="em-grid">
        <div><div class="lbl" style="margin-bottom:8px;font-size:13.5px">Send to</div>
          <select id="emAud" class="inp">${Object.entries(st.labels).map(([k, l]) => `<option value="${k}" ${k === draft.audience ? "selected" : ""}>${esc(l)} · ${st.audiences[k]}</option>`).join("")}<option value="custom" ${draft.audience === "custom" ? "selected" : ""}>Specific people (choose or type addresses)</option></select>
          ${st.optedOut ? `<div class="adm-sub" style="margin-top:6px">${st.optedOut} unsubscribed ${st.optedOut === 1 ? "person is" : "people are"} never emailed.</div>` : ""}</div>
        <div><div class="lbl" style="margin-bottom:8px;font-size:13.5px">Subject</div><input id="emSub" class="inp" maxlength="150" placeholder="New: studio-grade Voice Enhancer" value="${esc(draft.subject)}"></div>
      </div>
      <div class="em-custom" id="emCustom" ${draft.audience === "custom" ? "" : "hidden"}>
        <div class="lbl" style="margin:16px 0 8px;font-size:13.5px">Email addresses <span style="font-weight:400;color:#86868b">· one per line, or separated by commas · any address, with or without an account</span></div>
        <textarea id="emList" class="inp" style="min-height:96px" placeholder="sara@example.com&#10;ali@example.com">${esc(draft.emails)}</textarea>
        <div class="adm-sub" id="emListNote" style="margin-top:6px"></div>
        <div class="lbl" style="margin:14px 0 8px;font-size:13.5px">Add from your people</div>
        <input id="emFind" class="inp" type="search" placeholder="Search name or email" autocomplete="off">
        <div id="emFound" class="em-found"></div>
      </div>
      <div class="lbl" style="margin:16px 0 8px;font-size:13.5px">Message <span style="font-weight:400;color:#86868b">· write <code>{{name}}</code> to greet each person by first name</span></div>
      <textarea id="emBody2" class="inp" style="min-height:190px" maxlength="20000" placeholder="Hi {{name}},&#10;&#10;We just added…">${esc(draft.body)}</textarea>
      <div class="em-actions">
        <button class="pillbtn" id="emTest" ${st.configured ? "" : "disabled"}>Send me a test</button>
        <button class="act" id="emSend" style="width:auto;padding:13px 26px" ${st.configured && n ? "" : "disabled"}>Send to ${n} ${n === 1 ? "person" : "people"}</button>
      </div>
      <div id="emProg"></div>
      ${st.campaigns.length ? `<div class="lbl" style="margin:24px 0 4px;font-size:13.5px">Recent emails</div><div class="adm-list">${st.campaigns.map(rowHtml).join("")}</div>` : ""}`;

    const aud = box.querySelector("#emAud"), sub = box.querySelector("#emSub"), body = box.querySelector("#emBody2");
    aud.addEventListener("change", () => { draft.audience = aud.value; box.querySelector("#emCustom").hidden = aud.value !== "custom"; sync(); });
    const list = box.querySelector("#emList"), find = box.querySelector("#emFind"), found = box.querySelector("#emFound");
    const noteList = () => { const p = parsed(); box.querySelector("#emListNote").textContent = `${p.good.length} address${p.good.length === 1 ? "" : "es"}${p.bad.length ? ` · not valid: ${p.bad.slice(0, 3).join(", ")}${p.bad.length > 3 ? "…" : ""}` : ""}. Anyone who unsubscribed is left out.`; };
    list.addEventListener("input", () => { draft.emails = list.value; noteList(); sync(); });
    noteList();
    let findTimer = null;
    find.addEventListener("input", () => {
      clearTimeout(findTimer);
      const q = find.value.trim();
      if (!q) { found.innerHTML = ""; return; }
      findTimer = setTimeout(async () => {
        try {
          const j = await api.get(`/api/admin/users?q=${encodeURIComponent(q)}`);
          const have = new Set(parsed().good);
          found.innerHTML = j.users.slice(0, 8).map((u) => `<button type="button" class="em-pick" data-mail="${esc(u.email)}" ${have.has(u.email.toLowerCase()) ? "disabled" : ""}><b>${esc(u.name || u.email)}</b><span>${esc(u.email)}</span><i>${have.has(u.email.toLowerCase()) ? "Added" : "Add"}</i></button>`).join("") || `<div class="adm-sub">No one matches that.</div>`;
        } catch (e) { found.innerHTML = `<div class="adm-sub">${esc(e.message)}</div>`; }
      }, 220);
    });
    found.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mail]");
      if (!b) return;
      draft.emails = (draft.emails.trim() ? draft.emails.trim() + "\n" : "") + b.dataset.mail;
      list.value = draft.emails;
      b.disabled = true; b.querySelector("i").textContent = "Added";
      noteList(); sync();
    });
    sub.addEventListener("input", () => (draft.subject = sub.value));
    body.addEventListener("input", () => (draft.body = body.value));
    const sync = () => { const m = howMany(), b = box.querySelector("#emSend"); b.textContent = `Send to ${m} ${m === 1 ? "person" : "people"}`; b.disabled = !(st.configured && m) || sending; };
    box.querySelector("#emTest").addEventListener("click", test);
    box.querySelector("#emSend").addEventListener("click", send);
    box.querySelectorAll("[data-cont]").forEach((b) => b.addEventListener("click", () => drive(b.dataset.cont)));
    box.querySelectorAll("[data-retry]").forEach((b) => b.addEventListener("click", async () => { await api.post(`/api/admin/email/campaigns/${b.dataset.retry}/retry`); drive(b.dataset.retry); }));
    box.querySelectorAll("[data-why]").forEach((b) => b.addEventListener("click", async () => {
      const f = (await api.get(`/api/admin/email/campaigns/${b.dataset.why}/failures`)).failures;
      alert(f.length ? f.map((x) => `${x.email} — ${x.error}`).join("\n") : "No failures.");
    }));
  }

  function rowHtml(c) {
    const left = c.pending;
    return `<div class="adm-row" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) auto">
      <div class="adm-who"><div class="adm-name">${esc(c.subject)}</div><div class="adm-mail">${fmtDate(c.created_at)} · ${esc(c.audience === "all" ? "everyone" : c.audience === "paying" ? "plan holders" : c.audience === "custom" ? "specific people" : "no plan")}</div></div>
      <div class="adm-st"><span class="tag ${c.failed ? "exp" : left ? "off" : "on"}">${c.sent} of ${c.total} sent</span>${c.failed ? `<div class="adm-sub">${c.failed} failed</div>` : ""}${c.skipped ? `<div class="adm-sub">${c.skipped} skipped (unsubscribed)</div>` : ""}</div>
      <div class="adm-acts">${left ? `<button class="pillbtn" data-cont="${esc(c.id)}">Continue sending</button>` : ""}${c.failed ? `<button class="pillbtn" data-why="${esc(c.id)}">Why?</button><button class="pillbtn" data-retry="${esc(c.id)}">Retry failed</button>` : ""}</div>
    </div>`;
  }

  async function test() {
    if (!draft.subject.trim() || !draft.body.trim()) return toast("Write a subject and a message first.");
    const b = box.querySelector("#emTest");
    b.disabled = true;
    try { const r = await api.post("/api/admin/email/test", { subject: draft.subject, body: draft.body }); toast(`Test sent to ${r.to}. Check your inbox.`); }
    catch (e) { toast(e.message); }
    b.disabled = false;
  }

  async function send() {
    if (sending) return;
    if (!draft.subject.trim() || !draft.body.trim()) return toast("Write a subject and a message first.");
    const n = howMany();
    if (draft.audience === "custom" && parsed().bad.length) return toast(`Fix or remove the addresses that aren’t valid first: ${parsed().bad.slice(0, 3).join(", ")}`);
    if (!n) return toast("Add at least one email address.");
    if (!confirm(`Send this email to ${n} ${n === 1 ? "person" : "people"}?\n\nSubject: ${draft.subject.trim()}\n\nThis can’t be undone. (Tip: use “Send me a test” first.)`)) return;
    sending = true;
    box.querySelector("#emSend").disabled = true;
    try {
      const c = await api.post("/api/admin/email/campaigns", { audience: draft.audience, subject: draft.subject, body: draft.body, emails: draft.audience === "custom" ? parsed().good : undefined });
      await drive(c.id);
    } catch (e) { toast(e.message); sending = false; }
  }

  /** Sends batches until nobody is left waiting, showing progress. */
  async function drive(id) {
    sending = true;
    const prog = box.querySelector("#emProg");
    prog.innerHTML = `<div class="enh-bar" style="margin-top:18px"><span id="emPB" style="width:2%"></span></div><div class="enh-fmeta" id="emPM" style="margin-top:8px">Starting… keep this page open until it’s done.</div>`;
    let r;
    try {
      for (;;) {
        r = await api.post(`/api/admin/email/campaigns/${id}/send`);
        if (gone) return;
        const done = r.sent + r.failed + r.skipped;
        prog.querySelector("#emPB").style.width = Math.max(2, Math.round((done / Math.max(1, r.total)) * 100)) + "%";
        prog.querySelector("#emPM").textContent = `Sent ${r.sent} of ${r.total}${r.failed ? ` · ${r.failed} failed` : ""} — keep this page open until it’s done.`;
        if (r.stopped || r.pending === 0) break;
      }
    } catch (e) { toast(e.message); }
    sending = false;
    if (gone) return;
    if (r && r.stopped) { await load(); box.querySelector("#emProg").innerHTML = `<div class="em-warn"><b>Sending stopped.</b> ${esc(r.stopped)} Nobody was marked as failed: fix it, then press “Continue sending”.</div>`; return; }
    draft.subject = draft.body = draft.emails = "";
    await load();
    toast(r && r.failed ? `Done. ${r.sent} sent, ${r.failed} failed — see “Recent emails”.` : `Done. ${r ? r.sent : 0} emails sent.`);
  }

  load();
  return {
    destroy() { gone = true; },
    /** Fills "Specific people" with these addresses (from the Interested list), ready for a subject and a message. */
    prefill(emails) {
      draft.audience = "custom"; draft.emails = emails.join("\n");
      if (!draft.subject) draft.subject = "An offer for you";
      if (!draft.body) draft.body = "Hi {{name}},\n\nThanks for using KUKU Labs. ";
      if (st) paint();
      toast(`${emails.length} ${emails.length === 1 ? "person" : "people"} added to the email below. Write your offer and press Send.`);
    },
  };
}

// ---------------------------------------------------------------------------- interested free users
function mountInterested(card, onEmail) {
  if (!card) return;
  const box = card.querySelector("#inBody");
  let days = 30, list = [], picked = new Set();
  const k = (x) => Number(x || 0).toLocaleString();
  const ago = (t) => { if (!t) return "—"; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
  function badges(u) {
    const b = [];
    if (u.checkoutsStarted) b.push(`<span class="tag exp">Started checkout${u.checkoutsStarted > 1 ? ` ×${u.checkoutsStarted}` : ""}</span>`);
    if (u.limitHits) b.push(`<span class="tag on">Hit the free limit${u.limitHits > 1 ? ` ×${u.limitHits}` : ""}</span>`);
    if (u.pricingViews) b.push(`<span class="tag off">Looked at plans${u.pricingViews > 1 ? ` ×${u.pricingViews}` : ""}</span>`);
    if (u.trialChars) b.push(`<span class="tag off">Tried premium</span>`);
    if (!u.canEmail) b.push(`<span class="tag off">Unsubscribed</span>`);
    return b.join(" ");
  }
  function paint() {
    if (!list.length) { box.innerHTML = `<div class="empty">No free users were active in the last ${days} days.</div>`; return; }
    const mailable = list.filter((u) => u.canEmail);
    box.innerHTML = `
      <div class="adm-total"><div class="adm-btns" style="justify-content:flex-start;align-items:center">
        <button class="pillbtn dark" id="inMail">Email selected (${picked.size})</button>
        <button class="pillbtn" id="inTop">Select top ${Math.min(20, mailable.length)}</button>
        <button class="pillbtn" id="inNone">Clear</button>
        <button class="pillbtn" id="inCsv">Download (CSV)</button>
      </div><span class="adm-sub">${list.length} active ${list.length === 1 ? "person" : "people"} without a plan</span></div>
      <div class="adm-list">${list.map((u, i) => `<label class="adm-row in-row" data-id="${esc(u.id)}">
        <div class="adm-who"><div class="adm-name"><input type="checkbox" class="in-pick" ${picked.has(u.id) ? "checked" : ""} ${u.canEmail ? "" : "disabled"} aria-label="Select ${esc(u.email)}"> ${i + 1}. ${esc(u.name || u.email)}</div><div class="adm-mail">${esc(u.email)}</div>
          <div class="adm-use"><b>${k(u.chars)}</b> characters · ${k(u.generations)} generation${u.generations === 1 ? "" : "s"} · on <b>${u.activeDays}</b> day${u.activeDays === 1 ? "" : "s"} · last active ${ago(u.lastActive)}${u.trialChars ? ` · premium trial ${k(u.trialChars)}` : ""}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${badges(u)}</div></div>
        <div class="adm-st"><span class="tag ${u.score >= 100 ? "on" : "off"}">Score ${k(u.score)}</span><div class="adm-sub">Joined ${u.joinedAt ? esc(fmtDate(u.joinedAt)) : "—"}</div></div>
      </label>`).join("")}</div>`;
    box.querySelectorAll(".in-pick").forEach((c) => c.addEventListener("change", () => { const id = c.closest("[data-id]").dataset.id; c.checked ? picked.add(id) : picked.delete(id); box.querySelector("#inMail").textContent = `Email selected (${picked.size})`; }));
    box.querySelector("#inTop").addEventListener("click", () => { picked = new Set(mailable.slice(0, 20).map((u) => u.id)); paint(); });
    box.querySelector("#inNone").addEventListener("click", () => { picked = new Set(); paint(); });
    box.querySelector("#inMail").addEventListener("click", () => {
      const emails = list.filter((u) => picked.has(u.id) && u.canEmail).map((u) => u.email);
      if (!emails.length) return toast("Select at least one person first.");
      onEmail(emails);
    });
    box.querySelector("#inCsv").addEventListener("click", () => {
      const cell = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
      const head = ["Name", "Email", "Score", "Characters", "Generations", "Active days", "Premium trial chars", "Hit free limit", "Viewed plans", "Started checkout", "Last active", "Can email"];
      const rows = list.map((u) => [u.name || "", u.email, u.score, u.chars, u.generations, u.activeDays, u.trialChars, u.limitHits, u.pricingViews, u.checkoutsStarted, u.lastActive ? new Date(u.lastActive).toISOString().slice(0, 10) : "", u.canEmail ? "yes" : "no"].map(cell).join(","));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([[head.map(cell).join(",")].concat(rows).join("\n")], { type: "text/csv" }));
      a.download = `kuku-labs-interested-${days}d-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }
  async function load() {
    box.innerHTML = `<div class="empty">Loading…</div>`;
    try { list = (await api.get(`/api/admin/interested?days=${days}`)).users; picked = new Set([...picked].filter((id) => list.some((u) => u.id === id))); paint(); }
    catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  card.querySelectorAll("[data-in-days]").forEach((b) => b.addEventListener("click", () => {
    days = Number(b.dataset.inDays);
    card.querySelectorAll("[data-in-days]").forEach((x) => { const on = x === b; x.classList.toggle("dark", on); x.setAttribute("aria-pressed", String(on)); });
    load();
  }));
  load();
}
