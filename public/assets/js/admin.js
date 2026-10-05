// admin.js — the owner's panel: activate a month, continue it, or end it.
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
    <div class="card">
      <div class="lbl" style="font-size:15px">Activate someone’s plan</div>
      <p class="adm-p">Enter their Google email. They get one month from now — it works even if they haven’t signed in yet.</p>
      <form id="addForm" class="adm-add">
        <input id="addEmail" class="inp" type="email" placeholder="name@gmail.com" autocomplete="off" required>
        <button class="act" style="width:auto;padding:13px 24px" type="submit">Activate 1 month</button>
      </form>
    </div>
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px">
        <div class="lbl" style="font-size:15px">People <span id="count" style="color:#86868b;font-weight:500"></span></div>
        <input id="q" class="inp" type="search" placeholder="Search name or email" style="max-width:260px;padding:10px 14px">
      </div>
      <div id="list" class="adm-list"><div class="empty">Loading…</div></div>
    </div>
    <div class="card"><div class="lbl" style="font-size:15px">Recent activity</div><div id="log" class="adm-log"><div class="empty">Loading…</div></div></div>
  </div>`;
  const $ = (id) => body.querySelector(id);
  let users = [];
  let timer = null;

  function row(u) {
    const s = status(u);
    const label = u.active ? "Add 1 month" : u.expiresAt ? "Continue 1 month" : "Activate 1 month";
    return `<div class="adm-row" data-id="${esc(u.id)}">
      <div class="adm-who"><div class="adm-name">${esc(u.name || u.email)}</div><div class="adm-mail">${esc(u.email)}</div></div>
      <div class="adm-st"><span class="tag ${s.tag}">${s.text}</span><div class="adm-sub">${s.sub}</div></div>
      <div class="adm-btns">
        <button class="pillbtn dark" data-act="activate">${label}</button>
        ${u.active ? `<button class="pillbtn" data-act="revoke">End now</button>` : ""}
      </div>
    </div>`;
  }

  async function load() {
    try {
      const q = $("#q").value.trim();
      const j = await api.get(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      users = j.users;
      $("#count").textContent = `· ${users.length}`;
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
            .map((l) => `<div class="adm-logrow"><span>${l.action === "revoke" ? "Ended" : `Activated ${l.months} month${l.months === 1 ? "" : "s"} for`} <b>${esc(l.userEmail || "—")}</b></span><span class="adm-sub">${l.expiresAfter ? `until ${fmtDate(l.expiresAfter)} · ` : ""}${fmtDate(l.createdAt)}</span></div>`)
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

  load();
  loadLog();
  return { destroy: () => clearTimeout(timer) };
}
