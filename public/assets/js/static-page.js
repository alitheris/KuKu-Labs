// static-page.js — the only script on the public pages (/pricing, /text-to-speech …).
// If this browser was signed in last time, the top-right button says "Open Studio" instead of "Log in".
(function () {
  try {
    if (localStorage.getItem("kuku_in") !== "1") return;
    var pill = document.querySelector(".nav-pill");
    if (pill) { pill.textContent = "Open Studio"; pill.setAttribute("href", "/#/studio"); }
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
