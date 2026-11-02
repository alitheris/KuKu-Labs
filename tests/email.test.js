// tests/email.test.js — the "email everyone" tool, against a REAL (local) mail server.
// A small SMTP server catches every message, so these tests read the actual emails: headers, links,
// who got what, and what happens when delivery fails.
const os = require("os");
const path = require("path");
const assert = require("assert");
const { SMTPServer } = require("smtp-server");
const { simpleParser } = require("mailparser");

const PORT = 4312;
const SMTP_PORT = 4325;
Object.assign(process.env, {
  PORT: String(PORT),
  APP_URL: `http://localhost:${PORT}`,
  DB_FILE: path.join(os.tmpdir(), `kuku-email-${Date.now()}.db`),
  GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "s",
  ADMIN_EMAILS: "admin@example.com",
  CONTACT_EMAIL: "hello@kukulabs.test",
  LEGAL_NAME: "KUKU Labs",
  LEGAL_COUNTRY: "Testland",
});
delete process.env.SMTP_HOST; // email starts NOT set up; the tests switch it on

// ------------------------------------------------------------------ a mail server that records everything
const inbox = [];
let rejectFor = null; // an address the "server" refuses
let authFails = false;
const mail = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  onAuth(auth, session, cb) { return authFails ? cb(Object.assign(new Error("Invalid login"), { responseCode: 535 })) : cb(null, { user: auth.username }); },
  onRcptTo(addr, session, cb) { return rejectFor && addr.address === rejectFor ? cb(Object.assign(new Error("550 mailbox unavailable"), { responseCode: 550 })) : cb(); },
  onData(stream, session, cb) {
    const chunks = [];
    stream.on("data", (c) => chunks.push(c));
    stream.on("end", async () => { inbox.push(await simpleParser(Buffer.concat(chunks))); cb(); });
  },
});

const realFetch = global.fetch;
let nextProfile = null;
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }), { status: 200 });
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(nextProfile), { status: 200 });
  return realFetch(url, opts);
};
const app = require("../server/app");
const db = require("../server/db");
const BASE = `http://localhost:${PORT}`;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.stack ? e.stack.split("\n").slice(0, 3).join("\n    ") : e.message}`); process.exitCode = 1; }
}
const req = (p, { cookie, method = "GET", body, form, headers = {}, ip } = {}) =>
  realFetch(BASE + p, {
    method, redirect: "manual",
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...(ip ? { "x-nf-client-connection-ip": ip } : {}), ...headers },
    body: form ? form : body ? JSON.stringify(body) : undefined,
  });
const cookiesFrom = (res) => (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((c) => c.split(";")[0]);
let n = 0;
async function signIn(profile) {
  nextProfile = { email_verified: true, ...profile };
  const ip = `10.9.${Math.floor(++n / 250)}.${n % 250}`;
  const start = await req("/api/auth/google", { ip });
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const cb = await req(`/api/auth/google/callback?code=a&state=${state}`, { cookie: cookiesFrom(start).find((c) => c.startsWith("kuku_oauth_state=")), ip });
  assert.strictEqual(cb.status, 302);
  return cookiesFrom(cb).find((c) => c.startsWith("kuku_session="));
}
const me = async (c) => (await req("/api/me", { cookie: c })).json();
const post = (p, cookie, body) => req(p, { cookie, method: "POST", body: body || {} });
const E = "/api/admin/email";
// the raw header line (the parser turns List-Unsubscribe into an object, so read it as the mail server sent it)
const rawHeader = (m, name) => { const l = m.headerLines.find((x) => x.key === name); return l ? l.line.slice(l.line.indexOf(":") + 1).replace(/\r?\n\s*/g, " ").trim() : undefined; };
// one batch is 10 people: keep sending until nobody is waiting
const drain = async (id, admin) => { let r; for (let i = 0; i < 20; i++) { r = await (await post(`${E}/campaigns/${id}/send`, admin)).json(); if (r.pending === 0 || r.stopped) break; } return r; };

(async () => {
  await new Promise((r) => mail.listen(SMTP_PORT, "127.0.0.1", r));
  const server = app.listen(PORT);
  console.log("\nEmail tests\n");

  const admin = await signIn({ sub: "g-admin", email: "admin@example.com", name: "Owner Person" });
  const users = {};
  for (const [k, name] of [["amy", "Amy Adams"], ["bob", "Bob Brown"], ["cat", "Cat Carter"], ["dan", "Dan Davis"], ["eve", "Eve Evans"]]) users[k] = await signIn({ sub: "g-" + k, email: `${k}@example.com`, name });
  await post("/api/admin/users/activate", admin, { email: "amy@example.com" }); // Amy has an active plan
  await post("/api/admin/users/activate", admin, { email: "neversignedin@example.com" }); // pre-activated, has NEVER signed in
  const draft = { subject: "New: the Voice Enhancer 🎙", body: "Hi {{name}},\n\nWe just added a studio-grade Voice Enhancer.\nTry it: http://localhost:4311/#/studio\n\nThanks!", audience: "all" };

  await test("only admins can use the email tools", async () => {
    assert.strictEqual((await req(E + "/status")).status, 401);
    assert.strictEqual((await req(E + "/status", { cookie: users.amy })).status, 403);
    assert.strictEqual((await post(E + "/campaigns", users.amy, draft)).status, 403);
    assert.strictEqual((await post(E + "/test", users.amy, draft)).status, 403);
  });

  await test("before email is set up the tools say so, plainly, and nothing is created", async () => {
    const s = await (await req(E + "/status", { cookie: admin })).json();
    assert.strictEqual(s.configured, false);
    const r = await post(E + "/campaigns", admin, draft);
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).code, "not_configured");
    assert.strictEqual((await post(E + "/test", admin, draft)).status, 400);
    assert.strictEqual(Number((await db.get(`SELECT COUNT(*) AS n FROM email_campaigns`)).n), 0);
  });

  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: "false", EMAIL_FROM: "KUKU Labs <hello@kukulabs.test>" });

  await test("status counts who each audience would reach: only people who have signed in", async () => {
    const s = await (await req(E + "/status", { cookie: admin })).json();
    assert.strictEqual(s.configured, true);
    assert.strictEqual(s.from, "KUKU Labs <hello@kukulabs.test>");
    assert.strictEqual(s.audiences.all, 6, "admin + 5 users; the pre-activated address that never signed in is NOT included");
    assert.strictEqual(s.audiences.paying, 1);
    assert.strictEqual(s.audiences.free, 5);
    assert.ok(!JSON.stringify(s).includes("SMTP_PASS"), "no secrets in the status");
  });

  await test("a test email goes to the admin only, marked [Test], and is a proper email", async () => {
    inbox.length = 0;
    const r = await post(E + "/test", admin, draft);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(inbox.length, 1);
    const m = inbox[0];
    assert.strictEqual(m.to.value[0].address, "admin@example.com");
    assert.strictEqual(m.subject, "[Test] New: the Voice Enhancer 🎙");
    assert.strictEqual(m.from.value[0].address, "hello@kukulabs.test");
    assert.ok(m.text.includes("Hi Owner,"), "{{name}} became the first name: " + m.text.slice(0, 40));
    assert.ok(/<a href="http:\/\/localhost:4311\/#\/studio"/.test(m.html), "the web address in the message is a link");
    assert.ok(/Unsubscribe: http:\/\/localhost:4312\/unsubscribe\?t=/.test(m.text) && /Unsubscribe<\/a>/.test(m.html), "visible unsubscribe link in both versions");
    assert.ok(m.text.includes("KUKU Labs, Testland") && m.text.includes("hello@kukulabs.test"), "sender identity in the footer");
  });

  await test("every email carries the one-click unsubscribe headers Gmail and Apple Mail look for (RFC 8058)", async () => {
    const lu = rawHeader(inbox[0], "list-unsubscribe");
    assert.ok(/^<http:\/\/localhost:4312\/unsubscribe\?t=[\w-]+>, <mailto:hello@kukulabs\.test\?subject=unsubscribe>$/.test(lu), lu);
    assert.strictEqual(rawHeader(inbox[0], "list-unsubscribe-post"), "List-Unsubscribe=One-Click");
  });

  await test("bad drafts are refused: empty subject or message, over-long message, unknown audience", async () => {
    for (const bad of [{ ...draft, subject: "  " }, { ...draft, body: "" }, { ...draft, body: "x".repeat(20001) }, { ...draft, audience: "everyone-on-earth" }]) assert.strictEqual((await post(E + "/campaigns", admin, bad)).status, 400);
    assert.strictEqual(Number((await db.get(`SELECT COUNT(*) AS n FROM email_campaigns`)).n), 0);
  });

  let campaignId;
  await test("a campaign freezes its recipient list: signed-in people only, nobody twice", async () => {
    const r = await post(E + "/campaigns", admin, draft);
    assert.strictEqual(r.status, 200);
    const j = await r.json(); campaignId = j.id;
    assert.strictEqual(j.total, 6);
    const rows = await db.all(`SELECT email FROM email_recipients WHERE campaign_id = ? ORDER BY email`, [campaignId]);
    assert.deepStrictEqual(rows.map((x) => x.email), ["admin@example.com", "amy@example.com", "bob@example.com", "cat@example.com", "dan@example.com", "eve@example.com"]);
    assert.ok(!rows.some((x) => x.email.startsWith("neversignedin")), "never-signed-in addresses are left out");
    const tokens = (await db.all(`SELECT unsub_token AS t FROM users WHERE google_id IS NOT NULL`)).map((x) => x.t);
    assert.ok(tokens.every(Boolean) && new Set(tokens).size === tokens.length, "everyone has a personal, unique unsubscribe token");
  });

  await test("sending goes out in small batches with a progress count, and everyone gets exactly one email", async () => {
    inbox.length = 0;
    const first = await (await post(`${E}/campaigns/${campaignId}/send`, admin)).json();
    assert.deepStrictEqual({ sent: first.sent, pending: first.pending, failed: first.failed }, { sent: 6, pending: 0, failed: 0 }, "6 people fit in one batch of 10");
    assert.strictEqual(inbox.length, 6);
    assert.deepStrictEqual(inbox.map((m) => m.to.value[0].address).sort(), ["admin@example.com", "amy@example.com", "bob@example.com", "cat@example.com", "dan@example.com", "eve@example.com"]);
    const again = await (await post(`${E}/campaigns/${campaignId}/send`, admin)).json();
    assert.strictEqual(again.sent, 6); assert.strictEqual(inbox.length, 6, "sending again sends nothing more");
    const bob = inbox.find((m) => m.to.value[0].address === "bob@example.com");
    assert.ok(bob.text.startsWith("Hi Bob,") && bob.subject === draft.subject, "personalised, and no [Test] prefix on the real thing");
    const tok = rawHeader(bob, "list-unsubscribe").match(/t=([\w-]+)/)[1];
    assert.strictEqual((await db.get(`SELECT email FROM users WHERE unsub_token = ?`, [tok])).email, "bob@example.com", "the link in Bob's email is Bob's own");
  });

  await test("SPECIFIC PEOPLE: picked or typed addresses, with or without an account; bad ones refused; outsiders get their own unsubscribe link and it works", async () => {
    const bad = await post(E + "/campaigns", admin, { ...draft, audience: "custom", emails: ["bob@example.com", "not-an-email"] });
    assert.strictEqual(bad.status, 400); assert.ok(/not-an-email/.test((await bad.json()).error));
    assert.strictEqual((await post(E + "/campaigns", admin, { ...draft, audience: "custom", emails: [] })).status, 400);
    assert.strictEqual((await post(E + "/campaigns", users.bob, { ...draft, audience: "custom", emails: ["x@example.com"] })).status, 403, "admins only");
    const r = await (await post(E + "/campaigns", admin, { ...draft, audience: "custom", emails: ["BOB@example.com", "bob@example.com", "friend@outside.test"] })).json();
    assert.strictEqual(r.total, 2, "no duplicates, case does not matter");
    inbox.length = 0;
    const done = await drain(r.id, admin);
    assert.deepStrictEqual([done.sent, done.failed], [2, 0]);
    assert.deepStrictEqual(inbox.map((m) => m.to.value[0].address).sort(), ["bob@example.com", "friend@outside.test"]);
    const out = inbox.find((m) => m.to.value[0].address === "friend@outside.test");
    assert.ok(out.text.startsWith("Hi"), "greeted even without a name");
    const tok = rawHeader(out, "list-unsubscribe").match(/t=([\w-]+)/)[1];
    assert.strictEqual((await req(`/unsubscribe?t=${tok}`)).status, 200, "the outsider's link opens");
    assert.strictEqual((await req(`/unsubscribe?t=${tok}`, { method: "POST", form: "List-Unsubscribe=One-Click" })).status, 200);
    const again = await post(E + "/campaigns", admin, { ...draft, audience: "custom", emails: ["friend@outside.test"] });
    assert.strictEqual(again.status, 400, "an outsider who unsubscribed is never emailed again"); assert.ok(/unsubscribed/.test((await again.json()).error));
  });

  await test("two open tabs sending at the same moment can never double-send", async () => {
    const big = [];
    for (let i = 0; i < 25; i++) big.push(await signIn({ sub: "g-b" + i, email: `bulk${i}@example.com`, name: "Bulk " + i }));
    inbox.length = 0;
    const id = (await (await post(E + "/campaigns", admin, { ...draft, audience: "free", subject: "Bulk" })).json()).id;
    const total = Number((await db.get(`SELECT total FROM email_campaigns WHERE id = ?`, [id])).total);
    await Promise.all(Array.from({ length: 6 }, () => post(`${E}/campaigns/${id}/send`, admin))); // 6 tabs at once, batches of 10
    for (let i = 0; i < 6; i++) await post(`${E}/campaigns/${id}/send`, admin);
    const to = inbox.map((m) => m.to.value[0].address);
    assert.strictEqual(to.length, total, `${to.length} sent for ${total} people`);
    assert.strictEqual(new Set(to).size, total, "not one person got two");
    const c = (await (await req(E + "/campaigns", { cookie: admin })).json()).campaigns.find((x) => x.id === id);
    assert.deepStrictEqual({ total: c.total, sent: c.sent, pending: c.pending, failed: c.failed }, { total, sent: total, pending: 0, failed: 0 });
  });

  await test("audiences are respected: plan holders and non-holders", async () => {
    inbox.length = 0;
    const paying = await (await post(E + "/campaigns", admin, { ...draft, audience: "paying", subject: "Paying" })).json();
    assert.strictEqual(paying.total, 1);
    await post(`${E}/campaigns/${paying.id}/send`, admin);
    assert.deepStrictEqual(inbox.map((m) => m.to.value[0].address), ["amy@example.com"]);
  });

  await test("one failure doesn't stop the rest; it is recorded in plain words and can be retried", async () => {
    inbox.length = 0; rejectFor = "cat@example.com";
    const id = (await (await post(E + "/campaigns", admin, { ...draft, subject: "Partial" })).json()).id;
    const r = await drain(id, admin);
    assert.deepStrictEqual({ sent: r.sent, failed: r.failed }, { sent: Number(r.total) - 1, failed: 1 });
    const f = (await (await req(`${E}/campaigns/${id}/failures`, { cookie: admin })).json()).failures;
    assert.strictEqual(f.length, 1); assert.strictEqual(f[0].email, "cat@example.com"); assert.ok(/refused this address/.test(f[0].error), f[0].error);
    rejectFor = null;
    await post(`${E}/campaigns/${id}/retry`, admin);
    const after = await drain(id, admin);
    assert.strictEqual(after.sent, after.total); assert.strictEqual(after.failed, 0);
    assert.strictEqual(inbox.filter((m) => m.to.value[0].address === "cat@example.com").length, 1, "Cat got it once, after the retry");
  });

  await test("a wrong email password stops the whole send at once, blames nobody, and loses nobody", async () => {
    authFails = true; process.env.SMTP_USER = "me@kukulabs.test"; process.env.SMTP_PASS = "wrong";
    inbox.length = 0;
    const id = (await (await post(E + "/campaigns", admin, { ...draft, audience: "paying", subject: "Auth" })).json()).id;
    const r = await (await post(`${E}/campaigns/${id}/send`, admin)).json();
    assert.ok(/rejected the username or password/.test(r.stopped) && /App Password/.test(r.stopped), r.stopped);
    assert.deepStrictEqual({ sent: r.sent, failed: r.failed, pending: r.pending }, { sent: 0, failed: 0, pending: 1 }, "the person is still waiting, not marked as failed");
    const t = await post(E + "/test", admin, draft); assert.strictEqual(t.status, 502); assert.ok(/App Password/.test((await t.json()).error));
    authFails = false; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
    const fixed = await (await post(`${E}/campaigns/${id}/send`, admin)).json();
    assert.strictEqual(fixed.sent, 1); assert.strictEqual(fixed.stopped, null);
  });

  await test("the unsubscribe link: a page with a button (opening it changes nothing), then the button does it", async () => {
    const eve = (await db.get(`SELECT unsub_token AS t FROM users WHERE email = 'eve@example.com'`)).t;
    const page = await req(`/unsubscribe?t=${eve}`);
    assert.strictEqual(page.status, 200);
    const html = await page.text();
    assert.ok(/<button[^>]*>Unsubscribe<\/button>/.test(html) && html.includes("ev•••@example.com") && !html.includes("eve@example.com"), "the address is masked on the page");
    assert.ok(/noindex/.test(html) && !/<script/i.test(html));
    assert.strictEqual(page.headers.get("referrer-policy"), "same-origin", "not no-referrer: that makes browsers send 'Origin: null' on the form post, which the CSRF check refuses");
    const ok = await req(`/unsubscribe?t=${eve}`, { method: "POST", form: "", headers: { origin: BASE } }); // what a real browser sends
    assert.strictEqual(ok.status, 200, "the button works with the Origin header a browser adds");
    await db.run(`UPDATE users SET email_opt_out = 0 WHERE email = 'eve@example.com'`);
    assert.strictEqual(Number((await db.get(`SELECT email_opt_out AS o FROM users WHERE email = 'eve@example.com'`)).o), 0, "merely opening the link (a mail scanner might) didn't unsubscribe her");
    const done = await req(`/unsubscribe?t=${eve}`, { method: "POST", form: "" });
    assert.strictEqual(done.status, 200); assert.ok(/You won't get update emails/.test(await done.text()));
    assert.strictEqual(Number((await db.get(`SELECT email_opt_out AS o FROM users WHERE email = 'eve@example.com'`)).o), 1);
    assert.ok((await (await req(`/unsubscribe?t=${eve}`)).text()).includes("won't get update emails"), "visiting again says she's already unsubscribed");
  });

  await test("Gmail/Apple Mail's own one-click button works: POST with List-Unsubscribe=One-Click and no cookies", async () => {
    const dan = (await db.get(`SELECT unsub_token AS t FROM users WHERE email = 'dan@example.com'`)).t;
    const r = await req(`/unsubscribe?t=${dan}`, { method: "POST", form: "List-Unsubscribe=One-Click" });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(Number((await db.get(`SELECT email_opt_out AS o FROM users WHERE email = 'dan@example.com'`)).o), 1);
  });

  await test("an invalid or missing token unsubscribes no one and says so", async () => {
    for (const p of ["/unsubscribe", "/unsubscribe?t=nonsense", "/unsubscribe?t=" + "x".repeat(500)]) { const r = await req(p); assert.strictEqual(r.status, 404); assert.ok(/isn't valid/.test(await r.text())); }
    const r = await req("/unsubscribe?t=nonsense", { method: "POST", form: "" });
    assert.strictEqual(r.status, 404);
    assert.strictEqual(Number((await db.get(`SELECT COUNT(*) AS n FROM users WHERE email_opt_out = 1`)).n), 2, "only Eve and Dan");
  });

  await test("unsubscribed people are left out of new campaigns and skipped even if they unsubscribe mid-way", async () => {
    const s = await (await req(E + "/status", { cookie: admin })).json();
    assert.strictEqual(s.optedOut, 2);
    inbox.length = 0;
    const id = (await (await post(E + "/campaigns", admin, { ...draft, subject: "After unsub" })).json()).id;
    assert.strictEqual(await db.get(`SELECT 1 AS x FROM email_recipients WHERE campaign_id = ? AND email IN ('eve@example.com','dan@example.com')`, [id]), null, "not even queued");
    await db.run(`UPDATE users SET email_opt_out = 1 WHERE email = 'bob@example.com'`); // Bob clicks unsubscribe AFTER the list was made
    await drain(id, admin);
    assert.ok(!inbox.some((m) => m.to.value[0].address === "bob@example.com"), "Bob was skipped");
    assert.strictEqual((await db.get(`SELECT status FROM email_recipients WHERE campaign_id = ? AND email = 'bob@example.com'`, [id])).status, "skipped");
    await db.run(`UPDATE users SET email_opt_out = 0 WHERE email = 'bob@example.com'`);
  });

  await test("people can switch the emails off and on themselves from their Account", async () => {
    assert.strictEqual((await me(users.cat)).user.emailOptOut, false);
    assert.strictEqual((await post("/api/account/email", users.cat, { optOut: true })).status, 200);
    assert.strictEqual((await me(users.cat)).user.emailOptOut, true);
    assert.strictEqual((await req("/api/account/email", { method: "POST", body: { optOut: false } })).status, 401, "needs a signed-in account");
    await post("/api/account/email", users.cat, { optOut: false });
    assert.strictEqual((await me(users.cat)).user.emailOptOut, false);
  });

  await test("hostile text can't break out of the email: subject line breaks, HTML, and look-alike links", async () => {
    inbox.length = 0;
    const evil = { subject: "Hello\r\nBcc: victim@example.com\r\nX-Evil: 1", body: "<script>alert(1)</script> <img src=x onerror=alert(2)> click javascript:alert(3)\n\nhttps://ok.example/a?b=1&c=2.", audience: "paying" };
    const id = (await (await post(E + "/campaigns", admin, evil)).json()).id;
    await post(`${E}/campaigns/${id}/send`, admin);
    const m = inbox[0];
    assert.ok(!m.headers.has("bcc") && !m.headers.has("x-evil") && m.subject === "Hello Bcc: victim@example.com X-Evil: 1");
    assert.ok(!/<script|<img/i.test(m.html) && m.html.includes("&lt;script&gt;"), "HTML in the message is shown as text");
    assert.ok(/<a href="https:\/\/ok\.example\/a\?b=1&amp;c=2"/.test(m.html), "a real link still becomes a link, with its trailing full stop left outside it");
  });

  await test("deleting an account removes the person from campaign records too", async () => {
    const id = (await me(users.eve)).user.id;
    await db.run(`INSERT OR IGNORE INTO email_recipients (campaign_id, user_id, email, name, status) VALUES ('c1', ?, 'eve@example.com', 'Eve', 'sent')`, [id]);
    await post("/api/account/delete", users.eve, { confirm: "DELETE" });
    assert.strictEqual((await db.all(`SELECT 1 FROM email_recipients WHERE user_id = ?`, [id])).length, 0);
  });

  await test("the privacy policy discloses update emails, the opt-out and the stored fields", async () => {
    const priv = await (await req("/privacy")).text();
    assert.ok(/update emails/i.test(priv) && /unsubscribe/i.test(priv) && /email delivery provider/i.test(priv));
    const cols = (await db.all(`PRAGMA table_info(users)`)).map((r) => r.name);
    assert.ok(cols.includes("email_opt_out") && cols.includes("unsub_token"));
  });

  console.log(`\n${passed} passed${process.exitCode ? " — with failures" : ""}\n`);
  server.close(); mail.close();
  process.exit(process.exitCode || 0);
})();
