// account.js — "Account": who you are, your plan, and control over your data.
// Only reachable when signed in (app.js sends everyone else to the login page).
import { track } from "./track.js";
import { regular, bothPlans } from "./prices.js";
import { ctx, contactHref, payEnabled } from "./ctx.js";
import { clearSaved } from "./saved-results.js";
import { clearMine } from "./my-voices.js";
import { api, esc, toast, fmtDate } from "./api.js";
import { engine } from "./engine.js";
import { overlay } from "./overlay.js";
import { S, resetForUser } from "./state.js";
import { listVoices, deleteVoice } from "./voice-store.js";

const DAY = 864e5;

function freeVoiceRow(free) {
  return free ? `<div class="acct-row"><span>Free this week</span><b>${free.remaining.toLocaleString()} of ${free.weekly.toLocaleString()} characters left</b></div>` : "";
}

const priceOf = (plan) => `${regular(plan && regularKnown(plan) ? plan : "monthly")} ${/yearly$/.test(plan || "") ? "a year" : "a month"}`;
const regularKnown = (plan) => ["monthly", "yearly", "pro_monthly", "pro_yearly"].includes(plan);
const planName = (plan) => `${/^pro/.test(plan || "") ? "Pro" : "Basic"}${/yearly$/.test(plan || "") ? " (yearly)" : ""}`;
const cloudRow = () => { const c = ctx.cloud; return c && c.limit ? `<div class="acct-row"><span>Cloud characters</span><b>${c.remaining.toLocaleString()} of ${c.limit.toLocaleString()} left this month</b></div>` : ""; };

function planView(plan, free) {
  const sub = plan && plan.subscription;
  if (plan && plan.active) {
    const d = plan.daysLeft;
    const live = !!(sub && sub.live);
    const when = live && sub.renewsAt ? fmtDate(sub.renewsAt) : fmtDate(plan.expiresAt);
    const lines = [`<div class="acct-row"><span>Plan</span><b>${planName(sub ? sub.plan : plan.tier === "pro" ? "pro_monthly" : "monthly")}</b></div>`, cloudRow()];
    let note;
    if (live && sub.cancelAtPeriodEnd) {
      lines.push(`<div class="acct-row"><span>Ends on</span><b>${when}</b></div>`);
      note = `Your subscription won’t renew. You can keep using your plan until <b>${when}</b>, or keep it going before then.`;
    } else if (live) {
      lines.push(`<div class="acct-row"><span>Renews on</span><b>${when}</b></div>`, `<div class="acct-row"><span>Price</span><b>${priceOf(sub.plan)}</b></div>`);
      note = sub.status === "past_due"
        ? "Your last payment didn’t go through. Stripe will try again, and we’ll keep your plan on in the meantime. If it keeps failing, please contact us."
        : `Renews automatically on <b>${when}</b> at ${priceOf(sub.plan)}, until you cancel. You can cancel any time and keep using your plan until the end of the period you’ve paid for.`;
    } else {
      lines.push(`<div class="acct-row"><span>Ends on</span><b>${fmtDate(plan.expiresAt)}</b></div>`, `<div class="acct-row"><span>Time left</span><b>${d} day${d === 1 ? "" : "s"}</b></div>`);
      note = payEnabled() ? "This plan doesn’t renew by itself. Subscribe to keep going after it ends." : "This plan doesn’t renew by itself. Contact us to keep going after it ends.";
    }
    return { tag: "on", label: live && sub.cancelAtPeriodEnd ? "Ending" : "Active", lines, note };
  }
  if (plan && plan.everActive) {
    return {
      tag: "exp",
      label: "Ended",
      lines: [`<div class="acct-row"><span>Plan</span><b>${planName(sub && sub.plan)}</b></div>`, `<div class="acct-row"><span>Ended on</span><b>${fmtDate(plan.expiresAt)}</b></div>`],
      note: payEnabled() ? "Subscribe again to unlock the Studio." : "Contact us to continue your plan and unlock the Studio again.",
    };
  }
  return {
    tag: "off",
    label: "No plan yet",
    lines: [`<div class="acct-row"><span>Plan</span><b>None</b></div>`, freeVoiceRow(free)],
    note: `${payEnabled() ? "Subscribe to Basic" : "Contact us to activate Basic"}: ${bothPlans()}, for unlimited private text to speech and voice cloning, plus ${(((ctx.config || {}).cloud || {}).limits || { basic: 100000 }).basic.toLocaleString()} premium cloud characters a month. Pro adds ${(((ctx.config || {}).cloud || {}).limits || { pro: 2000000 }).pro.toLocaleString()} cloud characters a month. The Voice Enhancer is free for everyone. Plans renew automatically and you can cancel any time.`,
  };
}

export function mount(view, { params } = {}) {
  const u = ctx.user;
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
          <div class="acct-row"><span>Sign-in</span><b>${[u.hasGoogle ? "Google" : "", "Email link", u.hasPassword ? "Password" : ""].filter(Boolean).join(" · ")}</b></div>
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
        <p class="acct-note" style="margin-top:10px">We don’t receive your text, your recordings or the audio you generate. Voices you clone, and your last five generations, are saved only in this browser.</p>
        <div class="acct-row" style="margin-top:6px"><span>Saved voices in this browser</span><b id="voiceCount">…</b></div>
        <div class="acct-btns">
          <button class="pillbtn" id="dl">Download my data</button>
          <button class="pillbtn" id="rmVoices" disabled>Remove saved voices</button>
        </div>
        <p class="acct-note" style="margin-top:14px">See the <a href="/privacy">Privacy Policy</a> for everything we store and why.</p>
      </div>
      </div>
      <div class="acct-col">
      <div class="card" data-card="plan" id="planCard" data-r="1" data-d="100"></div>

      <div class="card" data-card="aff" data-r="1" data-d="140">
        <div class="lbl" style="font-size:15px">Affiliate program</div>
        <p class="acct-note" style="margin:8px 0 14px">${ctx.user.affiliate === "active" ? "You’re an affiliate. See your clicks, sales and earnings, and request your payout." : ctx.user.affiliate === "suspended" ? "Your affiliate account is paused. Open it to see where things stand." : "Earn $2 for every person who subscribes with your own coupon code or link. They save $2 on their first month. It’s free to join."}</p>
        <div class="acct-btns"><a class="${ctx.user.affiliate ? "btn-dark" : "btn-ghost"}" href="#/affiliate" style="padding:12px 22px;font-size:15px">${ctx.user.affiliate ? "Open affiliate dashboard" : "Become an affiliate"}</a></div>
      </div>

      <div class="card" data-card="password" data-r="1" data-d="160">
        <div class="lbl" style="font-size:15px">Password <span style="color:#86868b;font-weight:500">· optional</span></div>
        <p class="acct-note" style="margin-top:10px" id="pwNote"></p>
        <form id="pwForm" class="pw-form" novalidate>
          <input type="text" name="username" autocomplete="username" value="${esc(u.email)}" hidden readonly>
          <div id="pwCurRow" hidden><label class="lg-lbl" for="pwCur">Current password</label><input id="pwCur" class="inp" type="password" autocomplete="current-password"></div>
          <label class="lg-lbl" for="pwNew" id="pwNewLbl">New password</label>
          <input id="pwNew" class="inp" type="password" autocomplete="new-password" minlength="10" maxlength="200" aria-describedby="pwMsg">
          <div class="acct-btns"><button class="pillbtn dark" id="pwBtn" type="submit">Set password</button></div>
          <p id="pwMsg" class="lg-msg" role="status" aria-live="polite" hidden></p>
        </form>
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
  // ---- the plan card (drawn again after cancelling or resuming)
  function paintPlan() {
    const pv = planView(ctx.plan, ctx.free);
    const sub = ctx.plan && ctx.plan.subscription;
    const live = !!(sub && sub.live), active = !!(ctx.plan && ctx.plan.active), ended = !!(ctx.plan && ctx.plan.everActive && !active);
    const btn = "padding:12px 22px;font-size:15px";
    $("#planCard").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div class="lbl" style="font-size:15px">Your plan</div><span class="tag ${pv.tag}">${pv.label}</span></div>
      <div class="acct-rows">${pv.lines.join("")}</div>
      <p class="acct-note">${pv.note}</p>
      <div class="acct-btns">
        ${active ? `<a class="btn-dark" href="#/studio" style="${btn}">Open Studio</a>` : ""}
        ${payEnabled() && !live ? `<a class="${active ? "btn-ghost" : "btn-dark"}" href="#/buy" style="${btn}">${active ? "Subscribe to keep going" : ended ? "Subscribe again" : "See the plans"}</a>` : ""}
        ${live && !sub.cancelAtPeriodEnd ? `<button class="pillbtn" id="subCancel">Cancel subscription</button>` : ""}
        ${live && sub.cancelAtPeriodEnd ? `<button class="btn-ghost" id="subResume" style="${btn}">Keep my subscription</button>` : ""}
        ${href ? `<a class="btn-ghost" href="${esc(href)}" target="_blank" rel="noopener" style="${btn}">Questions? Contact us</a>` : ""}
      </div>`;
  }
  paintPlan();
  // the plan may have changed since this tab loaded (a renewal, a cancellation, a subscription that ended): show what is true now
  ctx.refresh().then(() => { if ($("#planCard")) paintPlan(); }).catch(() => { /* keep what we have */ });
  $("#planCard").addEventListener("click", async (e) => {
    const stop = e.target.closest("#subCancel"), keep = e.target.closest("#subResume");
    if (!stop && !keep) return;
    const sub = ctx.plan && ctx.plan.subscription;
    const when = sub && sub.renewsAt ? fmtDate(sub.renewsAt) : fmtDate(ctx.plan.expiresAt);
    if (stop && !confirm(`Cancel your subscription?\n\nIt won’t renew. You can keep using your plan until ${when}.`)) return;
    const b = stop || keep;
    b.disabled = true;
    try {
      const r = await api.post(stop ? "/api/stripe/cancel" : "/api/stripe/resume", {});
      ctx.plan = r.plan;
      paintPlan();
      toast(stop ? `Your subscription won’t renew. You can keep using your plan until ${when}.` : "Your subscription will keep renewing.");
    } catch (er) {
      b.disabled = false;
      toast(er.message || "We couldn’t change your subscription just now. Please try again.");
    }
  });
  // everything the person has used: Text to Speech and the Voice Enhancer
  const n = (v) => Number(v).toLocaleString("en-US");
  const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = (ts) => new Date(ts).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const mins = (sec) => (sec < 60 ? `${Math.round(sec)} sec` : sec < 3600 ? `${Math.round(sec / 60)} min` : `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min`);
  const meter = (used, max, label) => `<div class="cl-meter" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${used}"><i style="width:${max ? Math.min(100, (used / max) * 100) : 0}%"></i></div>`;
  function paintUsage(d) {
    const dev = d.device, en = d.enhance;
    // Text to speech (unlimited): a count, and a bar that grows with use but can never fill
    const fill = 100 * (1 - Math.exp(-dev.month.generations / 40));
    const deviceHtml = `<div class="us-sec" data-us="device"><div class="us-h"><span>Text to speech</span><span class="us-pill ${dev.unlimited ? "" : "off"}">${dev.unlimited ? "∞ Unlimited" : `${n(d.free ? d.free.remaining : 0)} of ${n(d.free ? d.free.weekly : 5000)} left this week`}</span></div>
        <div class="acct-row"><span>Today</span><b>${n(dev.today.generations)} generation${dev.today.generations === 1 ? "" : "s"} · ${n(dev.today.chars)} characters</b></div>
        <div class="acct-row"><span>This month</span><b>${n(dev.month.generations)} generation${dev.month.generations === 1 ? "" : "s"} · ${n(dev.month.chars)} characters</b></div>
        <div class="us-inf" role="progressbar" aria-label="Text to speech generations this month (unlimited)" aria-valuenow="${dev.month.generations}"><i style="width:${fill.toFixed(1)}%"></i></div>
        <div class="us-sub">${dev.unlimited ? "Unlimited, so the bar never fills · up to " + n(dev.maxChars) + " characters per generation" : `Free: ${n(d.free ? d.free.weekly : 5000)} characters a week, resets ${d.free ? day(d.free.resetsAt) : "Monday"}; unlimited comes with the Basic plan`}${dev.month.seconds ? ` · ${mins(dev.month.seconds)} of audio this month` : ""}</div>
        ${dev.total.generations ? `<div class="us-sub" style="margin-top:4px">All time: ${n(dev.total.generations)} generations · ${n(dev.total.chars)} characters</div>` : ""}</div>`;
    // Voice Enhancer
    const enhHtml = `<div class="us-sec" data-us="enhance"><div class="us-h"><span>Voice Enhancer</span><span class="us-pill">∞ Free</span></div>
        <div class="acct-row"><span>This month</span><b>${n(en.used)} enhancement${en.used === 1 ? "" : "s"}</b></div>
        <div class="us-sub">Free and unlimited for everyone · ${mins(en.secondsThisMonth)} of audio enhanced this month · up to ${Math.round(en.maxSeconds / 60)} min each</div></div>`;
    $("#usage").innerHTML = deviceHtml + enhHtml;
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

  // ---- password: optional. Setting or changing it signs every other device out.
  function paintPassword() {
    const has = !!(ctx.user && ctx.user.hasPassword);
    $("#pwNote").textContent = has ? "You can sign in with your email and this password. Changing it signs you out on your other devices." : "You sign in with a link we email you" + (ctx.user && ctx.user.hasGoogle ? ", or with Google" : "") + ". If you would rather type a password, set one here: at least 10 characters.";
    $("#pwCurRow").hidden = !has;
    $("#pwNewLbl").textContent = has ? "New password" : "Password";
    $("#pwBtn").textContent = has ? "Change password" : "Set password";
  }
  paintPassword();
  $("#pwForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("#pwMsg"), btn = $("#pwBtn"), next = $("#pwNew").value;
    const say = (text, bad) => { msg.hidden = !text; msg.textContent = text; msg.classList.toggle("bad", !!bad); };
    if (next.length < 10) { say("Use at least 10 characters.", true); return $("#pwNew").focus(); }
    btn.disabled = true;
    try {
      await api.post("/api/account/password", { password: next, current: $("#pwCur").value });
      if (ctx.user) ctx.user.hasPassword = true;
      $("#pwNew").value = ""; $("#pwCur").value = "";
      paintPassword();
      say("Saved. Your other devices have been signed out.");
    } catch (er) { say(er.message || "That didn’t work. Try again.", true); }
    finally { btn.disabled = false; }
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
  if (params && params.get("canceled")) track("checkout_failed", { provider: "stripe", code: "cancelled_by_user" });
  if (params && params.get("canceled")) banner("info", `<div><b>Checkout cancelled.</b> You haven’t been charged. You can subscribe any time.</div>`);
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
        toast(`Thank you! Your plan is active${ctx.plan.subscription && ctx.plan.subscription.renewsAt ? ` and renews on ${fmtDate(ctx.plan.subscription.renewsAt)}` : ""}.`);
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
