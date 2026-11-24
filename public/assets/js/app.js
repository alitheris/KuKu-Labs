// app.js — boots the app, draws the nav + footer, and routes between pages.
import { api, toast } from "./api.js";
import { mark } from "./logo.js";
import { ctx } from "./ctx.js";
import { engine } from "./engine.js";
import { overlay } from "./overlay.js";
import { navHtml, footHtml, FOOT_STYLE } from "./shell.js";
import { captureReferral } from "./referral.js";
import { track, reportSignUp } from "./track.js";
import { regular, onSale } from "./prices.js";
captureReferral(); // "?ref=CODE" on a link: remember it for 30 days and count the visit

// Pages are loaded when they're needed, so the home page doesn't pay for the whole Studio.
// (#/pricing, #/terms and #/privacy are real pages now: /pricing, /terms, /privacy.)
const LOADERS = {
  "": () => import("./home.js"),
  login: () => import("./login.js"),
  studio: () => import("./studio.js"),
  account: () => import("./account.js"),
  buy: () => import("./buy.js"),
  affiliate: () => import("./affiliate.js"), // the affiliate dashboard (signed-in people)
  voices: () => import("./library.js"), // the Voice Library (open to everyone) …
  voice: () => import("./library.js"), // … and a page for each voice: #/voices/<id>
};
const NEEDS_USER = new Set(["account", "buy", "affiliate"]);
const WAITS = new Set([...NEEDS_USER, "studio"]); // screens that must know who is signed in before they draw (the Studio opens without an account too)
let current = null;
let io = null;
let routeToken = 0;

const app = document.getElementById("app");
// The page frame is already in the HTML (so the top bar is there on the very first paint); build it only if it isn't.
if (!document.getElementById("view")) {
  app.innerHTML = `<div class="page"><div id="nav"></div><main id="view"></main><footer id="foot" hidden style="${FOOT_STYLE}"></footer></div>`;
}
const navEl = document.getElementById("nav");
const view = document.getElementById("view");
const foot = document.getElementById("foot");

const logoSvg = mark(24);
function renderFooter() {
  foot.innerHTML = footHtml({ signedIn: ctx.isIn(), spa: true });
}
function renderNav() {
  navEl.innerHTML = navHtml({ signedIn: ctx.isIn(), spa: true, mark: logoSvg });
}
ctx.nav = () => { renderNav(); renderFooter(); };

async function logout() {
  try {
    await api.post("/api/auth/logout");
  } catch (e) {}
  engine.terminate();
  try { (await import("./phonon.js")).phonon.dispose(); } catch (e) { /* never loaded */ }
  overlay.hide();
  if (ctx.user) { try { { const sr = await import("./saved-results.js"); sr.clearSaved(ctx.user.id).catch(() => {}); sr.clearSaved(`${ctx.user.id}#cloud`).catch(() => {}); } } catch (e) { /* no storage */ } } // signing out removes your saved generations from this browser
  ctx.user = null;
  ctx.plan = null;
  ctx.setHint(false);
  ctx.nav();
  if ((location.hash || "#/") === "#/") route();
  else location.hash = "#/";
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#navOut") || e.target.closest("#footLogin[data-out='1']")) {
    e.preventDefault();
    logout();
    return;
  }
  // an upgrade link outside the upgrade card (the Studio's badge, the free meter): which one was pressed
  const pw = e.target.closest("[data-pw]");
  if (pw) track("paywall_cta_clicked", { reason: "always_on", surface: pw.dataset.pw, price_shown: onSale("monthly") || regular("monthly") });
  const tools = e.target.closest("#navTools");
  if (tools && (location.hash || "#/") === "#/") {
    e.preventDefault();
    const t = document.getElementById("tools");
    if (t) window.scrollTo({ top: t.offsetTop - 40, behavior: "smooth" });
  }
});

// ---- scroll reveal ([data-r] elements fade and rise in) ----
// Three rules keep this from ever hiding content (a long list once stayed invisible: it needed 10% of its height on screen, and 10% of a
// 23,000-pixel list never fits):
//   1. an element is shown as soon as ANY part of it is on screen;
//   2. a long element only fades (no blur, no movement), and every effect is removed once it has finished (a blur left on a very tall element
//      can stop it from being painted at all on real graphics cards);
//   3. whatever happens, anything still hidden after 3 seconds is shown.
function reveal() {
  const show = (el) => {
    if (el.dataset.v === "1") return;
    el.dataset.v = "1";
    el.style.opacity = 1;
    el.style.transform = "none";
    setTimeout(() => { el.style.transform = ""; el.style.transition = ""; }, 1000);
  };
  if (!io) {
    io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          const el = en.target;
          setTimeout(() => show(el), +(el.dataset.d || 0));
          io.unobserve(el);
        }),
      { threshold: 0 }
    );
  }
  document.querySelectorAll("[data-r]").forEach((el) => {
    if (el.dataset.p) return;
    el.dataset.p = 1;
    const tall = el.offsetHeight > 1600; // a long list: it only fades
    el.style.opacity = 0;
    if (!tall) el.style.transform = "translateY(18px)"; // (no blur: a blur filter on large sections is costly to draw)
    el.style.transition = tall ? "opacity .5s ease" : "opacity .75s cubic-bezier(.16,1,.3,1), transform .75s cubic-bezier(.16,1,.3,1), box-shadow .5s";
    io.observe(el);
    setTimeout(() => show(el), 3000 + +(el.dataset.d || 0)); // the safety net
  });
}

function parseHash() {
  const raw = (location.hash || "#/").replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  return { path: path.replace(/\/+$/, ""), params: new URLSearchParams(query) };
}

let studioOpened = false;
async function route() {
  const { path, params } = parseHash();
  if (path === "terms" || path === "privacy" || path === "pricing") return location.replace("/" + path); // real pages now
  let name = LOADERS[path] ? path : "";
  const vm = /^voices\/([\w-]+)$/.exec(path);
  if (vm) { name = "voice"; params.set("id", vm[1]); }

  if (WAITS.has(name) && !ctx.loaded) {
    // the Studio and Account need to know who you are: wait for the answer, with a spinner (and no footer) meanwhile
    foot.hidden = true;
    view.innerHTML = '<div class="boot" aria-label="Loading"><span></span></div>';
    await ctx.pending;
  }
  if (NEEDS_USER.has(name) && !ctx.user) {
    if (name === "buy") { try { sessionStorage.setItem("kuku_after_login", "#/buy"); } catch (e) { /* private mode */ } } // sign in, then carry on to buying
    return location.replace("#/login");
  }
  if (ctx.user) {
    let next = null;
    try { next = sessionStorage.getItem("kuku_after_login"); sessionStorage.removeItem("kuku_after_login"); } catch (e) { /* private mode */ }
    // sign in, then carry on to what they were doing: buying, or the voice they were looking at
    const back = /^#\/(buy|studio(\?tool=(tts|ctts|enh))?|voices(\/[\w-]+)?)$/.test(next || "") ? next : null;
    if (back && location.hash !== back) return location.replace(back);
  }
  if (name === "login" && ctx.user) return location.replace("#/studio");

  const token = ++routeToken;
  // Opening the Studio on a fresh page: its first screen (Text to Speech) loads a voice model behind the loading screen. Show that screen
  // now, before the Studio's own files arrive, so the visitor sees it at once instead of an empty page (the Studio takes it over, or away).
  if (name === "studio" && !studioOpened) overlay.loading(0);
  if (name === "studio") studioOpened = true;
  const page = await LOADERS[name]();
  if (token !== routeToken) return; // the person has already gone somewhere else
  if (current && current.destroy) current.destroy();
  current = null;
  view.innerHTML = "";
  window.scrollTo(0, 0);
  if (params.get("welcome") === "1" && ctx.user) { // a brand-new account: the logo animation and a welcome, once
    reportSignUp(params.get("m") === "magic_link" ? "magic_link" : "google");
    history.replaceState(null, "", location.pathname + "#/" + path);
    const first = String(ctx.user.name || "").trim().split(/\s+/)[0];
    import("./brand-intro.js").then(({ playIntro }) => playIntro({ mode: "welcome", sound: true, subtitle: `Welcome to KUKU Labs${first ? `, ${first}` : ""}. ${ctx.plan && ctx.plan.active ? "Your studio is ready." : "Your studio is ready, with 5,000 free characters every week."}` })).catch(() => {});
  }
  current = (await page.mount(view, { params })) || null;
  renderFooter();
  foot.hidden = false; // the footer only appears together with the page above it: it can never sit at the top of an empty screen
  reveal();
}

window.addEventListener("hashchange", route);

if (window.visualViewport) {
  const vv = window.visualViewport;
  let last = -1;
  const setKb = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    if (kb === last) return;
    last = kb;
    document.documentElement.style.setProperty("--kb", (kb > 80 ? kb : 0) + "px"); // small differences are the browser's own bars, not a keyboard
  };
  vv.addEventListener("resize", setKb);
  vv.addEventListener("scroll", setKb);
  setKb();
}

// After Google sends someone back, its one-time sign-in parameters (code, state…) can be left in the
// address bar. They're single-use and no longer needed, so tidy them away; the #/… part stays.
if (/[?&](code|state|iss|authuser|prompt)=/.test(location.search)) {
  history.replaceState(null, "", location.pathname + location.hash);
}

(async function boot() {
  renderNav(); // from the remembered hint: right on the first paint
  ctx.pending = ctx.refresh(); // the "who is signed in?" check starts now, in parallel, and is NOT waited for by public pages
  await route();
  // the answer arrives while a public page is already on screen: correct the details in place
  ctx.pending.then(() => {
    if (location.hash.replace(/^#\/?/, "").split("?")[0] === "login" && ctx.user) return route(); // already signed in: no login page
    if (current && current.refresh) current.refresh();
  });
})();
