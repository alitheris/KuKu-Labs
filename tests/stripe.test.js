// tests/stripe.test.js — paying with Stripe, and the plan switching on by itself.
//   Stripe's API is stood in for (no network, no real key). Webhooks are signed with a real HMAC, so the signature check is genuine.
const os = require("os");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const assert = require("assert");
const { execFileSync } = require("child_process");

const PORT = 4319;
const KEY = ["sk", "test", "THISISAFAKEKEYFORTESTSONLY0123456789"].join("_"); // built at run time so secret scanners never see a key-shaped string in the file
const WHSEC = ["whsec", "thisisafakewebhooksecretfortests0123456789"].join("_");
const DB_FILE = path.join(os.tmpdir(), `kuku-stripe-${Date.now()}.db`);
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE, GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", ADMIN_EMAILS: "owner@example.com" });
const realFetch = global.fetch; let profile = null;
const stripeCalls = []; const sessionsById = new Map(); let seq = 0; let stripeMode = "ok";
global.fetch = async (url, o = {}) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }));
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile));
  if (u.startsWith("https://api.stripe.com/")) {
    const form = Object.fromEntries(new URLSearchParams(String(o.body || "")));
    stripeCalls.push({ method: o.method, url: u, headers: o.headers, form });
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
    if (stripeMode === "error") return json({ error: { type: "api_error", message: `Stripe is down (key ${KEY} must never be echoed)` } }, 500);
    if (o.method === "POST" && u.endsWith("/v1/checkout/sessions")) { const id = `cs_test_created${++seq}AbCdEfGhIj`; return json({ id, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${id}`, mode: "payment" }); }
    const m = /\/v1\/checkout\/sessions\/(cs_[A-Za-z0-9_]+)$/.exec(u);
    if (m && sessionsById.has(m[1])) return json(sessionsById.get(m[1]));
    return json({ error: { type: "invalid_request_error", message: "No such session" } }, 404);
  }
  return realFetch(url, o);
};
const errors = []; const origErr = console.error; console.error = (...a) => { errors.push(a.join(" ")); };
const origLog = console.log; let quiet = false; const out = (...a) => origLog(...a);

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
const headerOf = (h, name) => { if (!h) return undefined; if (Array.isArray(h)) { const p = h.find(([k]) => String(k).toLowerCase() === name.toLowerCase()); return p && p[1]; } if (typeof h.get === "function") return h.get(name); const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase()); return k ? h[k] : undefined; };
const DAY = 864e5, near = (a, b, ms = 5000) => Math.abs(a - b) <= ms;

// ---- Stripe's messages: built and signed exactly as Stripe does
const evt = (type, object, extra = {}) => ({ id: `evt_${++seq}`, object: "event", type, api_version: "2026-09-30.endive", created: Math.floor(Date.now() / 1000), livemode: false, data: { object }, ...extra });
const session = (o = {}) => { const k = ++seq; return { id: o.id || `cs_test_paid${k}AbCdEfGhIj`, object: "checkout.session", mode: "payment", status: "complete", payment_status: "paid", client_reference_id: o.user, customer_email: o.email, customer_details: { email: o.email }, amount_total: 1000, amount_subtotal: 1000, currency: "usd", payment_intent: o.pi || `pi_test_${k}`, livemode: false, metadata: { app: "kuku-labs", user_id: o.user, plan: "monthly", months: "1", ...(o.metadata || {}) }, ...(o.extra || {}) }; };
const signedHeader = (payload, secret = WHSEC, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
const hook = (payloadObj, { secret = WHSEC, t, raw, header } = {}) => { const payload = raw || JSON.stringify(payloadObj); return fetch(B + "/api/stripe/webhook", { method: "POST", headers: { "content-type": "application/json", ...(header === null ? {} : { "stripe-signature": header || signedHeader(payload, secret, t) }) }, body: payload }); };
async function test(name, fn) { try { await fn(); passed++; out(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; out(`  ✗ ${name}\n    ${e.message}`); } n++; }

(async () => {
  const server = app.listen(PORT); await db.ensureSchema();
  out("\nStripe payment tests\n");
  const free = await signIn("free@example.com"), idFree = (await userOf("free@example.com")).id;
  const paying = await signIn("paying@example.com"), idPaying = (await userOf("paying@example.com")).id;
  const stranger = await signIn("stranger@example.com"), idStranger = (await userOf("stranger@example.com")).id;
  const setEnv = (on) => { if (on) Object.assign(process.env, { STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: WHSEC }); else { delete process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_WEBHOOK_SECRET; delete process.env.STRIPE_PRICE_ID; } };
  setEnv(false);

  await test("payments are off until BOTH the key and the webhook secret are set (and the site says so, without showing either)", async () => {
    const me = async () => (await (await get("/api/me", free)).json()).config.paymentsEnabled;
    assert.strictEqual(await me(), false);
    process.env.STRIPE_SECRET_KEY = KEY; assert.strictEqual(await me(), false, "a key alone is not enough: a payment couldn't be switched on afterwards");
    process.env.STRIPE_WEBHOOK_SECRET = WHSEC; assert.strictEqual(await me(), true);
    const check = await (await fetch(B + "/api/setup-check")).text();
    assert.ok(/"paymentsEnabled":true/.test(check) && /"stripeMode":"test"/.test(check) && !check.includes(KEY) && !check.includes(WHSEC) && !/sk_test|whsec_/.test(check), "yes/no only");
    setEnv(false);
  });
  await test("starting a payment needs a signed-in person, and says so plainly when payments aren't set up", async () => {
    assert.strictEqual((await fetch(B + "/api/stripe/checkout", { method: "POST", headers: { "content-type": "application/json", origin: B }, body: "{}" })).status, 401);
    const r = await post("/api/stripe/checkout", free); assert.strictEqual(r.status, 503); assert.strictEqual((await r.json()).code, "unavailable");
    assert.strictEqual(stripeCalls.length, 0, "nothing was sent to Stripe");
  });
  await test("checkout: the server decides the price ($10, one time, one month), tags the session, and never lets the browser change it", async () => {
    setEnv(true); stripeCalls.length = 0;
    const r = await post("/api/stripe/checkout", free, { amount: 1, priceId: "price_cheap", months: 99, payment_method_types: ["card"], metadata: { app: "x" } }), j = await r.json();
    assert.strictEqual(r.status, 200); assert.ok(/^https:\/\/checkout\.stripe\.com\//.test(j.url));
    const c = stripeCalls[0]; assert.ok(c.url.endsWith("/v1/checkout/sessions") && c.method === "POST");
    assert.strictEqual(headerOf(c.headers, "authorization"), `Bearer ${KEY}`);
    const f = c.form;
    assert.deepStrictEqual([f.mode, f["line_items[0][price_data][unit_amount]"], f["line_items[0][price_data][currency]"], f["line_items[0][quantity]"]], ["payment", "1000", "usd", "1"]);
    assert.ok(!f["line_items[0][price]"], "the browser's price id is ignored");
    assert.deepStrictEqual([f.client_reference_id, f.customer_email, f["metadata[app]"], f["metadata[user_id]"], f["metadata[months]"], f["metadata[plan]"]], [idFree, "free@example.com", "kuku-labs", idFree, "1", "monthly"]);
    assert.ok(!Object.keys(f).some((k) => k.startsWith("payment_method_types")), "payment methods are chosen by Stripe, never forced");
    assert.ok(/^kuku-monthly-plan-[a-z]{8}$/.test(f.integration_identifier));
    assert.ok(f.success_url.startsWith(`${B}/#/account?paid=1&session_id=`) && f.success_url.includes("{CHECKOUT_SESSION_ID}"), f.success_url);
    assert.strictEqual(f.cancel_url, `${B}/#/account?canceled=1`);
    assert.strictEqual(f["payment_intent_data[receipt_email]"], "free@example.com");
  });
  await test("checkout can use a Price you made in Stripe (STRIPE_PRICE_ID) instead", async () => {
    process.env.STRIPE_PRICE_ID = "price_1Abc"; stripeCalls.length = 0;
    assert.strictEqual((await post("/api/stripe/checkout", free)).status, 200);
    assert.deepStrictEqual([stripeCalls[0].form["line_items[0][price]"], stripeCalls[0].form["line_items[0][price_data][unit_amount]"]], ["price_1Abc", undefined]);
    delete process.env.STRIPE_PRICE_ID;
  });
  await test("the yearly plan: $100, twelve months, tagged as yearly — and the price still comes only from the server", async () => {
    stripeCalls.length = 0;
    const r = await post("/api/stripe/checkout", free, { plan: "yearly", amount: 1, months: 1 }), j = await r.json();
    assert.strictEqual(r.status, 200); assert.ok(/^https:\/\/checkout\.stripe\.com\//.test(j.url));
    const f = stripeCalls[0].form;
    assert.deepStrictEqual([f["line_items[0][price_data][unit_amount]"], f["line_items[0][price_data][currency]"], f["metadata[plan]"], f["metadata[months]"], f.mode], ["10000", "usd", "yearly", "12", "payment"]);
    assert.ok(/12 months/.test(f["line_items[0][price_data][product_data][name]"]) && /^kuku-yearly-plan-[a-z]{8}$/.test(f.integration_identifier));
    assert.strictEqual(f["payment_intent_data[description]"], f["line_items[0][price_data][product_data][name]"]);
  });
  await test("only plans that are on sale can be bought: Pro (coming soon), made-up names and tricks are refused before Stripe is contacted", async () => {
    stripeCalls.length = 0;
    for (const plan of ["pro", "pro_yearly", "yearly ", "YEARLY", "__proto__", "constructor", "toString", "", "monthly,yearly", 12]) {
      const r = await post("/api/stripe/checkout", free, { plan }); const code = (await r.json()).code;
      if (plan === "") assert.strictEqual(r.status, 200, "an empty choice means the default (monthly)");
      else assert.deepStrictEqual([r.status, code], [400, "bad_plan"], String(plan));
    }
    assert.strictEqual(stripeCalls.length, 1, "only the harmless default reached Stripe");
  });
  await test("each plan can use its own Price from Stripe (STRIPE_PRICE_ID / STRIPE_PRICE_ID_YEARLY)", async () => {
    process.env.STRIPE_PRICE_ID_YEARLY = "price_1Year"; stripeCalls.length = 0;
    await post("/api/stripe/checkout", free, { plan: "yearly" }); await post("/api/stripe/checkout", free, { plan: "monthly" });
    assert.deepStrictEqual([stripeCalls[0].form["line_items[0][price]"], stripeCalls[1].form["line_items[0][price]"], stripeCalls[1].form["line_items[0][price_data][unit_amount]"]], ["price_1Year", undefined, "1000"], "yearly uses its Price; monthly is unaffected");
    delete process.env.STRIPE_PRICE_ID_YEARLY;
  });
  await test("nobody is sold more than two years of plan: a purchase that would go past it is refused, one that fits is fine", async () => {
    stripeCalls.length = 0;
    await setPlan("paying@example.com", addMonths(Date.now(), 24)); assert.strictEqual((await post("/api/stripe/checkout", paying)).status, 409, "24 months ahead + 1 month is too much");
    await setPlan("paying@example.com", addMonths(Date.now(), 13)); assert.strictEqual((await post("/api/stripe/checkout", paying)).status, 200, "13 months ahead + 1 month is fine");
    assert.strictEqual((await post("/api/stripe/checkout", paying, { plan: "yearly" })).status, 409, "13 months ahead + 12 months is too much");
    await setPlan("paying@example.com", addMonths(Date.now(), 11)); assert.strictEqual((await post("/api/stripe/checkout", paying, { plan: "yearly" })).status, 200, "11 + 12 fits");
    await setPlan("paying@example.com", 0);
  });
  await test("when Stripe has a problem the person gets a friendly message — never Stripe's words, never the key — and the log is clean too", async () => {
    stripeMode = "error"; errors.length = 0;
    const r = await post("/api/stripe/checkout", free), t = await r.text();
    assert.strictEqual(r.status, 502); assert.ok(!t.includes(KEY) && !/Stripe is down/.test(t), t);
    assert.ok(!errors.join("\n").includes(KEY), "the key is not in the server log");
    stripeMode = "ok";
  });

  console.log = () => {}; // (the server logs every webhook it handles)
  await test("a webhook without a valid signature does nothing (no signature, wrong secret, altered body, replay of an old message)", async () => {
    const s = session({ user: idFree, email: "free@example.com" }), body = evt("checkout.session.completed", s);
    assert.strictEqual((await hook(body, { header: null })).status, 400, "no signature");
    assert.strictEqual((await hook(body, { secret: ["whsec", "someone_elses_secret"].join("_") })).status, 400, "wrong secret");
    const good = JSON.stringify(body); assert.strictEqual((await hook(null, { raw: good + " ", header: signedHeader(good) })).status, 400, "body changed after signing");
    assert.strictEqual((await hook(body, { t: Math.floor(Date.now() / 1000) - 3600 })).status, 400, "an hour-old message is a replay");
    assert.strictEqual((await userOf("free@example.com")).plan_expires_at || 0, 0, "the plan did not switch on");
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM payments")).n, 0);
  });
  await test("a signed, paid checkout switches the plan on for one month — and records the payment and the reason", async () => {
    const s = session({ user: idFree, email: "free@example.com", pi: "pi_free_1" }), r = await hook(evt("checkout.session.completed", s));
    assert.strictEqual(r.status, 200); assert.deepStrictEqual(await r.json(), { received: true });
    const u = await userOf("free@example.com"); assert.ok(near(u.plan_expires_at, addMonths(Date.now(), 1)), "one month from now");
    const p = await db.get("SELECT * FROM payments WHERE session_id = ?", [s.id]);
    assert.deepStrictEqual([p.status, p.amount, p.currency, p.months, p.user_id, p.email, p.payment_intent, p.livemode], ["paid", 1000, "usd", 1, idFree, "free@example.com", "pi_free_1", 0]);
    const a = await db.get("SELECT * FROM activations WHERE user_id = ? AND action = 'stripe_payment'", [idFree]);
    assert.deepStrictEqual([a.admin_email, a.months, a.expires_after === u.plan_expires_at], ["stripe", 1, true]);
    const me = await (await get("/api/me", free)).json(); assert.strictEqual(me.plan.active, true, "the website now treats them as a paid member");
  });
  await test("Stripe sending the same message again (or ten at the same instant) never adds a second month", async () => {
    const s = session({ user: idFree, email: "free@example.com", pi: "pi_free_2" }), body = evt("checkout.session.completed", s);
    const before = (await userOf("free@example.com")).plan_expires_at;
    const rs = await Promise.all(Array.from({ length: 10 }, () => hook(body))); assert.ok(rs.every((r) => r.status === 200), rs.map((r) => r.status).join());
    const after = (await userOf("free@example.com")).plan_expires_at; assert.strictEqual(after, addMonths(before, 1), "exactly one month was added");
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM payments WHERE session_id = ?", [s.id])).n, 1);
    await hook(body); assert.strictEqual((await userOf("free@example.com")).plan_expires_at, after, "a later repeat changes nothing");
  });
  await test("paying while you have time left adds a month to the END of your plan; paying after it ended starts from today", async () => {
    const end = Date.now() + 10 * DAY; await setPlan("paying@example.com", end);
    await hook(evt("checkout.session.completed", session({ user: idPaying, email: "paying@example.com" })));
    assert.strictEqual((await userOf("paying@example.com")).plan_expires_at, addMonths(end, 1));
    await setPlan("paying@example.com", Date.now() - 40 * DAY);
    await hook(evt("checkout.session.completed", session({ user: idPaying, email: "paying@example.com" })));
    assert.ok(near((await userOf("paying@example.com")).plan_expires_at, addMonths(Date.now(), 1)));
  });
  await test("a delayed payment method only switches the plan on when the money actually arrives", async () => {
    await setPlan("stranger@example.com", 0);
    const s = session({ user: idStranger, email: "stranger@example.com", extra: { payment_status: "unpaid" } });
    await hook(evt("checkout.session.completed", s)); assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at || 0, 0, "completed but unpaid: nothing yet");
    await hook(evt("checkout.session.async_payment_failed", s)); assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at || 0, 0, "failed: still nothing");
    await hook(evt("checkout.session.async_payment_succeeded", { ...s, payment_status: "paid" }));
    assert.ok(near((await userOf("stranger@example.com")).plan_expires_at, addMonths(Date.now(), 1)), "the money arrived");
    await hook(evt("checkout.session.completed", { ...s, payment_status: "paid" })); assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM payments WHERE session_id = ?", [s.id])).n, 1, "and only once");
  });
  await test("payments that aren't ours are ignored (another product, another mode, another app)", async () => {
    await setPlan("stranger@example.com", 0);
    for (const s of [session({ user: idStranger, metadata: { app: "someone-else" } }), session({ user: idStranger, extra: { mode: "subscription" } }), session({ user: idStranger, extra: { metadata: {} } })]) {
      assert.strictEqual((await hook(evt("checkout.session.completed", s))).status, 200);
    }
    assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at || 0, 0);
  });
  await test("a payment for an account that no longer exists is kept on record, doesn't crash, and switches nothing on", async () => {
    const s = session({ user: "no-such-user", email: "ghost@example.com" }); assert.strictEqual((await hook(evt("checkout.session.completed", s))).status, 200);
    const p = await db.get("SELECT status, user_id FROM payments WHERE session_id = ?", [s.id]); assert.deepStrictEqual([p.status, p.user_id], ["orphan", null]);
  });
  await test("the signature is checked over the exact bytes Stripe sent (pretty-printed JSON works; re-serialising would break it)", async () => {
    await setPlan("stranger@example.com", 0);
    const s = session({ user: idStranger, email: "stranger@example.com" }), pretty = JSON.stringify(evt("checkout.session.completed", s), null, 4);
    assert.strictEqual((await hook(null, { raw: pretty, header: signedHeader(pretty) })).status, 200);
    assert.ok(near((await userOf("stranger@example.com")).plan_expires_at, addMonths(Date.now(), 1)));
  });
  await test("a full refund takes the month back off (once); a partial refund, an unknown payment, or a repeat change nothing", async () => {
    await setPlan("stranger@example.com", 0);
    const s = session({ user: idStranger, email: "stranger@example.com", pi: "pi_refund_1" }); await hook(evt("checkout.session.completed", s));
    const paid = (await userOf("stranger@example.com")).plan_expires_at; assert.ok(paid > Date.now());
    const charge = (o) => ({ id: "ch_1", object: "charge", payment_intent: "pi_refund_1", amount: 1000, ...o });
    await hook(evt("charge.refunded", charge({ refunded: false, amount_refunded: 500 }))); assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at, paid, "partial refund: untouched");
    await hook(evt("charge.refunded", charge({ payment_intent: "pi_unknown", refunded: true, amount_refunded: 1000 }))); assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at, paid, "not one of ours");
    await hook(evt("charge.refunded", charge({ refunded: true, amount_refunded: 1000 })));
    const after = (await userOf("stranger@example.com")).plan_expires_at; assert.strictEqual(after, addMonths(paid, -1)); assert.ok(after <= Date.now() + 5000, "that month is gone, so the plan has ended");
    assert.strictEqual((await db.get("SELECT status FROM payments WHERE payment_intent = 'pi_refund_1'")).status, "refunded");
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM activations WHERE user_id = ? AND action = 'stripe_refund'", [idStranger])).n, 1);
    await hook(evt("charge.refunded", charge({ refunded: true, amount_refunded: 1000 }))); assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at, after, "a repeat doesn't take a second month");
  });
  await test("refunding one of two payments only removes that month", async () => {
    await setPlan("stranger@example.com", 0);
    await hook(evt("checkout.session.completed", session({ user: idStranger, pi: "pi_two_a" }))); await hook(evt("checkout.session.completed", session({ user: idStranger, pi: "pi_two_b" })));
    const both = (await userOf("stranger@example.com")).plan_expires_at; assert.ok(near(both, addMonths(Date.now(), 2), 8000));
    await hook(evt("charge.refunded", { id: "ch_2", object: "charge", payment_intent: "pi_two_a", refunded: true, amount_refunded: 1000, amount: 1000 }));
    assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at, addMonths(both, -1)); assert.ok((await userOf("stranger@example.com")).plan_expires_at > Date.now());
  });
  await test("a paid yearly checkout adds twelve months; a full refund of it takes exactly those twelve back", async () => {
    await setPlan("stranger@example.com", 0);
    const s = session({ user: idStranger, email: "stranger@example.com", pi: "pi_year_1", metadata: { plan: "yearly", months: "12" }, extra: { amount_total: 10000, amount_subtotal: 10000 } });
    assert.strictEqual((await hook(evt("checkout.session.completed", s))).status, 200);
    const u = await userOf("stranger@example.com"); assert.ok(near(u.plan_expires_at, addMonths(Date.now(), 12), 8000), "a year from today");
    const p = await db.get("SELECT amount, months FROM payments WHERE session_id = ?", [s.id]); assert.deepStrictEqual([p.amount, p.months], [10000, 12]);
    await hook(evt("checkout.session.completed", s)); assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at, u.plan_expires_at, "still once");
    await hook(evt("charge.refunded", { id: "ch_y", object: "charge", payment_intent: "pi_year_1", refunded: true, amount_refunded: 10000, amount: 10000 }));
    const after = (await userOf("stranger@example.com")).plan_expires_at; assert.strictEqual(after, addMonths(u.plan_expires_at, -12)); assert.ok(after <= Date.now() + 5000, "the year is gone");
  });
  await test("REAL-MONEY SAFETY: a payment that doesn't match the plan's price switches nothing on by itself — it is recorded for review", async () => {
    await setPlan("stranger@example.com", 0);
    const wrongAmount = session({ user: idStranger, email: "stranger@example.com", pi: "pi_wrong_1", metadata: { plan: "yearly", months: "12" } });  // a yearly checkout that only charged $10 (e.g. a Price in Stripe pointing at the wrong plan)
    const unknownPlan = session({ user: idStranger, pi: "pi_wrong_2", metadata: { plan: "pro", months: "12" } });
    const wrongCurrency = session({ user: idStranger, pi: "pi_wrong_3", extra: { currency: "pkr" } });
    errors.length = 0;
    for (const s of [wrongAmount, unknownPlan, wrongCurrency]) assert.strictEqual((await hook(evt("checkout.session.completed", s))).status, 200, "Stripe is told it was received (no endless retries)");
    assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at || 0, 0, "nothing was switched on");
    assert.deepStrictEqual((await db.all("SELECT status FROM payments WHERE payment_intent IN ('pi_wrong_1','pi_wrong_2','pi_wrong_3') ORDER BY payment_intent")).map((r) => r.status), ["review", "review", "review"]);
    assert.ok(errors.join("\n").includes("PAYMENT NEEDS REVIEW"), "and it says so, loudly, in the server log");
    await hook(evt("checkout.session.completed", wrongAmount)); assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM payments WHERE session_id = ?", [wrongAmount.id])).n, 1, "a repeat doesn't duplicate it");
  });
  await test("tax doesn't get in the way (the price is checked before tax), and the length comes from the plan — never from the message", async () => {
    await setPlan("stranger@example.com", 0);
    const taxed = session({ user: idStranger, email: "stranger@example.com", pi: "pi_tax_1", extra: { amount_total: 1190, amount_subtotal: 1000 } });
    await hook(evt("checkout.session.completed", taxed)); assert.ok(near((await userOf("stranger@example.com")).plan_expires_at, addMonths(Date.now(), 1), 8000), "a taxed monthly payment still gives one month");
    await setPlan("stranger@example.com", 0);
    const greedy = session({ user: idStranger, pi: "pi_greedy_1", metadata: { plan: "monthly", months: "12" } }); // the message claims 12 months for a $10 plan
    await hook(evt("checkout.session.completed", greedy)); assert.ok(near((await userOf("stranger@example.com")).plan_expires_at, addMonths(Date.now(), 1), 8000), "still one month");
  });
  await test("the owner's Payments list: admin only, test and live money kept apart, anything needing review counted", async () => {
    const owner = await signIn("owner@example.com");
    assert.strictEqual((await get("/api/admin/payments", paying)).status, 403, "an ordinary account can't see it");
    assert.strictEqual((await fetch(B + "/api/admin/payments")).status, 401);
    const r = await get("/api/admin/payments", owner), raw = await r.text(), j = JSON.parse(raw);
    assert.strictEqual(r.status, 200); assert.ok(j.payments.length > 5 && j.totals.test.paid.n > 3, "test payments are counted as test");
    assert.deepStrictEqual([j.mode, j.enabled], ["test", true]);
    assert.ok(j.needsReview >= 0 && j.payments.every((p) => p.id.length <= 10 && "status" in p && "live" in p && p.live === false));
    assert.ok(!raw.includes(KEY) && !raw.includes(WHSEC) && !/pi_|cs_test_paid/.test(raw), "no secrets and no full payment references");
    const rev = j.payments.filter((p) => p.status === "review").length; assert.ok(rev >= 3, "the review payments are listed");
  });
  await test("disputes and unrelated events are acknowledged and change nothing", async () => {
    const before = (await db.get("SELECT COUNT(*) AS n FROM activations")).n;
    for (const t of ["charge.dispute.created", "customer.created", "invoice.paid"]) assert.strictEqual((await hook(evt(t, { id: "x_1", object: "thing" }))).status, 200, t);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM activations")).n, before);
  });
  await test("the webhook is for Stripe only: it ignores the browser origin rules, isn't a page, and says so if payments aren't set up", async () => {
    assert.notStrictEqual((await fetch(B + "/api/stripe/webhook")).status, 200, "not readable by visiting it");
    setEnv(false); assert.strictEqual((await hook(evt("ping", {}))).status, 503); setEnv(true);
  });

  await test("coming back from Stripe: the page can ask 'did it go through?' — it activates once, only for the person who paid", async () => {
    await setPlan("free@example.com", 0);
    const s = session({ user: idFree, email: "free@example.com", pi: "pi_sync_1" }); sessionsById.set(s.id, s);
    const r = await post("/api/stripe/sync", free, { sessionId: s.id }), j = await r.json();
    assert.strictEqual(r.status, 200); assert.strictEqual(j.status, "fulfilled"); assert.strictEqual(j.plan.active, true);
    assert.strictEqual((await (await post("/api/stripe/sync", free, { sessionId: s.id })).json()).status, "already", "asking again adds nothing");
    await hook(evt("checkout.session.completed", s)); assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM payments WHERE session_id = ?", [s.id])).n, 1, "and the webhook arriving later adds nothing either");
    const theirs = session({ user: idFree, email: "free@example.com" }); sessionsById.set(theirs.id, theirs);
    await setPlan("stranger@example.com", 0);
    const steal = await post("/api/stripe/sync", stranger, { sessionId: theirs.id }); assert.strictEqual(steal.status, 403);
    assert.strictEqual((await userOf("stranger@example.com")).plan_expires_at || 0, 0, "nobody can claim someone else's payment");
    const unpaid = session({ user: idStranger, extra: { payment_status: "unpaid" } }); sessionsById.set(unpaid.id, unpaid);
    assert.strictEqual((await (await post("/api/stripe/sync", stranger, { sessionId: unpaid.id })).json()).status, "unpaid");
    assert.strictEqual((await post("/api/stripe/sync", stranger, { sessionId: "../../etc/passwd" })).status, 400);
    assert.strictEqual((await fetch(B + "/api/stripe/sync", { method: "POST", headers: { "content-type": "application/json", origin: B }, body: "{}" })).status, 401);
  });
  await test("deleting an account keeps the payment's amount and date for the books, and removes the person from it", async () => {
    const who = await signIn("leaver@example.com"), id = (await userOf("leaver@example.com")).id;
    const s = session({ user: id, email: "leaver@example.com", pi: "pi_leaver" }); await hook(evt("checkout.session.completed", s));
    assert.strictEqual((await post("/api/account/delete", who, { confirm: "DELETE" })).status, 200);
    const p = await db.get("SELECT * FROM payments WHERE session_id = ?", [s.id]); assert.deepStrictEqual([p.user_id, p.email, p.amount, p.currency], [null, null, 1000, "usd"]);
  });
  await test("the whole path works on Netlify: the bundled function verifies a signed webhook (plain and base64 bodies) and switches the plan on", async () => {
    const esbuild = require("esbuild"); const bundle = path.join(__dirname, "..", `.kuku-test-fn-${Date.now()}.js`); // inside the project so the database driver can be found
    esbuild.buildSync({ entryPoints: [path.join(__dirname, "..", "netlify", "functions", "api.js")], bundle: true, platform: "node", target: "node20", format: "cjs", outfile: bundle, logLevel: "silent" });
    const who = await signIn("netlify@example.com"), id = (await userOf("netlify@example.com")).id;
    for (const [label, b64, pathPart] of [["plain body", false, "/.netlify/functions/api/stripe/webhook"], ["base64 body", true, "/api/stripe/webhook"]]) {
      await setPlan("netlify@example.com", 0);
      const s = session({ user: id, email: "netlify@example.com" }), payload = JSON.stringify(evt("checkout.session.completed", s), null, 2);
      const script = `const { handler } = require(${JSON.stringify(bundle)}); handler({ httpMethod: "POST", path: ${JSON.stringify(pathPart)}, headers: { host: "kukulabs.online", "content-type": "application/json", "stripe-signature": ${JSON.stringify(signedHeader(payload))} }, multiValueHeaders: {}, queryStringParameters: {}, body: ${JSON.stringify(b64 ? Buffer.from(payload).toString("base64") : payload)}, isBase64Encoded: ${b64} }, {}).then((r) => { console.log(JSON.stringify({ status: r.statusCode, body: r.body })); process.exit(0); });`;
      const res = JSON.parse(execFileSync("node", ["-e", script], { env: { ...process.env, TURSO_DATABASE_URL: "", PORT: "4399", APP_URL: "https://kukulabs.online" }, encoding: "utf8" }).trim().split("\n").pop());
      assert.strictEqual(res.status, 200, `${label}: ${res.body}`);
      assert.ok(near((await userOf("netlify@example.com")).plan_expires_at, addMonths(Date.now(), 1)), `${label}: plan switched on`);
    }
    fs.rmSync(bundle, { force: true });
  });
  await test("what is stored is only what accounting needs: no card details, ever", async () => {
    const cols = (await db.all("PRAGMA table_info(payments)")).map((c) => c.name).sort();
    assert.deepStrictEqual(cols, ["amount", "created_at", "currency", "email", "livemode", "months", "payment_intent", "refunded_at", "session_id", "status", "user_id"]);
  });

  console.log = origLog; console.error = origErr;
  out(`\n${passed} passed${passed === n ? "" : `, ${n - passed} FAILED`}\n`);
  server.close(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error = origErr; console.log = origLog; console.error("CRASH", e); process.exit(1); });
