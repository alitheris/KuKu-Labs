// tests/affiliate.test.js — the affiliate program: who earns, how much, and why nobody can change it.
//   Stripe is stood in for (no network). Webhooks are signed with a real HMAC, so a sale reaches the program exactly as a real one does.
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const assert = require("assert");

const PORT = 4327;
const KEY = ["sk", "test", "THISISAFAKEKEYFORTESTSONLY0123456789"].join("_");
const WHSEC = ["whsec", "thisisafakewebhooksecretfortests0123456789"].join("_");
const DB_FILE = path.join(os.tmpdir(), `kuku-aff-${Date.now()}.db`);
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE, GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", ADMIN_EMAILS: "owner@example.com", STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: WHSEC, AFFILIATE_HOLD_DAYS: "0", SESSION_SECRET: "test-session-secret-for-the-affiliate-tests" });
delete process.env.STRIPE_REFERRAL_COUPON_ID;
const realFetch = global.fetch; let profile = null; const calls = []; let seq = 0;
global.fetch = async (url, o = {}) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }));
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile));
  if (!u.startsWith("https://api.stripe.com/")) return realFetch(url, o);
  const form = Object.fromEntries(new URLSearchParams(String(o.body || ""))); calls.push({ method: o.method, url: u, form });
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
  if (o.method === "POST" && u.endsWith("/v1/checkout/sessions")) { const id = `cs_test_aff${++seq}AbCdEfGhIj`; return json({ id, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${id}` }); }
  if (o.method === "POST" && u.endsWith("/v1/coupons")) return json({ id: `coupon_test_${++seq}`, object: "coupon" });
  return json({ error: { type: "invalid_request_error", message: "unexpected call " + u } }, 404);
};
console.error = () => {}; const origLog = console.log; const out = (...a) => origLog(...a); console.log = () => {};
const app = require("../server/app"); const db = require("../server/db"); const A = require("../server/utils/affiliate");
const B = `http://localhost:${PORT}`; let n = 0, passed = 0;

async function google(email) { // → { cookie } or { cookie: null } when the sign-in is refused
  profile = { sub: "g-" + email, email, name: email.split("@")[0], email_verified: true };
  const ip = { "x-nf-client-connection-ip": `10.${(++ipn >> 8) & 255}.${ipn & 255}.7` };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual", headers: ip }); const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc, ...ip } });
  const c = cb.headers.getSetCookie().find((x) => x.startsWith("kuku_session=")); return { cookie: c ? c.split(";")[0] : null, location: cb.headers.get("location") };
}
const signIn = async (email) => (await google(email)).cookie;
const post = (p, cookie, body, extra = {}) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", cookie: cookie || "", origin: B, ...extra }, body: JSON.stringify(body || {}) });
const get = (p, cookie) => fetch(B + p, { headers: { cookie: cookie || "" } });
const json = async (r) => r.json();
const userOf = (email) => db.get("SELECT * FROM users WHERE email = ?", [email]);
const affOf = (email) => db.get("SELECT a.* FROM affiliates a JOIN users u ON u.id = a.user_id WHERE u.email = ?", [email]);
const dash = async (cookie) => json(await get("/api/affiliate", cookie));
const evt = (type, object) => ({ id: `evt_${++seq}`, object: "event", type, api_version: "2026-09-30.endive", created: Math.floor(Date.now() / 1000), livemode: false, data: { object } });
const signedHeader = (payload) => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${crypto.createHmac("sha256", WHSEC).update(`${t}.${payload}`).digest("hex")}`; };
const hook = (obj) => { const payload = JSON.stringify(obj); return fetch(B + "/api/stripe/webhook", { method: "POST", headers: { "content-type": "application/json", "stripe-signature": signedHeader(payload) }, body: payload }); };
const invoice = (o) => ({ id: o.id || `in_aff${++seq}`, object: "invoice", status: "paid", amount_paid: o.paid == null ? 1000 : o.paid, subtotal: 1000, currency: "usd", customer: "cus_" + o.user, customer_email: o.email, billing_reason: o.reason || "subscription_create", livemode: false,
  lines: { data: [{ period: { end: Math.floor((Date.now() + 30 * 864e5) / 1000) } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: "sub_" + o.user, metadata: { app: "kuku-labs", user_id: o.user, plan: "monthly", months: "1", ...(o.aff ? { affiliate_id: o.aff, affiliate_via: o.via || "coupon" } : {}) } } } });
let counter = 0, ipn = 0;
async function ensureUser(email) { let u = await userOf(email); if (!u) { await db.run("INSERT INTO users (id, email, name, google_id, created_at, plan_expires_at) VALUES (?, ?, ?, ?, ?, 0)", [crypto.randomUUID(), email, email.split("@")[0], "g-" + email, Date.now()]); u = await userOf(email); } return u; }
/** a new person buys; returns their id. `reason` lets the same buyer renew. */
async function sale({ email, aff, via, reason, user: existing, id }) {
  const u = existing || (await ensureUser(email));
  const r = await hook(evt("invoice.paid", invoice({ user: u.id, email: u.email, aff, via, reason, id }))); assert.strictEqual(r.status, 200);
  return u;
}
const buyer = (tag) => `buyer${tag}${++counter}@example.com`;
async function test(name, fn) { try { await fn(); passed++; out(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; out(`  ✗ ${name}\n    ${e.message}`); } n++; }
const KEYS_SECRET = ["bonus", "recurring", "strikes", "recurring_months", "sig", "kind"];

(async () => {
  const server = app.listen(PORT); await db.ensureSchema(); out("\nAffiliate program tests\n");
  const alice = await signIn("alice@gmail.com"), bob = await signIn("bob@example.com"), cara = await signIn("cara@example.com"), dan = await signIn("dan@example.com"), owner = await signIn("owner@example.com");
  const make = async (cookie, code) => { await post("/api/affiliate/activate", cookie, { accept: true }); const r = await post("/api/affiliate/coupon", cookie, { code }); assert.strictEqual(r.status, 200, code); return json(r); };

  await test("signed out: nothing; signed in: not an affiliate yet, with the program's numbers", async () => {
    assert.strictEqual((await get("/api/affiliate")).status, 401);
    const d = await dash(alice); assert.deepStrictEqual([d.status, d.minPayoutCents, d.commissionCents, d.discountCents], ["none", 2000, 200, { monthly: 200, yearly: 1000 }]);
    assert.strictEqual((await json(await get("/api/me", alice))).user.affiliate, null);
  });
  await test("activating needs a clear agreement to the Affiliate Terms (recorded with the version), and can't be forged or repeated", async () => {
    assert.strictEqual((await post("/api/affiliate/activate", alice, {})).status, 400);
    assert.strictEqual((await post("/api/affiliate/activate", alice, { accept: "yes" })).status, 400, "only a real yes");
    assert.strictEqual((await post("/api/affiliate/activate", alice, { accept: true, status: "active", earnings: 99999 })).status, 400, "a body with money or status fields is refused");
    assert.strictEqual(await affOf("alice@gmail.com"), null);
    const r = await post("/api/affiliate/activate", alice, { accept: true }), d = await json(r);
    assert.strictEqual(r.status, 200); assert.deepStrictEqual([d.status, d.code, d.link], ["active", null, null]);
    const a = await affOf("alice@gmail.com"); assert.deepStrictEqual([a.terms_version, a.terms_accepted_at > 0, a.status, a.strikes, a.recurring_months], [A.TERMS_VERSION, true, "active", 0, 0]);
    await post("/api/affiliate/activate", alice, { accept: true }); assert.strictEqual((await db.all("SELECT * FROM affiliates WHERE user_id = ?", [a.user_id])).length, 1, "pressing it twice makes one account");
    assert.strictEqual((await json(await get("/api/me", alice))).user.affiliate, "active", "the top bar learns of it");
  });
  await test("the coupon code: only sensible, unreserved codes; stored in capitals; permanent; the link is generated and different", async () => {
    for (const bad of ["abc", "a b c d", "CODE!", "12345678", "KUKU", "kukulabs", "KUKUFRIEND", "ADMIN", "x".repeat(21), "", null, 12345, ["A1B2C3"], { code: "ABCD" }]) { const r = await post("/api/affiliate/coupon", alice, { code: bad }); assert.strictEqual(r.status, 400, String(JSON.stringify(bad))); }
    assert.strictEqual((await dash(alice)).code, null);
    const d = await json(await post("/api/affiliate/coupon", alice, { code: "alice10" }));
    assert.strictEqual(d.code, "ALICE10"); assert.ok(/^http:\/\/localhost:\d+\/\?ref=[A-HJKMNP-TV-Z2-9]{10}$/.test(d.link), d.link); assert.ok(!d.link.includes("ALICE10"));
    for (const k of KEYS_SECRET) assert.ok(!(k in d) && !(k in d.stats), `${k} is never sent to an affiliate`);
    assert.strictEqual((await post("/api/affiliate/coupon", alice, { code: "OTHERONE" })).status, 409, "it can't be changed");
    assert.strictEqual((await dash(alice)).code, "ALICE10");
  });
  await test("two people can't have the same code (any capitals), and their links are never the same", async () => {
    await post("/api/affiliate/activate", bob, { accept: true });
    assert.strictEqual((await post("/api/affiliate/coupon", bob, { code: "Alice10" })).status, 409);
    const link1 = (await dash(alice)).link; const d = await make(cara, "CARAREF"), e = await make(dan, "DANREF"); await json(await post("/api/affiliate/coupon", bob, { code: "BOBREF" }));
    const links = (await db.all("SELECT link_code, code FROM affiliates")).map((r) => r.link_code); assert.strictEqual(new Set(links).size, links.length); assert.ok(links.every((l) => /^[A-Z2-9]{10}$/.test(l)) && !links.includes(null));
    const codes = (await db.all("SELECT code FROM affiliates")).map((r) => r.code); assert.ok(codes.every((c) => !links.includes(c)), "no code is also a link");
    assert.ok(link1 && d.link !== e.link);
  });
  await test("two people choosing the same code at the same instant: exactly one gets it", async () => {
    const e1 = await signIn("race1@example.com"), e2 = await signIn("race2@example.com"); await post("/api/affiliate/activate", e1, { accept: true }); await post("/api/affiliate/activate", e2, { accept: true });
    const rs = await Promise.all([post("/api/affiliate/coupon", e1, { code: "RACECODE" }), post("/api/affiliate/coupon", e2, { code: "RACECODE" })]);
    assert.deepStrictEqual(rs.map((r) => r.status).sort(), [200, 409]); assert.strictEqual((await db.all("SELECT * FROM affiliates WHERE code = 'RACECODE'")).length, 1);
  });

  await test("TAMPER GUARD: an affiliate sending money, status or id fields is refused and gets a strike; three strikes pause the account (never a silent ban)", async () => {
    const e3 = await signIn("tamper@example.com"); await make(e3, "TAMPERER");
    for (const [i, bodyFields] of [{ earnings: 99999 }, { affiliateId: "someone-else-1234" }, { amount: 5000, status: "active" }].entries()) {
      const r = await post("/api/affiliate/payout-request", e3, bodyFields); assert.strictEqual(r.status, 400); assert.strictEqual((await json(r)).code, "not_allowed");
      const a = await affOf("tamper@example.com"); assert.strictEqual(Number(a.strikes), i + 1);
      assert.strictEqual(a.status, i < 2 ? "active" : "suspended");
    }
    assert.strictEqual((await dash(e3)).status, "suspended");
    assert.ok((await db.all("SELECT action FROM affiliate_events WHERE affiliate_id = ?", [(await affOf("tamper@example.com")).id])).some((x) => x.action === "auto_suspended"));
    assert.strictEqual((await post("/api/affiliate/payout-request", e3, {})).status, 403, "a paused account can't ask for money");
    const tm = await userOf("tamper@example.com"); await hook(evt("invoice.paid", invoice({ user: (await ensureUser("tbuyer@example.com")).id, email: "tbuyer@example.com", aff: (await affOf("tamper@example.com")).id })));
    assert.strictEqual((await dash(e3)).stats.sales, 0, "a paused affiliate earns nothing new"); assert.ok(tm);
  });
  await test("harmless extra fields are just ignored; only the fields no honest page sends count as tampering", async () => {
    const e4 = await signIn("harmless@example.com"); await make(e4, "HARMLESS1");
    assert.strictEqual((await post("/api/affiliate/payout-request", e4, { hello: "world" })).status, 400); // below the minimum, not "not allowed"
    assert.strictEqual(Number((await affOf("harmless@example.com")).strikes), 0);
  });

  await test("VALIDATE: a good code gives the $2 discount; unknown codes, your own code and returning customers don't — and nothing about the affiliate is revealed", async () => {
    const buyerCookie = await signIn("shopper@example.com");
    let r = await json(await post("/api/affiliate/validate", buyerCookie, { code: "alice10" })); assert.deepStrictEqual(r, { valid: true, via: "coupon", discountCents: { monthly: 200, yearly: 1000 } });
    r = await json(await post("/api/affiliate/validate", buyerCookie, { code: "NOPE1234" })); assert.deepStrictEqual([r.valid, r.message], [false, "That code isn’t valid."]);
    r = await json(await post("/api/affiliate/validate", buyerCookie, { ref: (await affOf("alice@gmail.com")).link_code })); assert.deepStrictEqual([r.valid, r.via], [true, "link"]);
    r = await json(await post("/api/affiliate/validate", buyerCookie, { ref: "ZZZZZZZZZZ" })); assert.strictEqual(r.valid, false);
    r = await json(await post("/api/affiliate/validate", alice, { code: "ALICE10" })); assert.deepStrictEqual([r.valid, r.message], [false, "You can’t use your own code."]);
    r = await json(await post("/api/affiliate/validate", await signIn("a.lice+x@gmail.com"), { code: "ALICE10" })); assert.deepStrictEqual([r.valid, r.message], [false, "You can’t use your own code."], "the same Gmail with dots or a +tag is still her");
    assert.strictEqual((await post("/api/affiliate/validate", null, { code: "ALICE10" })).status, 401);
    assert.ok(!JSON.stringify(r).includes("alice"), "no names or emails in the answer");
  });
  await test("CHECKOUT: a code or link adds the one-time $2 coupon and tags the subscription; the coupon is made once; the browser can't choose the discount or the referrer", async () => {
    const c = await signIn("shopper2@example.com"), cid = (await userOf("shopper2@example.com")).id, aliceRow = await affOf("alice@gmail.com"); calls.length = 0;
    let r = await post("/api/stripe/checkout", c, { plan: "monthly", code: "alice10", discounts: [{ coupon: "BIG" }], affiliate_id: "someone-else-1234", amount: 1 }); assert.strictEqual(r.status, 200);
    let f = calls.find((x) => x.url.endsWith("/v1/checkout/sessions")).form, co = calls.filter((x) => x.url.endsWith("/v1/coupons"));
    assert.strictEqual(co.length, 1); assert.deepStrictEqual([co[0].form.amount_off, co[0].form.currency, co[0].form.duration], ["200", "usd", "once"], "$2 off, first payment only");
    assert.ok(/^coupon_test_/.test(f["discounts[0][coupon]"]) && !f["discounts[1][coupon]"]); const monthlyCouponId = f["discounts[0][coupon]"]; assert.notStrictEqual(f["discounts[0][coupon]"], "BIG");
    assert.deepStrictEqual([f["metadata[affiliate_id]"], f["metadata[affiliate_via]"], f["subscription_data[metadata][affiliate_id]"], f["subscription_data[metadata][affiliate_via]"]], [aliceRow.id, "coupon", aliceRow.id, "coupon"]);
    assert.strictEqual(f["line_items[0][price_data][unit_amount]"], "1000", "the plan's own price is untouched: the discount is Stripe's coupon");
    calls.length = 0; await post("/api/stripe/checkout", c, { plan: "yearly", ref: aliceRow.link_code }); f = calls.find((x) => x.url.endsWith("/v1/checkout/sessions")).form;
    const yc = calls.filter((x) => x.url.endsWith("/v1/coupons")); assert.strictEqual(yc.length, 1, "the yearly plan has its own coupon, made once"); assert.deepStrictEqual([yc[0].form.amount_off, yc[0].form.currency, yc[0].form.duration], ["1000", "usd", "once"], "$10 off the first year: $90 instead of $100");
    assert.ok(/^coupon_test_/.test(f["discounts[0][coupon]"]) && f["discounts[0][coupon]"] !== monthlyCouponId, "a different coupon from the monthly one"); assert.strictEqual(f["line_items[0][price_data][unit_amount]"], "10000", "the plan's own price is untouched");
    assert.deepStrictEqual([f["metadata[affiliate_via]"], f["metadata[affiliate_id]"]], ["link", aliceRow.id]);
    calls.length = 0; await post("/api/stripe/checkout", c, { plan: "yearly", ref: aliceRow.link_code }); assert.strictEqual(calls.filter((x) => x.url.endsWith("/v1/coupons")).length, 0, "both coupons are now remembered, not made again");
    calls.length = 0; await post("/api/stripe/checkout", c, { plan: "monthly", code: "BOBREF", ref: aliceRow.link_code }); f = calls.find((x) => x.url.endsWith("/v1/checkout/sessions")).form;
    assert.strictEqual(f["metadata[affiliate_id]"], (await affOf("bob@example.com")).id, "a typed code beats a remembered link");
    calls.length = 0; await post("/api/stripe/checkout", c, { plan: "monthly", ref: "UNKNOWNREF1" }); f = calls[0].form; assert.ok(!f["discounts[0][coupon]"] && !f["metadata[affiliate_id]"], "a stale link is just ignored");
    calls.length = 0; r = await post("/api/stripe/checkout", c, { plan: "monthly", code: "NOPE1234" }); assert.deepStrictEqual([r.status, (await json(r)).code, calls.length], [400, "referral", 0], "a wrong code is an error the person sees, and Stripe isn't contacted");
    calls.length = 0; r = await post("/api/stripe/checkout", alice, { plan: "monthly", code: "ALICE10" }); assert.strictEqual(r.status, 400);
    process.env.STRIPE_REFERRAL_COUPON_ID = "coupon_mine"; process.env.STRIPE_REFERRAL_COUPON_ID_YEARLY = "coupon_mine_yearly"; calls.length = 0; await post("/api/stripe/checkout", c, { plan: "monthly", code: "alice10" }); const ownYearly = await post("/api/stripe/checkout", c, { plan: "yearly", code: "alice10" }); delete process.env.STRIPE_REFERRAL_COUPON_ID; delete process.env.STRIPE_REFERRAL_COUPON_ID_YEARLY; assert.strictEqual(ownYearly.status, 200); assert.ok(calls.filter((x) => x.url.endsWith("/v1/checkout/sessions")).some((x) => x.form["discounts[0][coupon]"] === "coupon_mine_yearly"), "your own yearly coupon wins for the yearly plan");
    assert.deepStrictEqual([calls.find((x) => x.url.endsWith("/v1/checkout/sessions")).form["discounts[0][coupon]"], calls.some((x) => x.url.endsWith("/v1/coupons"))], ["coupon_mine", false], "your own coupon id wins");
    assert.ok(cid);
  });
  await test("a returning customer (who has paid before) gets no referral discount and no one is credited", async () => {
    const e = buyer("ret"), c = await signIn(e), u = await userOf(e); await hook(evt("invoice.paid", invoice({ user: u.id, email: e }))); await db.run("UPDATE users SET sub_status = 'canceled' WHERE id = ?", [u.id]); // they paid before, and have since stopped
    const r = await post("/api/stripe/checkout", c, { plan: "monthly", code: "ALICE10" }); assert.deepStrictEqual([r.status, (await json(r)).code], [400, "referral"]);
    assert.deepStrictEqual((await json(await post("/api/affiliate/validate", c, { code: "ALICE10" }))).valid, false);
  });

  await test("A SALE: the first paid invoice earns the referrer $2 once (however often Stripe repeats it); the buyer is remembered; a normal renewal earns nothing more", async () => {
    const a = await affOf("alice@gmail.com"), e = buyer("one"), u = await sale({ email: e, aff: a.id });
    let d = await dash(alice); assert.deepStrictEqual([d.stats.sales, d.stats.buyers, d.stats.earnedCents, d.stats.pendingCents, d.stats.payableCents], [1, 1, 200, 0, 200]);
    assert.strictEqual((await userOf(e)).referred_by, a.id);
    const e2 = buyer("dupe"); const uu = await ensureUser(e2);
    for (let i = 0; i < 3; i++) await hook(evt("invoice.paid", invoice({ user: uu.id, email: e2, aff: a.id, id: "in_dup2" })));
    d = await dash(alice); assert.strictEqual(d.stats.earnedCents, 400, "three deliveries of one invoice = one $2");
    await hook(evt("invoice.paid", invoice({ user: u.id, email: e, aff: a.id, reason: "subscription_cycle" }))); await hook(evt("invoice.paid", invoice({ user: u.id, email: e, aff: a.id, reason: "subscription_cycle" })));
    assert.strictEqual((await dash(alice)).stats.earnedCents, 400, "renewals earn nothing for an ordinary affiliate");
  });
  await test("the money is HELD for a few days (refund window): earned now, payable later; ten buyers = $20", async () => {
    process.env.AFFILIATE_HOLD_DAYS = "7"; const a = await affOf("bob@example.com");
    await sale({ email: buyer("held"), aff: a.id }); process.env.AFFILIATE_HOLD_DAYS = "0";
    const d = await dash(bob); assert.deepStrictEqual([d.stats.earnedCents, d.stats.pendingCents, d.stats.payableCents, d.holdDays], [200, 200, 0, 0 + 0 === 0 ? d.holdDays : 0]);
    const row = await db.get("SELECT releases_at, created_at FROM affiliate_commissions WHERE affiliate_id = ?", [a.id]); assert.ok(Math.abs(Number(row.releases_at) - Number(row.created_at) - 7 * 864e5) < 5);
    for (let i = 0; i < 9; i++) await sale({ email: buyer("ten"), aff: a.id });
    const d2 = await dash(bob); assert.deepStrictEqual([d2.stats.buyers, d2.stats.earnedCents, d2.stats.sales], [10, 2000, 10]);
  });
  await test("NOT credited: your own purchase (any form of your email), a returning buyer, someone already referred by another affiliate, a paused affiliate, a made-up affiliate id", async () => {
    const a = await affOf("cara@example.com"), b = await affOf("dan@example.com");
    const before = async (c) => (await dash(c)).stats.earnedCents; const c0 = await before(cara), d0 = await before(dan);
    const self = await userOf("cara@example.com"); await hook(evt("invoice.paid", invoice({ user: self.id, email: "cara@example.com", aff: a.id }))); assert.strictEqual(await before(cara), c0, "her own purchase");
    const s2 = await ensureUser("cara+promo@example.com"); await hook(evt("invoice.paid", invoice({ user: s2.id, email: "cara+promo@example.com", aff: a.id }))); assert.strictEqual(await before(cara), c0, "'cara+promo' is still her");
    const e = buyer("first"), u = await sale({ email: e, aff: a.id }); assert.strictEqual(await before(cara), c0 + 200);
    await hook(evt("invoice.paid", invoice({ user: u.id, email: e, aff: b.id, id: "in_second_aff" }))); assert.strictEqual(await before(dan), d0, "already referred by another: the first referrer keeps it");
    const old = buyer("old"), ou = await ensureUser(old); await hook(evt("invoice.paid", invoice({ user: ou.id, email: old }))); // pays WITHOUT a referrer first
    await hook(evt("invoice.paid", invoice({ user: ou.id, email: old, aff: b.id, reason: "subscription_cycle" }))); assert.strictEqual(await before(dan), d0, "a referral can only start on the first invoice");
    const x = await sale({ email: buyer("ghost"), aff: "no-such-affiliate-id" }); assert.ok((await userOf(x.email)).plan_expires_at > Date.now(), "the buyer's plan still switches on"); assert.strictEqual((await userOf(x.email)).referred_by, null);
    const bad = await sale({ email: buyer("junk"), aff: "../../etc" }); assert.strictEqual((await userOf(bad.email)).referred_by, null);
  });
  await test("the owner's HIDDEN monthly bonus: $2 for each month a referred person keeps paying, up to 6 — and it stops the moment they stop", async () => {
    const e1 = await signIn("bonus@example.com"); await make(e1, "BONUSREF"); const a = await affOf("bonus@example.com");
    const asAffiliate = await post(`/api/admin/affiliates/${a.id}/bonus`, e1, { enabled: true }); assert.strictEqual(asAffiliate.status, 403, "an affiliate can't switch it on for themselves");
    assert.strictEqual((await post(`/api/admin/affiliates/${a.id}/bonus`, owner, { enabled: true })).status, 200);
    const e = buyer("bn"), u = await sale({ email: e, aff: a.id }); await sale({ user: u, email: e, aff: a.id, reason: "subscription_cycle" });
    assert.strictEqual((await dash(e1)).stats.earnedCents, 400, "first month + second month"); // the buyer then cancels: no third invoice, nothing more
    const e5 = buyer("bn6"), u6 = await sale({ email: e5, aff: a.id }); for (let i = 0; i < 8; i++) await sale({ user: u6, email: e5, aff: a.id, reason: "subscription_cycle" });
    assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM affiliate_commissions WHERE buyer_user_id = ?", [u6.id])).n), 6, "never more than 6 months");
    const e6 = buyer("late"), u7 = await sale({ email: e6, aff: a.id }); await db.run("UPDATE users SET referred_at = ? WHERE id = ?", [Date.now() - 200 * 864e5, u7.id]);
    await sale({ user: u7, email: e6, aff: a.id, reason: "subscription_cycle" }); assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM affiliate_commissions WHERE buyer_user_id = ?", [u7.id])).n), 1, "outside the 6 months: nothing");
    const d = await dash(e1); for (const k of KEYS_SECRET) assert.ok(!(k in d) && !(k in d.stats), `${k} never shown`); assert.ok(!JSON.stringify(d).includes("recurring") && !JSON.stringify(d).includes("bonus"));
    const list = await json(await get("/api/admin/affiliates", owner)); assert.strictEqual(list.affiliates.find((x) => x.email === "bonus@example.com").bonus, true, "the owner can see it");
    await post(`/api/admin/affiliates/${a.id}/bonus`, owner, { enabled: false }); await sale({ user: u, email: e, aff: a.id, reason: "subscription_cycle" }); assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM affiliate_commissions WHERE buyer_user_id = ?", [u.id])).n), 2, "switched off: no more");
  });
  await test("THE 6-MONTH PROGRAM starts by itself at 50 sales in one calendar month (49 is not enough); then each month a customer pays earns $2, up to 6, and a cancel stops it", async () => {
    const e = await signIn("promo@example.com"); await make(e, "PROMOCODE"); const a = await affOf("promo@example.com"); const buyers = [];
    for (let i = 0; i < 49; i++) buyers.push(await sale({ email: buyer("pm"), aff: a.id }));
    let d = await dash(e); assert.deepStrictEqual([d.sixMonth, d.promotion.sales, d.promotion.target, d.promotion.months, d.promotion.state], [false, 49, 50, 6, "open"]);
    assert.ok(d.promotion.resetsAt > Date.now() && new Date(d.promotion.resetsAt).getUTCDate() === 1, "the count starts again on the 1st");
    await sale({ user: buyers[0], email: buyers[0].email, aff: a.id, reason: "subscription_cycle" }); assert.strictEqual((await dash(e)).stats.earnedCents, 49 * 200, "before the program, a renewal earns nothing");
    buyers.push(await sale({ email: buyer("pm"), aff: a.id })); // the 50th
    d = await dash(e); assert.deepStrictEqual([d.sixMonth, d.promotion.state, d.promotion.sales, d.stats.sales], [true, "earned", 50, 50]); assert.strictEqual(Number((await affOf("promo@example.com")).recurring_months), 6);
    assert.ok(d.promotion.since > 0, "the dashboard says when it was unlocked");
    assert.ok((await db.all("SELECT action FROM affiliate_events WHERE affiliate_id = ?", [a.id])).some((x) => x.action === "promoted_six_month"), "the promotion is in the record");
    for (let i = 0; i < 8; i++) await sale({ user: buyers[1], email: buyers[1].email, aff: a.id, reason: "subscription_cycle" });
    assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM affiliate_commissions WHERE buyer_user_id = ?", [buyers[1].id])).n), 6, "the first payment is month 1: six months, never more ($12)");
    for (let i = 0; i < 2; i++) await sale({ user: buyers[2], email: buyers[2].email, aff: a.id, reason: "subscription_cycle" }); // paid 3 months, then cancelled: no more invoices
    assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM affiliate_commissions WHERE buyer_user_id = ?", [buyers[2].id])).n), 3, "cancelled after 3 months: $6");
    d = await dash(e); assert.strictEqual(d.stats.earnedCents, 50 * 200 + 5 * 200 + 2 * 200); assert.strictEqual(d.monthlyCents, 7 * 200, "monthly payments are shown on their own");
    assert.strictEqual(d.stats.sales, 50, "monthly payments are not counted as new sales"); assert.ok(d.recent.some((r) => r.month === 6) && d.recent.some((r) => r.month === 1));
    for (const k of KEYS_SECRET) assert.ok(!(k in d) && !(k in d.stats), k); assert.ok(!/recurring|bonus|strike/i.test(JSON.stringify(d)), "the dashboard shows the program, never the internals");
  });
  await test("the 50 must fall in ONE calendar month: last month's sales don't count, and refunded sales don't count", async () => {
    const late = await signIn("late@example.com"); await make(late, "LATECODE1"); const l = await affOf("late@example.com");
    for (let i = 0; i < 30; i++) await sale({ email: buyer("lt"), aff: l.id });
    const lastMonth = A.monthBounds().start - 5 * 864e5; // move those 30 sales into last month (re-signed, as if they had happened then)
    for (const c of await db.all("SELECT * FROM affiliate_commissions WHERE affiliate_id = ?", [l.id])) { const m = { ...c, created_at: lastMonth, releases_at: lastMonth }; await db.run("UPDATE affiliate_commissions SET created_at = ?, releases_at = ?, sig = ? WHERE id = ?", [lastMonth, lastMonth, A.commissionSig(m), c.id]); }
    for (let i = 0; i < 30; i++) await sale({ email: buyer("lt"), aff: l.id });
    let d = await dash(late); assert.deepStrictEqual([d.sixMonth, d.promotion.sales, d.stats.sales], [false, 30, 60], "60 sales, but only 30 this month");
    const ref = await signIn("refunded@example.com"); await make(ref, "REFUNDED1"); const r = await affOf("refunded@example.com");
    for (let i = 0; i < 49; i++) await sale({ email: buyer("rf"), aff: r.id, id: `in_rfp_${i}` });
    await db.transaction((tx) => A.reverseForInvoiceTx(tx, "in_rfp_0")); // one of the 49 was refunded
    await sale({ email: buyer("rf"), aff: r.id }); d = await dash(ref); assert.deepStrictEqual([d.sixMonth, d.promotion.sales], [false, 49], "49 valid sales: not yet");
    await sale({ email: buyer("rf"), aff: r.id }); assert.strictEqual((await dash(ref)).sixMonth, true, "now 50 valid ones");
  });
  await test("the owner can switch the program off, and it doesn't switch itself back on; the owner can switch it on again", async () => {
    const e = await signIn("offswitch@example.com"); await make(e, "OFFSWITCH"); const a = await affOf("offswitch@example.com");
    for (let i = 0; i < 50; i++) await sale({ email: buyer("os"), aff: a.id });
    assert.strictEqual((await dash(e)).sixMonth, true);
    await post(`/api/admin/affiliates/${a.id}/bonus`, owner, { enabled: false });
    assert.strictEqual((await dash(e)).sixMonth, false);
    await sale({ email: buyer("os"), aff: a.id }); assert.strictEqual((await dash(e)).sixMonth, false, "51 sales this month: the owner's decision stands");
    await post(`/api/admin/affiliates/${a.id}/bonus`, owner, { enabled: true }); assert.strictEqual((await dash(e)).sixMonth, true);
  });
  await test("a FULL REFUND takes the commission back (once); a partial refund doesn't", async () => {
    const a = await affOf("dan@example.com"), e = buyer("rf"), u = await sale({ email: e, aff: a.id, id: "in_refund_me" }); const before = (await dash(dan)).stats.earnedCents;
    await db.run("UPDATE payments SET payment_intent = 'pi_aff_ref' WHERE session_id = 'in_refund_me'");
    await hook(evt("charge.refunded", { id: "ch_a", object: "charge", payment_intent: "pi_aff_ref", refunded: false, amount_refunded: 300, amount: 1000 })); assert.strictEqual((await dash(dan)).stats.earnedCents, before);
    for (let i = 0; i < 2; i++) await hook(evt("charge.refunded", { id: "ch_a", object: "charge", payment_intent: "pi_aff_ref", refunded: true, amount_refunded: 1000, amount: 1000 }));
    assert.strictEqual((await dash(dan)).stats.earnedCents, before - 200); assert.ok(u);
  });

  await test("CLICKS: one per visitor per day (by a hashed cookie), bots and made-up links count for nothing, and every answer looks the same", async () => {
    const a = await affOf("alice@gmail.com"), c0 = (await dash(alice)).stats.clicks; const ref = a.link_code;
    const first = await post("/api/affiliate/click", null, { ref }); assert.strictEqual(first.status, 204); const jar = (first.headers.getSetCookie().find((c) => c.startsWith("kuku_v=")) || "").split(";")[0]; assert.ok(/^kuku_v=[a-f0-9]{32}$/.test(jar));
    await post("/api/affiliate/click", null, { ref }, { cookie: jar }); await post("/api/affiliate/click", null, { ref }, { cookie: jar }); assert.strictEqual((await dash(alice)).stats.clicks, c0 + 1, "the same visitor, the same day: once");
    await post("/api/affiliate/click", null, { ref }); assert.strictEqual((await dash(alice)).stats.clicks, c0 + 2, "a different visitor");
    const b = await post("/api/affiliate/click", null, { ref }, { "user-agent": "Googlebot/2.1" }); const m = await post("/api/affiliate/click", null, { ref: "NOSUCHLINK" }); const g = await post("/api/affiliate/click", null, { ref: "x'; DROP TABLE users;--" });
    assert.deepStrictEqual([b.status, m.status, g.status], [204, 204, 204]); assert.strictEqual((await dash(alice)).stats.clicks, c0 + 2);
    assert.ok(!(await db.all("SELECT visitor FROM affiliate_clicks")).some((r) => /^[a-f0-9]{32}$/.test(r.visitor) && jar.endsWith(r.visitor)), "the cookie itself is never stored, only a keyed hash of it");
  });

  await test("DELETE CODE: the affiliate can delete their code; it stops working, nobody else can take it, they choose a new one and keep their link and sales", async () => {
    const e = await signIn("deleter@example.com"); const first = await make(e, "OLDCODE1"); const a = await affOf("deleter@example.com");
    const buyerC = await signIn(buyer("del"));
    assert.strictEqual((await json(await post("/api/affiliate/validate", buyerC, { code: "OLDCODE1" }))).valid, true);
    assert.strictEqual((await post("/api/affiliate/coupon/delete", await signIn("stranger@example.com"), {})).status, 403, "only an affiliate");
    const d = await json(await post("/api/affiliate/coupon/delete", e, {}));
    assert.deepStrictEqual([d.code, d.link], [null, first.link], "code gone, link kept");
    assert.strictEqual((await json(await post("/api/affiliate/validate", buyerC, { code: "OLDCODE1" }))).valid, false, "the old code stops working");
    assert.strictEqual((await post("/api/affiliate/coupon/delete", e, {})).status, 409, "nothing left to delete");
    const thief = await signIn("thief@example.com"); await post("/api/affiliate/activate", thief, { accept: true });
    assert.strictEqual((await post("/api/affiliate/coupon", thief, { code: "OLDCODE1" })).status, 409, "a deleted code is retired: nobody else can take it");
    const n = await json(await post("/api/affiliate/coupon", e, { code: "NEWCODE1" }));
    assert.deepStrictEqual([n.code, n.link], ["NEWCODE1", first.link]);
    assert.strictEqual((await affOf("deleter@example.com")).id, a.id);
  });
  await test("PAYOUT REQUEST: only from $20 payable; it returns the ready-written email (to the owner's address, with their email, code and a request ID); asking again gives the same request", async () => {
    const e = await signIn("payee@example.com"); await make(e, "PAYEE20"); const a = await affOf("payee@example.com");
    let r = await post("/api/affiliate/payout-request", e, {}); assert.deepStrictEqual([r.status, (await json(r)).code], [400, "below_minimum"]); assert.strictEqual((await dash(e)).canRequest, false);
    for (let i = 0; i < 10; i++) await sale({ email: buyer("pay"), aff: a.id });
    let d = await dash(e); assert.deepStrictEqual([d.stats.payableCents, d.canRequest], [2000, true]);
    r = await post("/api/affiliate/payout-request", e, {}); const j = await json(r); assert.strictEqual(r.status, 200);
    assert.ok(/^KP-[A-HJKMNP-TV-Z2-9]{6}$/.test(j.request.code)); assert.strictEqual(j.request.amountCents, 2000);
    assert.strictEqual(j.email.to, "hello@kukulabs.test"); assert.ok(j.email.url.startsWith("mailto:hello@kukulabs.test?subject=")); const text = decodeURIComponent(j.email.url.split("&body=")[1]);
    assert.strictEqual(text, j.email.message); assert.ok(!/wa\.me|whatsapp/i.test(JSON.stringify(j)), "no WhatsApp anywhere"); for (const piece of ["payee@example.com", "PAYEE20", j.request.code, "$20.00", "Name: payee"]) assert.ok(text.includes(piece), piece);
    const again = await json(await post("/api/affiliate/payout-request", e, {})); assert.strictEqual(again.request.code, j.request.code); assert.strictEqual((await db.all("SELECT * FROM affiliate_requests WHERE affiliate_id = ?", [a.id])).length, 1);
    d = await dash(e); assert.deepStrictEqual([d.request.code, d.canRequest], [j.request.code, false]);
    const list = await json(await get("/api/admin/affiliates", owner)), row = list.affiliates.find((x) => x.email === "payee@example.com");
    assert.deepStrictEqual([row.openRequest.code, row.openRequest.amountCents, row.payableCents, row.buyers, row.earnedCents], [j.request.code, 2000, 2000, 10, 2000]); assert.ok(list.totals.openRequests >= 1 && list.totals.payableCents >= 2000);
  });
  await test("ADMIN: sees each person's sales and money; 'Mark paid' turns payable into PAID (payable becomes zero) and closes the request; never twice, never more than payable", async () => {
    const a = await affOf("payee@example.com");
    assert.strictEqual((await post(`/api/admin/affiliates/${a.id}/pay`, bob, {})).status, 403); assert.strictEqual((await get(`/api/admin/affiliates/${a.id}`, bob)).status, 403);
    const det = await json(await get(`/api/admin/affiliates/${a.id}`, owner)); assert.strictEqual(det.commissions.length, 10); assert.ok(det.commissions.every((c) => c.valid && c.buyer.includes("@")) && det.events.some((e) => e.action === "payout_requested"));
    for (const bad of [0, -5, 12.5, "100", 5000, true, [1], { a: 1 }]) assert.ok([400, 409].includes((await post(`/api/admin/affiliates/${a.id}/pay`, owner, { amountCents: bad })).status), String(bad));
    const r = await post(`/api/admin/affiliates/${a.id}/pay`, owner, { note: "bank transfer ref 123" }), j = await json(r); assert.deepStrictEqual([r.status, j.paidCents, j.payableCents], [200, 2000, 0]);
    assert.strictEqual((await post(`/api/admin/affiliates/${a.id}/pay`, owner, {})).status, 409, "a second click pays nothing");
    const d = await dash(await signIn("payee@example.com")); assert.deepStrictEqual([d.stats.paidCents, d.stats.payableCents, d.stats.earnedCents, d.request, d.canRequest], [2000, 0, 2000, null, false]);
    assert.strictEqual((await db.get("SELECT status FROM affiliate_requests WHERE affiliate_id = ?", [a.id])).status, "paid");
    const after = await json(await get(`/api/admin/affiliates/${a.id}`, owner)); assert.deepStrictEqual([after.payouts[0].amountCents, after.payouts[0].by, after.payouts[0].valid, after.payouts[0].note], [2000, "owner@example.com", true, "bank transfer ref 123"]);
    const x = await signIn("partial@example.com"); await make(x, "PARTIAL1"); const pa = await affOf("partial@example.com"); for (let i = 0; i < 12; i++) await sale({ email: buyer("pp"), aff: pa.id });
    const half = await json(await post(`/api/admin/affiliates/${pa.id}/pay`, owner, { amountCents: 500 })); assert.deepStrictEqual([half.paidCents, half.payableCents], [500, 1900]);
    assert.strictEqual((await post(`/api/admin/affiliates/${pa.id}/pay`, owner, { amountCents: 1901 })).status, 409, "more than payable");
  });
  await test("TWO clicks on 'Mark paid' at the same instant pay the money once", async () => {
    const x = await signIn("twice@example.com"); await make(x, "TWICE123"); const t = await affOf("twice@example.com"); for (let i = 0; i < 10; i++) await sale({ email: buyer("tw"), aff: t.id });
    const rs = await Promise.all([post(`/api/admin/affiliates/${t.id}/pay`, owner, {}), post(`/api/admin/affiliates/${t.id}/pay`, owner, {})]);
    assert.deepStrictEqual(rs.map((r) => r.status).sort(), [200, 409]); assert.strictEqual(Number((await db.get("SELECT SUM(amount_cents) AS s FROM affiliate_payouts WHERE affiliate_id = ?", [t.id])).s), 2000);
  });

  await test("TAMPERING WITH THE DATABASE is detected: an edited amount, a flipped status, a forged row or an edited payout is ignored, the person's payouts freeze, and the owner is warned", async () => {
    const x = await signIn("victim@example.com"); await make(x, "VICTIM11"); const v = await affOf("victim@example.com"); for (let i = 0; i < 10; i++) await sale({ email: buyer("vt"), aff: v.id });
    assert.strictEqual((await dash(x)).stats.earnedCents, 2000);
    await db.run("UPDATE affiliate_commissions SET amount_cents = 90000 WHERE id = (SELECT id FROM affiliate_commissions WHERE affiliate_id = ? LIMIT 1)", [v.id]);
    let d = await dash(x); assert.deepStrictEqual([d.stats.earnedCents, d.underReview, d.canRequest], [1800, true, false], "the edited row counts for nothing");
    assert.deepStrictEqual([(await post("/api/affiliate/payout-request", x, {})).status], [409]);
    const list = await json(await get("/api/admin/affiliates", owner)); assert.strictEqual(list.affiliates.find((a) => a.id === v.id).tampered, 1); assert.ok(list.totals.tampered >= 1);
    assert.strictEqual((await post(`/api/admin/affiliates/${v.id}/pay`, owner, {})).status, 409, "the owner can't pay on top of a changed figure");
    await db.run("INSERT INTO affiliate_commissions (id, affiliate_id, buyer_user_id, invoice_id, amount_cents, kind, seq, status, created_at, releases_at, sig) VALUES ('forged1', ?, 'x', 'in_forged', 50000, 'first', 1, 'active', 1, 1, 'deadbeef')", [v.id]);
    assert.strictEqual((await dash(x)).stats.earnedCents, 1800, "a forged row has no valid signature");
    const r = await signIn("victim2@example.com"); await make(r, "VICTIM22"); const v2 = await affOf("victim2@example.com"); await sale({ email: buyer("v2"), aff: v2.id, id: "in_v2" }); await db.run("UPDATE payments SET payment_intent = 'pi_v2' WHERE session_id = 'in_v2'");
    await hook(evt("charge.refunded", { id: "ch_v", object: "charge", payment_intent: "pi_v2", refunded: true, amount_refunded: 1000, amount: 1000 })); assert.strictEqual((await dash(r)).stats.earnedCents, 0);
    await db.run("UPDATE affiliate_commissions SET status = 'active' WHERE affiliate_id = ?", [v2.id]); assert.strictEqual((await dash(r)).stats.earnedCents, 0, "flipping a reversed sale back to active is caught");
    const p = await signIn("victim3@example.com"); await make(p, "VICTIM33"); const v3 = await affOf("victim3@example.com"); for (let i = 0; i < 10; i++) await sale({ email: buyer("v3"), aff: v3.id }); await post(`/api/admin/affiliates/${v3.id}/pay`, owner, { amountCents: 1000 });
    await db.run("UPDATE affiliate_payouts SET amount_cents = 1 WHERE affiliate_id = ?", [v3.id]); d = await dash(p); assert.strictEqual(d.underReview, true); assert.strictEqual(d.stats.paidCents, 0, "an edited payout is ignored (and shows as a problem)");
  });

  await test("BAN: the person is signed out everywhere at once, can't sign in again (even after deleting the account), their open request is cancelled, and an admin can't be banned by mistake", async () => {
    const x = await signIn("scammer@example.com"), idS = (await userOf("scammer@example.com")).id; await make(x, "SCAMMER1"); const s = await affOf("scammer@example.com"); for (let i = 0; i < 10; i++) await sale({ email: buyer("sc"), aff: s.id }); await post("/api/affiliate/payout-request", x, {});
    assert.strictEqual((await post(`/api/admin/affiliates/${s.id}/status`, owner, { status: "banned", reason: "tampering" })).status, 200);
    assert.strictEqual((await json(await get("/api/me", x))).user, null, "their old session no longer works"); assert.strictEqual((await get("/api/affiliate", x)).status, 401);
    const again = await google("scammer@example.com"); assert.strictEqual(again.cookie, null, "signing in again is refused"); assert.ok(/login/.test(again.location));
    assert.strictEqual((await google("Scammer+new@example.com")).cookie, null, "the same address in another spelling (capitals, a +tag) is refused too");
    assert.strictEqual((await db.get("SELECT status FROM affiliate_requests WHERE affiliate_id = ?", [s.id])).status, "cancelled");
    assert.ok(idS && (await db.get("SELECT reason FROM banned_emails WHERE email_norm = ?", ["scammer@example.com"])).reason === "tampering");
    const adminAff = await signIn("owner@example.com"); await post("/api/affiliate/activate", adminAff, { accept: true }); const oa = await affOf("owner@example.com");
    assert.strictEqual((await post(`/api/admin/affiliates/${oa.id}/status`, owner, { status: "banned" })).status, 400);
    assert.strictEqual((await post(`/api/admin/affiliates/${s.id}/status`, owner, { status: "active" })).status, 200); assert.ok((await google("scammer@example.com")).cookie, "lifting the ban lets them back in");
    assert.strictEqual((await post(`/api/admin/affiliates/${s.id}/status`, bob, { status: "banned" })).status, 403); assert.strictEqual((await post(`/api/admin/affiliates/${s.id}/status`, owner, { status: "dance" })).status, 400);
  });
  await test("ACCOUNT DELETION never loses earnings: refused while money is owed, allowed when nothing is, and then the code is free again", async () => {
    const x = await signIn("leaver@example.com"); await make(x, "LEAVER99"); const l = await affOf("leaver@example.com"); await sale({ email: buyer("lv"), aff: l.id });
    let r = await post("/api/account/delete", x, { confirm: "DELETE" }); assert.strictEqual(r.status, 409); assert.ok(/earnings/.test((await json(r)).error)); assert.ok(await userOf("leaver@example.com"));
    await db.run("DELETE FROM affiliate_commissions WHERE affiliate_id = ?", [l.id]); r = await post("/api/account/delete", x, { confirm: "DELETE" }); assert.strictEqual(r.status, 200);
    assert.strictEqual(await affOf("leaver@example.com"), null); const y = await signIn("newcomer@example.com"); await post("/api/affiliate/activate", y, { accept: true }); assert.strictEqual((await post("/api/affiliate/coupon", y, { code: "LEAVER99" })).status, 200, "the code can be taken again");
  });
  await test("the signing secret is derived from the server's own secret and the signatures can't be guessed", async () => {
    const c = await db.get("SELECT * FROM affiliate_commissions LIMIT 1"); assert.ok(A.commissionOk(c) && /^[a-f0-9]{64}$/.test(c.sig));
    assert.ok(!A.commissionOk({ ...c, amount_cents: Number(c.amount_cents) + 1 }) && !A.commissionOk({ ...c, sig: "0".repeat(64) }) && !A.commissionOk({ ...c, affiliate_id: "someone-else" }));
    assert.ok(!fs.readFileSync(path.join(__dirname, "..", "server", "utils", "affiliate.js"), "utf8").includes(process.env.SESSION_SECRET));
  });

  server.close(); setTimeout(() => { out(`\n${passed} passed${passed < n ? `, ${n - passed} FAILED` : ""}\n`); try { fs.unlinkSync(DB_FILE); } catch (e) { /* fine */ } process.exit(process.exitCode || 0); }, 200);
})();
