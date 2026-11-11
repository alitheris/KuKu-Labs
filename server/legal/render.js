// server/legal/render.js — turns the legal content into a complete, static HTML page.
// No JavaScript is needed to read it, so search engines and Google's verification
// checks see the full text.
const { esc } = require("./content");

function block(b) {
  const [kind, body] = b;
  if (kind === "p") return `<p>${body}</p>`;
  if (kind === "h3") return `<h3>${body}</h3>`;
  if (kind === "ul") return `<ul>${body.map((li) => `<li>${li}</li>`).join("")}</ul>`;
  if (kind === "table") {
    return `<div class="legal-table-wrap"><table><thead><tr>${body.head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.rows
      .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
      .join("")}</tbody></table></div>`;
  }
  return "";
}

function renderPage(doc, which, c) {
  const url = `${c.siteUrl}/${which}`;
  const other = which === "privacy" ? ["terms", "Terms & Conditions"] : ["privacy", "Privacy Policy"];
  const toc = doc.sections.map((s, i) => `<li><a href="#${s.id}">${esc(s.title)}</a></li>`).join("");
  const sections = doc.sections
    .map((s, i) => `<section id="${s.id}"><h2>${i + 1}. ${esc(s.title)}</h2>${s.blocks.map(block).join("")}</section>`)
    .join("\n");
  const warn = c.email
    ? ""
    : `<div class="legal-warn"><strong>Site owner:</strong> set <code>CONTACT_EMAIL</code> in your settings so people (and Google) can see how to reach you here.</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(doc.title)} — ${esc(c.name)}</title>
<meta name="description" content="${esc(doc.description)}">
${doc.noindex ? '<meta name="robots" content="noindex">' : ""}
<link rel="canonical" href="${esc(url)}">
<meta name="theme-color" content="#ffffff">
<meta property="og:title" content="${esc(doc.title)} — ${esc(c.name)}">
<meta property="og:description" content="${esc(doc.description)}">
<meta property="og:url" content="${esc(url)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/hanken-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/css/app.css">
</head>
<body>
<div class="page">
  <div class="nav-wrap"><div class="nav">
    <a href="/" class="brand"><img src="/logo.svg" alt="" height="24" style="height:24px;width:auto"><span>${esc(c.name)}</span></a>
    <div class="nav-links"><a href="/">Home</a><a href="/affiliate-program" class="nav-aff">Affiliate</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
    <a href="/" class="nav-pill">Open ${esc(c.name)}</a>
  </div></div>

  <main class="legal">
    <h1>${esc(doc.title)}</h1>
    ${doc.noindex ? "" : `<p class="legal-meta">Last updated: ${esc(c.updated)}</p>`}
    <div class="legal-intro">${doc.intro}</div>
    ${warn}
    ${doc.sections.length ? `<nav class="toc" aria-label="On this page"><div class="toc-t">On this page</div><ol>${toc}</ol></nav>` : ""}
    ${sections}
    ${which === "privacy" || which === "terms" ? `<p class="legal-also">See also: <a href="/${other[0]}">${other[1]}</a></p>` : ""}
  </main>

  <footer style="background:#f5f5f7;padding:56px 24px;border-top:1px solid rgba(0,0,0,.06)">
    <div class="foot">
      <div style="max-width:300px"><div style="font-weight:600;font-size:17px;letter-spacing:-.02em">${esc(c.name)}</div><p style="color:#6e6e73;line-height:1.55;font-size:14px">Text to speech, voice cloning and a voice enhancer that run in your browser.</p></div>
      <div class="foot-cols">
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Company</span><a href="/terms" style="color:#6e6e73">Terms &amp; Conditions</a><a href="/affiliate-program" style="color:#6e6e73">Affiliate program</a><a href="/credits" style="color:#6e6e73">Credits</a><a href="/privacy" style="color:#6e6e73">Privacy Policy</a></div>
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Explore</span><a href="/voices" style="color:#6e6e73">Voice library</a><a href="/unlimited-text-to-speech" style="color:#6e6e73">Unlimited text to speech</a><a href="/english-text-to-speech" style="color:#6e6e73">English voices</a><a href="/french-text-to-speech" style="color:#6e6e73">French voices</a><a href="/german-text-to-speech" style="color:#6e6e73">German voices</a><a href="/spanish-text-to-speech" style="color:#6e6e73">Spanish voices</a><a href="/portuguese-text-to-speech" style="color:#6e6e73">Portuguese voices</a><a href="/how-to-clone-a-voice" style="color:#6e6e73">How to clone a voice</a><a href="/text-to-speech-for-youtube" style="color:#6e6e73">Text to speech for YouTube</a></div>
      </div>
    </div>
    <div class="foot-copy">© 2026 ${esc(c.name)}. All rights reserved.</div>
  </footer>
</div>
</body>
</html>`;
}

/** A small page in the same layout (e.g. the unsubscribe confirmation). Not indexed by search engines. */
function renderNotice({ title, html }, c) {
  return renderPage({ title, description: title, intro: html, sections: [], noindex: true }, "notice", c);
}

module.exports = { renderPage, renderNotice };
