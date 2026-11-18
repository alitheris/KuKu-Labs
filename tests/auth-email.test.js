// tests/auth-email.test.js — signing in without Google: the emailed link, a password, the first-visit question.
//   No email server here: on a developer's computer the link is printed in the server's console, which this test reads.
const os = require("os");
const path = require("path");
const assert = require("assert");
const PORT = 4333;
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-authemail-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test", ADMIN_EMAILS: "owner@example.com", SESSION_SECRET: "test-secret" });
delete process.env.SMTP_HOST; delete process.env.NETLIFY; delete process.env.NODE_ENV;
const realFetch = global.fetch; let profile = null;
global.fetch = async (url, o) => { const u = String(url); if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" })); if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile)); return realFetch(url, o); };
const links = []; const realLog = console.log;
console.log = (...a) => { const m = /sign-in link for (\S+): (\S+)/.exec(a.join(" ")); if (m) links.push({ email: m[1], link: m[2] }); else realLog(...a); };
const app = require("../server/app"), db = require("../server/db"), cfg = require("../server/utils/config"), Passwords = require("../server/utils/passwords"), B = `http://localhost:${PORT}`;
let passed = 0, ipSeq = 0;
async function test(name, fn) { try { await fn(); passed++; realLog(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; realLog(`  ✗ ${name}\n    ${e.stack || e.message}`); } }
const SAME = "If that address can receive email, a sign-in link is on its way. It works for 15 minutes.";

/** A browser: its own address and cookie jar. */
function browser(ip = `203.0.113.${++ipSeq}`) {
  const b = { ip, jar: new Map() };
  const cookieHeader = () => [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  b.fetch = async (p, { method = "GET", body, form, headers = {} } = {}) => {
    const r = await fetch(p.startsWith("http") ? p : B + p, { method, redirect: "manual", headers: { origin: B, "x-nf-client-connection-ip": b.ip, ...(b.jar.size ? { cookie: cookieHeader() } : {}), ...(body ? { "content-type": "application/json" } : form ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...headers }, body: body ? JSON.stringify(body) : form ? new URLSearchParams(form).toString() : undefined });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v === "" || /Expires=Thu, 01 Jan 1970/i.test(c)) b.jar.delete(k); else b.jar.set(k, v); }
    return r;
  };
  b.ask = async (email) => { const r = await b.fetch("/api/auth/magic", { method: "POST", body: { email } }); return { status: r.status, json: await r.json() }; };
  b.me = async () => (await (await b.fetch("/api/me")).json());
  return b;
}
const lastLink = (email) => [...links].reverse().find((l) => l.email === email).link;
const userOf = (email) => db.get("SELECT * FROM users WHERE email = ?", [email]);
async function googleSignIn(b, email) {
  profile = { sub: "g-" + email, email, name: "G User", email_verified: true };
  const s = await b.fetch("/api/auth/google"); const state = new URL(s.headers.get("location")).searchParams.get("state");
  return b.fetch(`/api/auth/google/callback?code=x&state=${state}`);
}

(async () => {
  const server = app.listen(PORT); await db.ensureSchema();
  realLog("\nEmail sign-in tests\n");

  await test("the site says email sign-in is available (and would not on a live site with no email server)", async () => {
    assert.strictEqual((await browser().me()).config.emailLoginEnabled, true);
    const keep = process.env.APP_URL; process.env.APP_URL = "https://kukulabs.online";
    assert.strictEqual(cfg.emailLoginEnabled(), false, "https and no SMTP: off (a link is never printed on a live site)");
    process.env.SMTP_HOST = "smtp.example.com"; process.env.EMAIL_FROM = "KUKU <hi@example.com>";
    assert.strictEqual(cfg.emailLoginEnabled(), true);
    delete process.env.SMTP_HOST; delete process.env.EMAIL_FROM; process.env.APP_URL = keep;
  });

  await test("asking for a link: the same answer for a new address, an existing account and a banned one", async () => {
    await googleSignIn(browser(), "existing@example.com");
    await db.run("INSERT INTO banned_emails (email_norm, created_at) VALUES ('banned@example.com', 1)");
    const answers = [];
    for (const e of ["brand-new@example.com", "existing@example.com", "banned@example.com"]) { const r = await browser().ask(e); answers.push([r.status, JSON.stringify(r.json)]); }
    assert.deepStrictEqual(answers, Array(3).fill([200, JSON.stringify({ ok: true, message: SAME })]));
    assert.ok(links.some((l) => l.email === "brand-new@example.com") && links.some((l) => l.email === "existing@example.com"));
    assert.ok(!links.some((l) => l.email === "banned@example.com"), "nothing is sent to a banned address");
    assert.strictEqual((await userOf("brand-new@example.com")), null, "asking creates no account");
  });

  await test("something that isn't an email address is refused before anything is stored", async () => {
    for (const bad of ["", "nope", "a@b", "a b@example.com", "x@example.com\r\nBcc: victim@example.com", "<script>@example.com", "a@" + "b".repeat(300) + ".com", null, { a: 1 }]) {
      const r = await browser().ask(bad);
      assert.strictEqual(r.status, 400, JSON.stringify(bad)); assert.strictEqual(r.json.code, "bad_email");
    }
  });

  await test("the link signs in the browser that asked for it and creates the account: once", async () => {
    const b = browser();
    await b.ask("Maya@Example.com"); // capitals are ignored
    const link = lastLink("maya@example.com");
    assert.ok(/^http:\/\/localhost:\d+\/api\/auth\/magic\/verify\?token=[A-Za-z0-9_-]{43}$/.test(link), link);
    const r = await b.fetch(link);
    assert.strictEqual(r.status, 303); assert.strictEqual(r.headers.get("location"), "/#/studio?welcome=1&m=magic_link");
    const me = await b.me();
    assert.deepStrictEqual([me.user.email, me.user.hasPassword, me.user.hasGoogle, me.onboarding.needed], ["maya@example.com", false, false, true]);
    const u = await userOf("maya@example.com");
    assert.deepStrictEqual([u.google_id, u.signup_method, u.name], [null, "magic_link", "maya"]);
    const su = await db.all("SELECT params FROM events WHERE name = 'sign_up' AND user_id = ?", [u.id]);
    assert.deepStrictEqual(su.map((x) => JSON.parse(x.params)), [{ method: "magic_link" }]);
    // the same link again: used up
    const again = await browser().fetch(link);
    assert.strictEqual(again.headers.get("location"), "/#/login?error=link_expired");
    assert.strictEqual((await db.all("SELECT 1 FROM users WHERE email = 'maya@example.com'")).length, 1);
  });

  await test("only a hash of the link is stored, and the session cookie keeps its properties", async () => {
    const b = browser(); await b.ask("hash@example.com");
    const token = new URL(lastLink("hash@example.com")).searchParams.get("token");
    const rows = await db.all("SELECT * FROM login_tokens WHERE email = 'hash@example.com'");
    assert.strictEqual(rows.length, 1); assert.ok(!JSON.stringify(rows).includes(token)); assert.ok(/^[a-f0-9]{64}$/.test(rows[0].token_hash));
    assert.ok(rows[0].expires_at - rows[0].created_at === 15 * 60 * 1000);
    const r = await fetch(lastLink("hash@example.com"), { redirect: "manual", headers: { cookie: `kuku_ml=${b.jar.get("kuku_ml")}` } });
    const sc = r.headers.getSetCookie().find((c) => c.startsWith("kuku_session="));
    assert.ok(/HttpOnly/i.test(sc) && /SameSite=Lax/i.test(sc), sc);
    const sess = await db.all("SELECT token_hash FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'hash@example.com')");
    assert.ok(sess.length === 1 && !sc.includes(sess[0].token_hash), "the session is stored hashed");
  });

  await test("opened anywhere else (another device, a mail scanner) the link uses nothing up: a person has to press Sign in", async () => {
    const asker = browser(); await asker.ask("phone@example.com");
    const link = lastLink("phone@example.com");
    const scanner = browser();
    for (let i = 0; i < 3; i++) { // a program that opens every link in an email, several times
      const r = await scanner.fetch(link);
      assert.strictEqual(r.status, 200);
      const html = await r.text();
      assert.ok(/Sign in to KUKU Labs as <b>phone@example\.com<\/b>/.test(html) && /<form method="post" action="\/api\/auth\/magic\/confirm"/.test(html));
      assert.ok(!/<script/i.test(html.split("</head>")[1] || html), "no script on the page");
      assert.strictEqual(r.headers.get("referrer-policy"), "same-origin");
    }
    assert.strictEqual((await scanner.me()).user, null, "opening it signed nobody in");
    assert.strictEqual(await userOf("phone@example.com"), null);
    // the person, on their phone, presses the button
    const phone = browser();
    const token = new URL(link).searchParams.get("token");
    const ok = await phone.fetch("/api/auth/magic/confirm", { method: "POST", form: { token } });
    assert.strictEqual(ok.status, 303); assert.strictEqual((await phone.me()).user.email, "phone@example.com");
    const twice = await browser().fetch("/api/auth/magic/confirm", { method: "POST", form: { token } });
    assert.strictEqual(twice.headers.get("location"), "/#/login?error=link_expired");
    const forged = await fetch(B + "/api/auth/magic/confirm", { method: "POST", redirect: "manual", headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }, body: `token=${token}` });
    assert.strictEqual(forged.status, 403);
  });

  await test("a link stops working after 15 minutes, and when a newer link for the address is used", async () => {
    const b = browser(); await b.ask("late@example.com");
    const old = lastLink("late@example.com");
    await db.run("UPDATE login_tokens SET expires_at = ? WHERE email = 'late@example.com'", [Date.now() - 1000]);
    assert.strictEqual((await b.fetch(old)).headers.get("location"), "/#/login?error=link_expired");
    const c = browser(); await c.ask("two@example.com"); const first = lastLink("two@example.com");
    await c.ask("two@example.com"); const second = lastLink("two@example.com");
    assert.notStrictEqual(first, second);
    assert.strictEqual((await c.fetch(second)).status, 303);
    assert.strictEqual((await browser().fetch(first)).headers.get("location"), "/#/login?error=link_expired", "the older link died with it");
    for (const junk of ["", "short", "x".repeat(43) + "!", "../../etc"]) assert.strictEqual((await browser().fetch("/api/auth/magic/verify?token=" + encodeURIComponent(junk))).headers.get("location"), "/#/login?error=link_expired");
  });

  await test("an inbox can't be flooded: 3 links per address in 15 minutes, with the same answer every time", async () => {
    const before = links.length;
    for (let i = 0; i < 7; i++) { const r = await browser().ask("flood@example.com"); assert.deepStrictEqual([r.status, r.json.message], [200, SAME]); }
    assert.strictEqual(links.length - before, 3);
    assert.strictEqual((await db.all("SELECT 1 FROM login_tokens WHERE email = 'flood@example.com'")).length, 3);
  });

  await test("one network can't ask for links without end", async () => {
    const b = browser("203.0.113.250");
    const codes = [];
    for (let i = 0; i < 14; i++) codes.push((await b.ask(`many${i}@example.com`)).status);
    assert.deepStrictEqual(codes.slice(0, 12), Array(12).fill(200)); assert.ok(codes.slice(12).every((c) => c === 429), codes.join(","));
  });

  await test("a link signs in to an account first made with Google, and Google signs in to one first made by link: one account per address", async () => {
    const b = browser(); await b.ask("existing@example.com");
    assert.strictEqual((await b.fetch(lastLink("existing@example.com"))).headers.get("location"), "/#/studio");
    assert.strictEqual((await b.me()).user.hasGoogle, true);
    const g = browser(); await googleSignIn(g, "maya@example.com");
    const me = await g.me();
    assert.deepStrictEqual([me.user.email, me.user.hasGoogle], ["maya@example.com", true]);
    assert.strictEqual((await db.all("SELECT 1 FROM users WHERE email IN ('maya@example.com','existing@example.com')")).length, 2);
  });

  await test("an admin address is only an admin after proving it: asking for a link gives nothing", async () => {
    const b = browser(); await b.ask("owner@example.com");
    assert.strictEqual((await b.me()).user, null);
    assert.strictEqual((await b.fetch("/api/admin/users")).status, 401);
    await b.fetch(lastLink("owner@example.com"));
    assert.strictEqual((await b.me()).user.isAdmin, true);
  });

  // ------------------------------------------------------------------------------------------------ passwords
  const signedIn = async (email) => { const b = browser(); await b.ask(email); await b.fetch(lastLink(email)); return b; };
  const pw = async (b, email, password) => { const r = await b.fetch("/api/auth/password", { method: "POST", body: { email, password } }); return { status: r.status, json: await r.json() }; };

  await test("a password can only be set by someone already signed in, and never by itself creates an account", async () => {
    const anon = browser();
    assert.strictEqual((await anon.fetch("/api/account/password", { method: "POST", body: { password: "a-long-enough-password" } })).status, 401);
    const r = await pw(anon, "nobody@example.com", "a-long-enough-password");
    assert.deepStrictEqual([r.status, r.json.code], [401, "wrong"]);
    assert.strictEqual(await userOf("nobody@example.com"), null);
  });

  await test("setting a password: weak ones are refused, it is stored only as a salted hash, other devices are signed out", async () => {
    const b = await signedIn("pw@example.com"), other = await signedIn("pw@example.com");
    for (const weak of ["short", "aaaaaaaaaaaa", "1234567890", "password123", "x".repeat(201), null]) { const r = await b.fetch("/api/account/password", { method: "POST", body: { password: weak } }); assert.strictEqual(r.status, 400, String(weak)); }
    const before = b.jar.get("kuku_session");
    const r = await b.fetch("/api/account/password", { method: "POST", body: { password: "correct horse battery" } });
    assert.strictEqual(r.status, 200);
    const u = await userOf("pw@example.com");
    assert.ok(/^scrypt\$16384\$8\$1\$/.test(u.password_hash) && !u.password_hash.includes("correct horse"));
    assert.notStrictEqual(b.jar.get("kuku_session"), before, "this device gets a fresh session");
    assert.strictEqual((await b.me()).user.hasPassword, true);
    assert.strictEqual((await other.me()).user, null, "the other device is signed out");
    assert.strictEqual((await db.all("SELECT 1 FROM sessions WHERE user_id = ?", [u.id])).length, 1);
  });

  await test("signing in with the password works; a wrong one, an unknown address and an account without a password all get the same answer", async () => {
    const good = browser(); const ok = await pw(good, "PW@example.com", "correct horse battery");
    assert.strictEqual(ok.status, 200); assert.strictEqual((await good.me()).user.email, "pw@example.com");
    const answers = [await pw(browser(), "pw@example.com", "wrong password here"), await pw(browser(), "ghost@example.com", "correct horse battery"), await pw(browser(), "maya@example.com", "correct horse battery")];
    assert.deepStrictEqual(answers.map((a) => [a.status, a.json.error]), Array(3).fill([401, "That email and password don’t match. Check them, or use a sign-in link instead."]));
    await Passwords.clearFailures("pw@example.com");
  });

  await test("guessing is slowed down: after 5 wrong passwords each try has to wait, longer every time; the right password doesn't get through meanwhile", async () => {
    assert.deepStrictEqual([0, 4, 5, 6, 7, 20].map(Passwords.waitMs), [0, 0, 30000, 60000, 120000, 3600000]);
    for (let i = 0; i < 5; i++) assert.strictEqual((await pw(browser(), "pw@example.com", "guess number " + i)).status, 401);
    const locked = await pw(browser(), "pw@example.com", "correct horse battery");
    assert.deepStrictEqual([locked.status, locked.json.code], [429, "locked"]); assert.ok(/Try again in 1 minute/.test(locked.json.error));
    await db.run("UPDATE login_failures SET last_at = ? WHERE key = 'pw:pw@example.com'", [Date.now() - 31000]); // the wait passes
    assert.strictEqual((await pw(browser(), "pw@example.com", "still wrong")).status, 401);
    assert.ok((await Passwords.lockedFor("pw@example.com")) > 55000, "the next wait is twice as long");
    await db.run("UPDATE login_failures SET last_at = ? WHERE key = 'pw:pw@example.com'", [Date.now() - 61000]);
    assert.strictEqual((await pw(browser(), "pw@example.com", "correct horse battery")).status, 200);
    assert.strictEqual(await Passwords.lockedFor("pw@example.com"), 0, "a correct sign-in clears the count");
    // a sign-in link still works while a password is locked (the person is never locked out of their own account)
  });

  await test("changing a password needs the current one", async () => {
    const b = browser(); await pw(b, "pw@example.com", "correct horse battery");
    const no = await b.fetch("/api/account/password", { method: "POST", body: { password: "a brand new password", current: "not it" } });
    assert.strictEqual(no.status, 403);
    const yes = await b.fetch("/api/account/password", { method: "POST", body: { password: "a brand new password", current: "correct horse battery" } });
    assert.strictEqual(yes.status, 200);
    await Passwords.clearFailures("pw@example.com");
    assert.strictEqual((await pw(browser(), "pw@example.com", "correct horse battery")).status, 401);
    assert.strictEqual((await pw(browser(), "pw@example.com", "a brand new password")).status, 200);
    await Passwords.clearFailures("pw@example.com");
  });

  // ------------------------------------------------------------------------------------------------ the first visit
  await test("the first-visit question is asked while an account has never generated, and only once", async () => {
    const b = await signedIn("first@example.com");
    assert.deepStrictEqual((await b.me()).onboarding, { needed: true, useCase: null });
    const bad = await b.fetch("/api/account/onboarding", { method: "POST", body: { useCase: "<script>", seconds: 12 } });
    assert.strictEqual(bad.status, 200); assert.strictEqual((await bad.json()).useCase, null);
    const u0 = await userOf("first@example.com");
    await db.run("UPDATE users SET onboarded_at = NULL WHERE id = ?", [u0.id]);
    const r = await b.fetch("/api/account/onboarding", { method: "POST", body: { useCase: "youtube", voiceId: "NbpkqMVS3CJeq2j8", seconds: 41 } });
    assert.strictEqual(r.status, 200);
    await b.fetch("/api/account/onboarding", { method: "POST", body: { useCase: "podcast", voiceId: "x", seconds: 5 } }); // again: the event is not repeated
    assert.deepStrictEqual((await b.me()).onboarding, { needed: false, useCase: "podcast" });
    const ev = await db.all("SELECT params FROM events WHERE name = 'onboarding_completed' AND user_id = ?", [u0.id]);
    assert.deepStrictEqual(ev.map((e) => JSON.parse(e.params)), [{ use_case: "youtube", voice_id: "NbpkqMVS3CJeq2j8", seconds: 41 }]);
  });

  await test("skipping it is remembered too, without counting as completed; an account that has generated is never asked", async () => {
    const b = await signedIn("skipper@example.com");
    await b.fetch("/api/account/onboarding", { method: "POST", body: { skipped: true } });
    assert.strictEqual((await b.me()).onboarding.needed, false);
    assert.strictEqual((await db.all("SELECT 1 FROM events WHERE name = 'onboarding_completed' AND user_id = (SELECT id FROM users WHERE email = 'skipper@example.com')")).length, 0);
    const c = await signedIn("veteran@example.com"), v = await userOf("veteran@example.com");
    await db.run("INSERT INTO tts_usage (id, user_id, created_at, chars, seconds) VALUES ('old-gen-1', ?, 1, 10, 1)", [v.id]);
    assert.strictEqual((await c.me()).onboarding.needed, false);
    assert.strictEqual((await browser().fetch("/api/account/onboarding", { method: "POST", body: { useCase: "ads" } })).status, 401);
  });

  await test("deleting the account removes its sign-in links and its failed-password count", async () => {
    const b = await signedIn("gone@example.com");
    await browser().ask("gone@example.com"); await Passwords.noteFailure("gone@example.com");
    const r = await b.fetch("/api/account/delete", { method: "POST", body: { confirm: "DELETE" } });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await db.all("SELECT 1 FROM login_tokens WHERE email = 'gone@example.com'")).length + (await db.all("SELECT 1 FROM login_failures WHERE key = 'pw:gone@example.com'")).length, 0);
  });

  realLog(`\n${passed} passed\n`);
  server.close();
  process.exit(process.exitCode || 0);
})();
