#!/usr/bin/env node
// scripts/build-seo.js — `npm run build:seo`  (Netlify runs it on every deploy)
//
// Writes, into public/:
//   index.html                   the home page's <head> (title, description, canonical, social cards, structured data),
//                                its starting frame (top bar) and a list of files to preload, so it paints fast
//   <page>.html                  real, crawlable pages: /pricing /text-to-speech /voice-cloning /voice-enhancer /thumbnail-generator
//   robots.txt, sitemap.xml      for search engines
//
// The site's address comes from APP_URL (set it in Netlify). No packages needed.
const fs = require("fs");
const path = require("path");

const PUBLIC = path.join(__dirname, "..", "public");
const OUT = process.env.SEO_OUT || PUBLIC; // where to write (tests use a temporary folder)
const JS = path.join(PUBLIC, "assets", "js");
const BASE = (process.env.APP_URL || "https://kukulabs.online").trim().replace(/\/+$/, "");
const SITE = "KUKU Labs";
const pages = require("./seo-content");
const TODAY = new Date().toISOString().slice(0, 10);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const esm = (file) => import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(file, "utf8")).toString("base64"));
const NAMES = Object.fromEntries(pages.map((p) => [p.slug, p.kicker.replace(/ · Coming soon/, "")]));
NAMES.pricing = "Pricing";
const BLURBS = {
  "text-to-speech": "Natural speech from any text, in five languages.",
  "voice-cloning": "A reusable digital voice from a short sample.",
  "voice-enhancer": "Remove noise and echo, even out the volume, set the loudness.",
  "thumbnail-generator": "YouTube thumbnails from one idea. Coming soon.",
  pricing: "Free to try. $10 a month for everything.",
};

// ------------------------------------------------------------------ shared pieces
function headTags({ title, description, p, ld, robots = "index,follow,max-image-preview:large", extra = "" }) {
  const url = BASE + p;
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="${robots}">
<meta name="theme-color" content="#ffffff">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${SITE}">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="format-detection" content="telephone=no">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${BASE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${SITE} — voice tools that run in your browser">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${BASE}/og-image.png">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<link rel="icon" href="/favicon-16.png" type="image/png" sizes="16x16">
<link rel="alternate icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/assets/fonts/hanken-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/css/app.css">
${extra}<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": ld })}</script>`;
}

const ORG = { "@type": "Organization", "@id": `${BASE}/#org`, name: SITE, url: `${BASE}/`, logo: { "@type": "ImageObject", url: `${BASE}/icon-512.png`, width: 512, height: 512 } };
const WEBSITE = { "@type": "WebSite", "@id": `${BASE}/#website`, url: `${BASE}/`, name: SITE, publisher: { "@id": `${BASE}/#org` }, inLanguage: "en" };
const OFFERS = [
  { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", availability: "https://schema.org/InStock" },
  { "@type": "Offer", name: "Basic plan, one month (no automatic renewal)", price: "10", priceCurrency: "USD", availability: "https://schema.org/InStock" },
  { "@type": "Offer", name: "Basic plan, twelve months in one payment (no automatic renewal)", price: "100", priceCurrency: "USD", availability: "https://schema.org/InStock" },
];
const app = (name, description, url) => ({ "@type": "SoftwareApplication", "@id": `${url}#app`, name, url, description, applicationCategory: "MultimediaApplication", operatingSystem: "Any (web browser)", offers: OFFERS, publisher: { "@id": `${BASE}/#org` } });

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { navHtml, footHtml, FOOT_STYLE } = await esm(path.join(JS, "shell.js"));
  const { mark } = await esm(path.join(JS, "logo.js"));
  const NAV = navHtml({ signedIn: false, spa: true, mark: mark(24) });
  const NAV_STATIC = navHtml({ signedIn: false, spa: false, mark: mark(24) });
  const FOOT_STATIC = footHtml({ signedIn: false, spa: false });

  // ---------------------------------------------------------------- files to preload for the home page
  const imports = (f) => [...fs.readFileSync(path.join(JS, f), "utf8").matchAll(/(?:^|\n)\s*import\s+(?:[^"';]*?from\s+)?"\.\/([^"]+)"/g)].map((m) => m[1]);
  const seen = []; const walk = (f) => { if (seen.includes(f)) return; seen.push(f); imports(f).forEach(walk); };
  walk("app.js"); walk("home.js");
  const preload = seen.map((f) => `<link rel="modulepreload" href="/assets/js/${f}">`).join("\n");

  // ---------------------------------------------------------------- home page
  const homeTitle = `${SITE} — Text to Speech, Voice Cloning & Voice Enhancer`;
  const homeDesc = "Turn text into natural speech, clone a voice and clean up recordings with a free enhancer. Private on your device, with faster cloud voices coming very soon.";
  const homeLd = [ORG, WEBSITE,
    { "@type": "WebPage", "@id": `${BASE}/#webpage`, url: `${BASE}/`, name: homeTitle, description: homeDesc, isPartOf: { "@id": `${BASE}/#website` }, about: { "@id": `${BASE}/#app` }, inLanguage: "en" },
    app(SITE, homeDesc, `${BASE}/`)];
  const toolLinks = ["text-to-speech", "voice-cloning", "voice-enhancer", "thumbnail-generator", "pricing"].map((s) => `<li><a href="/${s}"><b>${esc(NAMES[s])}</b></a> — ${esc(BLURBS[s])}</li>`).join("");
  const index = `<!doctype html>
<html lang="en">
<head>
${headTags({ title: homeTitle, description: homeDesc, p: "/", ld: homeLd, extra: preload + "\n" })}
</head>
<body>
<div id="app"><div class="page"><div id="nav">${NAV}</div><main id="view"></main><footer id="foot" hidden style="${FOOT_STYLE}"></footer></div></div>
<noscript>
  <div style="max-width:720px;margin:0 auto;padding:40px 24px 80px;font-family:system-ui,sans-serif;color:#1d1d1f;line-height:1.6">
    <h1 style="font-size:40px;letter-spacing:-.03em;margin:0 0 12px">${SITE}: voice tools that run in your browser</h1>
    <p style="font-size:19px">${SITE} is a web studio for text to speech, voice cloning and voice enhancing. Turn text into natural speech, create a reusable digital voice from a short sample, or clean up a recording: remove noise and echo, even out the volume and set broadcast loudness. On device, everything runs in your own browser and nothing is uploaded; Cloud voices (Basic plan, coming very soon) will be faster but not private.</p>
    <ul>${toolLinks}</ul>
    <p>This site needs JavaScript to run the Studio. Our policies are readable without it: <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms &amp; Conditions</a></p>
  </div>
</noscript>
<div id="overlay" class="ovl" aria-live="polite"></div>
<div id="toast" class="toast" role="status"></div>
<script type="module" src="/assets/js/app.js"></script>
</body>
</html>
`;
  fs.writeFileSync(path.join(OUT, "index.html"), index);

  // ---------------------------------------------------------------- the public pages
  const section = (cls, inner, id) => `<section${id ? ` id="${id}"` : ""} class="mk-sec ${cls}"><div class="mk-in">${inner}</div></section>`;
  for (const pg of pages) {
    const p = "/" + pg.slug, url = BASE + p;
    const crumbs = [{ "@type": "ListItem", position: 1, name: "Home", item: `${BASE}/` }, { "@type": "ListItem", position: 2, name: NAMES[pg.slug], item: url }];
    const ld = [ORG, WEBSITE,
      { "@type": "WebPage", "@id": `${url}#webpage`, url, name: pg.title, description: pg.description, isPartOf: { "@id": `${BASE}/#website` }, breadcrumb: { "@id": `${url}#crumbs` }, inLanguage: "en", dateModified: pg.updated },
      { "@type": "BreadcrumbList", "@id": `${url}#crumbs`, itemListElement: crumbs },
      { "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: pg.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }];
    if (pg.slug !== "thumbnail-generator") ld.push(app(pg.slug === "pricing" ? SITE : `${SITE} ${NAMES[pg.slug]}`, pg.description, url));

    // Plans: Free / Basic / Pro, with a monthly | yearly switch. Both prices are in the HTML (so they read without JavaScript and in search results);
    // the switch (static-page.js) only chooses which one is shown. Pro is "coming soon": its button can't be pressed.
    const both = (o, kind) => (typeof o === "string" ? esc(o) : `<span class="pm">${esc(o.monthly)}</span><span class="py">${esc(o.yearly)}</span>`);
    const card = (pl) => `<div class="mk-plan${pl.featured ? " feat" : ""}${pl.soon ? " mk-upcoming" : ""}" data-plan="${pl.key}">
      <div class="mk-pn">${esc(pl.name)}${pl.soon ? `<span class="mk-tag">Coming soon</span>` : pl.featured ? `<span class="mk-tag">Popular</span>` : ""}</div>
      <div class="mk-price">${both(pl.price)}</div>
      <div class="mk-psub">${both(pl.per)}</div>
      <div class="mk-alt">${both(pl.alt)}</div>
      <ul>${pl.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
      ${pl.button.href ? (typeof pl.button.href === "string" ? `<a class="mk-btn ghost" href="${esc(pl.button.href)}">${esc(pl.button.label)}</a>` : `<a class="mk-btn pm" href="${esc(pl.button.href.monthly)}">${esc(pl.button.label.monthly)}</a><a class="mk-btn py" href="${esc(pl.button.href.yearly)}">${esc(pl.button.label.yearly)}</a>`) : `<button class="mk-btn off" type="button" disabled aria-disabled="true">${esc(pl.button.label)}</button>`}
    </div>`;
    const plans = pg.plans ? section("mk-plans-sec", `<h2>${esc(pg.plansTitle || "Plans")}</h2>
      <div class="mk-toggle" role="group" aria-label="Billing period"><button type="button" class="on" data-period="monthly" aria-pressed="true">Monthly</button><button type="button" data-period="yearly" aria-pressed="false">Yearly <span class="mk-save">Save up to $40</span></button></div>
      <div class="mk-plans" data-period="monthly">${pg.plans.map(card).join("")}</div>`, "plans") : "";
    const features = pg.features.length ? section("", `<h2>What you get</h2><div class="mk-grid">${pg.features.map((f) => `<div class="mk-card"><h3>${esc(f.t)}</h3><p>${esc(f.d)}</p></div>`).join("")}</div>`) : "";
    const body = `<div class="page"><div id="nav">${NAV_STATIC}</div>
<main>
  <section class="mk-hero"><div class="mk-in">
    <nav class="mk-crumb" aria-label="Breadcrumb"><a href="/">Home</a> <span aria-hidden="true">›</span> ${esc(NAMES[pg.slug])}</nav>
    <p class="mk-kicker">${esc(pg.kicker)}</p>
    <h1>${esc(pg.h1)}</h1>
    <p class="mk-lead">${esc(pg.lead)}</p>
    <div class="mk-cta"><a class="btn-dark" href="${esc(pg.cta.href)}" style="padding:15px 30px">${esc(pg.cta.label)}</a>${pg.cta2 ? `<a class="btn-ghost" href="${esc(pg.cta2.href)}" style="padding:15px 30px">${esc(pg.cta2.label)}</a>` : pg.slug !== "pricing" ? `<a class="btn-ghost" href="/pricing" style="padding:15px 30px">See pricing</a>` : ""}</div>
  </div></section>
  ${plans}
  ${section("", `<h2>${pg.slug === "pricing" ? "How it works" : "How it works"}</h2><ol class="mk-steps">${pg.steps.map((s, i) => `<li><span class="mk-n">${i + 1}</span><div><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></div></li>`).join("")}</ol>`)}
  ${features}
  ${section("", `<div class="mk-note"><h2>${esc(pg.note.t)}</h2><p>${esc(pg.note.d)}</p></div>`)}
  ${section("", `<h2>Questions</h2><div class="mk-faq">${pg.faq.map((f) => `<div class="mk-q"><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("")}</div>`)}
  ${section("", `<h2>More from ${SITE}</h2><div class="mk-grid">${pg.related.map((s) => `<a class="mk-card mk-link" href="/${s}"><h3>${esc(NAMES[s])}</h3><p>${esc(BLURBS[s])}</p></a>`).join("")}</div>`)}
  ${section("mk-final", `<h2>${pg.slug === "thumbnail-generator" ? "Be first to know." : "Ready when you are."}</h2><p>${pg.slug === "thumbnail-generator" ? "Sign in and keep update emails on." : "Sign in with Google. Your first voice and five voice enhancements a month are free."}</p><a class="btn-dark" href="${esc(pg.cta.href)}" style="padding:15px 30px">${esc(pg.cta.label)}</a>`)}
</main>
<footer id="foot" style="${FOOT_STYLE}">${FOOT_STATIC}</footer>
</div>`;
    const html = `<!doctype html>
<html lang="en">
<head>
${headTags({ title: pg.title, description: pg.description, p, ld })}
</head>
<body>
${body}
<script src="/assets/js/static-page.js" defer></script>
</body>
</html>
`;
    fs.writeFileSync(path.join(OUT, pg.slug + ".html"), html);
  }

  // ---------------------------------------------------------------- robots.txt and sitemap.xml
  fs.writeFileSync(path.join(OUT, "robots.txt"), `# ${SITE}
User-agent: *
Allow: /
Disallow: /api/
Disallow: /unsubscribe

Sitemap: ${BASE}/sitemap.xml
`);
  const urls = [
    { p: "/", lastmod: "2026-10-16", pr: "1.0", cf: "weekly" },
    ...pages.map((pg) => ({ p: "/" + pg.slug, lastmod: pg.updated, pr: pg.priority, cf: "monthly" })),
    { p: "/privacy", lastmod: "2026-10-16", pr: "0.3", cf: "yearly" },
    { p: "/terms", lastmod: "2026-10-16", pr: "0.3", cf: "yearly" },
  ];
  fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>\n    <loc>${BASE}${u.p}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.cf}</changefreq>\n    <priority>${u.pr}</priority>\n  </url>`).join("\n")}
</urlset>
`);
  console.log(`SEO files written for ${BASE}: index.html, ${pages.length} pages, robots.txt, sitemap.xml (${urls.length} URLs), ${seen.length} files preloaded`);
}

main().catch((e) => { console.error("build-seo failed:", e); process.exit(1); });
