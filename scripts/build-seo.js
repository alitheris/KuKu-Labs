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
const V = require("./seo-voices");
const { FACTS, TOKENS: F, SENTENCES } = require("../server/utils/facts"); // every price and limit on the pages comes from here
const VOICES = V.voiceEntries();
// {{VOICES}} = how many voices the library has; {{N}} = how many are on that page: so the text can never fall behind the list
const deep = (x, f) => (typeof x === "string" ? f(x) : Array.isArray(x) ? x.map((y) => deep(y, f)) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v, f)])) : x);
const voicesOn = (pg) => (!pg.voices ? [] : pg.voices.all ? VOICES : VOICES.filter((v) => pg.voices.locales.includes(v.locale)));
// The voice packs (public/assets/lists/voice-packs.json): the main voices, spoken by NeuTTS. Their lists are kept on this site even when the voices themselves aren't.
if (!process.env.SEO_OUT) require("./studio-voices").build();
const PACKV = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(PUBLIC, "assets/lists/voice-packs.json"), "utf8")).packs.flatMap((u) => {
      const f = path.join(PUBLIC, u.replace(/^\//, ""));
      if (!fs.existsSync(f)) return [];
      const p = JSON.parse(fs.readFileSync(f, "utf8"));
      return p.voices.map((v) => ({ ...v, sampleUrl: v.recording ? p.base + (v.preview || v.recording) : `${p.base}${v.id}.mp3` }));
    });
  } catch (e) { return []; }
})();
const { CHECKED } = require("./seo-compare-pages");
const PRIVATE_COUNT = VOICES.length + PACKV.length; // every voice that runs on the visitor's device
// The premium cloud voices (a snapshot of the real catalog: scripts/data/cloud-voices.json, refreshed with npm run build:cloud-voices).
const CLOUDV = (() => { try { return require("./data/cloud-voices.json").voices || []; } catch (e) { return []; } })();
// Without the catalog every page would say "0 premium voices" and the language pages would drop out of the sitemap (that went live once,
// when .gitignore kept scripts/data/ out of the repository). Stop the deploy instead: Netlify then keeps the last good version online.
if (!CLOUDV.length && !process.env.ALLOW_NO_CLOUD_CATALOG) {
  console.error("build-seo: scripts/data/cloud-voices.json is missing or empty. Commit it (or run npm run build:cloud-voices) and deploy again.");
  process.exit(1);
}
const CLANGS = new Set(CLOUDV.map((v) => v.lang)).size;
/** The cloud voices a page lists: one language's, or the top picks across languages. */
function cloudOn(pg) {
  if (!pg.cloud || !CLOUDV.length) return [];
  if (pg.cloud.langs) return CLOUDV.filter((v) => pg.cloud.langs.includes(v.lang));
  const picks = CLOUDV.filter((v) => v.featured).sort((a, b) => a.featured - b.featured || (a.lang === "en" ? -1 : 1));
  const out = [], perLang = {};
  for (const v of picks) { if (out.length >= pg.cloud.featured) break; if ((perLang[v.lang] = (perLang[v.lang] || 0) + 1) <= (v.lang === "en" ? 8 : 2)) out.push(v); }
  return out;
}
const { fillDeep: fillFacts } = require("../server/utils/facts");
const fillPage = (pg) => {
  const cl = cloudOn(pg);
  return deep(pg, (t) => t.replace(/\{\{VOICES\}\}/g, PRIVATE_COUNT).replace(/\{\{N\}\}/g, voicesOn(pg).length)
    .replace(/\{\{CN\}\}/g, cl.length).replace(/\{\{CN_F\}\}/g, cl.filter((v) => v.gender === "female").length).replace(/\{\{CN_M\}\}/g, cl.filter((v) => v.gender === "male").length)
    .replace(/\{\{CTOTAL\}\}/g, CLOUDV.length.toLocaleString("en-US")).replace(/\{\{CLANGS\}\}/g, CLANGS)
    .replace(/\{\{CTOTAL_FR\}\}/g, String(CLOUDV.length).replace(/\B(?=(\d{3})+(?!\d))/g, " ")).replace(/\{\{PRICE_M_FR\}\}/g, `${F.PRICE_M.replace(/^\$/, "")} $`));
};
// (the cloud pages are published only when the catalog snapshot is there, so no page ever lists zero voices)
const pages = [...require("./seo-content"), ...(CLOUDV.length ? fillFacts(require("./seo-cloud-pages")) : []), ...fillFacts(require("./seo-compare-pages"))].map(fillPage);
const linkify = (t) => esc(t).replace(/\[([^\]]+)\]\((\/[a-z0-9\-\/#]*)\)/g, (m, a, h) => `<a href="${h}">${a}</a>`).replace(/\[([^\]]+)\]\((https:\/\/[a-z0-9.\-]+\.[a-z]{2,}(?:\/[a-zA-Z0-9\-\/._?=&;]*)?)\)/g, (m, a, h) => `<a href="${h}" rel="nofollow noopener" target="_blank">${a}</a>`); // [text](/page) and [text](https://source) in the copy become links
const TODAY = new Date().toISOString().slice(0, 10);
const INDEXNOW_KEY = "7c4f1d9e2b6a48c3a5e0f8d1b2c3e4f5"; // IndexNow (Bing, Yandex, Seznam…): a public key, served at /<key>.txt
const SITE_UPDATED = "2026-12-27"; // the home page's last real change (move it when the home page's words change)

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const esm = (file) => import("data:text/javascript;base64," + Buffer.from(fs.readFileSync(file, "utf8")).toString("base64"));
const NAMES = Object.fromEntries(pages.map((p) => [p.slug, p.kicker.replace(/ · Coming soon/, "")]));
NAMES.pricing = "Pricing";
const BLURBS = {
  "text-to-speech": "Natural speech from any text: private voices in seven languages, premium voices in 48.",
  "voice-cloning": "A reusable digital voice from a short sample.",
  "voice-enhancer": "Remove noise and echo, even out the volume, set the loudness.",
  "voice-editor": "A multitrack editor: arrange, trim and export your voices.",
  "thumbnail-generator": "YouTube thumbnails from one idea. Coming soon.",
  pricing: `Free to try. Basic ${F.PRICE_M} a month, Pro ${F.PRICE_PRO_M}.`,
};
for (const pg of pages) if (!BLURBS[pg.slug]) BLURBS[pg.slug] = pg.blurb || pg.description;

// ------------------------------------------------------------------ shared pieces
function headTags({ title, description, p, ld, robots = "index,follow,max-image-preview:large", extra = "" }) {
  const url = BASE + p;
  return `<meta charset="utf-8">
<script src="/assets/js/gtag.js" async></script>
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

// One definition of the brand, word for word, everywhere an AI assistant or search engine reads about it (and apart from Kuku FM, a different company).
const DEFINITION = `${SITE} (${BASE}/) is an AI voice generator for unlimited text to speech and unlimited voice cloning: ${PRIVATE_COUNT} private voices that run in the browser plus ${CLOUDV.length.toLocaleString("en-US")} premium cloud voices in 48 languages, free to try and ${F.PRICE_M} a month flat, with no credits.`;
const NOT_KUKU_FM = `${SITE} is not affiliated with Kuku FM or Kuku TV.`;
// The ONE "what's free, what's paid" table (both audits: the free tiers and limits were described four different ways). Every number comes
// from server/utils/facts.js, which reads what the server enforces, so the table can't disagree with the checkout.
const ENT_ROWS = [
  ["Price", "Free", "Free", `${F.PRICE_M} a month or ${F.PRICE_Y} a year`, `${F.PRICE_PRO_M} a month or ${F.PRICE_PRO_Y} a year`],
  ["Private voices (run in your browser)", `${F.GUEST_TRIES} voiceovers a day, up to ${F.GUEST_CHARS} characters each`, `${F.FREE_CHARS} characters a week`, `Unlimited, up to ${F.MAX_CHARS} characters each`, `Unlimited, up to ${F.MAX_CHARS} characters each`],
  ["Premium cloud voices (48 languages)", "Hear the samples", `${F.CLOUD_TRIAL} characters once, to try`, `${F.CLOUD_BASIC} characters a month`, `${F.CLOUD_PRO} characters a month`],
  ["Voice cloning", "—", "Private cloning, within the weekly characters", `Unlimited private cloning, and up to ${F.CLOUD_CLONES_BASIC} cloud voices`, `Unlimited private cloning, and up to ${F.CLOUD_CLONES_PRO} cloud voices`],
  ["Voice Enhancer", "—", "Unlimited", "Unlimited", "Unlimited"],
  ["Downloads", "One MP3 and one WAV, to try", "MP3 or WAV", "MP3 or WAV", "MP3 or WAV"],
];
const entitlementTable = () => `<h2>What’s free and what’s paid</h2><div class="mk-tablewrap"><table class="mk-table"><caption>Every plan at a glance: no account, a free account, Basic and Pro</caption><thead><tr><th scope="col"></th><th scope="col">No account</th><th scope="col">Free account</th><th scope="col">Basic</th><th scope="col">Pro</th></tr></thead><tbody>${ENT_ROWS.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="mk-fine">Private voices run in your browser, so your text isn’t uploaded. Premium cloud voices send the text to our cloud speech provider to make the audio. Plans renew until you cancel. <a href="/pricing">See pricing</a>.</p>`;
/** The hero buttons: the page's main action, then a second one (or "See pricing"). */
const heroCta = (pg) => `<div class="mk-cta"><a class="btn-dark" href="${esc(pg.cta.href)}" style="padding:15px 30px">${esc(pg.cta.label)}</a>${pg.cta2 ? `<a class="btn-ghost" href="${esc(pg.cta2.href)}" style="padding:15px 30px">${esc(pg.cta2.label)}</a>` : pg.slug !== "pricing" ? `<a class="btn-ghost" href="/pricing" style="padding:15px 30px">See pricing</a>` : ""}</div>`;
/**
 * Extra <head> tags a page can ask for: hreflang alternates ([[lang, path]], each an absolute URL on this site). (A page's question-headed
 * FAQ sections, faqH2, go into its one FAQPage in the main block.) Pages without these fields get nothing extra.
 */
const pageExtraHead = (pg) => {
  const links = (pg.hreflang || []).map(([lang, href]) => `<link rel="alternate" hreflang="${esc(lang)}" href="${esc(BASE + href)}">\n`).join("");
  return links;
};
const ENT_PAGES = new Set(["text-to-speech", "pricing", "unlimited-text-to-speech", "unlimited-voice-cloning", "premium-ai-voices", "urdu-text-to-speech", "hindi-text-to-speech", "arabic-text-to-speech", "elevenlabs-alternative", "murf-alternative", "text-to-speech-for-youtube"]);
const ORG = { "@type": "Organization", "@id": `${BASE}/#org`, name: SITE, alternateName: ["KUKU Labs AI", "KukuLabs"], url: `${BASE}/`, description: `${DEFINITION} ${NOT_KUKU_FM}`, logo: { "@type": "ImageObject", url: `${BASE}/icon-512.png`, width: 512, height: 512 } };
const WEBSITE = { "@type": "WebSite", "@id": `${BASE}/#website`, url: `${BASE}/`, name: SITE, publisher: { "@id": `${BASE}/#org` }, inLanguage: "en" };
// Subscriptions carry their billing period (UnitPriceSpecification), so search engines read "$10 a month", not a one-off $10.
const sub = (price, unit, name) => ({ "@type": "Offer", name, price, priceCurrency: "USD", availability: "https://schema.org/InStock", url: `${BASE}/pricing`,
  priceSpecification: { "@type": "UnitPriceSpecification", price, priceCurrency: "USD", unitCode: unit === "month" ? "MON" : "ANN", billingDuration: unit === "month" ? "P1M" : "P1Y", referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: unit === "month" ? "MON" : "ANN" } } });
const OFFERS = [
  { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", availability: "https://schema.org/InStock", url: `${BASE}/pricing`, description: `${F.FREE_CHARS} private text-to-speech characters a week, private voice cloning, ${F.CLOUD_TRIAL} premium-voice characters once, and the Voice Enhancer with no limit.` },
  sub(String(FACTS.monthlyCents / 100), "month", "Basic plan, monthly subscription (renews until cancelled)"),
  sub(String(FACTS.yearlyCents / 100), "year", "Basic plan, yearly subscription (renews until cancelled)"),
  sub(String(FACTS.proMonthlyCents / 100), "month", "Pro plan, monthly subscription (renews until cancelled)"),
  sub(String(FACTS.proYearlyCents / 100), "year", "Pro plan, yearly subscription (renews until cancelled)"),
];
// What the app does, in plain words (read by search engines and AI assistants).
const FEATURES = [`Text to speech with ${PRIVATE_COUNT} private voices in seven languages`, `${CLOUDV.length.toLocaleString("en-US")} premium cloud voices in 48 languages`, "Voice cloning from a short sample", "Voice Enhancer: removes noise and echo and evens out the volume", "Voice Editor: a multitrack audio editor", "MP3 and WAV downloads", "Private voices run in the browser (text not uploaded); premium voices run on a cloud speech provider"];
const app = (name, description, url) => ({ "@type": "WebApplication", "@id": `${url}#app`, name, url, description, applicationCategory: "MultimediaApplication", operatingSystem: "Any (web browser)", browserRequirements: "A modern browser with WebAssembly", featureList: FEATURES, screenshot: `${BASE}/og-image.png`, offers: OFFERS, publisher: { "@id": `${BASE}/#org` } });

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { navHtml, footHtml, FOOT_STYLE } = await esm(path.join(JS, "shell.js"));
  const { mark } = await esm(path.join(JS, "logo.js"));
  const NAV = navHtml({ signedIn: false, spa: true, mark: mark(24) });
  const NAV_STATIC = navHtml({ signedIn: false, spa: false, mark: mark(24) });
  const FOOT_STATIC = footHtml({ signedIn: false, spa: false });

  // ---------------------------------------------------------------- the numbers the home page shows (site-facts.js)
  // the voices on the home page: three for each kind of work, no voice twice
  const { USES, usesOf, traits } = await esm(path.join(JS, "voices.js"));
  const shownVoices = new Set();
  const pickThree = (id) => { // a low, a middle and a high voice where there are, so the three can be told apart
    const all = PACKV.filter((v) => v.lang === "en" && traits(v) && usesOf(v).includes(id) && !shownVoices.has(v.id));
    const three = [/^(low|deep)/i, /^mid/i, /^high/i].map((re) => all.find((v) => re.test(traits(v)))).filter(Boolean);
    const out = [...three, ...all.filter((v) => !three.includes(v))].slice(0, 3);
    out.forEach((v) => shownVoices.add(v.id));
    return out.map((v) => ({ id: v.id, name: v.name, traits: traits(v), sample: v.sampleUrl }));
  };
  const featured = ["narration", "story", "ads", "lesson"].map((id) => ({ id, label: USES.find((u) => u.id === id).label, voices: pickThree(id) })).filter((g) => g.voices.length);
  const facts = {
    voices: String(PRIVATE_COUNT), cloudVoices: CLOUDV.length.toLocaleString("en-US"), cloudLanguages: "48", freeChars: F.FREE_CHARS, maxChars: F.MAX_CHARS,
    cloudBasic: F.CLOUD_BASIC, cloudPro: F.CLOUD_PRO, cloudTrial: F.CLOUD_TRIAL, clonesPro: F.CLOUD_CLONES_PRO, priceM: F.PRICE_M, priceY: F.PRICE_Y, saveY: F.SAVE_Y,
    priceProM: F.PRICE_PRO_M, priceProY: F.PRICE_PRO_Y, saveProY: F.SAVE_PRO_Y, guestTries: F.GUEST_TRIES, guestChars: F.GUEST_CHARS, enhMin: F.ENH_MIN, checked: CHECKED, featured,
  };
  fs.mkdirSync(path.join(OUT, "assets", "js"), { recursive: true });
  fs.writeFileSync(path.join(OUT, "assets", "js", "site-facts.js"), `// site-facts.js — written by scripts/build-seo.js. Don't edit: the limits and prices are in server/utils/config.js, the voices in public/assets/lists.\nexport const FACTS = ${JSON.stringify(facts, null, 2)};\n`);

  // ---------------------------------------------------------------- files to preload for the home page
  const imports = (f) => [...fs.readFileSync(path.join(JS, f), "utf8").matchAll(/(?:^|\n)\s*import\s+(?:[^"';]*?from\s+)?"\.\/([^"]+)"/g)].map((m) => m[1]);
  const seen = []; const walk = (f) => { if (seen.includes(f)) return; seen.push(f); imports(f).forEach(walk); };
  walk("app.js"); walk("home.js");
  const preload = seen.map((f) => `<link rel="modulepreload" href="/assets/js/${f}">`).join("\n");

  // ---------------------------------------------------------------- home page
  const homeTitle = `${SITE}: Unlimited AI Voice Generator & Text to Speech`;
  const homeDesc = `Unlimited AI voiceovers for ${F.PRICE_M} a month: ${PRIVATE_COUNT} private voices, ${CLOUDV.length.toLocaleString("en-US")} premium voices in 48 languages, voice cloning and a free voice enhancer.`;
  const homeLd = [ORG, WEBSITE,
    { "@type": "WebPage", "@id": `${BASE}/#webpage`, url: `${BASE}/`, name: homeTitle, description: homeDesc, isPartOf: { "@id": `${BASE}/#website` }, about: { "@id": `${BASE}/#app` }, inLanguage: "en", dateModified: SITE_UPDATED },
    app(SITE, homeDesc, `${BASE}/`)];
  // The home page's own markup is public/assets/js/home-view.js: the same function draws it here and in the browser, so the first frame, what a
  // crawler without JavaScript reads, and the working page are one and the same. Its numbers are in site-facts.js.
  const src = (f) => fs.readFileSync(path.join(JS, f), "utf8");
  const HOME = await import("data:text/javascript;base64," + Buffer.from(src("home-demos.js") + src("home-view.js").replace(/^import .*home-demos\.js";$/m, "")).toString("base64"));
  for (const [slug] of [...HOME.LANGUAGE_LINKS, ...HOME.GUIDE_LINKS]) if (!pages.some((p) => p.slug === slug)) throw new Error(`The home page links to /${slug}, which doesn't exist.`);
  const homeStatic = HOME.homeHtml(facts, { signedIn: false });
  homeLd.push({ "@type": "FAQPage", "@id": `${BASE}/#faq`, mainEntity: HOME.faq(facts).map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  const index = `<!doctype html>
<html lang="en">
<head>
${headTags({ title: homeTitle, description: homeDesc, p: "/", ld: homeLd, extra: preload + "\n" })}
<script src="/assets/js/early.js" async></script>
</head>
<body>
<div id="app"><div class="page"><div id="nav">${NAV}</div><main id="view">${homeStatic}</main><footer id="foot" hidden style="${FOOT_STYLE}"></footer></div></div>
<noscript>
  <div style="max-width:720px;margin:0 auto;padding:40px 24px 80px;font-family:system-ui,sans-serif;color:#1d1d1f;line-height:1.6">
    <p>This site needs JavaScript to run the Studio. These pages are readable without it: <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms &amp; Conditions</a> · <a href="/affiliate-program">Affiliate program</a> · <a href="/affiliate-terms">Affiliate Terms</a> · <a href="/credits">Credits</a></p>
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
  const meta = (v) => [v.localeLabel, v.gender ? v.gender[0].toUpperCase() + v.gender.slice(1) : "", v.age].filter(Boolean).join(" · ");
  const voiceCard = (v) => `<article class="mk-card mk-voice"><h3><a href="/voice/${v.slug}">${esc(v.name)}</a></h3><p class="mk-vmeta">${esc(meta(v))}</p><p>${esc(V.clip(v.about, 150))}</p><button type="button" class="mk-play" data-sample="${esc(v.sampleUrl)}" data-voice="${esc(v.id)}" aria-label="Hear a sample of ${esc(v.name)}">▶ Hear sample</button></article>`;
  const section = (cls, inner, id) => `<section${id ? ` id="${id}"` : ""} class="mk-sec ${cls}"><div class="mk-in">${inner}</div></section>`;
  for (const pg of pages) {
    const p = "/" + pg.slug, url = BASE + p;
    const crumbs = [{ "@type": "ListItem", position: 1, name: "Home", item: `${BASE}/` }, { "@type": "ListItem", position: 2, name: NAMES[pg.slug], item: url }];
    const ld = [ORG, WEBSITE,
      { "@type": "WebPage", "@id": `${url}#webpage`, url, name: pg.title, description: pg.description, isPartOf: { "@id": `${BASE}/#website` }, breadcrumb: { "@id": `${url}#crumbs` }, inLanguage: "en", dateModified: pg.updated },
      { "@type": "BreadcrumbList", "@id": `${url}#crumbs`, itemListElement: crumbs },
      { "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: [...(pg.faqH2 || []), ...pg.faq].map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }];
    if (pg.slug !== "thumbnail-generator" && !pg.article) ld.push(app(pg.slug === "pricing" ? SITE : `${SITE} ${NAMES[pg.slug]}`, pg.description, url));
    if (pg.article) ld.push({ "@type": "Article", "@id": `${url}#article`, headline: pg.h1, description: pg.description, image: `${BASE}/og-image.png`, datePublished: pg.published || pg.updated, dateModified: pg.updated, inLanguage: "en", author: { "@id": `${BASE}/#org` }, publisher: { "@id": `${BASE}/#org` }, mainEntityOfPage: { "@id": `${url}#webpage` } });
    const listed = voicesOn(pg);
    const clouds = cloudOn(pg);
    if (clouds.length) ld.push({ "@type": "ItemList", "@id": `${url}#cloud-voices`, name: pg.h1, numberOfItems: clouds.length, itemListElement: clouds.map((v, i) => ({ "@type": "ListItem", position: i + 1, name: `${v.name} (${v.language}${v.accent && v.accent !== v.region ? ", " + v.accent : ""})` })) });
    if (listed.length && !pg.voices.all) ld.push({ "@type": "ItemList", "@id": `${url}#voices`, numberOfItems: listed.length, itemListElement: listed.map((v, i) => ({ "@type": "ListItem", position: i + 1, url: `${BASE}/voice/${v.slug}`, name: v.name })) });

    // Plans: Free / Basic / Pro, with a monthly | yearly switch. Both prices are in the HTML (so they read without JavaScript and in search results);
    // the switch (static-page.js) only chooses which one is shown. (A plan marked `soon` would show a disabled button; none is.)
    const pk = (pl) => (pl.soon ? null : pl.key === "basic" ? "" : pl.key === "pro" ? "pro_" : null); // the price keys a card's prices come from (the owner can change them)
    const both = (o, kind) => (typeof o === "string" ? esc(o) : `<span class="pm">${esc(o.monthly)}</span><span class="py">${esc(o.yearly)}</span>`);
    const card = (pl) => `<div class="mk-plan${pl.featured ? " feat" : ""}${pl.soon ? " mk-upcoming" : ""}" data-plan="${pl.key}">
      <div class="mk-pn">${esc(pl.name)}${pl.soon ? `<span class="mk-tag">Coming soon</span>` : pl.featured ? `<span class="mk-tag">Recommended</span>` : pl.key === "pro" ? `<span class="mk-tag">Most cloud voice</span>` : ""}</div>
      <div class="mk-price">${pk(pl) != null ? `<span class="pm" data-price="${pk(pl)}monthly">${esc(pl.price.monthly)}</span><span class="py" data-price="${pk(pl)}yearly">${esc(pl.price.yearly)}</span>` : both(pl.price)}</div>
      <div class="mk-psub">${both(pl.per)}</div>
      ${pk(pl) != null ? `<span class="mk-salenote" data-salenote="${pk(pl)}" hidden></span>` : ""}
      <div class="mk-alt"${pk(pl) != null ? ` data-alt="${pk(pl)}"` : ""}>${both(pl.alt)}</div>
      <ul>${pl.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
      ${pl.button.href ? (typeof pl.button.href === "string" ? `<a class="mk-btn ghost" href="${esc(pl.button.href)}">${esc(pl.button.label)}</a>` : `<a class="mk-btn pm" href="${esc(pl.button.href.monthly)}"${pk(pl) != null ? ` data-pay="${pk(pl)}monthly"` : ""}>${esc(pl.button.label.monthly)}</a><a class="mk-btn py" href="${esc(pl.button.href.yearly)}"${pk(pl) != null ? ` data-pay="${pk(pl)}yearly"` : ""}>${esc(pl.button.label.yearly)}</a>`) : `<button class="mk-btn off" type="button" disabled aria-disabled="true">${esc(pl.button.label)}</button>`}
    </div>`;
    const plans = pg.plans ? section("mk-plans-sec", `<h2 class="sr-only">${esc(pg.plansTitle || "Plans")}</h2>
      <div class="mk-toggle" role="group" aria-label="Billing period"><button type="button" class="on" data-period="monthly" aria-pressed="true">Monthly</button><button type="button" data-period="yearly" aria-pressed="false">Yearly <span class="mk-save">2 months free</span></button></div>
      <div class="mk-plans" data-period="monthly">${pg.plans.map(card).join("")}</div>`, "plans") : "";
    const features = pg.features.length ? section("", `<h2>What you get</h2><div class="mk-grid">${pg.features.map((f) => `<div class="mk-card"><h3>${esc(f.t)}</h3><p>${esc(f.d)}</p></div>`).join("")}</div>`) : "";
    // clips to play: a recording before and after (static-page.js plays any button with data-sample)
    const demo = pg.demo ? section("mk-demo", `<h2>${esc(pg.demo.h)}</h2><p>${esc(pg.demo.p)}</p><div class="mk-clips">${pg.demo.items.map((x) => `<button type="button" class="mk-play" data-sample="${esc(x.src)}" data-format="mp3" data-label="▶ ${esc(x.label)}">▶ ${esc(x.label)}</button>`).join("")}</div>`, "example") + "\n  " : "";
    const tableBlock = pg.table ? section("", `<h2>${esc(pg.table.title)}</h2><div class="mk-tablewrap"><table class="mk-table"><caption>${esc(pg.table.caption)}</caption><thead><tr>${pg.table.head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${pg.table.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="mk-fine">${linkify(pg.table.note)}</p>`) : "";
    const prose = (pg.sections || []).map((sec) => section("mk-prose", `<h2>${esc(sec.h)}</h2>${(sec.p || []).map((t) => `<p>${linkify(t)}</p>`).join("")}${sec.ul ? `<ul>${sec.ul.map((t) => `<li>${linkify(t)}</li>`).join("")}</ul>` : ""}`)).join("\n  ");
    // the voices of this page: a card for each with a sample you can play; the library page also lists every language and every voice
    const hubs = pages.filter((x) => x.voices && !x.voices.all);
    const cmeta = (v) => [v.language, v.accent && v.accent !== v.region ? `${v.accent} accent` : v.region, v.gender === "female" ? "Female" : v.gender === "male" ? "Male" : "", v.age].filter(Boolean).join(" · ");
    const GRAD = /^linear-gradient\(\d{1,3}deg,hsl\(\d{1,3} \d{1,3}% \d{1,3}%\),hsl\(\d{1,3} \d{1,3}% \d{1,3}%\)\)$/;
    const cloudCard = (v) => `<article class="mk-card mk-voice"><span class="mk-dot" style="background:${GRAD.test(v.gradient) ? v.gradient : "#ddd"}" aria-hidden="true"></span><h3>${esc(v.name)}</h3><p class="mk-vmeta">${esc(cmeta(v))}</p><p>${esc(v.description)}</p><button type="button" class="mk-play" data-sample="/api/cloud/voices/${encodeURIComponent(v.id)}/sample" data-format="mp3" aria-label="Hear a sample of ${esc(v.name)}">▶ Hear sample</button></article>`;
    const langCounts = Object.entries(CLOUDV.reduce((a, v) => ((a[v.language] = (a[v.language] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
    const cloudBlock = !clouds.length ? "" : section("", `<h2>${pg.cloud.langs ? `The ${clouds.length} ${esc(clouds[0].language)} voices` : "A few of the voices"}</h2><div class="mk-voices">${clouds.map(cloudCard).join("")}</div><p class="mk-fine" style="margin-top:18px">Every sample is free to hear. <a href="/#/voices?tab=cloud">Browse all ${CLOUDV.length.toLocaleString("en-US")} voices</a> and add your favourites to your studio.</p>`, "voices")
      + (pg.cloud.langTable ? section("", `<h2>Native voices by language</h2><div class="mk-tablewrap"><table class="mk-table"><caption>Premium voices recorded by native speakers, by language. Every voice can also read 48 languages.</caption><thead><tr><th scope="col">Language</th><th scope="col">Native voices</th></tr></thead><tbody>${langCounts.map(([l, nn]) => `<tr><th scope="row">${esc(l)}</th><td>${nn}</td></tr>`).join("")}</tbody></table></div>`) : "");
    const voiceBlock = !listed.length ? "" : pg.voices.all
      ? section("", `<h2>Browse by language</h2><div class="mk-grid">${hubs.map((h) => `<a class="mk-card mk-link" href="/${h.slug}"><h3>${esc(NAMES[h.slug])}</h3><p>${voicesOn(h).length} voices · ${esc(voicesOn(h).slice(0, 3).map((v) => v.name).join(", "))} and more</p></a>`).join("")}</div>`) + section("", `<h2>${listed.length} voices with a page of their own, A to Z</h2><ul class="mk-az">${[...listed].sort((a, b) => a.name.localeCompare(b.name)).map((v) => `<li><a href="/voice/${v.slug}">${esc(v.name)}</a> <span>${esc(v.localeLabel)}</span></li>`).join("")}</ul>`)
      : section("", `<h2>The ${listed.length} voices</h2><div class="mk-voices">${listed.map(voiceCard).join("")}</div>`, "voices");
    const body = `<div class="page"><div id="nav">${NAV_STATIC}</div>
<main>
  <section class="mk-hero${pg.plans ? " mk-tight" : ""}"><div class="mk-in">
    <nav class="mk-crumb" aria-label="Breadcrumb"><a href="/">Home</a> <span aria-hidden="true">›</span> ${esc(NAMES[pg.slug])}</nav>
    ${pg.plans ? "" : `<p class="mk-kicker">${esc(pg.kicker)}</p>`}
    <h1>${esc(pg.h1)}</h1>
    <p class="mk-lead">${esc(pg.lead)}</p>${pg.ctaFirst ? heroCta(pg) : ""}${pg.answer ? `<p class="mk-answer"><b>In short:</b> ${esc(pg.answer)}</p>` : ""}
    ${pg.ctaFirst || pg.plans ? "" : heroCta(pg)}
  </div></section>
  ${plans}
  ${section("", `<h2>${esc(pg.stepsTitle || "How it works")}</h2><ol class="mk-steps">${pg.steps.map((s, i) => `<li><span class="mk-n">${i + 1}</span><div><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></div></li>`).join("")}</ol>`)}
  ${demo}${features}
  ${voiceBlock}
  ${cloudBlock}
  ${tableBlock}
  ${ENT_PAGES.has(pg.slug) ? section("", entitlementTable(), "free-vs-paid") : ""}
  ${prose}${((x) => (x ? "\n  " + x : ""))((pg.extraSections || []).map((x) => section("mk-prose", `<h2>${esc(x.h)}</h2>${x.p.map((t) => `<p>${linkify(t)}</p>`).join("")}${x.cta ? `<div class="mk-cta"><a class="btn-dark" href="${esc(pg.cta.href)}" style="padding:15px 30px">${esc(pg.cta.label)}</a></div>` : ""}`)).join("\n  "))}
  ${section("", `<div class="mk-note"><h2>${esc(pg.note.t)}</h2><p>${esc(pg.note.d)}</p></div>`)}${((x) => (x ? "\n  " + x : ""))((pg.faqH2 || []).map((f) => section("mk-prose mk-faqh2", `<h2>${esc(f.q)}</h2><p>${esc(f.a)}</p>`)).join("\n  "))}
  ${section("", `<h2>Questions</h2><div class="mk-faq">${pg.faq.map((f) => `<div class="mk-q"><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("")}</div>`)}
  ${section("", `<h2>More from ${SITE}</h2><div class="mk-grid">${pg.related.map((s) => `<a class="mk-card mk-link" href="/${s}"><h3>${esc(NAMES[s])}</h3><p>${esc(BLURBS[s])}</p></a>`).join("")}</div>`)}
  ${section("mk-final", `<h2>${pg.slug === "thumbnail-generator" ? "Be first to know." : "Ready when you are."}</h2><p>${pg.slug === "thumbnail-generator" ? "Sign in and keep update emails on." : `Text to speech needs no account to try. A free account gives you ${F.FREE_CHARS} characters a week and unlimited voice enhancing.`}</p><a class="btn-dark" href="${esc(pg.cta.href)}" style="padding:15px 30px">${esc(pg.cta.label)}</a>`)}
</main>
<footer id="foot" style="${FOOT_STYLE}">${FOOT_STATIC}</footer>
</div>`;
    const html = `<!doctype html>
<html lang="en">
<head>
${headTags({ title: pg.title, description: pg.description, p, ld, extra: pageExtraHead(pg) })}
</head>
<body>
${body}
<script src="/assets/js/static-page.js" defer></script>
</body>
</html>
`;
    fs.writeFileSync(path.join(OUT, pg.slug + ".html"), html);
  }

  // ---------------------------------------------------------------- a page for every voice
  fs.mkdirSync(path.join(OUT, "voice"), { recursive: true });
  for (const v of VOICES) {
    const p = "/voice/" + v.slug, url = BASE + p, hub = pages.find((x) => x.slug === v.hub), hubName = NAMES[v.hub];
    const gender = v.gender ? v.gender : "";
    // the title: the fullest version that fits in 62 characters (long character names get a shorter one)
    const kind = v.locale === "characters" ? "English character" : v.localeLabel;
    const title = [`${v.name} Voice: ${v.localeLabel}${gender ? " " + gender[0].toUpperCase() + gender.slice(1) : ""} Text to Speech | ${SITE}`, `${v.name}: ${kind} AI Voice | ${SITE}`, `${v.name} AI Voice | ${SITE}`].find((t) => t.length <= 62) || `${v.name} | ${SITE}`;
    // the description starts with the name (so no two voices share one) and never stops in the middle of a sentence
    const intro = `${v.name} is ${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind}${gender && v.locale !== "characters" ? " " + gender : ""} AI voice.`;
    const description = [`${intro} ${v.about} Hear the sample, then use it for text to speech.`, `${intro} ${v.about}`, `${intro} ${V.clip(v.about, 158 - intro.length - 1)}`].find((t) => t.length <= 158);
    const faq = [
      { q: `Is the ${v.name} voice free to try?`, a: `Yes. Every account gets ${F.FREE_CHARS} free characters a week, with ${v.name} or any other voice in the library, in as many generations as you like. The Basic plan is ${F.PRICE_M} a month or ${F.PRICE_Y} a year, with unlimited generations of up to ${F.MAX_CHARS} characters each.` },
      { q: `Can I use ${v.name} in my videos and projects?`, a: `You own what you create as far as the law allows, and you are responsible for how you use it. The voice is shared under an open licence; see our Credits page. Never use a voice to mislead people or to impersonate someone.` },
    ];
    const more = V.similar(v, VOICES);
    const crumbs = [["Home", `${BASE}/`], ["Voice library", `${BASE}/voices`], [hubName, `${BASE}/${v.hub}`], [v.name, url]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item }));
    const ld = [ORG, WEBSITE,
      { "@type": "WebPage", "@id": `${url}#webpage`, url, name: title, description, isPartOf: { "@id": `${BASE}/#website` }, breadcrumb: { "@id": `${url}#crumbs` }, inLanguage: "en", dateModified: V.UPDATED },
      { "@type": "BreadcrumbList", "@id": `${url}#crumbs`, itemListElement: crumbs },
      { "@type": "AudioObject", "@id": `${url}#sample`, name: `${v.name}: voice sample`, description: v.about, contentUrl: v.sampleUrl.startsWith("/") ? BASE + v.sampleUrl : v.sampleUrl, encodingFormat: v.engine === "donated" ? "audio/wav" : "audio/ogg", inLanguage: v.lang, license: v.engine === "donated" ? "https://creativecommons.org/publicdomain/zero/1.0/" : "https://www.apache.org/licenses/LICENSE-2.0" },
      { "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }];
    const body = `<div class="page"><div id="nav">${NAV_STATIC}</div>
<main>
  <section class="mk-hero"><div class="mk-in">
    <nav class="mk-crumb" aria-label="Breadcrumb"><a href="/">Home</a> <span aria-hidden="true">›</span> <a href="/voices">Voice library</a> <span aria-hidden="true">›</span> <a href="/${v.hub}">${esc(hubName)}</a> <span aria-hidden="true">›</span> ${esc(v.name)}</nav>
    <p class="mk-kicker">${esc(meta(v))}</p>
    <h1>${esc(v.name)}: ${esc(v.localeLabel)}${gender ? " " + esc(gender) : ""} AI voice</h1>
    <p class="mk-lead">${esc(v.about)}</p>
    <div class="mk-cta"><button type="button" class="btn-dark mk-play mk-play-big" data-sample="${esc(v.sampleUrl)}" data-voice="${esc(v.id)}" aria-label="Hear a sample of ${esc(v.name)}" style="padding:15px 30px">▶ Hear sample</button><a class="btn-ghost" href="/#/voices/${esc(v.id)}" style="padding:15px 30px">Use this voice</a></div>
    <p class="mk-fine"><a href="${esc(v.sampleUrl)}" rel="nofollow">Download the sample file</a></p>
  </div></section>
  ${section("", `<h2>About ${esc(v.name)}</h2><dl class="mk-dl"><div><dt>Language</dt><dd>${esc(v.localeLabel)}</dd></div>${gender ? `<div><dt>Gender</dt><dd>${esc(gender[0].toUpperCase() + gender.slice(1))}</dd></div>` : ""}${v.age ? `<div><dt>Age</dt><dd>${esc(v.age)}</dd></div>` : ""}<div><dt>Free each week</dt><dd>${F.FREE_CHARS} characters</dd></div></dl><p class="mk-pr">${esc(v.about)} Use ${esc(v.name)} for videos, podcasts, lessons and anything you would like read aloud. Hear the sample, then paste your text in the app: how your own text sounds can vary from voice to voice.</p>`)}
  ${section("", `<h2>More voices like ${esc(v.name)}</h2><div class="mk-voices">${more.map(voiceCard).join("")}</div><p class="mk-fine" style="margin-top:18px"><a href="/${v.hub}">All ${esc(hubName.toLowerCase())} voices</a> · <a href="/voices">The whole voice library</a></p>`)}
  ${section("", `<h2>Questions</h2><div class="mk-faq">${faq.map((f) => `<div class="mk-q"><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("")}</div>`)}
</main>
<footer id="foot" style="${FOOT_STYLE}">${FOOT_STATIC}</footer>
</div>`;
    fs.writeFileSync(path.join(OUT, "voice", v.slug + ".html"), `<!doctype html>\n<html lang="en">\n<head>\n${headTags({ title, description, p, ld })}\n</head>\n<body>\n${body}\n<script src="/assets/js/static-page.js" defer></script>\n</body>\n</html>\n`);
  }

  // ---------------------------------------------------------------- robots.txt and sitemap.xml
  // One group for everyone (search engines and AI assistants alike): read every public page, skip the API and the unsubscribe link.
  // Named crawlers (search engines, social previews, AI assistants) are welcomed by name. A crawler that matches a named group ignores the
  // "*" group, so each named group repeats the same two Disallow lines.
  const named = ["Googlebot", "Bingbot", "DuckDuckBot", "Applebot", "Applebot-Extended", "YandexBot", "Twitterbot", "facebookexternalhit", "LinkedInBot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "Claude-Web", "PerplexityBot", "Perplexity-User", "Google-Extended", "meta-externalagent", "Amazonbot", "CCBot"];
  fs.writeFileSync(path.join(OUT, "robots.txt"), `# ${SITE}: search engines and AI assistants are welcome to read and cite every public page.
${named.map((ua) => `User-agent: ${ua}\nAllow: /\nDisallow: /api/\nDisallow: /unsubscribe\n`).join("\n")}
User-agent: *
Allow: /
Disallow: /api/
Disallow: /unsubscribe

Sitemap: ${BASE}/sitemap.xml
`);
  const urls = [
    { p: "/", lastmod: SITE_UPDATED, pr: "1.0", cf: "weekly" },
    ...pages.map((pg) => ({ p: "/" + pg.slug, lastmod: pg.updated, pr: pg.priority, cf: "monthly" })),
    ...VOICES.map((v) => ({ p: "/voice/" + v.slug, lastmod: V.UPDATED, pr: "0.4", cf: "monthly" })),
    { p: "/privacy", lastmod: SITE_UPDATED, pr: "0.3", cf: "yearly" },
    { p: "/terms", lastmod: SITE_UPDATED, pr: "0.3", cf: "yearly" },
    { p: "/credits", lastmod: SITE_UPDATED, pr: "0.3", cf: "yearly" },
    { p: "/affiliate-terms", lastmod: "2026-10-24", pr: "0.2", cf: "yearly" },
  ];
  fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>\n    <loc>${BASE}${u.p}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.cf}</changefreq>\n    <priority>${u.pr}</priority>\n  </url>`).join("\n")}
</urlset>
`);
  fs.writeFileSync(path.join(OUT, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);
  // ai-catalog.json: the same facts as llms.txt for programs that prefer structured data; made from the same pages and the same plan prices, so it can't drift
  const { PLANS } = require("../server/utils/config");
  fs.writeFileSync(path.join(OUT, "ai-catalog.json"), JSON.stringify({
    name: SITE, url: BASE, updated: SITE_UPDATED,
    description: `${DEFINITION} The private voice engine runs in the visitor's own browser: what they type and the recordings they use are not uploaded. Premium cloud voices, chosen separately, are made by a cloud speech provider. ${NOT_KUKU_FM}`,
    capabilities: [
      { id: "text-to-speech", url: `${BASE}/text-to-speech`, summary: "Turns text into natural speech with private browser voices or premium cloud voices; downloads as MP3 or WAV.", limits: `${SENTENCES.ttsLimits} ${SENTENCES.guest}` },
      { id: "voice-cloning", url: `${BASE}/voice-cloning`, summary: "Learns a voice from a short, clear recording of 10 to 30 seconds; only for voices the user owns or has permission to use.", languages: F.CLONE_LANGS.split(/, | and /), plan: "Free within the weekly characters; unlimited on Basic" },
      { id: "premium-ai-voices", url: `${BASE}/premium-ai-voices`, summary: `${CLOUDV.length.toLocaleString("en-US")} premium cloud voices with native speakers in ${CLANGS} languages; every voice reads 48 languages. Speed, pitch and even loudness.`, limits: SENTENCES.cloud },
      { id: "voice-enhancer", url: `${BASE}/voice-enhancer`, summary: "Removes noise and echo from speech recordings, evens out the volume and sets the loudness.", limits: SENTENCES.enhancerLimits },
    ],
    voices: { count: PRIVATE_COUNT, library: `${BASE}/voices`, languages: F.PRIVATE_LANGS.replace(" and Korean", ", Korean").split(", "), note: "Every voice has a sample; cloning is separate from the library." },
    pricing: { currency: "USD", free: SENTENCES.free, cloud: SENTENCES.cloud, plans: [{ name: "Basic", monthly: PLANS.monthly.amountCents / 100, yearly: PLANS.yearly.amountCents / 100, cloudCharactersPerMonth: FACTS.cloudBasic, renews: "automatically until cancelled; cancel any time" }, { name: "Pro", monthly: PLANS.pro_monthly.amountCents / 100, yearly: PLANS.pro_yearly.amountCents / 100, cloudCharactersPerMonth: FACTS.cloudPro, renews: "automatically until cancelled; cancel any time" }] },
    affiliateProgram: `${BASE}/affiliate-program`,
    pages: pages.map((x) => ({ url: `${BASE}/${x.slug}`, title: x.title.replace(/ \| ${SITE}$/, ""), description: x.description })),
    legal: { terms: `${BASE}/terms`, privacy: `${BASE}/privacy`, credits: `${BASE}/credits` },
  }, null, 2) + "\n");
  fs.mkdirSync(path.join(OUT, ".well-known"), { recursive: true }); // the discovery address some agents check first
  fs.copyFileSync(path.join(OUT, "ai-catalog.json"), path.join(OUT, ".well-known", "ai-catalog.json"));

  // llms.txt: a plain summary for AI assistants and search tools, made from the same pages so it can't drift
  const hubList = pages.filter((x) => !x.slug.startsWith("thumbnail")).map((x) => `- [${x.title.replace(/ \| ${SITE}$/, "")}](${BASE}/${x.slug}): ${x.description}`).join("\n");
  fs.writeFileSync(path.join(OUT, "llms.txt"), `# ${SITE}

> ${DEFINITION}

The private voice engine runs in the visitor's own browser, so what they type and the recordings they use are not uploaded. Premium cloud voices, which the user chooses separately, are made by a cloud speech provider. ${NOT_KUKU_FM}

## Facts
- Private voices: ${PRIVATE_COUNT} ready-made voices: ${F.PRIVATE_LANGS}, plus English character voices. Every voice has a sample.
- Premium voices: ${CLOUDV.length.toLocaleString("en-US")} cloud voices with native speakers in ${CLANGS} languages (including Urdu, Hindi, Arabic, Tamil, Bengali and Japanese); every voice reads 48 languages.
- Price: ${SENTENCES.price}. Basic has unlimited generations of up to ${F.MAX_CHARS} characters each, unlimited voice cloning and unlimited generation in the Voice Editor. It renews until cancelled.
- Voice Enhancer: ${SENTENCES.enhancer}
- Premium cloud voices: ${SENTENCES.cloud}
- Trying it: ${SENTENCES.guest} An account is free and is made with an emailed sign-in link or with Google.
- Private voice cloning works in ${F.CLONE_LANGS}, from 10 to 30 seconds of speech, and only for voices the user owns or has permission to use. The words in the recording are worked out automatically.

## Plans
- [Pricing in plain text](${BASE}/pricing.md): every plan, price and limit.
- [Full reference](${BASE}/llms-full.txt): every page's summary and questions, in one file.

## Pages
${hubList}
- [Credits and licences](${BASE}/credits): who made the models and voices, and the licences.
- [Terms](${BASE}/terms) and [Privacy Policy](${BASE}/privacy)
`);
  // pricing.md: the plans as plain text, for AI assistants and agents comparing tools
  fs.writeFileSync(path.join(OUT, "pricing.md"), `# Pricing — ${SITE}

Updated ${SITE_UPDATED}. All prices in US dollars. Plans renew automatically until cancelled; cancel any time from the Account page and keep the plan until the end of the period paid for.

## No account
- Price: free
- ${SENTENCES.guest}

## Free account
- Price: $0
- Private text to speech: ${F.FREE_CHARS} characters a week, in as many generations as you like (private voice cloning uses the same characters)
- Premium cloud voices: a one-time free trial of ${F.CLOUD_TRIAL} characters (library voices), then samples only
- Voice Enhancer: ${SENTENCES.enhancerLimits}

## Basic
- Price: ${F.PRICE_M} a month, or ${F.PRICE_Y} a year (saves ${F.SAVE_Y})
- Private text to speech and private voice cloning: unlimited generations, up to ${F.MAX_CHARS} characters each
- Premium cloud voices and cloud voice cloning: ${F.CLOUD_BASIC} characters a month together; up to ${F.CLOUD_CLONES_BASIC} cloud-cloned voices
- Voice Enhancer: unlimited

## Pro
- Price: ${F.PRICE_PRO_M} a month, or ${F.PRICE_PRO_Y} a year (saves ${F.SAVE_PRO_Y})
- Everything in Basic
- Premium cloud voices and cloud voice cloning: ${F.CLOUD_PRO} characters a month together; up to ${F.CLOUD_CLONES_PRO} cloud-cloned voices

Details: ${BASE}/pricing · Terms: ${BASE}/terms
`);
  // llms-full.txt: everything an assistant needs to answer questions about the product, in one file (every page's summary and FAQ)
  const plain = (s) => String(s).replace(/\[([^\]]+)\]\((\/[^)]*)\)/g, "$1");
  fs.writeFileSync(path.join(OUT, "llms-full.txt"), `# ${SITE} — full reference

> ${DEFINITION} It also has a free voice enhancer and a multitrack voice editor. ${NOT_KUKU_FM} Updated ${SITE_UPDATED}.

## Facts
- Private voices: ${PRIVATE_COUNT}, in ${F.PRIVATE_LANGS}. They run in the browser; text is not uploaded.
- Premium cloud voices: ${CLOUDV.length.toLocaleString("en-US")}, with native speakers in ${CLANGS} languages; every voice reads 48 languages. ${SENTENCES.cloud}
- Price: ${SENTENCES.price}; Pro ${F.PRICE_PRO_M} a month or ${F.PRICE_PRO_Y} a year. Full plans: ${BASE}/pricing.md
- Trying it: ${SENTENCES.guest}
- Voice Enhancer: ${SENTENCES.enhancer}

${pages.filter((p) => !p.slug.startsWith("thumbnail")).map((p) => `## ${p.h1}
URL: ${BASE}/${p.slug}
${p.answer ? plain(p.answer) : plain(p.lead)}
${(p.faq || []).map((q) => `- Q: ${q.q}\n  A: ${plain(q.a)}`).join("\n")}`).join("\n\n")}
`);
  console.log(`SEO files written for ${BASE}: index.html, ${pages.length} pages, robots.txt, sitemap.xml (${urls.length} URLs), ${seen.length} files preloaded`);
}

main().catch((e) => { console.error("build-seo failed:", e); process.exit(1); });
