// static-page.js — the only script on the public pages (/pricing, /text-to-speech …).
// If this browser was signed in last time, the top-right button says "Open Studio" instead of "Log in".
(function () {
  try {
    if (localStorage.getItem("kuku_in") !== "1") return;
    var pill = document.querySelector(".nav-pill");
    if (pill) { pill.textContent = "Open Studio"; pill.setAttribute("href", "/#/studio"); }
    var login = document.querySelector(".nav-in");
    if (login) login.remove();
  } catch (e) { /* private mode: nothing to do */ }
})();

// Pricing page: the monthly | yearly switch, and "Buy plan" scrolling down to the plans.
(function () {
  var box = document.querySelector(".mk-plans");
  var btns = document.querySelectorAll(".mk-toggle [data-period]");
  if (box && btns.length) {
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        box.setAttribute("data-period", b.getAttribute("data-period"));
        btns.forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
      });
    });
  }
  document.querySelectorAll('a[href="#plans"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      var t = document.getElementById("plans");
      if (!t) return; // no plans on this page: let the link do its normal thing
      e.preventDefault();
      t.scrollIntoView({ behavior: "smooth", block: "start" });
      try { history.replaceState(null, "", "#plans"); } catch (err) { /* not important */ }
    });
  });
})();

// "?ref=CODE" on any page: remember who sent this visitor (30 days) and count the visit once a day. Only a code is kept; the server decides what it is worth.
(function () {
  try {
    var p = new URLSearchParams(location.search), ref = p.get("ref");
    if (!ref) return;
    p.delete("ref");
    var q = p.toString();
    history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
    if (!/^[A-Za-z0-9]{6,16}$/.test(ref)) return;
    var code = ref.toUpperCase();
    localStorage.setItem("kuku_ref", JSON.stringify({ code: code, at: Date.now() }));
    var day = new Date().toISOString().slice(0, 10), k = "kuku_ref_click:" + code;
    if (localStorage.getItem(k) === day) return;
    localStorage.setItem(k, day);
    fetch("/api/affiliate/click", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref: code }), credentials: "same-origin", keepalive: true }).catch(function () {});
  } catch (e) { /* no storage: nothing to remember */ }
})();

// Voice samples on the public pages: press play to hear a voice. One plays at a time. The clip is fetched once, from Hugging Face, and played from memory.
(function () {
  var btns = document.querySelectorAll("[data-sample]");
  if (!btns.length) return;
  var probe = document.createElement("audio");
  var canOgg = !!(probe.canPlayType && probe.canPlayType('audio/ogg; codecs="opus"'));
  var audio = null, current = null, token = 0, cache = {};
  function stop() {
    if (audio) { audio.pause(); audio = null; }
    if (current) { current.textContent = current.getAttribute("data-label") || "\u25B6 Hear sample"; current.setAttribute("aria-pressed", "false"); current = null; }
  }
  btns.forEach(function (b) {
    if (!canOgg && b.getAttribute("data-format") !== "mp3") { // an older browser that can't play Ogg Opus: the app makes a short preview instead
      var a = document.createElement("a");
      a.className = (b.className || "").replace("mk-play", "mk-play-link"); a.href = "/#/voices/" + b.getAttribute("data-voice"); a.textContent = "Hear it in the app";
      b.replaceWith(a);
      return;
    }
    b.addEventListener("click", function () {
      if (current === b && audio) { stop(); return; }
      stop();
      var mine = ++token; current = b; b.setAttribute("aria-pressed", "true"); b.textContent = "Loading\u2026";
      var url = b.getAttribute("data-sample");
      (cache[url] ? Promise.resolve(cache[url]) : fetch(url).then(function (r) { if (!r.ok) throw new Error("status " + r.status); return r.blob(); }).then(function (blob) { return (cache[url] = URL.createObjectURL(blob)); }))
        .then(function (obj) { if (mine !== token) return; audio = new Audio(obj); audio.addEventListener("ended", stop); b.textContent = "\u25A0 Stop"; return audio.play(); })
        .catch(function () { if (mine !== token) return; stop(); b.textContent = "Sample unavailable"; });
    });
  });
})();

// Prices: the pages are built once, but the owner can change a plan's price or start a sale in the admin page. Ask what they are now,
// and correct the Basic and Pro cards and show a sale ribbon. (If this can't be asked, the page keeps the prices it was built with.)
(function () {
  if (!window.fetch) return;
  var money = function (c) { return "$" + (c / 100).toFixed(2).replace(/\.00$/, ""); };
  fetch("/api/pricing", { credentials: "same-origin" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (p) {
    if (!p || !p.monthly || !p.yearly) return;
    var sale = p.sale;
    var span = function (plan) {
      if (!sale) return "";
      var unit = /yearly$/.test(plan) ? "year" : "month";
      return sale.duration === "once" ? "for your first " + unit : sale.duration === "repeating" ? "for " + sale.months + " months" : "every " + unit + ", for as long as you stay";
    };
    var ends = sale && sale.endsAt ? new Date(sale.endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "";
    document.querySelectorAll("[data-price]").forEach(function (el) {
      var plan = p[el.getAttribute("data-price")];
      if (!plan) return;
      el.textContent = money(plan.saleCents != null ? plan.saleCents : plan.cents);
      if (plan.saleCents != null) { var s = document.createElement("s"); s.textContent = money(plan.cents); el.appendChild(s); }
    });
    document.querySelectorAll("[data-alt]").forEach(function (el) {
      var pre = el.getAttribute("data-alt") || "", m = p[pre + "monthly"], y = p[pre + "yearly"];
      if (!m || !y) return;
      var saving = Math.max(0, m.cents * 12 - y.cents);
      var pm = el.querySelector(".pm"), py = el.querySelector(".py");
      if (pm) pm.textContent = "or " + money(y.cents) + " a year" + (saving ? ": save " + money(saving) : "");
      if (py) py.textContent = "about " + money(Math.round(y.cents / 12)) + " a month" + (saving ? " · save " + money(saving) : "");
    });
    document.querySelectorAll("[data-pay]").forEach(function (a) {
      var k = a.getAttribute("data-pay"), plan = p[k];
      if (!plan) return;
      a.textContent = "Subscribe · " + money(plan.saleCents != null ? plan.saleCents : plan.cents) + (/yearly$/.test(k) ? " a year" : " a month");
    });
    document.querySelectorAll("[data-salenote]").forEach(function (el) {
      if (!sale) return;
      var any = false, pre = el.getAttribute("data-salenote") || "";
      ["monthly", "yearly"].forEach(function (u) {
        var k = pre + u;
        if (!p[k] || p[k].saleCents == null) return;
        var t = document.createElement("span"); t.className = u === "yearly" ? "py" : "pm"; t.textContent = sale.percent + "% off " + span(k);
        el.appendChild(t); any = true;
      });
      el.hidden = !any;
    });
    if (sale && !document.querySelector(".sale-ribbon")) {
      var r = document.createElement("div");
      r.className = "sale-ribbon";
      var tiers = [], has = function (k) { return sale.plans.indexOf(k) >= 0; };
      if (has("monthly") || has("yearly")) tiers.push("Basic" + (has("monthly") && has("yearly") ? "" : has("monthly") ? " monthly" : " yearly"));
      if (has("pro_monthly") || has("pro_yearly")) tiers.push("Pro" + (has("pro_monthly") && has("pro_yearly") ? "" : has("pro_monthly") ? " monthly" : " yearly"));
      var label = (sale.label ? sale.label + ": " : "") + sale.percent + "% off " + tiers.join(" and ") + (ends ? " · ends " + ends : "");
      var b = document.createElement("b"); b.textContent = label;
      var a = document.createElement("a"); a.href = "/pricing#plans"; a.textContent = "See the sale price";
      r.appendChild(b); r.appendChild(a);
      var crumb = document.querySelector(".mk-crumb"); // above the breadcrumb, in the page's header (the top bar floats over the very top)
      if (crumb && crumb.parentNode) crumb.parentNode.insertBefore(r, crumb); else document.body.appendChild(r);
    }
  }).catch(function () { /* the prices it was built with stay */ });
})();
