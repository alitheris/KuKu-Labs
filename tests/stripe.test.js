// tests/stripe.test.js — subscribing with Stripe: the plan switches on, renews, can be cancelled, and never on a wrong payment.
//   Stripe's API is stood in for (no network, no real key). Webhooks are signed with a real HMAC, so the signature check is genuine.
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const assert = require("assert");

const PORT = 4319;
const KEY = ["sk", "test", "THISISAFAKEKEYFORTESTSONLY0123456789"].join("_"); // built at run time so secret scanners never see a key-shaped string in the file
const WHSEC = ["whsec", "thisisafakewebhooksecretfortests0123456789"].join("_");
const DB_FILE = path.join(os.tmpdir(), `kuku-stripe-${Date.now()}.db`);
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE, GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", ADMIN_EMAILS: "owner@example.com" });
const realFetch = global.fetch; let profile = null;
const calls = []; const coupons = new Map(); const subs = new Map(); const sessionsById = new Map(); let seq = 0; let mode = "ok";
global.fetch = async (url, o = {}) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }));
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile));
  if (!u.startsWith("https://api.stripe.com/")) return realFetch(url, o);
  const form = Object.fromEntries(new URLSearchParams(String(o.body || "")));
  calls.push({ method: o.method, url: u, form });
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
  if (mode === "error") return json({ error: { type: "api_error", message: `Stripe is down (key ${KEY} must never be echoed)` } }, 500);
  if (o.method === "POST" && u.endsWith("/v1/checkout/sessions")) {
    if (mode === "brandfail" && form["branding_settings[logo][url]"]) return json({ error: { type: "invalid_request_error", message: "Invalid branding_settings[logo][url]: couldn't fetch the image" } }, 400);
    const id = `cs_test_created${++seq}AbCdEfGhIj`; return json({ id, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${id}` });
  }
  let m = /\/v1\/checkout\/sessions\/(cs_[A-Za-z0-9_]+)/.exec(u);
  if (m) { if (!sessionsById.has(m[1])) return json({ error: { type: "invalid_request_error", message: "No such session" } }, 404); const s = { ...sessionsById.get(m[1]) }; if (mode === "noinvoices" && /expand/.test(u)) return json({ error: { type: "invalid_request_error", message: "permission" } }, 403); if (!/expand/.test(u) && s.invoice && typeof s.invoice === "object") s.invoice = s.invoice.id; return json(s); }
  m = /\/v1\/subscriptions\/(sub_[A-Za-z0-9_]+)/.exec(u);
  if (m) {
    const sub = subs.get(m[1]);
    if (mode === "permission") return json({ error: { type: "invalid_request_error", message: "The provided key does not have the required permissions" } }, 403);
    if (!sub) return json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such subscription" } }, 404);
    if (o.method === "DELETE") { sub.status = "canceled"; sub.ended_at = Math.floor(Date.now() / 1000); return json(sub); }
    if (o.method === "POST") { sub.cancel_at_period_end = form.cancel_at_period_end === "true"; return json(sub); }
    return json(sub);
  }
  if (o.method === "POST" && /\/v1\/coupons$/.test(u)) { const id = `cp_owner${++seq}`; coupons.set(id, form); return json({ id, object: "coupon", ...form }); }
  m = /\/v1\/coupons\/([A-Za-z0-9_]+)/.exec(u);
  if (m && o.method === "DELETE") { if (!coupons.has(m[1])) return json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such coupon" } }, 404); coupons.delete(m[1]); return json({ id: m[1], object: "coupon", deleted: true }); }
  if (/\/v1\/invoice_payments/.test(u)) return json({ object: "list", has_more: false, data: [{ object: "invoice_payment", invoice: calls.invoiceForRefund || "in_unknown", status: "paid" }] });
  return json({ error: { type: "invalid_request_error", message: "unexpected call " + u } }, 404);
};
const errors = []; console.error = (...a) => { errors.push(a.join(" ")); };
const origLog = console.log; const out = (...a) => origLog(...a); console.log = () => {};

const app = require("../server/app"); const db = require("../server/db"); const { addMonths } = require("../server/utils/config");
const B = `http://localhost:${PORT}`; let n = 0, passed = 0;
async function signIn(email) {
  profile = { sub: "g-" + email, email, name: "Tester", email_verified: true };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual" }); const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc } });
  return cb.headers.getSetCookie().find((c) => c.startsWith("kuku_session=")).split(";")[0];
}
const post = (p, cookie, body) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", cookie, origin: B }, body: JSON.stringify(body || {}) });
const get = (p, cookie) => fetch(B + p, { headers: { cookie } });
const userOf = (email) => db.get("SELECT * FROM users WHERE email = ?", [email]);
const setPlan = (email, ts) => db.run("UPDATE users SET plan_expires_at = ? WHERE email = ?", [ts, email]);
const reset = (email) => db.run("UPDATE users SET plan_expires_at = 0, stripe_customer_id = NULL, stripe_subscription_id = NULL, sub_status = NULL, sub_plan = NULL, sub_cancel_at_period_end = 0, sub_renews_at = NULL WHERE email = ?", [email]);
const near = (a, b, ms = 8000) => Math.abs(a - b) <= ms;
const me = async (cookie) => (await (await get("/api/me", cookie)).json());

// ---- Stripe's messages: built and signed exactly as Stripe does
const evt = (type, object) => ({ id: `evt_${++seq}`, object: "event", type, api_version: "2026-09-30.endive", created: Math.floor(Date.now() / 1000), livemode: false, data: { object } });
const meta = (o) => ({ app: "kuku-labs", user_id: o.user, plan: o.plan || "monthly", months: o.plan === "yearly" ? "12" : "1" });
const invoice = (o) => ({ id: o.id || `in_test${++seq}`, object: "invoice", status: o.status || "paid", amount_paid: o.paid == null ? 1000 : o.paid, subtotal: o.subtotal == null ? (o.paid == null ? 1000 : o.paid) : o.subtotal, currency: o.currency || "usd", customer: o.customer || "cus_test1", customer_email: o.email || null, billing_reason: o.reason || "subscription_create", livemode: false,
  lines: { data: [{ period: { start: Math.floor(Date.now() / 1000), end: Math.floor(addMonths(Date.now(), o.plan === "yearly" ? 12 : 1) / 1000) } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: o.sub || "sub_test1", metadata: o.meta === undefined ? meta(o) : o.meta } }, payment_intent: o.pi || null });
const subscription = (o) => ({ id: o.id || "sub_test1", object: "subscription", status: o.status || "active", cancel_at_period_end: !!o.cancel, customer: "cus_test1", metadata: meta(o), items: { data: [{ current_period_end: Math.floor(addMonths(Date.now(), 1) / 1000) }] }, ended_at: o.endedAt || null });
const checkoutSub = (o) => ({ id: o.id || `cs_test_sub${++seq}AbCdEfGhIj`, object: "checkout.session", mode: "subscription", status: "complete", payment_status: "paid", client_reference_id: o.user, customer: "cus_test1", subscription: o.sub || "sub_test1", metadata: meta(o), invoice: o.invoice || null });
const signedHeader = (payload, secret = WHSEC, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
const hook = (obj, { secret = WHSEC, raw, header } = {}) => { const payload = raw || JSON.stringify(obj); const h = { "content-type": "application/json" }; if (header !== null) h["stripe-signature"] = header === undefined ? signedHeader(payload, secret) : header; return fetch(B + "/api/stripe/webhook", { method: "POST", headers: h, body: payload }); };
async function test(name, fn) { try { await fn(); passed++; out(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; out(`  ✗ ${name}\n    ${e.message}`); } n++; }

(async () => {
  const server = app.listen(PORT); await db.ensureSchema();
  out("\nStripe subscription tests\n");
  const free = await signIn("free@example.com"), idFree = (await userOf("free@example.com")).id;
  const sam = await signIn("sam@example.com"), idSam = (await userOf("sam@example.com")).id;
  const stranger = await signIn("stranger@example.com"), idStranger = (await userOf("stranger@example.com")).id;
  const owner = await signIn("owner@example.com");
  const setEnv = (on) => { if (on) Object.assign(process.env, { STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: WHSEC }); else { delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_WEBHOOK_SECRET; } };
  setEnv(false);

  await test("payments are off until BOTH the key and the webhook secret are set (and the site says so, without showing either)", async () => {
    const on = async () => (await me(free)).config.paymentsEnabled;
    assert.strictEqual(await on(), false);
    process.env.STRIPE_SECRET_KEY = KEY; assert.strictEqual(await on(), false, "a key alone is not enough: a payment couldn't be switched on afterwards");
    process.env.STRIPE_WEBHOOK_SECRET = WHSEC; assert.strictEqual(await on(), true);
    const check = await (await fetch(B + "/api/setup-check")).text();
    assert.ok(/"paymentsEnabled":true/.test(check) && !check.includes(KEY) && !check.includes(WHSEC) && !/sk_test|whsec_/.test(check));
    setEnv(false);
  });
  await test("starting a checkout needs a signed-in person, and says so plainly when payments aren't set up", async () => {
    assert.strictEqual((await fetch(B + "/api/stripe/checkout", { method: "POST", headers: { "content-type": "application/json", origin: B }, body: "{}" })).status, 401);
    const r = await post("/api/stripe/checkout", free); assert.strictEqual(r.status, 503); assert.strictEqual((await r.json()).code, "unavailable");
    assert.strictEqual(calls.length, 0, "nothing was sent to Stripe");
  });

  setEnv(true);
  await test("MONTHLY checkout: a subscription, $10 every month; the page shows only “Basic plan”; the server sets everything", async () => {
    calls.length = 0;
    const r = await post("/api/stripe/checkout", free, { amount: 1, priceId: "price_cheap", months: 99, mode: "payment", metadata: { app: "x" } }), j = await r.json();
    assert.strictEqual(r.status, 200); assert.ok(/^https:\/\/checkout\.stripe\.com\//.test(j.url));
    const f = calls[0].form;
    assert.deepStrictEqual([f.mode, f["line_items[0][price_data][unit_amount]"], f["line_items[0][price_data][currency]"], f["line_items[0][price_data][recurring][interval]"], f["line_items[0][quantity]"]], ["subscription", "1000", "usd", "month", "1"]);
    assert.strictEqual(f["line_items[0][price_data][product_data][name]"], "Basic plan");
    assert.ok(!Object.keys(f).some((k) => /description/.test(k)), "no extra wording on the checkout page: just the plan name");
    assert.ok(!f["line_items[0][price]"], "the browser's price id is ignored");
    assert.deepStrictEqual([f.client_reference_id, f.customer_email, f["metadata[app]"], f["metadata[user_id]"], f["metadata[plan]"]], [idFree, "free@example.com", "kuku-labs", idFree, "monthly"]);
    assert.deepStrictEqual([f["subscription_data[metadata][app]"], f["subscription_data[metadata][user_id]"], f["subscription_data[metadata][plan]"]], ["kuku-labs", idFree, "monthly"], "every renewal invoice will say whose plan it is");
    assert.ok(!Object.keys(f).some((k) => k.startsWith("payment_intent_data")), "payment_intent_data is for one-time payments only");
    assert.strictEqual(f.submit_type, "subscribe");
    assert.ok(/^kuku-monthly-plan-[a-z]{8}$/.test(f.integration_identifier));
    assert.ok(f.success_url.startsWith(`${B}/#/account?paid=1&session_id=`) && f.success_url.includes("{CHECKOUT_SESSION_ID}") && f.cancel_url === `${B}/#/account?canceled=1`);
  });
  await test("YEARLY checkout: $100 every year, named “Basic plan (yearly)”", async () => {
    calls.length = 0;
    const r = await post("/api/stripe/checkout", free, { plan: "yearly", amount: 1 }); assert.strictEqual(r.status, 200);
    const f = calls[0].form;
    assert.deepStrictEqual([f.mode, f["line_items[0][price_data][unit_amount]"], f["line_items[0][price_data][recurring][interval]"], f["line_items[0][price_data][product_data][name]"], f["metadata[plan]"], f["subscription_data[metadata][plan]"]], ["subscription", "10000", "year", "Basic plan (yearly)", "yearly", "yearly"]);
    assert.ok(/^kuku-yearly-plan-[a-z]{8}$/.test(f.integration_identifier));
  });
  await test("each plan can use its own recurring Price from Stripe (STRIPE_PRICE_ID / STRIPE_PRICE_ID_YEARLY)", async () => {
    process.env.STRIPE_PRICE_ID = "price_1Month"; process.env.STRIPE_PRICE_ID_YEARLY = "price_1Year"; calls.length = 0;
    await post("/api/stripe/checkout", free, { plan: "monthly" }); await post("/api/stripe/checkout", free, { plan: "yearly" });
    assert.deepStrictEqual([calls[0].form["line_items[0][price]"], calls[1].form["line_items[0][price]"], calls[0].form["line_items[0][price_data][unit_amount]"]], ["price_1Month", "price_1Year", undefined]);
    delete process.env.STRIPE_PRICE_ID; delete process.env.STRIPE_PRICE_ID_YEARLY;
  });
  await test("only the four real plans can be bought: made-up names and tricks are refused before Stripe is contacted", async () => {
    calls.length = 0;
    for (const plan of ["pro", "pro_yearly ", "yearly ", "YEARLY", "__proto__", "constructor", "toString", "monthly,yearly", 12]) {
      const r = await post("/api/stripe/checkout", free, { plan }); assert.deepStrictEqual([r.status, (await r.json()).code], [400, "bad_plan"], String(plan));
    }
    assert.strictEqual(calls.length, 0);
  });
  await test("on a real (https) site the checkout page is branded: your logo and icon, white, black pill button, no purple", async () => {
    const saved = process.env.APP_URL; process.env.APP_URL = "https://kukulabs.online"; calls.length = 0;
    try {
      assert.strictEqual((await post("/api/stripe/checkout", free)).status, 200);
      const f = calls[0].form;
      assert.deepStrictEqual([f["branding_settings[display_name]"], f["branding_settings[logo][type]"], f["branding_settings[logo][url]"], f["branding_settings[icon][type]"], f["branding_settings[icon][url]"]], ["KUKU Labs", "url", "https://kukulabs.online/assets/brand/kuku-logo.png", "url", "https://kukulabs.online/assets/brand/kuku-icon.png"]);
      assert.deepStrictEqual([f["branding_settings[background_color]"], f["branding_settings[button_color]"], f["branding_settings[border_style]"], f["branding_settings[font_family]"]], ["#ffffff", "#1d1d1f", "pill", "inter"]);
    } finally { process.env.APP_URL = saved; }
  });
  await test("the two logo files Stripe will fetch exist, are PNG, under 512 KB and at least 128 px", async () => {
    for (const [f, minW, minH] of [["kuku-logo.png", 128, 128], ["kuku-icon.png", 128, 128]]) {
      const b = fs.readFileSync(path.join(__dirname, "..", "public", "assets", "brand", f));
      assert.deepStrictEqual([...b.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], f + " is a PNG");
      assert.ok(b.length < 512 * 1024, f + " is small enough");
      assert.ok(b.readUInt32BE(16) >= minW && b.readUInt32BE(20) >= minH, f + " is big enough");
    }
  });
  await test("if Stripe can't use the logo, the checkout still opens (just without the branding); on plain http no branding is sent at all", async () => {
    const saved = process.env.APP_URL; process.env.APP_URL = "https://kukulabs.online"; mode = "brandfail"; calls.length = 0;
    try {
      const r = await post("/api/stripe/checkout", free); assert.strictEqual(r.status, 200);
      assert.strictEqual(calls.length, 2); assert.ok(calls[0].form["branding_settings[logo][url]"] && !calls[1].form["branding_settings[logo][url]"] && calls[1].form.mode === "subscription");
    } finally { process.env.APP_URL = saved; mode = "ok"; }
    calls.length = 0; await post("/api/stripe/checkout", free); assert.ok(!Object.keys(calls[0].form).some((k) => k.startsWith("branding_settings")));
  });
  await test("when Stripe has a problem, the person gets a plain message and no secret leaks", async () => {
    mode = "error"; errors.length = 0;
    const r = await post("/api/stripe/checkout", free), t = await r.text();
    assert.strictEqual(r.status, 502); assert.ok(!t.includes(KEY) && !/sk_test/.test(t)); assert.ok(!errors.join("\n").includes(KEY), "the key is not in the log either");
    mode = "ok";
  });

  await test("webhooks: a missing, wrong, forged or stale signature is refused, and nothing changes", async () => {
    await reset("sam@example.com");
    const body = evt("invoice.paid", invoice({ user: idSam, email: "sam@example.com" }));
    assert.strictEqual((await hook(body, { header: null })).status, 400, "no signature at all");
    assert.strictEqual((await hook(body, { header: "t=1,v1=deadbeef" })).status, 400, "a made-up signature");
    assert.strictEqual((await hook(body, { secret: "whsec_someone_elses_secret" })).status, 400);
    const p = JSON.stringify(body); assert.strictEqual((await hook(null, { raw: p, header: signedHeader(p, WHSEC, Math.floor(Date.now() / 1000) - 3600) })).status, 400, "a replayed old message is refused");
    assert.strictEqual((await hook(null, { raw: p + " ", header: signedHeader(p) })).status, 400, "an altered body is refused");
    assert.strictEqual((await userOf("sam@example.com")).plan_expires_at || 0, 0);
  });

  await test("the checkout finishing only LINKS the subscription to the person; the plan switches on with the PAID INVOICE", async () => {
    await reset("sam@example.com");
    assert.strictEqual((await hook(evt("checkout.session.completed", checkoutSub({ user: idSam })))).status, 200);
    const u = await userOf("sam@example.com");
    assert.deepStrictEqual([u.stripe_customer_id, u.stripe_subscription_id, u.sub_plan, u.sub_status, u.plan_expires_at || 0], ["cus_test1", "sub_test1", "monthly", "active", 0]);
  });
  await test("the FIRST paid invoice switches the plan on to the same date next month (no extra days), once, however often Stripe repeats it", async () => {
    await reset("sam@example.com"); const inv = invoice({ user: idSam, email: "sam@example.com", pi: "pi_first" });
    for (let i = 0; i < 3; i++) assert.strictEqual((await hook(evt("invoice.paid", inv))).status, 200);
    const u = await userOf("sam@example.com"), want = addMonths(Date.now(), 1);
    assert.ok(near(u.plan_expires_at, want), "exactly a month"); assert.deepStrictEqual([u.sub_status, u.sub_plan, u.stripe_subscription_id], ["active", "monthly", "sub_test1"]);
    assert.ok(u.sub_renews_at > Date.now() && near(u.sub_renews_at, addMonths(Date.now(), 1), 20000), "the renewal date is the end of the paid period");
    const rows = await db.all("SELECT * FROM payments WHERE session_id = ?", [inv.id]); assert.strictEqual(rows.length, 1); assert.deepStrictEqual([rows[0].status, rows[0].amount, rows[0].months, rows[0].payment_intent], ["paid", 1000, 1, "pi_first"]);
    const a = await db.all("SELECT action FROM activations WHERE user_id = ?", [idSam]); assert.deepStrictEqual(a.map((x) => x.action), ["stripe_payment"], "one audit line");
    const m = (await me(sam)).plan; assert.ok(m.active && m.subscription && m.subscription.live && m.subscription.plan === "monthly" && m.subscription.cancelAtPeriodEnd === false && m.subscription.renewsAt === u.sub_renews_at);
  });
  await test("a RENEWAL adds one more period from the old date (even when it is paid a little late); a yearly one adds twelve months", async () => {
    const before = (await userOf("sam@example.com")).plan_expires_at;
    await hook(evt("invoice.paid", invoice({ user: idSam, reason: "subscription_cycle" })));
    const after = (await userOf("sam@example.com")).plan_expires_at; assert.ok(near(after, addMonths(before, 1), 2000), "exactly one more month");
    assert.deepStrictEqual((await db.all("SELECT action FROM activations WHERE user_id = ? ORDER BY created_at", [idSam])).map((x) => x.action).slice(-1), ["stripe_renewal"]);
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam, plan: "yearly", paid: 10000 })));
    const y = await userOf("sam@example.com"); assert.ok(near(y.plan_expires_at, addMonths(Date.now(), 12)) && y.sub_plan === "yearly");
  });
  await test("a plan that had already ended starts from today, not from the past", async () => {
    await reset("sam@example.com"); await setPlan("sam@example.com", Date.now() - 40 * 864e5);
    await hook(evt("invoice.paid", invoice({ user: idSam, reason: "subscription_cycle" })));
    assert.ok(near((await userOf("sam@example.com")).plan_expires_at, addMonths(Date.now(), 1)));
  });
  await test("REAL-MONEY SAFETY: a payment that doesn't match the plan's price (wrong amount, plan or currency) switches nothing on — it is recorded for review", async () => {
    await reset("sam@example.com"); errors.length = 0;
    const wrongAmount = invoice({ user: idSam, plan: "yearly", paid: 1000 }); // a "yearly" subscription that only charged $10
    const unknownPlan = invoice({ user: idSam, meta: { app: "kuku-labs", user_id: idSam, plan: "pro" } });
    const wrongCurrency = invoice({ user: idSam, currency: "pkr" });
    for (const i of [wrongAmount, unknownPlan, wrongCurrency]) assert.strictEqual((await hook(evt("invoice.paid", i))).status, 200, "Stripe is told it was received (no endless retries)");
    assert.strictEqual((await userOf("sam@example.com")).plan_expires_at || 0, 0, "nothing was switched on");
    assert.deepStrictEqual((await db.all("SELECT status FROM payments WHERE session_id IN (?, ?, ?)", [wrongAmount.id, unknownPlan.id, wrongCurrency.id])).map((r) => r.status), ["review", "review", "review"]);
    assert.ok(errors.join("\n").includes("PAYMENT NEEDS REVIEW"), "and it says so, loudly, in the server log");
  });
  await test("tax doesn't get in the way (the price is checked before tax), and the length comes from the plan — never from the message", async () => {
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam, paid: 1190, subtotal: 1000 })));
    assert.ok(near((await userOf("sam@example.com")).plan_expires_at, addMonths(Date.now(), 1)), "a taxed monthly payment still gives one month");
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam, meta: { app: "kuku-labs", user_id: idSam, plan: "monthly", months: "12" } })));
    assert.ok(near((await userOf("sam@example.com")).plan_expires_at, addMonths(Date.now(), 1)), "the message claims 12 months for a $10 plan: still one");
  });
  await test("invoices that aren't ours, free or unpaid are ignored; one without our tag is checked with Stripe first", async () => {
    await reset("sam@example.com"); calls.length = 0;
    subs.set("sub_other", { id: "sub_other", object: "subscription", status: "active", metadata: {} });
    const ignored = [invoice({ user: idSam, meta: { user_id: idSam, plan: "monthly" }, sub: "sub_other" }), invoice({ user: idSam, sub: "sub_other", meta: {} }), invoice({ user: idSam, paid: 0 }), invoice({ user: idSam, status: "open" }), { ...invoice({ user: idSam }), parent: null }];
    for (const i of ignored) await hook(evt("invoice.paid", i)); // (the first two: someone else's subscription in a shared account: no tag, and Stripe's copy has none either)
    assert.strictEqual((await db.all(`SELECT * FROM payments WHERE session_id IN (${ignored.map(() => "?").join(",")})`, ignored.map((i) => i.id))).length, 0, "none of them left a record"); assert.strictEqual((await userOf("sam@example.com")).plan_expires_at || 0, 0);
    subs.set("sub_test1", { id: "sub_test1", object: "subscription", status: "active", cancel_at_period_end: false, metadata: meta({ user: idSam }), items: { data: [{ current_period_end: Math.floor(addMonths(Date.now(), 1) / 1000) }] } });
    assert.strictEqual((await hook(evt("invoice.paid", invoice({ user: idSam, meta: {} })))).status, 200); // no tag on the invoice, but Stripe's subscription has ours
    assert.ok((await userOf("sam@example.com")).plan_expires_at > Date.now(), "found it through the subscription");
  });
  await test("a payment for an account that no longer exists is kept as a record ('orphan') and switches nothing on", async () => {
    const inv = invoice({ user: "user-that-was-deleted", meta: { app: "kuku-labs", user_id: "user-that-was-deleted", plan: "monthly" }, sub: "sub_gone", customer: "cus_of_a_deleted_person" });
    await hook(evt("invoice.paid", inv)); assert.strictEqual((await db.get("SELECT status FROM payments WHERE session_id = ?", [inv.id])).status, "orphan");
  });
  await test("a failed renewal is noted (past due) but doesn't cut the plan; the person is told on their Account page", async () => {
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam }))); const before = (await userOf("sam@example.com")).plan_expires_at;
    await hook(evt("invoice.payment_failed", invoice({ user: idSam, status: "open", reason: "subscription_cycle" })));
    const u = await userOf("sam@example.com"); assert.deepStrictEqual([u.sub_status, u.plan_expires_at], ["past_due", before]);
    const s = (await me(sam)).plan.subscription; assert.ok(s.live && s.status === "past_due");
  });
  await test("setting it to end (in Stripe or by the person) is mirrored; resuming undoes it", async () => {
    await hook(evt("customer.subscription.updated", subscription({ user: idSam, cancel: true })));
    assert.strictEqual((await me(sam)).plan.subscription.cancelAtPeriodEnd, true);
    await hook(evt("customer.subscription.updated", subscription({ user: idSam, cancel: false })));
    const s = (await me(sam)).plan.subscription; assert.deepStrictEqual([s.cancelAtPeriodEnd, s.status], [false, "active"]);
  });
  await test("SAME DATE: a renewal paid an hour late keeps the date; while it is on its way the plan keeps working, and a cancelled one stops on its date", async () => {
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam })));
    const due = Date.now() - 3600 * 1000; // the period ended an hour ago, the renewal is only arriving now
    await db.run("UPDATE users SET plan_expires_at = ? WHERE email = ?", [due, "sam@example.com"]);
    assert.strictEqual((await me(sam)).plan.active, true, "still renewing: it keeps working while the payment arrives");
    await hook(evt("invoice.paid", invoice({ user: idSam, reason: "subscription_cycle", id: "in_late" })));
    assert.strictEqual((await userOf("sam@example.com")).plan_expires_at, addMonths(due, 1), "continues from the old date, so it never drifts");
    await db.run("UPDATE users SET plan_expires_at = ?, sub_cancel_at_period_end = 1 WHERE email = ?", [due, "sam@example.com"]);
    assert.strictEqual((await me(sam)).plan.active, false, "set to end: it stops on its date");
    await db.run("UPDATE users SET plan_expires_at = ?, sub_cancel_at_period_end = 0 WHERE email = ?", [Date.now() - 4 * 864e5, "sam@example.com"]);
    assert.strictEqual((await me(sam)).plan.active, false, "never paid after a few days: it stops");
  });
  await test("when the subscription ENDS, access stops right then; an OLD subscription ending doesn't touch a newer one", async () => {
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam }))); assert.ok((await userOf("sam@example.com")).plan_expires_at > addMonths(Date.now(), 1) - 60000);
    const endedAt = Math.floor(Date.now() / 1000) - 5;
    await hook(evt("customer.subscription.deleted", { ...subscription({ user: idSam, id: "sub_older" }), status: "canceled", ended_at: endedAt })); // a different (old) subscription
    assert.ok((await userOf("sam@example.com")).plan_expires_at > Date.now(), "the current subscription is untouched");
    await hook(evt("customer.subscription.deleted", { ...subscription({ user: idSam }), status: "canceled", ended_at: endedAt }));
    const u = await userOf("sam@example.com"); assert.deepStrictEqual([u.sub_status, u.sub_cancel_at_period_end], ["canceled", 0]); assert.ok(u.plan_expires_at <= endedAt * 1000 + 1, "access ended when the subscription did");
    const p = (await me(sam)).plan; assert.strictEqual(p.active, false); assert.strictEqual(p.subscription.live, false);
    assert.ok((await db.all("SELECT action FROM activations WHERE user_id = ?", [idSam])).some((x) => x.action === "stripe_cancel"));
  });

  await test("someone who already has a live subscription can't start another (and is pointed to their Account page)", async () => {
    await reset("sam@example.com"); await hook(evt("invoice.paid", invoice({ user: idSam }))); calls.length = 0;
    const r = await post("/api/stripe/checkout", sam), j = await r.json(); assert.strictEqual(r.status, 409); assert.strictEqual(j.code, "subscribed"); assert.ok(/Account/.test(j.error)); assert.strictEqual(calls.length, 0);
    await hook(evt("customer.subscription.updated", subscription({ user: idSam, cancel: true })));
    assert.ok(/keep it going/.test(await (await post("/api/stripe/checkout", sam)).json().then((x) => x.error)), "a subscription set to end is told it can be resumed");
    await hook(evt("customer.subscription.updated", subscription({ user: idSam, cancel: false })));
  });

  await test("CANCEL: needs sign-in and a subscription; stops renewing at the end of the paid period; the plan stays on; RESUME undoes it", async () => {
    assert.strictEqual((await fetch(B + "/api/stripe/cancel", { method: "POST", headers: { "content-type": "application/json", origin: B }, body: "{}" })).status, 401);
    const none = await post("/api/stripe/cancel", free); assert.deepStrictEqual([none.status, (await none.json()).code], [404, "no_subscription"]);
    subs.set("sub_test1", { id: "sub_test1", object: "subscription", status: "active", cancel_at_period_end: false, customer: "cus_test1", metadata: meta({ user: idSam }), items: { data: [{ current_period_end: Math.floor(addMonths(Date.now(), 1) / 1000) }] } });
    calls.length = 0; const r = await post("/api/stripe/cancel", sam), j = await r.json(); assert.strictEqual(r.status, 200);
    const c = calls.find((x) => /\/v1\/subscriptions\/sub_test1$/.test(x.url)); assert.deepStrictEqual([c.method, c.form.cancel_at_period_end], ["POST", "true"], "only 'cancel at period end': never an immediate cancel");
    assert.deepStrictEqual([j.subscription.cancelAtPeriodEnd, j.subscription.live, j.plan.active], [true, true, true], "still active until the period ends");
    assert.strictEqual((await userOf("sam@example.com")).sub_cancel_at_period_end, 1);
    const k = await post("/api/stripe/resume", sam), jk = await k.json(); assert.strictEqual(jk.subscription.cancelAtPeriodEnd, false); assert.strictEqual(subs.get("sub_test1").cancel_at_period_end, false);
  });
  await test("a person can only ever change THEIR OWN subscription (the id comes from our records, never from the request)", async () => {
    calls.length = 0; await post("/api/stripe/cancel", stranger, { subscriptionId: "sub_test1", id: "sub_test1" });
    assert.ok(!calls.some((x) => /sub_test1/.test(x.url)), "a request naming someone else's subscription does nothing");
  });
  await test("cancelling when Stripe refuses (the key lacks permission) says so plainly, changes nothing here and leaks no secret", async () => {
    mode = "permission"; errors.length = 0; const r = await post("/api/stripe/cancel", sam), t = await r.text(); mode = "ok";
    assert.strictEqual(r.status, 502); assert.ok(/couldn’t change your subscription/.test(t) && !t.includes(KEY)); assert.strictEqual((await userOf("sam@example.com")).sub_cancel_at_period_end, 0);
  });
  await test("cancelling a subscription that no longer exists in Stripe ends the plan here too", async () => {
    await reset("stranger@example.com"); await db.run("UPDATE users SET stripe_subscription_id = 'sub_vanished', sub_status = 'active', plan_expires_at = ? WHERE email = ?", [Date.now() + 5 * 864e5, "stranger@example.com"]);
    const r = await post("/api/stripe/cancel", stranger), j = await r.json(); assert.strictEqual(r.status, 200); assert.strictEqual(j.subscription.live, false);
  });

  await test("the page you land on after paying: asks Stripe, switches the plan on once, and never for someone else's payment", async () => {
    await reset("sam@example.com"); const inv = invoice({ user: idSam, id: "in_viasync" }); const cs = checkoutSub({ user: idSam, invoice: inv }); sessionsById.set(cs.id, cs);
    const r = await post("/api/stripe/sync", sam, { sessionId: cs.id }), j = await r.json(); assert.strictEqual(r.status, 200); assert.strictEqual(j.status, "fulfilled"); assert.ok(j.plan.active);
    assert.strictEqual((await (await post("/api/stripe/sync", sam, { sessionId: cs.id })).json()).status, "already");
    assert.strictEqual((await post("/api/stripe/sync", stranger, { sessionId: cs.id })).status, 403);
    assert.strictEqual((await post("/api/stripe/sync", sam, { sessionId: "cs_test_nope" })).status, 400);
    await reset("sam@example.com"); await db.run("DELETE FROM payments WHERE session_id = 'in_viasync'"); mode = "noinvoices"; // the key can't read invoices: the link is made and the webhook finishes the job
    const w = await (await post("/api/stripe/sync", sam, { sessionId: cs.id })).json(); mode = "ok"; assert.strictEqual(w.status, "waiting");
    assert.strictEqual((await userOf("sam@example.com")).stripe_subscription_id, "sub_test1");
  });

  await test("a FULL refund of a payment takes that period back off the plan (once); a partial refund changes nothing", async () => {
    await reset("sam@example.com"); const inv = invoice({ user: idSam, id: "in_refunded", pi: "pi_ref1" }); await hook(evt("invoice.paid", inv));
    const before = (await userOf("sam@example.com")).plan_expires_at;
    await hook(evt("charge.refunded", { id: "ch_1", object: "charge", payment_intent: "pi_ref1", refunded: false, amount_refunded: 300, amount: 1000 }));
    assert.strictEqual((await userOf("sam@example.com")).plan_expires_at, before, "partial: unchanged");
    for (let i = 0; i < 2; i++) await hook(evt("charge.refunded", { id: "ch_1", object: "charge", payment_intent: "pi_ref1", refunded: true, amount_refunded: 1000, amount: 1000 }));
    assert.strictEqual((await userOf("sam@example.com")).plan_expires_at, addMonths(before, -1), "exactly one month back, once"); assert.strictEqual((await db.get("SELECT status FROM payments WHERE session_id = 'in_refunded'")).status, "refunded");
  });
  await test("a refund for a payment recorded without its payment intent is matched through Stripe's own invoice lookup", async () => {
    await reset("sam@example.com"); const inv = invoice({ user: idSam, id: "in_lookup" }); await hook(evt("invoice.paid", inv)); const before = (await userOf("sam@example.com")).plan_expires_at;
    calls.invoiceForRefund = "in_lookup"; await hook(evt("charge.refunded", { id: "ch_2", object: "charge", payment_intent: "pi_unrecorded", refunded: true, amount_refunded: 1000, amount: 1000 }));
    assert.strictEqual((await userOf("sam@example.com")).plan_expires_at, addMonths(before, -1)); delete calls.invoiceForRefund;
  });
  await test("an older ONE-TIME payment (from before subscriptions) still switches its plan on, once", async () => {
    await reset("stranger@example.com"); const s = { id: "cs_test_legacy1AbCdEfGhIj", object: "checkout.session", mode: "payment", status: "complete", payment_status: "paid", client_reference_id: idStranger, customer_email: "stranger@example.com", amount_total: 1000, amount_subtotal: 1000, currency: "usd", payment_intent: "pi_legacy", livemode: false, metadata: { app: "kuku-labs", user_id: idStranger, plan: "monthly", months: "1" } };
    for (let i = 0; i < 2; i++) await hook(evt("checkout.session.completed", s));
    assert.ok(near((await userOf("stranger@example.com")).plan_expires_at, addMonths(Date.now(), 1))); assert.strictEqual((await db.all("SELECT * FROM payments WHERE session_id = ?", [s.id])).length, 1);
  });
  await test("disputes and unrelated events are acknowledged and change nothing", async () => {
    const before = await userOf("sam@example.com");
    for (const t of ["charge.dispute.created", "customer.created", "payout.paid"]) assert.strictEqual((await hook(evt(t, { id: "x_1", object: "thing" }))).status, 200);
    assert.deepStrictEqual(await userOf("sam@example.com"), before);
  });
  await test("the owner's Payments list: admin only, test and live money apart, anything needing review counted, no secrets", async () => {
    assert.strictEqual((await get("/api/admin/payments", sam)).status, 403); assert.strictEqual((await fetch(B + "/api/admin/payments")).status, 401);
    const r = await get("/api/admin/payments", owner), raw = await r.text(), j = JSON.parse(raw);
    assert.strictEqual(r.status, 200); assert.deepStrictEqual([j.mode, j.enabled], ["test", true]); assert.ok(j.payments.length > 5 && j.totals.test.paid.n > 2 && j.needsReview >= 3);
    assert.ok(!raw.includes(KEY) && !raw.includes(WHSEC) && !/pi_|cs_test_/.test(raw) && j.payments.every((x) => x.id.length <= 10), "no secrets and only the last 10 characters of a reference");
  });

  await test("DELETING an account first ENDS its subscription (so a deleted account is never charged); if that can't be done the account stays", async () => {
    const del = await signIn("leaving@example.com"), idDel = (await userOf("leaving@example.com")).id;
    await db.run("UPDATE users SET stripe_subscription_id = 'sub_leaving', sub_status = 'active', plan_expires_at = ? WHERE id = ?", [Date.now() + 9 * 864e5, idDel]);
    subs.set("sub_leaving", { id: "sub_leaving", object: "subscription", status: "active", metadata: meta({ user: idDel }) });
    mode = "permission"; const refused = await post("/api/account/delete", del, { confirm: "DELETE" }); mode = "ok";
    assert.strictEqual(refused.status, 502); assert.ok(/not been deleted/.test((await refused.json()).error)); assert.ok(await userOf("leaving@example.com"), "still there");
    calls.length = 0; const ok = await post("/api/account/delete", del, { confirm: "DELETE" }); assert.strictEqual(ok.status, 200);
    assert.ok(calls.some((c) => c.method === "DELETE" && /sub_leaving/.test(c.url)), "Stripe was told to end it"); assert.strictEqual(subs.get("sub_leaving").status, "canceled"); assert.strictEqual(await userOf("leaving@example.com"), null);
  });

  // ---------------------------------------------------------------------------------------------- the owner's coupon codes
  // (the owner is already signed in above)
  await test("OWNER COUPONS: only the owner can see or make them; the form is checked on the server", async () => {
    assert.strictEqual((await get("/api/admin/coupons", sam)).status, 403);
    assert.strictEqual((await post("/api/admin/coupons", sam, { plan: "monthly", priceCents: 0, duration: "forever" })).status, 403);
    const bad = async (body, re) => { const r = await post("/api/admin/coupons", owner, body); assert.strictEqual(r.status, 400, JSON.stringify(body)); assert.ok(re.test((await r.json()).error)); };
    await bad({ plan: "monthly", priceCents: 1000, duration: "once" }, /less than the full price/);
    await bad({ plan: "monthly", priceCents: -1, duration: "once" }, /at least \$0/);
    await bad({ plan: "yearly", priceCents: 0, duration: "repeating", months: 3 }, /first year or every year/);
    await bad({ code: "no spaces!", plan: "monthly", priceCents: 0, duration: "once" }, /letters and numbers/);
    await bad({ plan: "monthly", priceCents: 0, duration: "repeating", months: 1 }, /between 2 and 36/);
    const d = await (await get("/api/admin/coupons", owner)).json(); assert.deepStrictEqual([d.payments, d.coupons.length], [true, 0]);
  });
  let freeId, fiveId;
  await test("a FREE coupon (every month, one person) becomes a 100%-off coupon in Stripe; a $5 one is $5 off the first month", async () => {
    calls.length = 0;
    const r = await (await post("/api/admin/coupons", owner, { code: "freepass", plan: "monthly", priceCents: 0, duration: "forever", maxUses: 1, note: "for Sara", cardRequired: false })).json();
    assert.deepStrictEqual([r.coupon.code, r.coupon.text, r.coupon.uses, r.coupon.maxUses], ["FREEPASS", "free every month", 0, 1]); freeId = r.coupon.id;
    const c = calls.find((x) => /\/v1\/coupons$/.test(x.url)).form;
    assert.deepStrictEqual([c.percent_off, c.duration, c.max_redemptions, c.amount_off], ["100", "forever", "1", undefined]);
    const five = await (await post("/api/admin/coupons", owner, { code: "FIVEOFF", plan: "monthly", priceCents: 500, duration: "once" })).json(); fiveId = five.coupon.id;
    const c5 = calls.filter((x) => /\/v1\/coupons$/.test(x.url))[1].form; assert.deepStrictEqual([c5.amount_off, c5.currency, c5.duration], ["500", "usd", "once"]);
    assert.strictEqual(five.coupon.text, "$5 for your first month");
    assert.strictEqual((await post("/api/admin/coupons", owner, { code: "FREEPASS", plan: "monthly", priceCents: 0, duration: "once" })).status, 409, "one code, one meaning");
  });
  await test("a buyer's code check shows the custom price; checkout applies the Stripe coupon (no card needed when it is free for good) and pays no affiliate", async () => {
    const buyer = await signIn("gift@example.com"), idGift = (await userOf("gift@example.com")).id;
    const v = await (await post("/api/affiliate/validate", buyer, { code: "freepass" })).json();
    assert.deepStrictEqual([v.valid, v.custom.text, v.custom.priceCents], [true, "free every month", 0]);
    const wrong = await post("/api/stripe/checkout", buyer, { plan: "yearly", code: "FREEPASS" }); assert.strictEqual(wrong.status, 400); assert.ok(/monthly plan/.test((await wrong.json()).error));
    calls.length = 0;
    assert.strictEqual((await post("/api/stripe/checkout", buyer, { plan: "monthly", code: "FREEPASS" })).status, 200);
    const f = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.strictEqual(f["discounts[0][coupon]"], coupons.has(f["discounts[0][coupon]"]) ? f["discounts[0][coupon]"] : "missing");
    assert.deepStrictEqual([f.payment_method_collection, f["subscription_data[metadata][owner_coupon]"], f["subscription_data[metadata][affiliate_id]"]], ["if_required", freeId, undefined]);
    // Stripe confirms the $0 first invoice: the plan switches on, and the coupon has been used once
    const m0 = { ...meta({ user: idGift }), owner_coupon: freeId };
    assert.strictEqual((await hook(evt("invoice.paid", invoice({ user: idGift, sub: "sub_gift", paid: 0, subtotal: 1000, meta: m0, email: "gift@example.com" })))).status, 200);
    const u = await userOf("gift@example.com"); assert.ok(u.plan_expires_at > Date.now() + 25 * 864e5, "free plan on");
    assert.strictEqual(Number((await db.get("SELECT uses FROM owner_coupons WHERE id = ?", [freeId])).uses), 1);
    await hook(evt("invoice.paid", invoice({ user: idGift, sub: "sub_gift", paid: 0, subtotal: 1000, meta: m0, reason: "subscription_cycle" })));
    assert.ok((await userOf("gift@example.com")).plan_expires_at > u.plan_expires_at + 25 * 864e5, "and it renews for free"); assert.strictEqual(Number((await db.get("SELECT uses FROM owner_coupons WHERE id = ?", [freeId])).uses), 1, "a renewal is not a new use");
    const again = await (await post("/api/affiliate/validate", sam, { code: "FREEPASS" })).json(); assert.deepStrictEqual([again.valid, again.message], [false, "That code has already been used."]);
  });
  await test("FREE FIRST MONTH, CARD REQUIRED: Stripe asks for a card, the $0 first invoice switches the plan on, the next month is charged in full", async () => {
    const refused = await post("/api/admin/coupons", owner, { code: "NOCARD1", plan: "monthly", priceCents: 0, duration: "once", cardRequired: false });
    assert.strictEqual(refused.status, 400, "a free start that becomes paid must take a card"); assert.ok(/card/i.test((await refused.json()).error));
    const c = await (await post("/api/admin/coupons", owner, { code: "TRYFREE1", plan: "monthly", priceCents: 0, duration: "once", maxUses: 50 })).json();
    assert.strictEqual(c.coupon.cardRequired, true);
    const t = await signIn("trial@example.com"), idT = (await userOf("trial@example.com")).id;
    const v = await (await post("/api/affiliate/validate", t, { code: "TRYFREE1" })).json();
    assert.deepStrictEqual([v.valid, v.custom.cardRequired, v.custom.text], [true, true, "free for your first month"]);
    calls.length = 0;
    assert.strictEqual((await post("/api/stripe/checkout", t, { plan: "monthly", code: "TRYFREE1" })).status, 200);
    const f = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.strictEqual(f.payment_method_collection, "always", "the card is asked for");
    const m0 = { ...meta({ user: idT }), owner_coupon: c.coupon.id };
    await hook(evt("invoice.paid", invoice({ user: idT, sub: "sub_trial", paid: 0, subtotal: 1000, meta: m0, email: "trial@example.com" })));
    const u = await userOf("trial@example.com"); assert.ok(near(u.plan_expires_at, addMonths(Date.now(), 1)), "a free month, exactly");
    await hook(evt("invoice.paid", invoice({ user: idT, sub: "sub_trial", paid: 1000, meta: m0, reason: "subscription_cycle" })));
    assert.ok(near((await userOf("trial@example.com")).plan_expires_at, addMonths(u.plan_expires_at, 1)), "then a paid month");
  });
  await test("a $0 invoice that isn't from the owner's coupon switches nothing on", async () => {
    const z = await signIn("zero@example.com"), idZero = (await userOf("zero@example.com")).id;
    await hook(evt("invoice.paid", invoice({ user: idZero, sub: "sub_zero", paid: 0, subtotal: 1000 })));
    assert.strictEqual(Number((await userOf("zero@example.com")).plan_expires_at) || 0, 0);
  });
  await test("ONCE PER PERSON: someone who used a coupon can't use it again (even after their plan ends); other people still can", async () => {
    const five = await signIn("five@example.com"), idFive = (await userOf("five@example.com")).id;
    const m = { ...meta({ user: idFive }), owner_coupon: fiveId };
    await hook(evt("invoice.paid", invoice({ user: idFive, sub: "sub_five", paid: 500, subtotal: 1000, meta: m, email: "five@example.com" })));
    await hook(evt("invoice.paid", invoice({ user: idFive, sub: "sub_five", paid: 500, subtotal: 1000, meta: m, email: "five@example.com" }))); // a second first-invoice for the same person
    assert.strictEqual(Number((await db.get("SELECT uses FROM owner_coupons WHERE id = ?", [fiveId])).uses), 1, "one person counts once");
    await db.run("UPDATE users SET sub_status = 'canceled', stripe_subscription_id = NULL, plan_expires_at = 0 WHERE id = ?", [idFive]);
    const v = await (await post("/api/affiliate/validate", five, { code: "FIVEOFF" })).json();
    assert.strictEqual(v.valid, false); assert.ok(/once per person/.test(v.message), v.message);
    const r = await post("/api/stripe/checkout", five, { plan: "monthly", code: "FIVEOFF" });
    assert.strictEqual(r.status, 400); assert.ok(/once per person/.test((await r.json()).error));
    const other = await signIn("other5@example.com");
    assert.strictEqual((await (await post("/api/affiliate/validate", other, { code: "FIVEOFF" })).json()).valid, true, "someone else still can");
  });
  await test("DELETING a coupon deletes it in Stripe too, and the code stops working at once", async () => {
    calls.length = 0;
    assert.strictEqual((await post(`/api/admin/coupons/${fiveId}/delete`, sam, {})).status, 403);
    assert.strictEqual((await post(`/api/admin/coupons/${fiveId}/delete`, owner, {})).status, 200);
    assert.ok(calls.some((c) => c.method === "DELETE" && /\/v1\/coupons\//.test(c.url)), "Stripe was told");
    const v = await (await post("/api/affiliate/validate", sam, { code: "FIVEOFF" })).json(); assert.strictEqual(v.valid, false);
    const fresh = await signIn("late@example.com"); const late = await post("/api/stripe/checkout", fresh, { plan: "monthly", code: "FIVEOFF" });
    assert.strictEqual(late.status, 400); assert.ok(/isn’t valid/.test((await late.json()).error));
    const d = await (await get("/api/admin/coupons", owner)).json(); assert.deepStrictEqual(d.coupons.map((c) => c.code).sort(), ["FREEPASS", "TRYFREE1"]);
  });

  // ------------------------------------------------------------------ plan prices and the sale (admin page)
  await test("PRICES: only admins change them; checkout charges the new price and writes it on the subscription; renewals of earlier subscribers keep their price", async () => {
    const sam = await signIn("sam@example.com");
    assert.strictEqual((await post("/api/admin/pricing/price", sam, { plan: "monthly", cents: 500 })).status, 403);
    assert.strictEqual((await post("/api/admin/pricing/price", owner, { plan: "monthly", cents: 50 })).status, 400, "too low");
    assert.strictEqual((await post("/api/admin/pricing/price", owner, { plan: "weekly", cents: 500 })).status, 400);
    const r = await (await post("/api/admin/pricing/price", owner, { plan: "monthly", cents: 1200 })).json();
    assert.deepStrictEqual([r.monthly.cents, r.yearly.cents, r.sale], [1200, 10000, null]);
    assert.strictEqual((await (await get("/api/pricing", "")).json()).monthly.cents, 1200, "everyone sees it");
    const buyer = await signIn("price12@example.com"), idB = (await userOf("price12@example.com")).id;
    assert.strictEqual((await (await get("/api/me", buyer)).json()).config.pricing.monthly.cents, 1200, "the pages get it with their config");
    process.env.STRIPE_PRICE_ID = "price_1Month"; calls.length = 0;
    assert.strictEqual((await post("/api/stripe/checkout", buyer, { plan: "monthly" })).status, 200);
    delete process.env.STRIPE_PRICE_ID;
    const f = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.deepStrictEqual([f["line_items[0][price_data][unit_amount]"], f["line_items[0][price]"], f["subscription_data[metadata][price_cents]"]], ["1200", undefined, "1200"], "the new price, not the old Stripe Price");
    // the first invoice at $12 switches the plan on; a $10 invoice for this subscription would be wrong
    const m12 = { ...meta({ user: idB }), price_cents: "1200" };
    await hook(evt("invoice.paid", invoice({ user: idB, sub: "sub_p12", paid: 1200, meta: m12, email: "price12@example.com" })));
    assert.ok((await userOf("price12@example.com")).plan_expires_at > Date.now(), "$12 accepted");
    // an earlier subscriber (made at $10, no price written on it) renews at $10: still fine after the change
    const old = await signIn("old10@example.com"), idO = (await userOf("old10@example.com")).id;
    await hook(evt("invoice.paid", invoice({ user: idO, sub: "sub_old10", paid: 1000, email: "old10@example.com" })));
    await hook(evt("invoice.paid", invoice({ user: idO, sub: "sub_old10", paid: 1000, reason: "subscription_cycle" })));
    assert.strictEqual(Number((await db.get("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'paid'", [idO])).n), 2, "both $10 payments accepted");
    const back = await (await post("/api/admin/pricing/price", owner, { plan: "monthly", cents: null })).json();
    assert.strictEqual(back.monthly.cents, 1000, "back to the built-in price");
  });
  await test("SALE: a percentage off, shown to everyone with the sale price; checkout applies it by itself; owner codes don't stack; with an affiliate code the bigger discount wins; ending it stops it at once", async () => {
    let ipn = 0; // each buyer from their own address, as in real life (the checkout is rate-limited per address)
    const buy = (cookie, body) => fetch(B + "/api/stripe/checkout", { method: "POST", headers: { "content-type": "application/json", cookie, origin: B, "x-nf-client-connection-ip": `203.0.113.${++ipn}` }, body: JSON.stringify(body) });
    assert.strictEqual((await post("/api/admin/pricing/sale", owner, { percent: 0, plans: ["monthly"], duration: "once" })).status, 400);
    assert.strictEqual((await post("/api/admin/pricing/sale", owner, { percent: 30, plans: [], duration: "once" })).status, 400);
    assert.strictEqual((await post("/api/admin/pricing/sale", owner, { percent: 30, plans: ["yearly"], duration: "repeating", months: 3 })).status, 400, "months only for monthly");
    calls.length = 0;
    const r = await (await post("/api/admin/pricing/sale", owner, { percent: 30, plans: ["monthly", "yearly"], duration: "once", label: "Black Friday", endsAt: Date.now() + 5 * 864e5 })).json();
    assert.deepStrictEqual([r.monthly.saleCents, r.yearly.saleCents, r.sale.percent, r.sale.label], [700, 7000, 30, "Black Friday"]);
    const c = calls.find((x) => /\/v1\/coupons$/.test(x.url)).form;
    assert.deepStrictEqual([c.percent_off, c.duration, !!c.redeem_by], ["30", "once", true], "a Stripe coupon that ends when the sale does");
    const pub = await (await get("/api/pricing", "")).json(); assert.strictEqual(pub.sale.percent, 30); assert.ok(!("couponId" in pub.sale), "the coupon id is not shown");
    const b = await signIn("saleb@example.com"); calls.length = 0;
    const rr = await buy(b, { plan: "monthly" }); if (rr.status !== 200) throw new Error("checkout " + rr.status + " " + (await rr.text()));
    const f = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.ok(f["discounts[0][coupon]"] && coupons.has(f["discounts[0][coupon]"]) && coupons.get(f["discounts[0][coupon]"]).percent_off === "30", "the sale is applied");
    // owner coupon: its own price, no sale on top
    await post("/api/admin/coupons", owner, { code: "SALEFREE", plan: "monthly", priceCents: 0, duration: "once", maxUses: 5 });
    const b2 = await signIn("saleb2@example.com"); calls.length = 0;
    const r2 = await buy(b2, { plan: "monthly", code: "SALEFREE" }); if (r2.status !== 200) throw new Error("checkout2 " + r2.status + " " + (await r2.text()));
    const f2 = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.strictEqual(coupons.get(f2["discounts[0][coupon]"]).percent_off, "100", "the owner's code, not the sale");
    // a 5% sale is smaller than an affiliate's $2: the affiliate discount wins (and the other way round above)
    await post("/api/admin/pricing/sale", owner, { percent: 5, plans: ["monthly"], duration: "once" });
    const aff = await signIn("saleaff@example.com"); await post("/api/affiliate/activate", aff, { accept: true }); await post("/api/affiliate/coupon", aff, { code: "SALEAFF1" });
    const b3 = await signIn("saleb3@example.com"); calls.length = 0;
    const r3 = await buy(b3, { plan: "monthly", code: "SALEAFF1" }); if (r3.status !== 200) throw new Error("checkout3 " + r3.status + " " + (await r3.text()));
    const f3 = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.ok(!coupons.get(f3["discounts[0][coupon]"]) || coupons.get(f3["discounts[0][coupon]"]).percent_off !== "5", "5% ($0.50) is less than $2: the affiliate discount");
    assert.ok(f3["subscription_data[metadata][affiliate_id]"], "the affiliate is still credited");
    // ending it
    const old = [...coupons.keys()].find((k) => coupons.get(k).percent_off === "5");
    const e = await (await post("/api/admin/pricing/sale/end", owner, {})).json();
    assert.deepStrictEqual([e.sale, e.monthly.saleCents], [null, null]);
    assert.ok(!coupons.has(old), "its Stripe coupon is deleted");
    const b4 = await signIn("saleb4@example.com"); calls.length = 0;
    await buy(b4, { plan: "monthly" });
    assert.ok(!calls.find((x) => /checkout\/sessions$/.test(x.url)).form["discounts[0][coupon]"], "no sale after it ends");
  });

  await test("PRO: the owner can change both Pro prices and put Pro on sale too; checkout charges the Pro sale; the pricing page and pop-ups get it", async () => {
    let ipn = 100;
    const buy = (cookie, body) => fetch(B + "/api/stripe/checkout", { method: "POST", headers: { "content-type": "application/json", cookie, origin: B, "x-nf-client-connection-ip": `203.0.113.${++ipn}` }, body: JSON.stringify(body) });
    let j = await (await post("/api/admin/pricing/price", owner, { plan: "pro_monthly", cents: 4000 })).json();
    assert.strictEqual(j.pro_monthly.cents, 4000);
    j = await (await post("/api/admin/pricing/price", owner, { plan: "pro_yearly", cents: 40000 })).json();
    assert.strictEqual(j.pro_yearly.cents, 40000);
    assert.strictEqual((await post("/api/admin/pricing/sale", owner, { percent: 20, plans: ["pro_yearly"], duration: "repeating", months: 3 })).status, 400, "months only for monthly plans");
    j = await (await post("/api/admin/pricing/sale", owner, { percent: 25, plans: ["monthly", "pro_monthly"], duration: "once", label: "Both" })).json();
    assert.deepStrictEqual([j.monthly.saleCents, j.pro_monthly.saleCents, j.pro_yearly.saleCents], [750, 3000, null]);
    const pub = await (await get("/api/pricing", "")).json();
    assert.deepStrictEqual([pub.pro_monthly.cents, pub.pro_monthly.saleCents, pub.sale.plans], [4000, 3000, ["monthly", "pro_monthly"]]);
    const p = await signIn("prosale@example.com"); calls.length = 0;
    const r = await buy(p, { plan: "pro_monthly" }); if (r.status !== 200) throw new Error("checkout " + r.status + " " + (await r.text()));
    const f = calls.find((x) => /checkout\/sessions$/.test(x.url)).form;
    assert.strictEqual(f["line_items[0][price_data][unit_amount]"], "4000", "the owner's Pro price");
    assert.strictEqual(coupons.get(f["discounts[0][coupon]"]).percent_off, "25", "the sale is applied to Pro");
    await post("/api/admin/pricing/sale/end", owner, {});
    for (const plan of ["pro_monthly", "pro_yearly"]) await post("/api/admin/pricing/price", owner, { plan, cents: null });
    assert.strictEqual((await (await get("/api/pricing", "")).json()).pro_monthly.cents, 5000, "back to the built-in price");
  });

  await test("OFFER POP-UPS: off by default; the owner switches them on with a message and one of their codes; a code that can't be used is refused or hidden", async () => {
    assert.strictEqual((await (await get("/api/pricing", "")).json()).promo, null, "off until the owner turns it on");
    assert.strictEqual((await post("/api/admin/pricing/promo", "", { enabled: true })).status, 401, "owner only");
    let r = await post("/api/admin/pricing/promo", owner, { enabled: true, code: "NOSUCHCODE" });
    assert.strictEqual(r.status, 400, "a code that doesn't exist is refused");
    await post("/api/admin/coupons", owner, { code: "POPUP50", plan: "monthly", priceCents: 500, duration: "once", maxUses: 100 });
    r = await post("/api/admin/pricing/promo", owner, { enabled: true, code: "popup50", message: "  Half price   for your first month. ", afterGeneration: true, onLimit: true, onPaidPages: false });
    const a = await r.json();
    assert.deepStrictEqual([a.enabled, a.code, a.message, a.onPaidPages, a.codeOk], [true, "POPUP50", "Half price for your first month.", false, true]);
    const pub = (await (await get("/api/pricing", "")).json()).promo;
    assert.deepStrictEqual(pub, { afterGeneration: true, onLimit: true, onPaidPages: false, message: "Half price for your first month.", code: "POPUP50", codePlan: "monthly" });
    const me = await (await get("/api/me", "")).json();
    assert.deepStrictEqual(me.config.pricing.promo, pub, "every page gets the same offer");
    await db.run("UPDATE owner_coupons SET expires_at = ? WHERE code = 'POPUP50'", [Date.now() - 1000]);
    assert.strictEqual((await (await get("/api/pricing", "")).json()).promo.code, null, "an expired code is never offered");
    await post("/api/admin/pricing/promo", owner, { enabled: false });
    assert.strictEqual((await (await get("/api/pricing", "")).json()).promo, null);
  });

  server.close(); setTimeout(() => { out(`\n${passed} passed${passed < n ? `, ${n - passed} FAILED` : ""}\n`); try { fs.unlinkSync(DB_FILE); } catch (e) { /* fine */ } process.exit(process.exitCode || 0); }, 200);
})();
