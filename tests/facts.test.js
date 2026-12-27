// tests/facts.test.js — one source of truth for prices and limits.
//
// The numbers live in server/utils/config.js (where the server enforces them). This test reads every surface a visitor, a search engine
// or an AI assistant can see and fails if any of them states a different number, or repeats one of the contradictions that were fixed:
// "the Studio requires an active plan", a monthly quota on the (free, unlimited) Voice Enhancer, a "contact us to pay" route.
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const cfg = require("../server/utils/config");
const { FACTS, TOKENS } = require("../server/utils/facts");
const legal = require("../server/legal/content");

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; } };
console.log("\nPrices and limits: one source of truth\n");

// ---- build the public pages into a temporary folder, from the current source (so the test never depends on a stale build)
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "kuku-facts-"));
execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-seo.js")], { env: { ...process.env, SEO_OUT: OUT, APP_URL: "https://kukulabs.online" }, stdio: "pipe" });
const strip = (html) => html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const built = fs.readdirSync(OUT).filter((f) => f.endsWith(".html")).map((f) => [f, fs.readFileSync(path.join(OUT, f), "utf8")]);
const voicePages = fs.readdirSync(path.join(OUT, "voice")).map((f) => ["voice/" + f, fs.readFileSync(path.join(OUT, "voice", f), "utf8")]);
const legalCfg = cfg.legalConfig({ protocol: "https", get: () => "kukulabs.online" });
const flat = (doc) => strip(JSON.stringify(doc).replace(/\\"/g, '"'));
const surfaces = [
  ...built.map(([f, h]) => [f + " (text)", strip(h)]),
  ...built.map(([f, h]) => [f + " (structured data)", (h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [, ""])[1]]),
  ...voicePages.map(([f, h]) => [f, strip(h)]),
  ["llms.txt", fs.readFileSync(path.join(OUT, "llms.txt"), "utf8")],
  ["ai-catalog.json", fs.readFileSync(path.join(OUT, "ai-catalog.json"), "utf8")],
  ["Terms", flat(legal.terms(legalCfg))],
  ["Privacy Policy", flat(legal.privacy(legalCfg))],
  ["README.md", fs.readFileSync(path.join(ROOT, "README.md"), "utf8")],
  ...["state.js", "tts.js", "account.js", "studio.js", "buy.js", "home.js", "app.js", "enhance.js", "static-page.js"].map((f) => ["assets/js/" + f, fs.readFileSync(path.join(ROOT, "public", "assets", "js", f), "utf8")]),
];
const offenders = (re, ok = () => false) => surfaces.flatMap(([name, text]) => [...text.matchAll(re)].filter((m) => !ok(m, text)).map((m) => `${name}: “${text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 30).trim()}”`));
const none = (list, what) => assert.deepStrictEqual(list.slice(0, 8), [], `${what}:\n      ` + list.slice(0, 8).join("\n      "));

test("the numbers themselves: 5,000 a week free, 10,000 per generation, 30-minute recordings, $10 / $100", () => {
  assert.deepStrictEqual([FACTS.freeWeeklyChars, FACTS.maxCharsPerGeneration, FACTS.enhanceMaxMinutes, FACTS.monthlyCents, FACTS.yearlyCents], [5000, 10000, 30, 1000, 10000]);
  assert.deepStrictEqual([TOKENS.FREE_CHARS, TOKENS.MAX_CHARS, TOKENS.ENH_MIN, TOKENS.PRICE_M, TOKENS.PRICE_Y, TOKENS.SAVE_Y], ["5,000", "10,000", "30", "$10", "$100", "$20"]);
});

test("the page copy never types a price or a limit: it uses the tokens", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts", "seo-content.js"), "utf8");
  const typed = [...src.matchAll(/5,000|10,000|\b30 minutes|\$10(?![0-9,.])|\$100(?![0-9])/g)].map((m) => src.slice(Math.max(0, m.index - 40), m.index + 30));
  assert.deepStrictEqual(typed, [], "typed in scripts/seo-content.js (use {{FREE_CHARS}}, {{MAX_CHARS}}, {{ENH_MIN}}, {{PRICE_M}}, {{PRICE_Y}})");
  assert.ok(!/\{\{(FREE_CHARS|MAX_CHARS|ENH_MIN|PRICE_M|PRICE_Y|SAVE_Y|PRICE_Y_PER_M)\}\}/.test(JSON.stringify(require("../scripts/seo-content"))), "every token is filled in");
});

test("no built page, and no machine-readable file, is left with an unfilled token", () => {
  none(offenders(/\{\{[A-Z_]+\}\}/g).filter((x) => !x.startsWith("README.md")), "unfilled token");
});

test("the free allowance is the same everywhere: every “N characters a week” says " + TOKENS.FREE_CHARS, () => {
  none(offenders(/\b([\d,]{3,7})\s+(?:free\s+)?(?:text-to-speech\s+)?characters\s+(?:a|every|each|per)\s+week/gi, (m) => m[1] === TOKENS.FREE_CHARS), "a different weekly allowance");
  // and it really is stated on the money pages
  for (const f of ["pricing.html", "text-to-speech.html", "unlimited-text-to-speech.html"]) assert.ok(strip(built.find(([n]) => n === f)[1]).includes(`${TOKENS.FREE_CHARS}`), f + " states the free allowance");
});

test("the per-generation limit is the same everywhere: “up to N characters” per generation says " + TOKENS.MAX_CHARS, () => {
  none(offenders(/up to ([\d,]{4,7}) characters (?:each|per generation|at once|in one go)/gi, (m) => m[1] === TOKENS.MAX_CHARS), "a different per-generation limit");
  assert.ok(/MAX_CHARS = 10000\b/.test(fs.readFileSync(path.join(ROOT, "public/assets/js/state.js"), "utf8")) && cfg.DEVICE_MAX_CHARS === 10000, "the browser and the server agree");
  assert.ok(new RegExp(`FREE_WEEKLY = ${cfg.FREE_WEEKLY_CHARS}\\b`).test(fs.readFileSync(path.join(ROOT, "public/assets/js/tts.js"), "utf8")), "the browser's fallback for the weekly allowance matches the server");
});

test("the Basic price is the same everywhere: $10 a month, $100 a year (and US$10 / US$100 in the Terms)", () => {
  none(offenders(/(?<![\w.])(?:US)?\$(\d+(?:\.\d\d)?)\s*(?:a|per|every|\/)\s*month\b/gi, (m, t) => {
    const ctx = t.slice(Math.max(0, m.index - 160), m.index + 40);
    return m[1] === String(FACTS.monthlyCents / 100) || (m[1] === String(FACTS.proMonthlyCents / 100) && /Pro\b|pro_monthly|Subscribe/i.test(ctx)) || /about|first month|referr|affiliate|coupon|instead of|sale|\$8\.33|ElevenLabs|Murf|Creator, \$228|per-character|Recommended \$\d+ \$\d+ a month a year|cloud voice \$\d+ \$\d+ a month a year/i.test(ctx);
  }), "a different monthly price");
  none(offenders(/(?<![\w.])(?:US)?\$(\d+(?:\.\d\d)?)\s*(?:a|per|every|\/)\s*year\b/gi, (m, t) => {
    const ctx = t.slice(Math.max(0, m.index - 160), m.index + 40);
    return m[1] === String(FACTS.yearlyCents / 100) || (m[1] === String(FACTS.proYearlyCents / 100) && /Pro\b|Subscribe/i.test(ctx)) || /first year|referr|affiliate|coupon|instead of|sale/i.test(ctx) || (["228", "792"].includes(m[1]) && /Murf|Creator|Business/.test(ctx)); // Murf's own yearly prices, quoted on the comparison page
  }), "a different yearly price");
  const terms = flat(legal.terms(legalCfg));
  assert.ok(terms.includes(`US$${FACTS.monthlyCents / 100}`) && terms.includes(`US$${FACTS.yearlyCents / 100}`), "the Terms name both prices");
  assert.strictEqual(cfg.PLANS.monthly.amountCents, FACTS.monthlyCents); assert.strictEqual(cfg.PLANS.yearly.amountCents, FACTS.yearlyCents);
  // the price the checkout charges is the same object: /api/pricing and Stripe both read PLANS
  const pricing = fs.readFileSync(path.join(ROOT, "server/utils/pricing.js"), "utf8");
  assert.ok(/PLANS/.test(pricing), "server/utils/pricing.js reads PLANS");
});

test("the structured data carries the same prices (search engines read these)", () => {
  for (const f of ["index.html", "pricing.html", "text-to-speech.html"]) {
    const g = JSON.parse(built.find(([n]) => n === f)[1].match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
    const offers = g.find((n) => n["@type"] === "WebApplication").offers;
    assert.deepStrictEqual(offers.map((o) => o.price), ["0", String(FACTS.monthlyCents / 100), String(FACTS.yearlyCents / 100), String(FACTS.proMonthlyCents / 100), String(FACTS.proYearlyCents / 100)], f);
  }
});

test("the Voice Enhancer is free and unlimited everywhere, up to " + TOKENS.ENH_MIN + " minutes a recording: no monthly quota survives", () => {
  none(offenders(/\b\d+\s+(?:recordings\s+)?a month\s*\((?:each\s+)?up to|\b5 free a month\b|enhance \d+ recordings a month|(?<!\$)\b(?:30|40) a month\b[^.]{0,40}(?:Voice Enhancer|Basic)|up to 10 minutes long; the Basic plan|ENHANCE_LIMITS|apply the monthly allowance|\(monthly allowance\)/gi), "an enhancer quota that doesn't exist");
  none(offenders(/(?:recordings?|each|audio)[^.]{0,30}up to (\d+) minutes/gi, (m, t) => m[1] === TOKENS.ENH_MIN || (m[1] === TOKENS.GUEST_ENH && /without an account|no account/i.test(t.slice(Math.max(0, m.index - 80), m.index + m[0].length + 60)))), "a different recording length"); // (the shorter limit only where it says it is the one without an account)
  assert.strictEqual(cfg.GUEST.enhanceMaxSeconds, FACTS.guestEnhanceMinutes * 60);
  assert.strictEqual(cfg.enhanceInfo({}, 0).unlimited, true); assert.strictEqual(cfg.ENHANCE_MAX_SECONDS, FACTS.enhanceMaxMinutes * 60);
});

test("nothing says a plan is required: the Terms agree with the free tier the site advertises", () => {
  none(offenders(/requires an active plan|cannot be used until your plan is active|make one voice for free|one free voice\b|a single generation of up to/gi), "a claim that contradicts the free weekly allowance");
  const terms = flat(legal.terms(legalCfg));
  assert.ok(/a plan is not required/.test(terms), "the Terms say a plan is not required");
  assert.ok(terms.includes(`${TOKENS.FREE_CHARS} characters a week`), "the Terms state the free allowance");
});

test("there is no manual “contact us to pay” dead end on any public surface", () => {
  none(offenders(/Prefer another way to pay|rather pay another way|pay another way\? Contact/gi), "a manual-payment dead end");
});

test("the privacy policy doesn't deny the analytics cookies it lists", () => {
  const p = flat(legal.privacy(legalCfg));
  assert.ok(/_ga/.test(p) && !/We do not use advertising, analytics or tracking cookies/.test(p));
  assert.ok(/Product events/.test(p) && /never holds the text you typed or any audio/i.test(p), "the first-party event log is disclosed");
});

test("the tools that don't exist yet are not in the navigation (Studio sidebar, home page)", () => {
  const studio = fs.readFileSync(path.join(ROOT, "public/assets/js/studio.js"), "utf8"), home = ["home.js", "home-view.js"].map((f) => fs.readFileSync(path.join(ROOT, "public/assets/js", f), "utf8")).join("\n"), shell = fs.readFileSync(path.join(ROOT, "public/assets/js/shell.js"), "utf8");
  assert.ok(/TOOLS\.filter\(\(t\) => t\.live\)\.map/.test(studio) && !/class="soon">Soon</.test(studio), "the Studio sidebar lists live tools only");
  assert.ok(!/Thumbnail|coming soon/i.test(home), "the home page shows only tools that exist");
  const nav = shell.slice(shell.indexOf("export function navHtml"), shell.indexOf("export function footHtml"));
  assert.ok(!/soon/i.test(nav), "the top bar has no 'coming soon'");
  assert.ok(!/soon/i.test(strip(built.find(([n]) => n === "index.html")[1].split("<noscript>")[0])), "nothing in the home page's first frame says 'coming soon'");
});

test("trying without an account is described with the server's own numbers, and no page says Google is the only way in", () => {
  const { GUEST } = cfg, { SENTENCES } = require("../server/utils/facts");
  assert.deepStrictEqual([TOKENS.GUEST_CHARS, TOKENS.GUEST_TRIES], [String(GUEST.maxChars), String(GUEST.dailyGenerations)]);
  assert.ok(fs.readFileSync(path.join(OUT, "llms.txt"), "utf8").includes(SENTENCES.guest) && fs.readFileSync(path.join(OUT, "ai-catalog.json"), "utf8").includes(SENTENCES.guest));
  none(offenders(/(\d+) voiceovers a day, up to ([\d,]+) characters each/g, (m) => m[1] === TOKENS.GUEST_TRIES && m[2] === TOKENS.GUEST_CHARS), "a different guest allowance");
  const g = fs.readFileSync(path.join(ROOT, "public/assets/js/guest.js"), "utf8");
  assert.ok(new RegExp(`maxChars: ${GUEST.maxChars}, dailyGenerations: ${GUEST.dailyGenerations}, dailyChars: ${GUEST.dailyChars}`).test(g), "the browser's fallback matches the server");
  none(surfaces.filter(([name]) => /\(text\)$|^voice\//.test(name)).flatMap(([name, text]) => [...text.matchAll(/Sign in with Google|With a Google sign-in|Start with Google/g)].map((m) => `${name}: “${text.slice(Math.max(0, m.index - 40), m.index + 60)}”`)), "a page that says Google is the way to sign in");
  for (const f of ["text-to-speech.html", "english-text-to-speech.html", "unlimited-text-to-speech.html"]) assert.ok(/href="\/#\/studio"[^>]*>Try it — no sign-up</.test(built.find(([n]) => n === f)[1]), f + ": the first button opens the Studio with no account");
  const p = flat(legal.privacy(legalCfg)), terms = flat(legal.terms(legalCfg));
  assert.ok(/kuku_g/.test(p) && /kuku_ml/.test(p) && /Trying without an account/.test(p) && /Signing in by email/.test(p) && /scrypt/.test(p), "the privacy policy covers the guest cookie, sign-in links and passwords");
  assert.ok(/a link we email you, with Google, or with a password/.test(terms));
});

test("the plans: Basic with ${TOKENS.CLOUD_BASIC} cloud characters, Pro at ${TOKENS.PRICE_PRO_M} with ${TOKENS.CLOUD_PRO}; the old $20 Pro is gone", () => {
  assert.deepStrictEqual([cfg.PLANS.pro_monthly.amountCents, cfg.PLANS.pro_yearly.amountCents, cfg.CLOUD.limits.basic, cfg.CLOUD.limits.pro], [5000, 50000, 100000, 2000000]);
  none(offenders(/\$20 a month|\$200 a year|Pro is coming soon|Pro \(coming soon\)/gi), "the old Pro plan");
  none(offenders(/([\d,]{6,9}) (?:premium )?cloud characters/gi, (m) => [TOKENS.CLOUD_BASIC, TOKENS.CLOUD_PRO].includes(m[1])), "a different cloud allowance");
  const pricing = strip(built.find(([n]) => n === "pricing.html")[1]);
  assert.ok(pricing.includes(`${TOKENS.CLOUD_BASIC} premium cloud characters a month`) && pricing.includes(`${TOKENS.CLOUD_PRO} premium cloud characters a month`) && pricing.includes(`Subscribe · ${TOKENS.PRICE_PRO_M} a month`));
  const terms = flat(legal.terms(legalCfg));
  assert.ok(terms.includes(`US$${FACTS.proMonthlyCents / 100}`) && terms.includes(TOKENS.CLOUD_PRO) && /consent phrase/.test(terms));
});

test("the cloud provider is never named on a page, in the browser code, or in the Privacy Policy", () => {
  const js = fs.readdirSync(path.join(ROOT, "public/assets/js")).filter((x) => x.endsWith(".js")).map((x) => ["assets/js/" + x, fs.readFileSync(path.join(ROOT, "public/assets/js", x), "utf8")]);
  const named = [...surfaces.filter(([n]) => !/README/.test(n)), ...js].filter(([, text]) => /speechify|simba/i.test(text)).map(([n]) => n);
  assert.deepStrictEqual(named, []);
  assert.ok(/cloud speech provider/.test(flat(legal.privacy(legalCfg))), "the policy still says a cloud provider processes cloud requests");
});

try { fs.rmSync(OUT, { recursive: true, force: true }); } catch (e) { /* a temp folder: the system cleans it */ }
console.log(`\n${passed} passed\n`);
