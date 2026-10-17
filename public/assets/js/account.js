// account.js — "Account": who you are, your plan, and control over your data.
// Only reachable when signed in (app.js sends everyone else to the login page).
import { ctx, contactHref } from "./ctx.js";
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
        `<div class="acct-row"><span>Plan</span><b>Monthly</b></div>`,
        `<div class="acct-row"><span>Ends on</span><b>${fmtDate(plan.expiresAt)}</b></div>`,
        `<div class="acct-row"><span>Time left</span><b>${d} day${d === 1 ? "" : "s"}</b></div>`,
      ],
      note: "Your plan doesn’t renew by itself. To keep going after it ends, contact us and we’ll continue it.",
    };
  }
  if (plan && plan.everActive) {
    return {
      tag: "exp",
      label: "Ended",
      lines: [`<div class="acct-row"><span>Plan</span><b>Monthly</b></div>`, `<div class="acct-row"><span>Ended on</span><b>${fmtDate(plan.expiresAt)}</b></div>`],
      note: "Contact us to continue your plan and unlock the Studio again.",
    };
  }
  return {
    tag: "off",
    label: "No plan yet",
    lines: [`<div class="acct-row"><span>Plan</span><b>None</b></div>`, freeVoiceRow(trial)],
    note: `Contact us to activate the Monthly plan: $10 for one month of unlimited text to speech and voice cloning, plus 30 voice enhancements.${trial && trial.state === "available" ? " You also have one free voice waiting in the Studio." : ""}`,
  };
}

export function mount(view) {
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

      <div class="card" data-card="data" data-r="1" data-d="150">
        <div class="lbl" style="font-size:15px">Your data</div>
        <p class="acct-note" style="margin-top:10px">Text, recordings and generated audio stay on your device — they’re never sent to us. Voices you clone are saved only in this browser.</p>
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
          ${href ? `<a class="btn-ghost" href="${esc(href)}" target="_blank" rel="noopener" style="padding:12px 22px;font-size:15px">${ctx.plan && ctx.plan.active ? "Contact us to continue" : "Contact us"}</a>` : ""}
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
        name: "Monthly",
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
  return { destroy() {} };
}
