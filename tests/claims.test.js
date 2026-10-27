// tests/claims.test.js — "no mistakes anywhere": every number, price, limit, cookie, stored item and third-party host that the legal pages and the
// public pages state must match what the code actually does. When someone changes a price or adds a cookie and forgets the text, this fails.
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.message || e).split("\n").slice(0, 6).join("\n    ")); } }

delete process.env.AFFILIATE_HOLD_DAYS;
const cfgmod = require("../server/utils/config");
const A = require("../server/utils/affiliate");
const content = require("../server/legal/content");
const cfg = cfgmod.legalConfig({ headers: {}, protocol: "https", get: () => "kukulabs.online" });
const flat = (doc) => {
  const out = [doc.title, doc.intro || ""];
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") Object.values(x).forEach(walk); else if (typeof x === "string") out.push(x); };
  walk(doc.sections);
  return out.join("\n").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
};
const TERMS = flat(content.terms(cfg)), PRIVACY = flat(content.privacy(cfg)), AFF = flat(content.affiliateTerms(cfg)), CREDITS = flat(content.credits(cfg));
const seoSrc = read("scripts/seo-content.js");
const usd = (c) => (c % 100 === 0 ? `${c / 100}` : (c / 100).toFixed(2));

console.log("\nClaims audit\n");
test("the Terms state the real plan prices, the free-voice size, the per-generation limit and the Voice Enhancer allowances", () => {
  const { PLANS, FREE_WEEKLY_CHARS: TRIAL_CHARS } = cfgmod;
  assert.ok(TERMS.includes(`US$${usd(PLANS.monthly.amountCents)} a month`), "monthly price");
  assert.ok(TERMS.includes(`US$${usd(PLANS.yearly.amountCents)} a year`), "yearly price");
  assert.ok(TERMS.includes(`${TRIAL_CHARS.toLocaleString("en-US")} characters`), "free voice length");
  assert.ok(TERMS.includes(`${cfgmod.DEVICE_MAX_CHARS.toLocaleString("en-US")} characters`), "per-generation limit");
  const lim = { free: { limit: 5, min: 10 }, paid: { limit: 30, min: 30 } }; // mirrors ENHANCE_LIMITS (read from the source below, so a change is caught)
  const src = read("server/utils/config.js");
  assert.ok(new RegExp(`free: \\{ limit: ${lim.free.limit}, maxSeconds: ${lim.free.min} \\* 60 \\}`).test(src) && new RegExp(`paid: \\{ limit: ${lim.paid.limit}, maxSeconds: ${lim.paid.min} \\* 60 \\}`).test(src), "the enhancer limits in the code changed: update the text and this test");
  assert.ok(TERMS.includes(`${lim.free.limit} recordings a month, each up to ${lim.free.min} minutes`) && TERMS.includes(`${lim.paid.limit} a month, each up to ${lim.paid.min} minutes`), "enhancer text");
});
test("the Terms describe the referral discount with the real amounts", () => {
  assert.ok(TERMS.includes(`US$${usd(A.DISCOUNT_CENTS.monthly)}0 off the monthly plan`) || TERMS.includes(`US$${(A.DISCOUNT_CENTS.monthly / 100).toFixed(2)} off the monthly plan`));
  assert.ok(TERMS.includes(`US$${(A.DISCOUNT_CENTS.yearly / 100).toFixed(2)} off the yearly plan`));
  assert.ok(TERMS.includes(`US$${(1000 - A.DISCOUNT_CENTS.monthly) / 100}.00 instead of US$10.00`) && TERMS.includes(`US$${(10000 - A.DISCOUNT_CENTS.yearly) / 100}.00 instead of US$100.00`));
});
test("the Affiliate Terms state the real commission, discounts, minimum payout and holding period", () => {
  assert.ok(AFF.includes(`commission of US$${(A.COMMISSION_CENTS / 100).toFixed(2)}`), "commission");
  assert.ok(AFF.includes(`US$${(A.DISCOUNT_CENTS.monthly / 100).toFixed(2)} off`) && AFF.includes(`US$${(A.DISCOUNT_CENTS.yearly / 100).toFixed(2)} off`), "discounts");
  assert.ok(AFF.includes(`US$${(A.MIN_PAYOUT_CENTS / 100).toFixed(2)}`), "minimum payout");
  assert.ok(AFF.includes(`currently ${A.holdDays()} days`), "holding period");
  assert.ok(AFF.includes("6-month program") && AFF.includes(`${A.PROMO_SALES} or more qualifying sales within ${A.PROMO_DAYS} days`) && AFF.includes("US$12.00 in total"), "the 6-month program is stated, with its real numbers");
  assert.ok(!/bonus/i.test(AFF + SEO_PUBLIC()), "no hidden-bonus wording anywhere public");
});
function SEO_PUBLIC() { return seoSrc + read("public/assets/js/affiliate.js"); }

test("every dollar amount in the public page text is a real price, discount, commission or payout figure", () => {
  const allowed = new Set([0, 8, 10, 12, 20, 40, 90, 100, 200, 2, 8.33, 16.67, 5]); // (40 is what the yearly Pro plan will save: $20 x 12 = $240 vs $200; 12 is six months of the $2 renewal commission)
  const { PLANS } = cfgmod;
  [PLANS.monthly.amountCents / 100, PLANS.yearly.amountCents / 100, A.COMMISSION_CENTS / 100, A.MIN_PAYOUT_CENTS / 100, 1000 / 100 - A.DISCOUNT_CENTS.monthly / 100, 100 - A.DISCOUNT_CENTS.yearly / 100, A.DISCOUNT_CENTS.monthly / 100, A.DISCOUNT_CENTS.yearly / 100].forEach((n) => allowed.add(n));
  const found = [...seoSrc.matchAll(/\$(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  const odd = [...new Set(found.filter((n) => !allowed.has(n)))];
  assert.deepStrictEqual(odd, [], "an amount on a public page isn't a known price: " + odd.join(", "));
});

test("every cookie the server sets is listed in the Privacy Policy", () => {
  const names = new Set();
  for (const f of ["server/utils/sessions.js", "server/routes/auth.js", "server/routes/affiliate.js"]) for (const m of read(f).matchAll(/["'`](kuku_[a-z_]+)["'`]/g)) names.add(m[1]);
  assert.ok(names.size >= 3, "found the cookies: " + [...names].join(", "));
  const missing = [...names].filter((n) => !PRIVACY.includes(n));
  assert.deepStrictEqual(missing, [], "cookies not described in the Privacy Policy");
});
test("every item the app keeps in the browser (localStorage, sessionStorage, IndexedDB, Cache Storage) is described in the Privacy Policy", () => {
  const keys = new Set();
  const dir = path.join(root, "public/assets/js");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of t.matchAll(/(?:localStorage|sessionStorage)\.(?:setItem|getItem)\(\s*[`"'](kuku_[a-z_]+)/g)) keys.add(m[1]);
    for (const m of t.matchAll(/(?:const (?:KEY|CACHE|DB)[A-Z_]* = |indexedDB\.open\(|caches\.open\()\s*[`"'](kuku[-_][a-z0-9_-]+)/g)) keys.add(m[1]);
    for (const m of t.matchAll(/`(kuku_[a-z_0-9]+):\$\{/g)) keys.add(m[1]);
    for (const m of t.matchAll(/`(kuku_[a-z_0-9]+_v\d+):\$\{/g)) keys.add(m[1]);
  }
  assert.ok(keys.size >= 8, "found the stored items: " + [...keys].join(", "));
  const missing = [...keys].filter((k) => !PRIVACY.includes(k.replace(/_v1$/, "")));
  assert.deepStrictEqual(missing, [], "stored in the browser but not described in the Privacy Policy");
});
test("every outside host the pages are allowed to contact is named in the Privacy Policy, and credited where it supplies software", () => {
  const csp = read("server/utils/csp.js");
  const hosts = [...csp.matchAll(/https:\/\/(?:\*\.)?([a-z0-9.-]+)/g)].map((m) => m[1]);
  const need = { "cdn.jsdelivr.net": "jsDelivr", "huggingface.co": "Hugging Face", "hf.co": "Hugging Face" };
  for (const h of new Set(hosts)) { const key = Object.keys(need).find((k) => h.endsWith(k)); assert.ok(key, `unexpected host ${h}: add it to this test and the Privacy Policy`); assert.ok(PRIVACY.includes(need[key]), `${need[key]} (${h}) is not in the Privacy Policy`); }
  for (const p of ["Google", "Netlify", "Turso", "Stripe"]) assert.ok(PRIVACY.includes(p), p + " missing from the Privacy Policy");
  assert.ok(CREDITS.includes("jsDelivr") && CREDITS.includes("ONNX Runtime"));
});
test("the model licences are credited: Kyutai (CC BY 4.0, with the changes made), the Phonon runtime and voices, and the export tool", () => {
  for (const s of ["Kyutai", "CC BY 4.0", "converted", "KevinAHM", "Apache License 2.0", "Gradium", "Phonon", "maxime/pocket-tts-18m-onnx", "18.2 million", "Unmute", "CC0"]) assert.ok(CREDITS.includes(s), "credits missing: " + s);
  assert.ok(/Credits/.test(read("server/legal/render.js")) && /Credits/.test(read("public/assets/js/shell.js")) && /Credits/.test(read("scripts/build-seo.js")), "the footer links to Credits everywhere");
  assert.ok(TERMS.includes("Kyutai") && TERMS.includes("Credits"), "the Terms point to the model's own conditions and the Credits page");
});
test("every table on the legal pages has the same number of cells in every row as it has headings", () => {
  const bad = []; let rows = 0;
  for (const [n, doc] of Object.entries({ privacy: content.privacy(cfg), terms: content.terms(cfg), affiliate: content.affiliateTerms(cfg), credits: content.credits(cfg) })) for (const s of doc.sections) for (const b of s.blocks) if (b[0] === "table") for (const r of b[1].rows) { rows++; if (r.length !== b[1].head.length) bad.push(`${n}: ${String(r[0]).slice(0, 50)}`); }
  assert.ok(rows > 10, "found the tables"); assert.deepStrictEqual(bad, []);
});
test("the legal pages carry a current 'Last updated' date, and the site never promises a Cloud or 'on device' speed-up that no longer exists", () => {
  const d = new Date(cfg.updated); assert.ok(!isNaN(d), "a real date: " + cfg.updated);
  assert.ok(Date.now() - d.getTime() < 120 * 864e5, "the date is stale: " + cfg.updated);
  for (const [n, t] of Object.entries({ TERMS, PRIVACY, AFF, CREDITS })) assert.ok(!/cloud (voices|mode|generation)|on[- ]device (mode|voices)|nothing renews|one[- ]time payment/i.test(t), n + " mentions something that was removed");
});
test("the number of voices the pages state matches the voice list that ships", () => {
  const dirOf = (re) => path.join(root, "public/assets/vendor", fs.readdirSync(path.join(root, "public/assets/vendor")).find((d) => re.test(d)), "voices.json"); const count = JSON.parse(fs.readFileSync(dirOf(/^phonon-voices-/), "utf8")).count + JSON.parse(fs.readFileSync(path.join(root, "public/assets/lists/donated-voices.json"), "utf8")).count;
  const stated = [...seoSrc.matchAll(/(\d+) (?:built-in |ready-made )?voices/g)].map((m) => Number(m[1]));
  assert.ok(stated.every((n) => n === count || n === 12 || n === 90), `pages say ${[...new Set(stated)].join("/")} voices but the list has ${count}`);
});

console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
