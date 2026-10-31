// gtag.js — Google Analytics 4 (G-EE4X9K6FWG): the site owner's Google tag.
// It is Google's own snippet, served from this site because the security policy runs no inline scripts. Google's library is fetched once the
// page has finished loading, so it never slows the first paint. The app's own screens (#/studio, #/account…) are reported as page views too.
(function () {
  var ID = "G-EE4X9K6FWG";
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag("js", new Date());
  gtag("config", ID);

  function load() {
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
})();
