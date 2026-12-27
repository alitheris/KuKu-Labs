// gtag.js — measurement: Google Analytics 4 (G-EE4X9K6FWG) and the site's own funnel events.
// It is Google's own snippet, served from this site because the security policy runs no inline scripts. Google's library is fetched once the
// page has finished loading, so it never slows the first paint. The app's own screens (#/studio, #/account…) are reported as page views too.
//
// window.kukuTrack(name, params) reports ONE funnel event to both places: Google Analytics, and the site's own log (POST /api/events),
// which an ad blocker doesn't stop and the owner can query. Names and parameters are the ones listed in server/utils/events.js; the server
// drops anything else. An event carries figures (how many characters, which voice, which plan), NEVER the text or the audio.
(function () {
  var ID = "G-EE4X9K6FWG";
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag("js", new Date());
  // Measurement only: no advertising features. (The privacy policy says the site uses no advertising cookies, and the security policy
  // blocks Google's advertising hosts; switching these off stops the library from trying them at all.)
  gtag("config", ID, { allow_google_signals: false, allow_ad_personalization_signals: false });

  function load() {
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return; // working on the site must not count as visits
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + ID;
    document.head.appendChild(s);
  }
  if (document.readyState === "complete") setTimeout(load, 0);
  else window.addEventListener("load", function () { setTimeout(load, 0); }, { once: true });

  // the app changes screens without reloading the page (#/studio, #/account…): report each one
  window.addEventListener("hashchange", function () {
    gtag("event", "page_view", { page_location: location.href, page_path: location.pathname + location.hash, page_title: document.title });
  });

  // ------------------------------------------------------------------ funnel events
  var queue = [], timer = null;
  function page() {
    var h = location.hash || "";
    return location.pathname + (h.indexOf("#/") === 0 && h.length > 2 ? h.split("?")[0] : "");
  }
  function flush() {
    clearTimeout(timer); timer = null;
    while (queue.length) {
      var body = JSON.stringify({ events: queue.splice(0, 20) });
      try { if (navigator.sendBeacon && navigator.sendBeacon("/api/events", new Blob([body], { type: "application/json" }))) continue; } catch (e) { /* fall through */ }
      try { fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: body, credentials: "same-origin", keepalive: true }).catch(function () {}); } catch (e) { /* measuring never breaks the page */ }
    }
  }
  window.kukuTrack = function (name, params) {
    params = params || {};
    try { gtag("event", name, params); } catch (e) { /* no analytics: the site's own log still gets it */ }
    queue.push({ name: String(name), params: params, page: page() });
    if (!timer) timer = setTimeout(flush, 600);
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });

  // ---- landing_view: once per page load
  function pageType() {
    var p = location.pathname.replace(/\/+$/, "") || "/";
    if (p === "/" || p === "/index.html") return location.hash.indexOf("#/") === 0 && location.hash.length > 2 ? "app" : "home";
    if (p === "/pricing") return "pricing";
    if (p === "/editor") return "app";
    if (p.indexOf("/voice/") === 0) return "voice";
    if (p === "/voices" || p === "/character-voices") return "voice_library";
    if (p.indexOf("/compare/") === 0 || /-alternative$/.test(p)) return "compare";
    if (/^\/(text-to-speech|voice-cloning|voice-enhancer|voice-editor)$/.test(p)) return "tool";
    if (/^\/[a-z]+-text-to-speech$/.test(p)) return /^\/(unlimited|free)-/.test(p) ? "use_case" : "language";
    if (/^\/text-to-speech-for-/.test(p)) return "use_case";
    if (/^\/(how-to-|remove-|guides)/.test(p)) return "guide";
    if (/^\/(terms|privacy|credits|affiliate-terms)$/.test(p)) return "legal";
    if (p === "/affiliate-program") return "affiliate";
    return "other";
  }
  function referrerGroup() {
    var r = document.referrer;
    if (!r) return "direct";
    var h;
    try { h = new URL(r).hostname.replace(/^www\./, ""); } catch (e) { return "direct"; }
    if (h === location.hostname.replace(/^www\./, "")) return "internal";
    if (/(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave)\./.test(h) || h === "search.brave.com") return "search";
    if (/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com)$/.test(h)) return "ai";
    if (/(^|\.)(youtube\.com|youtu\.be|facebook\.com|instagram\.com|t\.co|twitter\.com|x\.com|tiktok\.com|reddit\.com|linkedin\.com|whatsapp\.com|pinterest\.com|t\.me)$/.test(h)) return "social";
    return "referral";
  }
  try {
    var q = new URLSearchParams(location.search), lv = { page_type: pageType(), referrer_group: referrerGroup() };
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (k) { var v = q.get(k); if (v) lv[k] = v.slice(0, 100); });
    window.kukuTrack("landing_view", lv);
    // remembered for this tab only, so a sign-up can say which page it started on (sessionStorage: gone when the tab closes)
    try { if (!sessionStorage.getItem("kuku_entry")) sessionStorage.setItem("kuku_entry", page()); } catch (e) { /* private mode */ }
    if (lv.page_type === "pricing") window.kukuTrack("pricing_viewed", { billing_toggle: "monthly" });
  } catch (e) { /* an old browser: nothing is measured */ }

  // ---- the public pages (no modules there): the plan buttons and the monthly | yearly switch
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var pay = t.closest("a[data-pay]");
    if (pay) { window.kukuTrack("paywall_cta_clicked", { reason: "pricing_page", surface: "pricing_plans", price_shown: (pay.textContent || "").replace(/[^$0-9.]/g, "").slice(0, 12) }); flush(); return; }
    var period = t.closest(".mk-toggle [data-period]");
    if (period) window.kukuTrack("pricing_viewed", { billing_toggle: period.getAttribute("data-period") });
  });
})();
