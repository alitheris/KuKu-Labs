// tests/seo.test.js — everything that helps (or silently hurts) the site in search results.
//   Builds the SEO files into a temporary folder for a made-up domain, then checks them; and checks the real
//   files, the live routes and the Netlify settings that go with them.
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const BASE = "https://example.test";
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "kuku-seo-"));
const pages = require("../scripts/seo-content");
const SLUGS = pages.map((p) => p.slug);

execFileSync("node", [path.join(ROOT, "scripts", "build-seo.js")], { env: { ...process.env, APP_URL: BASE, SEO_OUT: OUT }, stdio: "pipe" });

const read = (f) => fs.readFileSync(path.join(OUT, f), "utf8");
const FILES = ["index.html", ...SLUGS.map((s) => s + ".html")];
const URLPATH = (f) => (f === "index.html" ? "/" : "/" + f.replace(/\.html$/, ""));
const attr = (html, re) => { const m = html.match(re); return m ? m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">") : null; };
const title = (h) => attr(h, /<title>([^<]*)<\/title>/);
const desc = (h) => attr(h, /<meta name="description" content="([^"]*)"/);
const canon = (h) => attr(h, /<link rel="canonical" href="([^"]*)"/);
const ld = (h) => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

let passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; } }

(async () => {
  console.log("\nSEO tests\n");

  await test("every page has a title (≤ 62 characters, so it isn't cut off in results) and a 70–160 character description", () => {
    for (const f of FILES) { const h = read(f), t = title(h), d = desc(h); assert.ok(t && t.length >= 20 && t.length <= 62, `${f} title (${t && t.length}): ${t}`); assert.ok(d && d.length >= 70 && d.length <= 160, `${f} description is ${d && d.length} characters`); }
  });
  await test("titles, descriptions and headlines are all different (no duplicate content signals)", () => {
    for (const pick of [title, desc, (h) => attr(h, /<h1[^>]*>([^<]*)<\/h1>/) || "(home: set by the app)"]) { const v = FILES.map((f) => pick(read(f))); assert.strictEqual(new Set(v).size, v.length, v.join(" | ")); }
  });
  await test("each page has its own canonical address on the right domain", () => {
    const c = FILES.map((f) => canon(read(f))); c.forEach((u, i) => assert.strictEqual(u, BASE + URLPATH(FILES[i]).replace(/^\/$/, "/"))); assert.strictEqual(new Set(c).size, c.length);
  });
  await test("each public page has exactly one <h1>, a breadcrumb, and a <main>", () => {
    for (const s of SLUGS) { const h = read(s + ".html"); assert.strictEqual((h.match(/<h1[ >]/g) || []).length, 1, s); assert.ok(/aria-label="Breadcrumb"/.test(h) && /<main>/.test(h), s); }
  });
  await test("social sharing cards are complete, with absolute links and an image that exists at 1200×630", () => {
    for (const f of FILES) { const h = read(f); for (const k of ["og:title", "og:description", "og:url", "og:image", "og:type", "og:site_name"]) assert.ok(new RegExp(`property="${k}" content="[^"]+"`).test(h), `${f} ${k}`); assert.ok(/name="twitter:card" content="summary_large_image"/.test(h)); assert.ok(h.includes(`content="${BASE}/og-image.png"`)); }
    const png = fs.readFileSync(path.join(PUBLIC, "og-image.png")); assert.strictEqual(png.readUInt32BE(16), 1200); assert.strictEqual(png.readUInt32BE(20), 630); assert.ok(png.length < 400 * 1024, "the image is light enough to load quickly");
  });
  await test("structured data is valid JSON, describes the organisation and site, and the FAQ matches the visible questions", () => {
    for (const f of FILES) {
      const blocks = ld(read(f)); assert.ok(blocks.length === 1 && blocks[0]["@context"] === "https://schema.org", f);
      const g = blocks[0]["@graph"], types = g.map((n) => n["@type"]); assert.ok(types.includes("Organization") && types.includes("WebSite") && types.includes("WebPage"), `${f}: ${types}`);
      assert.ok(!JSON.stringify(g).match(/aggregateRating|"review"/), "no invented ratings or reviews");
      const faq = g.find((n) => n["@type"] === "FAQPage");
      if (f !== "index.html") { assert.ok(faq && faq.mainEntity.length >= 3, f); const h = read(f); for (const q of faq.mainEntity) { assert.ok(h.includes(q.name.replace(/&/g, "&amp;")) || h.includes(q.name), `${f}: question not visible: ${q.name}`); assert.ok(h.includes(q.acceptedAnswer.text.replace(/&/g, "&amp;")) || h.includes(q.acceptedAnswer.text.replace(/"/g, "&quot;")), `${f}: answer not visible`); } assert.ok(g.some((n) => n["@type"] === "BreadcrumbList")); }
      if (f === "index.html") assert.ok(types.includes("SoftwareApplication"));
    }
  });
  await test("the thumbnail page does not pretend the tool exists: it is marked 'coming soon' and has no software listing", () => {
    const h = read("thumbnail-generator.html"); assert.ok(/Coming soon/i.test(h) && /isn’t available yet/.test(h)); assert.ok(!ld(h)[0]["@graph"].some((n) => n["@type"] === "SoftwareApplication"));
  });
  await test("the sitemap lists the home page, every public page and the policies, once each, with the right domain", () => {
    const xml = read("sitemap.xml"), locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.deepStrictEqual(locs.sort(), [BASE + "/", ...SLUGS.map((s) => `${BASE}/${s}`), `${BASE}/privacy`, `${BASE}/terms`].sort());
    assert.ok(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/.test(xml)); assert.ok([...xml.matchAll(/<lastmod>(\d{4}-\d\d-\d\d)<\/lastmod>/g)].length === locs.length);
    assert.ok(!/unsubscribe|\/api\/|#/.test(xml), "nothing private or fragment-only");
  });
  await test("robots.txt allows the site, hides the API and the unsubscribe page, and points to the sitemap", () => {
    const r = read("robots.txt"); assert.ok(/User-agent: \*\nAllow: \//.test(r) && /Disallow: \/api\//.test(r) && /Disallow: \/unsubscribe/.test(r) && r.includes(`Sitemap: ${BASE}/sitemap.xml`));
  });
  await test("no broken internal links: every link on every generated page goes somewhere that exists", () => {
    const known = new Set(["/", "/privacy", "/terms", ...SLUGS.map((s) => "/" + s)]);
    for (const f of FILES) for (const m of read(f).matchAll(/href="(\/[^"]*)"/g)) { const href = m[1].split("?")[0]; if (href.startsWith("/#") || href.startsWith("/assets/") || known.has(href) || fs.existsSync(path.join(PUBLIC, href))) continue; assert.fail(`${f} links to ${href}, which doesn't exist`); }
  });
  await test("speed: the home page preloads its first scripts and the font, hides the footer until there is content, and loads nothing from third-party font hosts", () => {
    const h = read("index.html"); assert.ok(h.includes('rel="modulepreload" href="/assets/js/app.js"') && h.includes('rel="modulepreload" href="/assets/js/home.js"') && h.includes('rel="modulepreload" href="/assets/js/shell.js"'));
    assert.ok(/rel="preload" href="\/assets\/fonts\/[^"]+\.woff2" as="font" type="font\/woff2" crossorigin/.test(h)); assert.ok(/<footer id="foot" hidden/.test(h) && /<div id="nav"><div class="nav-wrap">/.test(h), "the top bar is already in the HTML");
    for (const f of [...FILES.map((f) => path.join(OUT, f)), path.join(PUBLIC, "404.html"), path.join(PUBLIC, "assets/css/app.css")]) assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(fs.readFileSync(f, "utf8")), `${path.basename(f)} still loads Google Fonts`);
    assert.ok(fs.existsSync(path.join(PUBLIC, "assets/fonts/hanken-grotesk-latin-wght-normal.woff2")) && fs.existsSync(path.join(PUBLIC, "assets/fonts/OFL.txt")));
  });
  await test("the page frame (top bar) in the HTML is exactly what the app would draw, so nothing changes when the script starts", async () => {
    const { pathToFileURL } = require("url"); const shell = await import(pathToFileURL(path.join(PUBLIC, "assets/js/shell.js")).href); const logo = await import(pathToFileURL(path.join(PUBLIC, "assets/js/logo.js")).href);
    const want = shell.navHtml({ signedIn: false, spa: true, mark: logo.mark(24) }); assert.ok(read("index.html").includes(`<div id="nav">${want}</div>`));
  });
  await test("the committed files are up to date with the content (run `npm run build:seo` if this fails)", () => {
    const real = (f) => fs.readFileSync(path.join(PUBLIC, f), "utf8").replace(/https:\/\/[a-z.-]+\.[a-z]+(?=[/"<])/g, "https://X");
    const built = (f) => read(f).replace(/https:\/\/[a-z.-]+\.[a-z]+(?=[/"<])/g, "https://X");
    for (const f of [...FILES, "sitemap.xml", "robots.txt"]) assert.strictEqual(real(f).replace(/https:\/\/X/g, ""), built(f).replace(/https:\/\/X/g, ""), f + " is stale");
  });
  await test("Netlify serves each page with the security policy, the policy matches the server's, and static files are cached sensibly", () => {
    const toml = fs.readFileSync(path.join(ROOT, "netlify.toml"), "utf8"), { directives, toHeader } = require("../server/utils/csp");
    for (const p of ["/", "/index.html", "/404.html", ...SLUGS.map((s) => "/" + s)]) assert.ok(new RegExp(`for = "${p}"\\s+\\[headers\\.values\\]\\s+Content-Security-Policy`).test(toml), `no security policy for ${p}`);
    assert.ok(toml.includes('command = "node scripts/build-seo.js"'));
    for (const [p, re] of [["/assets/fonts/*", /immutable/], ["/assets/models/*", /immutable/], ["/assets/js/*", /stale-while-revalidate/], ["/assets/css/*", /stale-while-revalidate/]]) assert.ok(new RegExp(`for = "${p.replace(/\*/g, "\\*")}"[\\s\\S]*?Cache-Control = "[^"]*"`).test(toml) && re.test(toml.slice(toml.indexOf(`for = "${p}"`))), p);
  });
  await test("the real site: the sitemap's pages all answer 200 as HTML; unknown pages 404; the policies are indexable but the unsubscribe page is not", async () => {
    Object.assign(process.env, { PORT: "4313", APP_URL: "http://localhost:4313", DB_FILE: path.join(os.tmpdir(), `kuku-seo-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test" });
    const app = require("../server/app"), server = app.listen(4313), get = (p) => fetch("http://localhost:4313" + p, { redirect: "manual" });
    try {
      for (const p of ["/", "/pricing", "/text-to-speech", "/voice-cloning", "/voice-enhancer", "/thumbnail-generator", "/privacy", "/terms"]) { const r = await get(p), t = await r.text(); assert.strictEqual(r.status, 200, p); assert.ok((r.headers.get("content-type") || "").includes("text/html"), p); assert.ok(/<h1[ >]/.test(t) || p === "/", p); if (p !== "/") assert.ok(!/noindex/.test(t), p + " must be indexable"); }
      assert.ok((await (await get("/sitemap.xml")).text()).includes("<urlset") && (await (await get("/robots.txt")).text()).includes("Sitemap:"));
      assert.ok(/noindex/.test(await (await get("/unsubscribe?t=x")).text()), "the unsubscribe page is hidden from search");
      const missing = await get("/definitely-missing");
      assert.strictEqual(missing.status, 404, "an address that doesn't exist must say 404, not show a normal page (Google calls that a soft 404)");
      assert.ok(/noindex/.test(await missing.text()), "…and the 404 page itself is kept out of search results");
    } finally { server.close(); }
  });
  console.log(`\n${passed} passed\n`);
  process.exit(process.exitCode || 0);
})();
