// tests/events.test.js — the funnel event log: what the browser may report, what only the server may write, and the funnel the admin sees.
const os = require("os");
const path = require("path");
const assert = require("assert");
const PORT = 4327;
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-events-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", ADMIN_EMAILS: "owner@example.com", GA4_API_SECRET: "" });
const realFetch = global.fetch; let profile = null; const outbound = [];
global.fetch = async (url, o) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }));
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile));
  if (u.startsWith("https://www.google-analytics.com/")) { outbound.push({ url: u, body: JSON.parse(o.body) }); return new Response("", { status: 204 }); }
  return realFetch(url, o);
};
const app = require("../server/app"), db = require("../server/db"), E = require("../server/utils/events"), S = require("../server/utils/stripe"), B = `http://localhost:${PORT}`;
const { addMonths } = require("../server/utils/config");
let passed = 0;
async function signIn(email) {
  profile = { sub: "g-" + email, email, name: "T", email_verified: true };
  const s = await fetch(B + "/api/auth/google", { redirect: "manual" }); const state = new URL(s.headers.get("location")).searchParams.get("state");
  const sc = s.headers.getSetCookie().find((c) => c.startsWith("kuku_oauth_state=")).split(";")[0];
  const cb = await fetch(`${B}/api/auth/google/callback?code=x&state=${state}`, { redirect: "manual", headers: { cookie: sc } });
  return cb.headers.getSetCookie().find((c) => c.startsWith("kuku_session=")).split(";")[0];
}
const send = (events, cookie, headers = {}) => fetch(B + "/api/events", { method: "POST", headers: { "content-type": "application/json", origin: B, "user-agent": "test-browser/1", "x-nf-client-connection-ip": "198.51.100.7" /* the visitor's address, as Netlify supplies it */, ...(cookie ? { cookie } : {}), ...headers }, body: JSON.stringify({ events }) });
const rows = (name) => db.all("SELECT * FROM events WHERE name = ? ORDER BY id", [name]);
const idOf = async (email) => (await db.get("SELECT id FROM users WHERE email = ?", [email])).id;
const params = (r) => JSON.parse(r.params);
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.stack || e.message}`); } }
let seq = 0;
const invoice = (o) => ({ id: o.id || `in_ev${++seq}`, object: "invoice", status: "paid", amount_paid: o.paid == null ? 1000 : o.paid, subtotal: o.paid == null ? 1000 : o.paid, currency: "usd", customer: "cus_ev1", customer_email: null, billing_reason: o.reason || "subscription_create", livemode: false,
  lines: { data: [{ period: { start: Math.floor(Date.now() / 1000), end: Math.floor(addMonths(Date.now(), 1) / 1000) } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: o.sub || "sub_ev1", metadata: { app: S.APP_TAG, user_id: o.user, plan: o.plan || "monthly", ...(o.meta || {}) } } }, payment_intent: null });

(async () => {
  const server = app.listen(PORT); await db.ensureSchema();
  console.log("\nFunnel event tests\n");

  await test("the event list is the measurement plan: every name in the spec is accepted, with its parameters", async () => {
    for (const n of ["landing_view", "guest_generate_started", "generate_completed", "download_clicked", "signup_prompt_shown", "signup_prompt_clicked", "sign_up", "onboarding_completed", "activation", "free_usage_80", "free_limit_reached", "paywall_viewed", "paywall_cta_clicked", "pricing_viewed", "calculator_used", "begin_checkout", "checkout_failed", "purchase", "subscription_cancelled", "redeem_success", "share_clicked", "share_link_opened"]) assert.ok(E.SPEC[n], n);
    assert.deepStrictEqual(E.SPEC.generate_completed, ["voice_id", "chars", "ms_to_first_audio", "engine", "tier"]);
    assert.deepStrictEqual(E.SPEC.begin_checkout, ["provider", "plan", "billing", "value"]);
    assert.deepStrictEqual(E.STEPS.map((s) => s.key), ["visitors", "guest_generations", "sign_ups", "activated", "paywall_views", "checkouts", "paid"]);
  });

  await test("a visitor with no account is counted, without a cookie and without their IP address being stored", async () => {
    const r = await send([{ name: "landing_view", params: { page_type: "home", referrer_group: "search", utm_source: "google" }, page: "/" }]);
    assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).saved, 1);
    assert.strictEqual(r.headers.getSetCookie().length, 0, "no cookie is set");
    const [row] = await rows("landing_view");
    assert.deepStrictEqual(params(row), { page_type: "home", referrer_group: "search", utm_source: "google" });
    assert.ok(/^v[0-9a-f]{24}$/.test(row.visitor) && row.user_id === null && row.page === "/");
    assert.ok(!/127\.0\.0\.1|::1|localhost/.test(JSON.stringify(row)), "no address in the row");
    // the same browser on the same day is the same visitor; a different browser is a different one
    await send([{ name: "landing_view", params: { page_type: "pricing" }, page: "/pricing" }]);
    await send([{ name: "landing_view", params: { page_type: "home" }, page: "/" }], null, { "user-agent": "another-browser/2" });
    const all = await rows("landing_view");
    assert.strictEqual(all[1].visitor, all[0].visitor); assert.notStrictEqual(all[2].visitor, all[0].visitor);
  });

  await test("only allowlisted names and parameters are saved: never free text, never a made-up event", async () => {
    const before = (await db.get("SELECT COUNT(*) AS n FROM events")).n;
    const r = await send([
      { name: "generate_completed", params: { voice_id: "alba", chars: 420, ms_to_first_audio: 812.4, engine: "phonon", tier: "free", text: "my private script", audio: "AAAA" }, page: "/#/studio?x=secret" },
      { name: "made_up_event", params: { a: 1 } },
      { name: "landing_view", params: { page_type: "x".repeat(500) }, page: "javascript:alert(1)" },
    ]);
    assert.strictEqual((await r.json()).saved, 2);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM events")).n, before + 2);
    const g = (await rows("generate_completed"))[0];
    assert.deepStrictEqual(params(g), { voice_id: "alba", chars: 420, ms_to_first_audio: 812.4, engine: "phonon", tier: "free" });
    assert.strictEqual(g.page, "/#/studio", "the query string is dropped");
    assert.ok(!/private script|AAAA|secret/.test(JSON.stringify(await db.all("SELECT * FROM events"))), "nothing off the list reached the database");
    const long = (await rows("landing_view")).pop();
    assert.strictEqual(params(long).page_type.length, 120); assert.strictEqual(long.page, null);
  });

  await test("a browser can't claim a purchase, a cancellation or a redeemed code", async () => {
    const cookie = await signIn("mallory@example.com");
    const r = await send([{ name: "purchase", params: { value: 10, plan: "basic" } }, { name: "subscription_cancelled", params: {} }, { name: "redeem_success", params: { code_type: "month" } }], cookie);
    assert.strictEqual((await r.json()).saved, 0);
    assert.strictEqual((await rows("purchase")).length + (await rows("subscription_cancelled")).length + (await rows("redeem_success")).length, 0);
  });

  await test("a forged cross-site report is refused, and a flood is cut to 20 events", async () => {
    const x = await fetch(B + "/api/events", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ events: [{ name: "landing_view", params: {} }] }) });
    assert.strictEqual(x.status, 403);
    const r = await send(Array.from({ length: 60 }, () => ({ name: "pricing_viewed", params: { billing_toggle: "monthly" }, page: "/pricing" })));
    assert.strictEqual((await r.json()).saved, 20);
    assert.strictEqual((await send("nonsense")).status, 200, "a body without a list is simply nothing");
  });

  await test("sign_up is written by the server when the account is created: once, with the method; the browser only adds the entry page", async () => {
    const cookie = await signIn("new@example.com"), id = await idOf("new@example.com");
    let su = (await rows("sign_up")).filter((r) => r.user_id === id);
    assert.strictEqual(su.length, 1); assert.deepStrictEqual(params(su[0]), { method: "google" });
    await send([{ name: "sign_up", params: { method: "google", entry_page: "/text-to-speech" } }], cookie);
    await send([{ name: "sign_up", params: { method: "google", entry_page: "/somewhere-else" } }], cookie);
    await signIn("new@example.com"); // signing in again is not a second sign-up
    su = (await rows("sign_up")).filter((r) => r.user_id === id);
    assert.strictEqual(su.length, 1); assert.deepStrictEqual(params(su[0]), { method: "google", entry_page: "/text-to-speech" });
    assert.strictEqual((await (await send([{ name: "sign_up", params: { method: "google" } }])).json()).saved, 0, "a visitor without an account can't sign up by saying so");
  });

  await test("activation is once per account, however many times it is played", async () => {
    const cookie = await signIn("new@example.com"), id = await idOf("new@example.com");
    for (let i = 0; i < 3; i++) await send([{ name: "activation", params: {} }], cookie);
    assert.strictEqual((await rows("activation")).filter((r) => r.user_id === id).length, 1);
  });

  await test("purchase: written by the server when a paid invoice switches the plan on, exactly once per invoice", async () => {
    const id = await idOf("new@example.com");
    const inv = invoice({ user: id, id: "in_first_1" });
    assert.strictEqual((await S.fulfillInvoice(inv)).status, "fulfilled");
    assert.strictEqual((await S.fulfillInvoice(inv)).status, "already"); // Stripe repeats its message, or the page asks "did it go through?"
    assert.strictEqual((await S.fulfillInvoice(inv)).status, "already");
    const p = (await rows("purchase")).filter((r) => r.user_id === id);
    assert.strictEqual(p.length, 1);
    assert.deepStrictEqual(params(p[0]), { plan: "basic", billing: "monthly", value: 10, currency: "USD", affiliate: 0, transaction_id: "in_first_1", renewal: 0 });
    assert.strictEqual(p[0].dedup_key, "purchase:in_first_1");
  });

  await test("purchase reconciles with the payments table: one event per paid invoice, the same amounts; renewals are marked", async () => {
    const id = await idOf("new@example.com");
    await S.fulfillInvoice(invoice({ user: id, id: "in_renew_1", reason: "subscription_cycle" }));
    const yr = await signIn("yearly@example.com"), yid = await idOf("yearly@example.com");
    await S.fulfillInvoice(invoice({ user: yid, id: "in_year_1", plan: "yearly", paid: 10000, sub: "sub_ev_year", meta: { affiliate_id: "aff_x" } }));
    await S.fulfillInvoice(invoice({ user: yid, id: "in_wrong_1", plan: "yearly", paid: 500, sub: "sub_ev_year" })); // a wrong amount: flagged for review, not a sale
    const paid = await db.all("SELECT session_id, amount FROM payments WHERE status = 'paid' ORDER BY session_id");
    const ev = (await rows("purchase")).map((r) => ({ session_id: params(r).transaction_id, amount: Math.round(params(r).value * 100) })).sort((a, b) => a.session_id.localeCompare(b.session_id));
    assert.deepStrictEqual(ev, paid.map((r) => ({ session_id: r.session_id, amount: Number(r.amount) })));
    assert.strictEqual(ev.length, 3);
    const by = Object.fromEntries((await rows("purchase")).map((r) => [params(r).transaction_id, params(r)]));
    assert.strictEqual(by.in_renew_1.renewal, 1); assert.deepStrictEqual([by.in_year_1.billing, by.in_year_1.value, by.in_year_1.affiliate, by.in_year_1.coupon], ["yearly", 100, 1, "referral"]);
    assert.ok(yr);
  });

  await test("subscription_cancelled: written by the server when a subscription ends, once", async () => {
    const id = await idOf("new@example.com"), started = Math.floor((Date.now() - 40 * 86400000) / 1000);
    const sub = { id: "sub_ev1", object: "subscription", status: "canceled", metadata: { app: S.APP_TAG, user_id: id }, ended_at: Math.floor(Date.now() / 1000), start_date: started, cancellation_details: { feedback: "too_expensive" } };
    await S.endSubscription(sub); await S.endSubscription(sub);
    const c = (await rows("subscription_cancelled")).filter((r) => r.user_id === id);
    assert.strictEqual(c.length, 1); assert.deepStrictEqual(params(c[0]), { reason_if_known: "too_expensive", lifetime_days: 40 });
  });

  await test("nothing is sent to Google from the server unless GA4_API_SECRET is set; with it, the purchase goes once", async () => {
    assert.strictEqual(outbound.length, 0, "no secret, no request");
    process.env.GA4_API_SECRET = "test-secret";
    const id = await idOf("yearly@example.com");
    const inv = invoice({ user: id, id: "in_ga_1", plan: "yearly", paid: 10000, sub: "sub_ev_year", reason: "subscription_cycle" });
    await S.fulfillInvoice(inv); await S.fulfillInvoice(inv);
    process.env.GA4_API_SECRET = "";
    assert.strictEqual(outbound.length, 1);
    assert.ok(outbound[0].url.includes("measurement_id=G-EE4X9K6FWG") && outbound[0].body.events[0].name === "purchase" && outbound[0].body.events[0].params.transaction_id === "in_ga_1");
    assert.ok(!JSON.stringify(outbound[0].body).includes(id), "the account id itself is not sent");
  });

  await test("the funnel counts PEOPLE at each step, and is for admins only", async () => {
    assert.strictEqual((await fetch(B + "/api/admin/funnel")).status, 401);
    assert.strictEqual((await fetch(B + "/api/admin/funnel", { headers: { cookie: await signIn("mallory@example.com") } })).status, 403);
    const owner = await signIn("owner@example.com");
    const cookie = await signIn("new@example.com");
    await send([{ name: "paywall_viewed", params: { reason: "weekly_limit_reached", surface: "tts_inline", price_shown: "$10" } }, { name: "paywall_viewed", params: { reason: "script_too_long", surface: "tts_inline", price_shown: "$10" } }, { name: "begin_checkout", params: { provider: "stripe", plan: "basic", billing: "monthly", value: 10 } }], cookie);
    const j = await (await fetch(B + "/api/admin/funnel?days=30", { headers: { cookie: owner } })).json();
    const by = Object.fromEntries(j.steps.map((s) => [s.key, s]));
    assert.strictEqual(j.days, 30); assert.strictEqual(j.steps.length, 7);
    assert.strictEqual(by.visitors.people, 2, "two browsers, however many pages they opened");
    assert.strictEqual(by.guest_generations.people, 0);
    assert.strictEqual(by.sign_ups.people, 4); // mallory, new, yearly, owner
    assert.strictEqual(by.activated.people, 1);
    assert.deepStrictEqual([by.paywall_views.people, by.paywall_views.events], [1, 2]);
    assert.strictEqual(by.checkouts.people, 1);
    assert.strictEqual(by.paid.people, 2, "two people paid for the first time; their renewals don't count again");
    assert.strictEqual(by.activated.fromPrevious, 25); assert.strictEqual(by.visitors.fromPrevious, null);
    assert.strictEqual(by.visitors.previousPeople, 0);
  });

  await test("the visitor code can't be traced back: tomorrow's salt is different, and yesterday's is deleted", async () => {
    const req = { headers: { "user-agent": "ua" }, ip: "203.0.113.9" };
    const today = await E.visitorKey(req), tomorrow = await E.visitorKey(req, Date.now() + 86400000);
    assert.notStrictEqual(today, tomorrow);
    assert.strictEqual((await db.all("SELECT key FROM app_settings WHERE key LIKE 'events_salt:%'")).length, 1, "only one day's salt is ever kept");
  });

  await test("deleting an account deletes its events", async () => {
    const cookie = await signIn("mallory@example.com"), id = await idOf("mallory@example.com");
    await send([{ name: "landing_view", params: { page_type: "home" } }], cookie);
    assert.ok((await db.get("SELECT COUNT(*) AS n FROM events WHERE user_id = ?", [id])).n >= 2);
    const r = await fetch(B + "/api/account/delete", { method: "POST", headers: { "content-type": "application/json", cookie, origin: B }, body: JSON.stringify({ confirm: "DELETE" }) });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await db.get("SELECT COUNT(*) AS n FROM events WHERE user_id = ?", [id])).n, 0);
  });

  await test("the browser's tracker and the app agree with the server's list (no event name is misspelt anywhere)", async () => {
    const fs = require("fs"), dir = path.join(__dirname, "..", "public", "assets", "js");
    const used = new Set();
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/(?:kukuTrack|\btrack)\(\s*"([a-z0-9_]+)"/g)) used.add(m[1]);
    for (const n of used) assert.ok(E.SPEC[n], `"${n}" is reported by the browser but is not in server/utils/events.js`);
    for (const n of ["landing_view", "generate_completed", "download_clicked", "sign_up", "activation", "free_usage_80", "free_limit_reached", "paywall_viewed", "paywall_cta_clicked", "pricing_viewed", "begin_checkout", "checkout_failed", "share_clicked"]) assert.ok(used.has(n), `${n} is wired in the browser`);
    const g = fs.readFileSync(path.join(dir, "gtag.js"), "utf8");
    assert.ok(/gtag\("event", name, params\)/.test(g) && /\/api\/events/.test(g), "each event goes to Google Analytics AND the site's own log");
  });

  console.log(`\n${passed} passed\n`);
  server.close();
  process.exit(process.exitCode || 0);
})();
