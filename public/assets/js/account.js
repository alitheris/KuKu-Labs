// account.js — "Account": who you are, your plan, and control over your data.
// Only reachable when signed in (app.js sends everyone else to the login page).
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { clearSaved } from "./saved-results.js";
import { clearMine } from "./my-voices.js";
import { api, esc, toast, fmtDate } from "./api.js";
import { engine } from "./engine.js";
import { overlay } from "./overlay.js";
import { S, resetForUser } from "./state.js";
import { listVoices, deleteVoice } from "./voice-store.js";

const DAY = 864e5;

function freeVoiceRow(trial) {
  const s = trial && trial.state;
  const label = s === "available" ? "1 available" : s === "started" ? "In progress" : s === "used" ? "Used" : "";
  return label ? `<div class="acct-row"><span>Free voice</span><b>${label}</b></div>` : "";
}

function planView(plan, trial) {
  if (plan && plan.active) {
    const d = plan.daysLeft;
    return {
      tag: "on",
      label: "Active",
      lines: [
        `<div class="acct-row"><span>Plan</span><b>Basic</b></div>`,
        `<div class="acct-row"><span>Ends on</span><b>${fmtDate(plan.expiresAt)}</b></div>`,
        `<div class="acct-row"><span>Time left</span><b>${d} day${d === 1 ? "" : "s"}</b></div>`,
        `<div class="acct-row"><span>Cloud generations</span><b id="cloudRow">…</b></div>`,
      ],
      note: payEnabled() ? "Your plan doesn’t renew by itself. To keep going after it ends, add another month any time." : "Your plan doesn’t renew by itself. To keep going after it ends, contact us and we’ll continue it.",
    };
  }
  if (plan && plan.everActive) {
    return {
      tag: "exp",
      label: "Ended",
      lines: [`<div class="acct-row"><span>Plan</span><b>Basic</b></div>`, `<div class="acct-row"><span>Ended on</span><b>${fmtDate(plan.expiresAt)}</b></div>`],
      note: payEnabled() ? "Add a month to unlock the Studio again." : "Contact us to continue your plan and unlock the Studio again.",
    };
  }
  return {
    tag: "off",
    label: "No plan yet",
    lines: [`<div class="acct-row"><span>Plan</span><b>None</b></div>`, freeVoiceRow(trial)],
    note: `${payEnabled() ? "Get the Basic plan" : "Contact us to activate the Basic plan"}: $10 a month, or $100 a year, for unlimited on-device text to speech and voice cloning, 30 voice enhancements a month and Cloud voices (coming very soon).${trial && trial.state === "available" ? " You also have one free voice waiting in the Studio." : ""}`,
  };
}

export function mount(view, { params } = {}) {
  const u = ctx.user;
  const pv = planView(ctx.plan, ctx.trial);
  const href = contactHref();
  const initial = (u.name || u.email || "?").trim().charAt(0).toUpperCase();

  view.innerHTML = `
  <section class="sec-pad acct">
    <div style="animation:kin 1.1s cubic-bezier(.16,1,.3,1) both">
      <div class="crumb">Account</div>
      <h1 class="acct-h">Your account</h1>
      <p class="acct-sub">Your details, your plan, and control over your data.</p>
    </div>
    <div id="payBanner"></div>

    <div class="acct-grid">
      <div class="acct-col">
      <div class="card" data-card="profile" data-r="1">
        <div class="acct-top"><span class="acct-avatar">${esc(initial)}</span>
          <div style="min-width:0"><div class="acct-name">${esc(u.name || u.email)}</div><div class="acct-mail">${esc(u.email)}</div></div></div>
        <div class="acct-rows">
          <div class="acct-row"><span>Signed in with</span><b>Google</b></div>
          <div class="acct-row"><span>Member since</span><b>${u.createdAt ? fmtDate(u.createdAt) : "—"}</b></div>
          <div class="acct-row"><span>Last sign-in</span><b>${u.lastLogin ? fmtDate(u.lastLogin) : "—"}</b></div>
          ${u.isAdmin ? `<div class="acct-row"><span>Role</span><b>Administrator</b></div>` : ""}
        </div>
      </div>

      <div class="card" data-card="usage" data-r="1" data-d="120">
        <div class="lbl" style="font-size:15px">Your usage</div>
        <div id="usage"><div class="us-skel"></div><div class="us-skel"></div><div class="us-skel"></div></div>
      </div>

      <div class="card" data-card="data" data-r="1" data-d="150">
        <div class="lbl" style="font-size:15px">Your data</div>
        <p class="acct-note" style="margin-top:10px">On device, your text, recordings and generated audio stay on your device — they’re never sent to us, and voices you clone are saved only in this browser. <b>Cloud voices are different:</b> your text (and any voice sample) is sent to our cloud voice provider, which may use it to train its models.</p>
        <div class="acct-row" style="margin-top:6px"><span>Saved voices in this browser</span><b id="voiceCount">…</b></div>
        <div class="acct-btns">
          <button class="pillbtn" id="dl">Download my data</button>
          <button class="pillbtn" id="rmVoices" disabled>Remove saved voices</button>
        </div>
        <p class="acct-note" style="margin-top:14px">See the <a href="/privacy">Privacy Policy</a> for everything we store and why.</p>
      </div>
      </div>
      <div class="acct-col">
      <div class="card" data-card="plan" data-r="1" data-d="100">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div class="lbl" style="font-size:15px">Your plan</div><span class="tag ${pv.tag}">${pv.label}</span></div>
        <div class="acct-rows">${pv.lines.join("")}</div>
        <p class="acct-note">${pv.note}</p>
        <div class="acct-btns">
          ${ctx.plan && ctx.plan.active ? `<a class="btn-dark" href="#/studio" style="padding:12px 22px;font-size:15px">Open Studio</a>` : ""}
          ${payEnabled() ? `<a class="${ctx.plan && ctx.plan.active ? "btn-ghost" : "btn-dark"}" href="#/buy" style="padding:12px 22px;font-size:15px">${ctx.plan && ctx.plan.active ? "Add another month — $10" : ctx.plan && ctx.plan.everActive ? "Add a month — $10" : "Buy the Basic plan — $10"}</a>` : ""}
          ${href ? `<a class="btn-ghost" href="${esc(href)}" target="_blank" rel="noopener" style="padding:12px 22px;font-size:15px">${payEnabled() ? "Questions? Contact us" : ctx.plan && ctx.plan.active ? "Contact us to continue" : "Contact us"}</a>` : ""}
        </div>
      </div>

      <div class="card" data-card="emails" data-r="1" data-d="175">
        <div class="lbl" style="font-size:15px">Update emails</div>
        <p class="acct-note" style="margin-top:10px">Now and then we may email you about new features and changes. Every email has an unsubscribe link, and you can switch them off here.</p>
        <label class="acct-switch"><input type="checkbox" id="emOn" ${u.emailOptOut ? "" : "checked"}><span>Send me update emails</span></label>
      </div>

      <div class="card acct-danger" data-card="delete" data-r="1" data-d="200">
        <div class="lbl" style="font-size:15px">Delete account</div>
        <p class="acct-note" style="margin-top:10px">This permanently deletes your account, your sign-in sessions and your plan records from our database, and removes your saved voices from this browser. <b>Any plan time you have left is lost</b> and can’t be restored. This can’t be undone.</p>
        <label class="lbl" style="display:block;margin-top:16px;font-weight:500;font-size:13.5px">Type <b>DELETE</b> to confirm</label>
        <input id="delConfirm" class="inp" autocomplete="off" spellcheck="false" placeholder="DELETE" style="margin-top:8px;max-width:260px">
        <div class="acct-btns"><button class="pillbtn danger" id="delBtn" disabled>Delete my account</button></div>
      </div>
      </div>
    </div>
  </section>`;

  const $ = (id) => view.querySelector(id);
  // everything the person has used: Cloud, On device and the Voice Enhancer
  const n = (v) => Number(v).toLocaleString("en-US");
  const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = (ts) => new Date(ts).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const mins = (sec) => (sec < 60 ? `${Math.round(sec)} sec` : sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min`);
  const meter = (used, max, label) => `<div class="cl-meter" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${used}"><i style="width:${max ? Math.min(100, (used / max) * 100) : 0}%"></i></div>`;
  function paintUsage(d) {
    const c = d.cloud, dev = d.device, en = d.enhance;
    // Cloud voices
    const soonHtml = `<div class="us-sec" data-us="cloud"><div class="us-h"><span>Cloud voices</span><span class="us-pill off">Coming very soon</span></div><p class="acct-note" style="margin:8px 0 0">Faster voices with voice cloning and style control. ${c.tier === "paid" ? "Included with your plan" : "Part of the Basic plan"}: 2 generations a day, up to 5,000 characters each. Not switched on yet.</p></div>`;
    const cloudHtml = c.comingSoon ? soonHtml : c.tier !== "paid"
      ? `<div class="us-sec"><div class="us-h"><span>Cloud voices</span><span class="us-pill off">Basic plan</span></div><p class="acct-note" style="margin:8px 0 0">Not in your current plan. Cloud is faster, with voice cloning and style control: 2 generations a day, up to 5,000 characters each.</p></div>`
      : `<div class="us-sec" data-us="cloud"><div class="us-h"><span>Cloud voices</span><span class="us-pill">${c.remainingToday} of ${c.perDay} left today</span></div>
          <div class="acct-row"><span>Generations today</span><b>${c.usedToday} of ${c.perDay} used</b></div>${meter(c.usedToday, c.perDay, "Cloud generations used today")}
          <div class="us-sub">Back at ${clock(c.resetsAt)}</div>
          <div class="acct-row" style="margin-top:14px"><span>Characters this month</span><b>${n(c.monthCharsUsed)} of ${n(c.monthCharLimit)} used</b></div>${meter(c.monthCharsUsed, c.monthCharLimit, "Cloud characters used this month")}
          <div class="us-sub">${n(c.monthCharsLeft)} left · resets ${day(c.monthResetsAt)} · up to ${n(c.maxChars)} per generation</div></div>`;
    // On device (unlimited): a count, and a bar that grows with use but can never fill
    const fill = 100 * (1 - Math.exp(-dev.month.generations / 40));
    const deviceHtml = `<div class="us-sec" data-us="device"><div class="us-h"><span>On device speech</span><span class="us-pill ${dev.unlimited ? "" : "off"}">${dev.unlimited ? "∞ Unlimited" : "Free voice"}</span></div>
        <div class="acct-row"><span>Today</span><b>${n(dev.today.generations)} generation${dev.today.generations === 1 ? "" : "s"} · ${n(dev.today.chars)} characters</b></div>
        <div class="acct-row"><span>This month</span><b>${n(dev.month.generations)} generation${dev.month.generations === 1 ? "" : "s"} · ${n(dev.month.chars)} characters</b></div>
        <div class="us-inf" role="progressbar" aria-label="On device generations this month (unlimited)" aria-valuenow="${dev.month.generations}"><i style="width:${fill.toFixed(1)}%"></i></div>
        <div class="us-sub">${dev.unlimited ? "Unlimited, so the bar never fills" : "Your plan includes one free voice; unlimited comes with the Basic plan"} · up to ${n(dev.maxChars)} characters per generation${dev.month.seconds ? ` · ${mins(dev.month.seconds)} of audio this month` : ""}</div>
        ${dev.total.generations ? `<div class="us-sub" style="margin-top:4px">All time: ${n(dev.total.generations)} generations · ${n(dev.total.chars)} characters</div>` : ""}</div>`;
    // Voice Enhancer
    const enhHtml = `<div class="us-sec" data-us="enhance"><div class="us-h"><span>Voice Enhancer</span><span class="us-pill">${en.remaining} of ${en.limit} left</span></div>
        <div class="acct-row"><span>Used this month</span><b>${en.used} of ${en.limit}</b></div>${meter(en.used, en.limit, "Voice Enhancer runs used this month")}
        <div class="us-sub">${mins(en.secondsThisMonth)} of audio enhanced this month · up to ${Math.round(en.maxSeconds / 60)} min each · resets ${day(en.resetsAt)}</div></div>`;
    $("#usage").innerHTML = cloudHtml + deviceHtml + enhHtml;
    const row = $("#cloudRow");
    if (row) row.textContent = c.comingSoon ? "Coming very soon" : c.configured ? `${c.remainingToday} of ${c.perDay} left today` : "Not available right now";
  }
  api.get("/api/usage").then(paintUsage).catch(() => { const u = $("#usage"); if (u) u.innerHTML = `<p class="acct-note">We couldn’t load your usage just now. Reload the page to try again.</p>`; });

  let voices = [];

  async function loadVoices() {
    try {
      voices = await listVoices(u.id);
    } catch (e) {
      voices = [];
    }
    $("#voiceCount").textContent = String(voices.length);
    $("#rmVoices").disabled = voices.length === 0;
  }

  $("#dl").addEventListener("click", () => {
    const data = {
      account: {
        name: u.name,
        email: u.email,
        signInMethod: "Google",
        memberSince: u.createdAt ? new Date(u.createdAt).toISOString() : null,
        lastSignIn: u.lastLogin ? new Date(u.lastLogin).toISOString() : null,
        isAdministrator: !!u.isAdmin,
      },
      plan: {
        name: "Basic",
        active: !!(ctx.plan && ctx.plan.active),
        endsAt: ctx.plan && ctx.plan.expiresAt ? new Date(ctx.plan.expiresAt).toISOString() : null,
      },
      savedVoicesInThisBrowser: voices.map((v) => ({ name: v.name, language: v.language, created: new Date(v.createdAt).toISOString() })),
      exportedAt: new Date().toISOString(),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "kuku-labs-my-data.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  $("#rmVoices").addEventListener("click", async () => {
    if (!confirm(`Remove ${voices.length} saved voice${voices.length === 1 ? "" : "s"} from this browser? You would have to clone them again.`)) return;
    for (const v of voices) await deleteVoice(v.id);
    S.cloned = [];
    S.voice = null;
    toast("Saved voices removed from this browser.");
    loadVoices();
  });

  const input = $("#delConfirm");
  const delBtn = $("#delBtn");
  input.addEventListener("input", () => (delBtn.disabled = input.value.trim() !== "DELETE"));
  delBtn.addEventListener("click", async () => {
    if (input.value.trim() !== "DELETE") return;
    if (!confirm("Last check: delete your account for good?")) return;
    delBtn.disabled = true;
    try {
      for (const v of voices) await deleteVoice(v.id);
      try { await clearSaved(ctx.user.id); } catch (e) { /* nothing saved here */ }
      clearMine(ctx.user.id); // the list of voices added to the studio
      await api.post("/api/account/delete", { confirm: "DELETE" });
      engine.terminate();
      overlay.hide();
      resetForUser();
      ctx.user = null;
      ctx.plan = null;
      ctx.nav();
      location.hash = "#/";
      toast("Your account has been deleted.");
    } catch (e) {
      toast(e.message || "Couldn’t delete the account. Please try again.");
      delBtn.disabled = false;
    }
  });

  $("#emOn").addEventListener("change", async (e) => {
    const on = e.target.checked;
    try {
      await api.post("/api/account/email", { optOut: !on });
      u.emailOptOut = !on;
      toast(on ? "You’ll get update emails." : "Update emails switched off.");
    } catch (err) {
      e.target.checked = !on;
      toast(err.message);
    }
  });

  loadVoices();
  // ---- coming back from Stripe: the plan is switched on by Stripe's message to our server; here we just wait for it to show
  let payTimer = null;
  const banner = (kind, html) => { const b = $("#payBanner"); if (b) b.innerHTML = `<div class="pay-banner ${kind}" role="status">${html}</div>`; };
  if (params && params.get("canceled")) banner("info", `<div><b>Checkout cancelled.</b> You haven’t been charged. You can buy the plan any time.</div>`);
  if (params && params.get("paid")) {
    const sessionId = params.get("session_id") || "";
    let before = 0;
    try { before = Number(sessionStorage.getItem("kuku_exp_before") || 0); } catch (e) { /* private mode */ }
    banner("wait", `<span class="pay-spin"></span><div><b>Payment received.</b> Switching on your plan…</div>`);
    let tries = 0, asked = false;
    payTimer = setInterval(async () => {
      tries++;
      try { await ctx.refresh(); } catch (e) { /* try again next time */ }
      const exp = (ctx.plan && ctx.plan.expiresAt) || 0;
      if (ctx.plan && ctx.plan.active && exp > before) {
        clearInterval(payTimer);
        try { sessionStorage.removeItem("kuku_exp_before"); } catch (e) { /* private mode */ }
        toast(`You’re on the Basic plan until ${fmtDate(exp)}. Thank you!`);
        location.replace("#/account"); // shows the fresh plan details
        return;
      }
      // the webhook is the normal route; if it is slow, ask Stripe directly (the same once-only activation)
      if (tries === 3 && sessionId && !asked) { asked = true; api.post("/api/stripe/sync", { sessionId }).catch(() => {}); }
      if (tries >= 24) {
        clearInterval(payTimer);
        banner("late", `<div><b>We’ve received your payment, but your plan isn’t showing yet.</b> This normally takes a few seconds. Refresh this page in a minute, and if it still isn’t active, contact us with the email you paid with: we’ll sort it out straight away.</div>`);
      }
    }, 1500);
  }

  return { destroy() { clearInterval(payTimer); } };
}
