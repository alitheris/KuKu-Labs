// pricing.js — the plans page.
import { ctx, contactHref } from "./ctx.js";
import { toast } from "./api.js";

const PLANS = [
  { name: "Monthly", tag: "Available now", tb: "rgba(255,255,255,.18)", price: "$10", sub: "Per month, unlimited", items: ["Unlimited text to speech", "Unlimited voice cloning", "Saved cloned voices", "Speed and calmness controls"], bg: "#1d1d1f", bd: "#1d1d1f", fg: "#fff", btnBg: "#fff", btnFg: "#1d1d1f", d: 0, main: true },
  { name: "Pro", tag: "Coming soon", tb: "rgba(0,0,0,.06)", price: "—", sub: "For creators", items: ["Higher usage limits", "Priority generation", "Commercial licensing"], bg: "#f5f5f7", bd: "transparent", fg: "#1d1d1f", btnBg: "transparent", btnFg: "#86868b", d: 120 },
  { name: "Team", tag: "Coming soon", tb: "rgba(0,0,0,.06)", price: "—", sub: "For organizations", items: ["Shared workspaces", "Admin controls", "Dedicated support"], bg: "#f5f5f7", bd: "transparent", fg: "#1d1d1f", btnBg: "transparent", btnFg: "#86868b", d: 240 },
];

export function mount(view) {
  const active = !!(ctx.user && ctx.plan && ctx.plan.active);
  const cards = PLANS.map((p) => {
    let btn;
    if (p.main) {
      const label = active ? "Open Studio" : "Get started";
      const href = ctx.user ? (active ? "#/studio" : "#/pricing") : "#/login";
      btn = `<a href="${href}" id="planBtn" class="plan-btn" style="background:${p.btnBg};color:${p.btnFg}">${label}</a>`;
    } else {
      btn = `<span class="plan-btn" style="background:${p.btnBg};color:${p.btnFg}">Not yet available</span>`;
    }
    return `<div data-r="1" data-d="${p.d}" class="plan" style="background:${p.bg};border:1px solid ${p.bd};color:${p.fg}">
      <div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:20px;font-weight:600;letter-spacing:-.02em">${p.name}</span><span style="font-size:12px;font-weight:500;padding:4px 10px;border-radius:999px;background:${p.tb}">${p.tag}</span></div>
      <div class="plan-price">${p.price}</div>
      <div style="opacity:.6;margin-top:2px">${p.sub}</div>
      <ul style="list-style:none;padding:0;margin:32px 0;display:flex;flex-direction:column;gap:13px;font-size:15px;flex:1">
        ${p.items.map((i) => `<li style="display:flex;gap:12px"><span style="opacity:.5">✓</span>${i}</li>`).join("")}
      </ul>
      ${btn}
    </div>`;
  }).join("");

  view.innerHTML = `
  <section class="sec-pad" style="max-width:1080px;margin:0 auto">
    <div style="text-align:center;animation:kin 1.2s cubic-bezier(.16,1,.3,1) both">
      <h1 class="big-h" style="margin:0;letter-spacing:-.05em;font-weight:600;line-height:1">$10 a month.</h1>
      <p style="margin:22px auto 0;max-width:520px;color:#515154;font-size:20px;line-height:1.45">Unlimited text to speech and voice cloning for one month. More plans arrive later, with plenty of notice.</p>
    </div>
    <div class="plans">${cards}</div>
  </section>`;

  const btn = view.querySelector("#planBtn");
  if (btn && ctx.user && !active) {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const href = contactHref();
      if (href) window.open(href, "_blank", "noopener");
      else toast("Contact the owner of this site to activate your plan.");
    });
  }
}
