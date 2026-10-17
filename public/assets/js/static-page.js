// static-page.js — the only script on the public pages (/pricing, /text-to-speech …).
// If this browser was signed in last time, the top-right button says "Open Studio" instead of "Log in".
(function () {
  try {
    if (localStorage.getItem("kuku_in") !== "1") return;
    var pill = document.querySelector(".nav-pill");
    if (pill) { pill.textContent = "Open Studio"; pill.setAttribute("href", "/#/studio"); }
  } catch (e) { /* private mode: nothing to do */ }
})();
