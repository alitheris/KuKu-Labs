// app.js — boots the app, draws the nav + footer, and routes between pages.
import { api, toast } from "./api.js";
import { mark } from "./logo.js";
import { ctx } from "./ctx.js";
import { engine } from "./engine.js";
import { overlay } from "./overlay.js";
import * as home from "./home.js";
import * as pricing from "./pricing.js";
import * as login from "./login.js";
import * as studio from "./studio.js";
import * as account from "./account.js";

const routes = { "": home, pricing, login, studio, account };
let current = null;
let io = null;

const app = document.getElementById("app");

app.innerHTML = `
<div class="page">
  <div id="nav"></div>
  <main id="view"></main>
  <footer id="foot" style="background:#f5f5f7;padding:56px 24px;border-top:1px solid rgba(0,0,0,.06)"></footer>
</div>`;

const navEl = document.getElementById("nav");
const view = document.getElementById("view");

const footLink = 'style="color:#6e6e73"';

function renderFooter() {
  const signedIn = !!ctx.user;
  document.getElementById("foot").innerHTML = `
    <div class="foot">
      <div style="max-width:300px"><div style="font-weight:600;font-size:17px;letter-spacing:-.02em">KUKU Labs</div><p style="color:#6e6e73;line-height:1.55;font-size:14px">Voice, image and script — in one studio.</p></div>
      <div class="foot-cols">
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Product</span>${signedIn ? `<a href="#/studio" ${footLink}>Studio</a>` : ""}<a href="#/pricing" ${footLink}>Pricing</a></div>
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Company</span><a href="/terms" ${footLink}>Terms &amp; Conditions</a><a href="/privacy" ${footLink}>Privacy Policy</a>${signedIn ? `<a href="#/account" ${footLink}>Account</a><a href="#/" id="footLogin" data-out="1" ${footLink}>Log out</a>` : `<a href="#/login" ${footLink}>Log in</a>`}</div>
      </div>
    </div>
    <div class="foot-copy">© 2026 KUKU Labs. All rights reserved.</div>`;
}

function renderNav() {
  const signedIn = !!ctx.user;
  navEl.innerHTML = `
  <div class="nav-wrap"><div class="nav" ${signedIn ? 'data-in="1"' : ""}>
    <a href="#/" class="brand">${mark(24)}<span>KUKU Labs</span></a>
    <div class="nav-links">
      <a href="#/" id="navTools" class="opt">Tools</a>
      ${signedIn ? `<a href="#/studio">Studio</a><a href="#/account">Account</a>` : ""}
      <a href="#/pricing" class="opt-s">Pricing</a>
      <a href="/terms" class="opt">Terms</a>
    </div>
    ${signedIn ? `<button class="nav-pill" id="navOut">Log out</button>` : `<a href="#/login" class="nav-pill">Log in</a>`}
  </div></div>`;
  renderFooter();
}
ctx.nav = renderNav;

async function logout() {
  try {
    await api.post("/api/auth/logout");
  } catch (e) {}
  engine.terminate();
  overlay.hide();
  ctx.user = null;
  ctx.plan = null;
  renderNav();
  if ((location.hash || "#/") === "#/") route();
  else location.hash = "#/";
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#navOut") || e.target.closest("#footLogin[data-out='1']")) {
    e.preventDefault();
    logout();
    return;
  }
  const tools = e.target.closest("#navTools");
  if (tools && (location.hash || "#/") === "#/") {
    e.preventDefault();
    const t = document.getElementById("tools");
    if (t) window.scrollTo({ top: t.offsetTop - 40, behavior: "smooth" });
  }
});

// ---- scroll reveal ([data-r] elements fade and rise in) ----
function reveal() {
  if (!io) {
    io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          const el = en.target;
          setTimeout(() => {
            el.style.opacity = 1;
            el.style.transform = "none";
            el.style.filter = "blur(0)";
          }, +(el.dataset.d || 0));
          io.unobserve(el);
        }),
      { threshold: 0.1 }
    );
  }
  document.querySelectorAll("[data-r]").forEach((el) => {
    if (el.dataset.p) return;
    el.dataset.p = 1;
    el.style.opacity = 0;
    el.style.transform = "translateY(32px)";
    el.style.filter = "blur(8px)";
    el.style.transition =
      "opacity 1.2s cubic-bezier(.16,1,.3,1), transform 1.2s cubic-bezier(.16,1,.3,1), filter 1.2s cubic-bezier(.16,1,.3,1), box-shadow .5s";
    io.observe(el);
  });
}

function parseHash() {
  const raw = (location.hash || "#/").replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  return { path: path.replace(/\/+$/, ""), params: new URLSearchParams(query) };
}

async function route() {
  const { path, params } = parseHash();
  if (path === "terms" || path === "privacy") return location.replace("/" + path); // real pages now
  const page = routes[path] || home;
  const name = routes[path] ? path : "";

  if ((name === "studio" || name === "account") && !ctx.user) return location.replace("#/login");
  if (name === "login" && ctx.user) return location.replace("#/studio");

  if (current && current.destroy) current.destroy();
  current = null;
  view.innerHTML = "";
  window.scrollTo(0, 0);
  current = (await page.mount(view, { params })) || null;
  reveal();
}

window.addEventListener("hashchange", route);

// After Google sends someone back, its one-time sign-in parameters (code, state…) can be left in the
// address bar. They're single-use and no longer needed, so tidy them away; the #/… part stays.
if (/[?&](code|state|iss|authuser|prompt)=/.test(location.search)) {
  history.replaceState(null, "", location.pathname + location.hash);
}

(async function boot() {
  renderNav();
  await ctx.refresh();
  await route();
})();
