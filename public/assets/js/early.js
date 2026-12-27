// early.js — the home page can be read before its script has arrived, so a button can be pressed too early to do anything (on a slow phone
// connection that gap is seconds long). This remembers the last button pressed; home.js presses it again as soon as it can answer.
(function () {
  if (window.kukuHome) return; // home.js was quicker
  function tap(e) {
    var b = e.target.closest && e.target.closest("[data-home] button");
    if (!b) return;
    var all = document.querySelectorAll("[data-home] button");
    for (var i = 0; i < all.length; i++) { all[i].removeAttribute("data-wait"); if (all[i] === b) window.kukuTap = i; }
    b.setAttribute("data-wait", "1");
  }
  document.addEventListener("click", tap, true);
  window.kukuReady = function () { document.removeEventListener("click", tap, true); var i = window.kukuTap; window.kukuTap = null; return i; };
})();
