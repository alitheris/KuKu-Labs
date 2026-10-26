// tests/server.test.js — run with `npm test`.
// Starts the real app in-process and exercises it over HTTP. Google's servers
// are stubbed, everything else (sessions, database, admin, gating) is real.

const os = require("os");
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const PORT = 4311;
const DB = path.join(os.tmpdir(), `kuku-test-${Date.now()}.db`);
Object.assign(process.env, {
  PORT: String(PORT),
  APP_URL: `http://localhost:${PORT}`,
  DB_FILE: DB,
  GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "test-secret",
  ADMIN_EMAILS: "admin@example.com",
  SUPPORT_CONTACT: "mailto:owner@example.com",
  CONTACT_EMAIL: "legal@kukulabs.test",
  LEGAL_COUNTRY: "Testland",
});

const realFetch = global.fetch;
let nextProfile = null;
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) {
    return new Response(JSON.stringify({ access_token: "stub-token" }), { status: 200 });
  }
  if (u.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) {
    return new Response(JSON.stringify(nextProfile), { status: 200 });
  }
  return realFetch(url, opts);
};

const app = require("../server/app");
const db = require("../server/db");
const BASE = `http://localhost:${PORT}`;

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}\n    ${err.message}`);
    process.exitCode = 1;
  }
}

const req = (p, { cookie, method = "GET", body, headers = {}, redirect = "manual" } = {}) =>
  realFetch(BASE + p, {
    method,
    redirect,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });

const cookiesFrom = (res) => (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((c) => c.split(";")[0]);

// Full Google round trip. Returns the session cookie.
let signInCount = 0;
async function signIn(profile) {
  nextProfile = { email_verified: true, ...profile };
  // Each test sign-in comes from its own address, so the site's abuse limiter (60 sign-ins / 15 min / address)
  // doesn't trip over the dozens of test users.
  const ip = { "x-nf-client-connection-ip": `10.7.${Math.floor(++signInCount / 250)}.${signInCount % 250}` };
  const start = await req("/api/auth/google", { headers: ip });
  assert.strictEqual(start.status, 302);
  const loc = new URL(start.headers.get("location"));
  const state = loc.searchParams.get("state");
  const stateCookie = cookiesFrom(start).find((c) => c.startsWith("kuku_oauth_state="));
  const cb = await req(`/api/auth/google/callback?code=abc&state=${state}`, { cookie: stateCookie, headers: ip });
  assert.strictEqual(cb.status, 302);
  assert.ok(/^\/#\/studio(\?welcome=1)?$/.test(cb.headers.get("location")), cb.headers.get("location")); // (a new account: with the welcome)
  return cookiesFrom(cb).find((c) => c.startsWith("kuku_session="));
}

const me = async (cookie) => (await req("/api/me", { cookie })).json();

(async () => {
  const server = app.listen(PORT);
  console.log("\nKUKU Labs server tests\n");

  await test("anonymous /api/me has no user and reports Google as enabled", async () => {
    const j = await me();
    assert.strictEqual(j.user, null);
    assert.strictEqual(j.config.googleEnabled, true);
    assert.strictEqual(j.config.supportContact, "mailto:owner@example.com");
  });

  await test("starting Google sign-in redirects to Google with the right parameters", async () => {
    const res = await req("/api/auth/google");
    assert.strictEqual(res.status, 302);
    const loc = new URL(res.headers.get("location"));
    assert.strictEqual(loc.origin + loc.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.strictEqual(loc.searchParams.get("client_id"), process.env.GOOGLE_CLIENT_ID);
    assert.strictEqual(loc.searchParams.get("redirect_uri"), `${BASE}/api/auth/google/callback`);
    assert.strictEqual(loc.searchParams.get("response_type"), "code");
    assert.ok(loc.searchParams.get("scope").includes("email"));
    assert.ok(loc.searchParams.get("state").length >= 16);
  });

  await test("callback rejects a missing or forged state (CSRF on login)", async () => {
    const bad = await req("/api/auth/google/callback?code=abc&state=forged", { cookie: "kuku_oauth_state=real" });
    assert.strictEqual(bad.headers.get("location"), "/#/login?error=expired");
    const none = await req("/api/auth/google/callback?code=abc&state=x");
    assert.strictEqual(none.headers.get("location"), "/#/login?error=expired");
  });

  await test("a cancelled Google consent screen returns a friendly error", async () => {
    const res = await req("/api/auth/google/callback?error=access_denied");
    assert.strictEqual(res.headers.get("location"), "/#/login?error=cancelled");
  });

  await test("an unverified Google email is refused", async () => {
    nextProfile = { sub: "g-unv", email: "unverified@example.com", name: "U", email_verified: false };
    const start = await req("/api/auth/google");
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const sc = cookiesFrom(start).find((c) => c.startsWith("kuku_oauth_state="));
    const cb = await req(`/api/auth/google/callback?code=abc&state=${state}`, { cookie: sc });
    assert.strictEqual(cb.headers.get("location"), "/#/login?error=unverified");
  });

  await test("an email Google doesn't say is verified is refused too (admin rights depend on the address)", async () => {
    nextProfile = { sub: "g-unv2", email: "maybe@example.com", name: "M" }; // no email_verified at all
    const start = await req("/api/auth/google");
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const sc = cookiesFrom(start).find((c) => c.startsWith("kuku_oauth_state="));
    const cb = await req(`/api/auth/google/callback?code=abc&state=${state}`, { cookie: sc });
    assert.strictEqual(cb.headers.get("location"), "/#/login?error=unverified");
  });

  await test("a brand-new account lands on the welcome; signing in again doesn't show it twice", async () => {
    const flow = async () => {
      nextProfile = { sub: "g-welcome", email: "welcome@example.com", name: "W", email_verified: true };
      const start = await req("/api/auth/google", { headers: { "x-nf-client-connection-ip": "10.9.9.9" } });
      const state = new URL(start.headers.get("location")).searchParams.get("state");
      const sc = cookiesFrom(start).find((c) => c.startsWith("kuku_oauth_state="));
      return (await req(`/api/auth/google/callback?code=abc&state=${state}`, { cookie: sc, headers: { "x-nf-client-connection-ip": "10.9.9.9" } })).headers.get("location");
    };
    assert.strictEqual(await flow(), "/#/studio?welcome=1");
    assert.strictEqual(await flow(), "/#/studio");
  });

  let userCookie;
  await test("signing in creates an account with no active plan", async () => {
    userCookie = await signIn({ sub: "g-user-1", email: "Person@Example.com", name: "Pat Person" });
    assert.ok(userCookie, "session cookie set");
    const j = await me(userCookie);
    assert.strictEqual(j.user.email, "person@example.com");
    assert.strictEqual(j.user.isAdmin, false);
    assert.strictEqual(j.plan.active, false);
  });

  await test("session tokens are stored hashed, never in plain text", async () => {
    const token = userCookie.split("=")[1];
    const rows = await db.all(`SELECT token_hash FROM sessions`);
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.token_hash !== token && r.token_hash.length === 64));
  });

  await test("the voice engine is not served to anonymous or inactive accounts", async () => {
    assert.strictEqual((await req("/api/engine/worker.js")).status, 401);
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: userCookie })).status, 403);
  });

  await test("non-admins cannot use the admin API", async () => {
    assert.strictEqual((await req("/api/admin/users")).status, 401);
    assert.strictEqual((await req("/api/admin/users", { cookie: userCookie })).status, 403);
    const act = await req("/api/admin/users/activate", { cookie: userCookie, method: "POST", body: { email: "x@y.com" } });
    assert.strictEqual(act.status, 403);
  });

  let adminCookie;
  await test("an admin email is recognised and can list users", async () => {
    adminCookie = await signIn({ sub: "g-admin", email: "admin@example.com", name: "Owner" });
    assert.strictEqual((await me(adminCookie)).user.isAdmin, true);
    const list = await (await req("/api/admin/users", { cookie: adminCookie })).json();
    assert.ok(list.users.some((u) => u.email === "person@example.com"));
  });

  let personId;
  await test("activating 1 month turns the plan on and unlocks the engine", async () => {
    const list = await (await req("/api/admin/users?q=person@", { cookie: adminCookie })).json();
    personId = list.users[0].id;
    const res = await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: personId, months: 1 } });
    const j = await res.json();
    assert.strictEqual(j.user.active, true);
    const days = (j.user.expiresAt - Date.now()) / 864e5;
    assert.ok(days > 27 && days < 32, `about a month, got ${days.toFixed(1)} days`);

    const mine = await me(userCookie);
    assert.strictEqual(mine.plan.active, true);
    const eng = await req("/api/engine/worker.js", { cookie: userCookie });
    assert.strictEqual(eng.status, 200);
    assert.ok((await eng.text()).includes("KUKU Labs build of the VoiceForge inference worker"));
    assert.ok(eng.headers.get("cache-control").includes("no-store"));
    // The tokenizer library needs unsafe-eval; only the worker's own response grants it.
    const wcsp = eng.headers.get("content-security-policy");
    assert.ok(wcsp.includes("'unsafe-eval'") && wcsp.includes("'wasm-unsafe-eval'"), "worker policy: " + wcsp);
    assert.ok(wcsp.includes("huggingface.co") && wcsp.includes("cdn.jsdelivr.net"), "worker can reach its model + runtime hosts");
    assert.strictEqual((wcsp.match(/script-src /g) || []).length, 1, "a single script-src, not stacked");
    assert.ok(eng.headers.get("content-type").includes("javascript"));
  });

  await test("continuing early adds a month on top of the time left (no days wasted)", async () => {
    const before = (await me(userCookie)).plan.expiresAt;
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: personId } });
    const after = (await me(userCookie)).plan.expiresAt;
    const gap = (after - before) / 864e5;
    assert.ok(gap > 27 && gap < 32, `~1 month added, got ${gap.toFixed(1)} days`);
  });

  await test("an expired plan locks the account out again", async () => {
    await db.run(`UPDATE users SET plan_expires_at = ? WHERE id = ?`, [Date.now() - 1000, personId]);
    const mine = await me(userCookie);
    assert.strictEqual(mine.plan.active, false);
    assert.strictEqual(mine.plan.everActive, true);
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: userCookie })).status, 403);
  });

  await test("after expiry, 'continue' restarts from today, not from the old date", async () => {
    const res = await (await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: personId } })).json();
    const days = (res.user.expiresAt - Date.now()) / 864e5;
    assert.ok(days > 27 && days < 32, `fresh month from now, got ${days.toFixed(1)} days`);
  });

  await test("revoking cuts access immediately", async () => {
    const rv = await (await req("/api/admin/users/revoke", { cookie: adminCookie, method: "POST", body: { userId: personId } })).json();
    assert.strictEqual(rv.user.active, false);
    const m = await me(userCookie);
    assert.strictEqual(m.plan.active, false);
    assert.strictEqual(m.plan.everActive, true, "shows as ended, not as never-activated");
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: userCookie })).status, 403);
  });

  await test("an admin can activate by email before the person has ever signed in", async () => {
    const res = await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { email: "Early@Bird.com" } });
    const j = await res.json();
    assert.strictEqual(j.user.active, true);
    assert.strictEqual(j.user.hasSignedIn, false);
    const bird = await signIn({ sub: "g-bird", email: "early@bird.com", name: "Early Bird" });
    const m = await me(bird);
    assert.strictEqual(m.plan.active, true, "plan was waiting for them");
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: bird })).status, 200);
  });

  await test("bad input to the admin API is rejected cleanly", async () => {
    const bad = await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { email: "not-an-email" } });
    assert.strictEqual(bad.status, 400);
    const missing = await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: "nope" } });
    assert.strictEqual(missing.status, 404);
  });

  await test("the activation log records who did what", async () => {
    const j = await (await req("/api/admin/log", { cookie: adminCookie })).json();
    assert.ok(j.log.length >= 4);
    assert.ok(j.log.every((l) => l.adminEmail === "admin@example.com"));
    assert.ok(j.log.some((l) => l.action === "revoke"));
  });

  await test("cross-site POSTs are blocked, same-site ones pass", async () => {
    const evil = await req("/api/auth/logout", { method: "POST", cookie: userCookie, headers: { origin: "https://evil.example" } });
    assert.strictEqual(evil.status, 403);
    const evilAdmin = await req("/api/admin/users/revoke", {
      method: "POST", cookie: adminCookie, body: { userId: personId }, headers: { origin: "https://evil.example" },
    });
    assert.strictEqual(evilAdmin.status, 403);
    const ok = await req("/api/auth/logout", { method: "POST", cookie: userCookie, headers: { origin: BASE } });
    assert.strictEqual(ok.status, 200);
  });

  await test("logging out kills the session server-side", async () => {
    assert.strictEqual((await me(userCookie)).user, null);
  });

  await test("security headers are present and the engine can run (wasm allowed)", async () => {
    const res = await req("/");
    const csp = res.headers.get("content-security-policy");
    assert.ok(csp.includes("'wasm-unsafe-eval'"));
    assert.ok(csp.includes("huggingface.co"));
    assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp), "no inline scripts allowed");
    assert.ok(!/'unsafe-eval'/.test(csp), "pages never allow string eval");
    assert.strictEqual(res.headers.get("x-content-type-options"), "nosniff");
    assert.ok(!res.headers.get("x-powered-by"));
  });

  await test("the Netlify page policy is identical to the server's (no drift), and never allows string eval", async () => {
    const { directives, toHeader } = require("../server/utils/csp");
    const toml = fs.readFileSync(path.join(__dirname, "..", "netlify.toml"), "utf8");
    const found = [...toml.matchAll(/Content-Security-Policy\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
    const flat = fs.readdirSync(path.join(__dirname, "..", "public")).filter((f) => f.endsWith(".html") && f !== "index.html" && f !== "404.html").length;
    assert.strictEqual(found.length, 3 + flat + 1, `one policy each for /, /index.html, /404.html, the ${flat} public pages and the voice pages (/voice/*)`);
    assert.ok(/for = "\/voice\/\*"/.test(toml), "the voice pages are covered");
    for (const f of fs.readdirSync(path.join(__dirname, "..", "public")).filter((x) => x.endsWith(".html") && !["index.html", "404.html"].includes(x))) assert.ok(toml.includes(`for = "/${f.replace(/\.html$/, "")}"`), f + " has no security-header block");
    for (const f of found) {
      assert.strictEqual(f, toHeader(directives()), "netlify.toml and server/utils/csp.js disagree");
      assert.ok(!/'unsafe-eval'/.test(f), "pages never allow string eval");
    }
    assert.ok(!/for\s*=\s*"\/\*"[^\[]*Content-Security-Policy/.test(toml), "no policy on /* (it would stack on the worker's own)");
  });

  await test("the worker gets its own, separate policy: eval allowed there, nowhere else", async () => {
    const c = await signIn({ sub: "g-csp", email: "csp@example.com", name: "Csp" });
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { email: "csp@example.com" } });
    const eng = await req("/api/engine/worker.js", { cookie: c });
    assert.strictEqual(eng.status, 200);
    const wcsp = eng.headers.get("content-security-policy");
    assert.ok(wcsp.includes("'unsafe-eval'"), "the tokenizer library needs it");
    assert.ok(wcsp.includes("'wasm-unsafe-eval'") && wcsp.includes("https://cdn.jsdelivr.net"));
    const scriptRule = wcsp.split(";").map((x) => x.trim()).find((x) => x.startsWith("script-src "));
    assert.ok(!scriptRule.includes("'unsafe-inline'") && !scriptRule.includes("*") && !scriptRule.includes("http:"), "scripts: only our origin + jsDelivr, no inline, no wildcards — got: " + scriptRule);
    const page = (await req("/")).headers.get("content-security-policy");
    assert.ok(!/'unsafe-eval'/.test(page), "the pages people type into stay strict");
  });

  // ------------------------------------------------------------- legal pages
  await test("/privacy and /terms are real, complete pages that need no JavaScript", async () => {
    for (const [p, h1] of [["/privacy", "Privacy Policy"], ["/terms", "Terms &amp; Conditions"]]) {
      const res = await req(p);
      assert.strictEqual(res.status, 200, p);
      assert.ok((res.headers.get("content-type") || "").includes("text/html"));
      const html = await res.text();
      assert.ok(html.includes(`<h1>${h1}</h1>`) || html.includes(`<h1>${h1.replace("&amp;", "&")}</h1>`), `${p} has its heading`);
      assert.ok(!/<script/i.test(html), `${p} needs no scripts`);
      assert.ok(html.includes("mailto:legal@kukulabs.test"), `${p} shows how to reach the owner`);
      assert.ok((html.match(/<h2/g) || []).length >= 14, `${p} is complete (${(html.match(/<h2/g) || []).length} sections)`);
      assert.ok(!html.includes("set <code>CONTACT_EMAIL</code>"), "no 'owner, set your email' warning when configured");
    }
    const priv = await (await req("/privacy")).text();
    assert.ok(priv.includes("Limited Use requirements"), "Google user-data (Limited Use) statement");
    assert.ok(priv.includes("Testland") && !priv.includes("undefined"), "country from settings; no template leftovers");
    const terms = await (await req("/terms")).text();
    assert.ok(terms.includes("Testland") && terms.includes('href="/privacy"') && terms.includes("5,000 characters") && terms.includes("10,000 characters"));
  });

  await test("the policy is true to the code: cookies, storage, providers and stored fields match", async () => {
    const priv = await (await req("/privacy")).text();
    // every cookie the server really sets is disclosed
    const start = await req("/api/auth/google");
    assert.ok(cookiesFrom(start).some((c) => c.startsWith("kuku_oauth_state=")));
    assert.ok(priv.includes("kuku_oauth_state") && priv.includes("kuku_session"));
    // every third-party host the pages are allowed to contact is named
    const { directives } = require("../server/utils/csp");
    const hosts = [...directives().scriptSrc, ...directives().connectSrc, ...directives().styleSrc].join(" ");
    for (const [host, name] of [["cdn.jsdelivr.net", "jsDelivr"], ["huggingface.co", "Hugging Face"]]) {
      assert.ok(hosts.includes(host), `${host} is in the policy list`);
      assert.ok(priv.includes(name), `the privacy policy names ${name}`);
    }
    // the policy lists exactly what the users table keeps (no picture, no password, nothing hidden)
    const cols = (await db.all(`PRAGMA table_info(users)`)).map((r) => r.name).sort();
    assert.deepStrictEqual(cols, ["banned_at", "created_at", "email", "email_opt_out", "google_id", "id", "last_login", "name", "plan_expires_at", "referred_at", "referred_by", "referred_via", "stripe_customer_id", "stripe_subscription_id", "sub_cancel_at_period_end", "sub_plan", "sub_renews_at", "sub_status", "trial_claimed_at", "trial_used_at", "unsub_token"], "users columns changed — update the Privacy Policy");
    assert.ok(priv.includes("free voice"), "the policy says we record free-voice use");
    assert.ok(priv.includes("subscription references") && priv.includes("next renews"), "the policy discloses the subscription details we keep");
    const usageCols = (await db.all(`PRAGMA table_info(enhance_usage)`)).map((r) => r.name).sort();
    assert.deepStrictEqual(usageCols, ["created_at", "id", "seconds", "source", "user_id"], "enhance_usage columns changed — update the Privacy Policy");
    assert.ok(priv.includes("how long the audio was") && priv.includes("Voice Enhancer"), "the policy discloses the enhancer usage records");
  });

  // ---------------------------------------------------------------- account
  await test("/api/me tells the Account page when the account was created and last used", async () => {
    const c = await signIn({ sub: "g-acct", email: "acct@example.com", name: "Acct" });
    const j = await me(c);
    assert.ok(j.user.createdAt > 0 && j.user.lastLogin > 0);
  });

  await test("deleting your own account removes everything about you, and needs an explicit confirmation", async () => {
    const c = await signIn({ sub: "g-del", email: "del@example.com", name: "Del" });
    const id = (await me(c)).user.id;
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: id } });
    assert.strictEqual((await req("/api/account/delete", { method: "POST", body: { confirm: "DELETE" } })).status, 401, "must be signed in");
    assert.strictEqual((await req("/api/account/delete", { cookie: c, method: "POST", body: { confirm: "yes" } })).status, 400, "wrong word refused");
    assert.ok(await db.get(`SELECT id FROM users WHERE id = ?`, [id]), "still there after a refused attempt");

    const ok = await req("/api/account/delete", { cookie: c, method: "POST", body: { confirm: "DELETE" } });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(await db.get(`SELECT id FROM users WHERE id = ?`, [id]), null, "user row gone");
    assert.strictEqual((await db.all(`SELECT 1 FROM sessions WHERE user_id = ?`, [id])).length, 0, "sessions gone");
    assert.strictEqual((await db.all(`SELECT 1 FROM activations WHERE user_id = ?`, [id])).length, 0, "plan records gone");
    assert.strictEqual((await me(c)).user, null, "the old cookie no longer signs anyone in");
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: c })).status, 401);

    const back = await signIn({ sub: "g-del", email: "del@example.com", name: "Del" });
    const j = await me(back);
    assert.notStrictEqual(j.user.id, id, "signing in again makes a brand-new account");
    assert.strictEqual(j.plan.active, false, "…with no plan carried over");
  });

  await test("deleting an admin's account scrubs their email from the activity log", async () => {
    const boss = await signIn({ sub: "g-admin2", email: "admin@example.com", name: "Owner Again" });
    const target = await signIn({ sub: "g-t", email: "target@example.com", name: "T" });
    await req("/api/admin/users/activate", { cookie: boss, method: "POST", body: { userId: (await me(target)).user.id } });
    assert.ok((await db.all(`SELECT 1 FROM activations WHERE lower(admin_email) = 'admin@example.com'`)).length > 0);
    await req("/api/account/delete", { cookie: boss, method: "POST", body: { confirm: "DELETE" } });
    assert.strictEqual((await db.all(`SELECT 1 FROM activations WHERE lower(admin_email) = 'admin@example.com'`)).length, 0, "no trace of the deleted admin's email");
    adminCookie = await signIn({ sub: "g-admin3", email: "admin@example.com", name: "Owner" }); // later tests still need an admin
  });

  // -------------------------------------------------------------- the free voice
  const trialOf = async (c) => (await me(c)).trial;
  const post = (p, cookie, body) => req(p, { cookie, method: "POST", body: body || {} });

  await test("a brand-new account is offered one free voice of 5,000 characters, but gets no engine yet", async () => {
    const c = await signIn({ sub: "g-free1", email: "free1@example.com", name: "Free One" });
    const t = await trialOf(c);
    assert.strictEqual(t.state, "available");
    assert.strictEqual(t.maxChars, 5000);
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: c })).status, 403, "no engine until the voice is claimed");
    assert.strictEqual((await post("/api/trial/claim")).status, 401, "claiming needs a signed-in account");
  });

  await test("claiming opens a one-hour window with the engine; claiming again grants nothing more", async () => {
    const c = await signIn({ sub: "g-free2", email: "free2@example.com", name: "Free Two" });
    const claim = await post("/api/trial/claim", c);
    assert.strictEqual(claim.status, 200);
    const t = (await claim.json()).trial;
    assert.strictEqual(t.state, "started");
    const mins = (t.expiresAt - Date.now()) / 60000;
    assert.ok(mins > 58 && mins <= 60, `about an hour, got ${mins.toFixed(1)} min`);
    const eng = await req("/api/engine/worker.js", { cookie: c });
    assert.strictEqual(eng.status, 200);
    assert.ok((await eng.text()).includes("KUKU Labs build of the VoiceForge inference worker"));
    const before = (await db.get(`SELECT trial_claimed_at AS t FROM users WHERE email = 'free2@example.com'`)).t;
    assert.strictEqual((await post("/api/trial/claim", c)).status, 200, "resuming is fine");
    assert.strictEqual((await db.get(`SELECT trial_claimed_at AS t FROM users WHERE email = 'free2@example.com'`)).t, before, "…but the clock never restarts");
  });

  await test("two simultaneous claims can never grant two free voices", async () => {
    const c = await signIn({ sub: "g-free3", email: "free3@example.com", name: "Free Three" });
    const rs = await Promise.all([post("/api/trial/claim", c), post("/api/trial/claim", c), post("/api/trial/claim", c)]);
    assert.ok(rs.every((r) => [200, 409].includes(r.status)), rs.map((r) => r.status).join());
    assert.ok(rs.some((r) => r.status === 200));
    const rows = await db.all(`SELECT trial_claimed_at AS t FROM users WHERE email = 'free3@example.com'`);
    assert.strictEqual(rows.length, 1);
    assert.ok(rows[0].t > 0);
  });

  await test("finishing closes the free voice for good: no engine, no second claim", async () => {
    const c = await signIn({ sub: "g-free4", email: "free4@example.com", name: "Free Four" });
    await post("/api/trial/claim", c);
    assert.strictEqual((await post("/api/trial/finish", c)).status, 200);
    assert.strictEqual((await trialOf(c)).state, "used");
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: c })).status, 403);
    assert.strictEqual((await post("/api/trial/claim", c)).status, 403, "can't claim again");
    assert.strictEqual((await post("/api/trial/finish", c)).status, 200, "finishing twice is harmless");
    assert.strictEqual((await trialOf(c)).state, "used");
  });

  await test("a free voice that is never finished still ends when its hour runs out", async () => {
    const c = await signIn({ sub: "g-free5", email: "free5@example.com", name: "Free Five" });
    await post("/api/trial/claim", c);
    await db.run(`UPDATE users SET trial_claimed_at = ? WHERE email = 'free5@example.com'`, [Date.now() - 2 * 60 * 60 * 1000]);
    assert.strictEqual((await trialOf(c)).state, "used");
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: c })).status, 403);
    assert.strictEqual((await post("/api/trial/claim", c)).status, 403, "can't restart it by waiting");
  });

  await test("finishing with nothing in progress is refused", async () => {
    const c = await signIn({ sub: "g-free6", email: "free6@example.com", name: "Free Six" });
    assert.strictEqual((await post("/api/trial/finish", c)).status, 400);
  });

  await test("accounts that have already had a plan don't get a free voice; paying accounts don't need one", async () => {
    const c = await signIn({ sub: "g-free7", email: "free7@example.com", name: "Free Seven" });
    const id = (await me(c)).user.id;
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: id } });
    assert.strictEqual((await trialOf(c)).state, "n/a", "an active plan makes it irrelevant");
    assert.strictEqual((await post("/api/trial/claim", c)).status, 400);
    await req("/api/admin/users/revoke", { cookie: adminCookie, method: "POST", body: { userId: id } });
    assert.strictEqual((await trialOf(c)).state, "unavailable", "ended customers are not 'new accounts'");
    assert.strictEqual((await post("/api/trial/claim", c)).status, 403);
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: c })).status, 403);
  });

  await test("an admin activating someone mid-way keeps their engine working (plan takes over)", async () => {
    const c = await signIn({ sub: "g-free8", email: "free8@example.com", name: "Free Eight" });
    await post("/api/trial/claim", c);
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: (await me(c)).user.id } });
    assert.strictEqual((await req("/api/engine/worker.js", { cookie: c })).status, 200);
  });

  await test("cross-site requests can't claim or finish a free voice", async () => {
    const c = await signIn({ sub: "g-free9", email: "free9@example.com", name: "Free Nine" });
    const evil = await req("/api/trial/claim", { cookie: c, method: "POST", body: {}, headers: { origin: "https://evil.example" } });
    assert.strictEqual(evil.status, 403);
    assert.strictEqual((await trialOf(c)).state, "available");
  });

  await test("/api/setup-check tells the owner what to register with Google, and leaks no secrets", async () => {
    const res = await req("/api/setup-check");
    assert.strictEqual(res.status, 200);
    assert.ok((res.headers.get("cache-control") || "").includes("no-store"));
    const j = await res.json();
    assert.strictEqual(j.googleRedirectUri, `${BASE}/api/auth/google/callback`, "the exact address to register in Google");
    assert.strictEqual(j.contactEmailSet, true);
    assert.strictEqual(j.googleConfigured, true);
    assert.strictEqual(j.databaseIsHosted, false, "tests use a local file, and it says so");
    assert.ok(j.problems.some((p) => /TURSO/.test(p)), "…and it flags that as a problem for an online site");
    const raw = JSON.stringify(j);
    for (const secret of [process.env.GOOGLE_CLIENT_SECRET, "owner@example.com", "admin@example.com"]) assert.ok(!raw.includes(secret), "no secret or admin email in the output");
    // opening the site on a different address than APP_URL is the classic sign-in mistake: it must be called out
    const wrong = await new Promise((resolve, reject) => {
      require("http").get({ host: "127.0.0.1", port: PORT, path: "/api/setup-check", headers: { Host: "somewhere-else.example" } }, (r) => {
        let b = "";
        r.on("data", (d) => (b += d));
        r.on("end", () => resolve(JSON.parse(b)));
      }).on("error", reject);
    });
    assert.ok(wrong.problems.some((p) => /APP_URL is .* but you opened/.test(p)), JSON.stringify(wrong.problems));
  });

  await test("sign-in started on the wrong address is moved to APP_URL first (so the cookie matches), without looping", async () => {
    const hit = (path, host) => new Promise((resolve, reject) => {
      require("http").get({ host: "127.0.0.1", port: PORT, path, headers: { Host: host } }, (r) => { r.resume(); resolve({ status: r.statusCode, location: r.headers.location, setCookie: r.headers["set-cookie"] }); }).on("error", reject);
    });
    const moved = await hit("/api/auth/google", "www.somewhere-else.example");
    assert.strictEqual(moved.status, 302);
    assert.strictEqual(moved.location, `${BASE}/api/auth/google?c=1`, "sent to the canonical address");
    assert.ok(!moved.setCookie, "no sign-in cookie is set on the wrong address");
    const ok = await hit("/api/auth/google", `localhost:${PORT}`);
    assert.ok(ok.location.startsWith("https://accounts.google.com/"), "on the right address it goes straight to Google");
    assert.ok(ok.setCookie && ok.setCookie.some((c) => c.startsWith("kuku_oauth_state=")));
    const noLoop = await hit("/api/auth/google?c=1", "www.somewhere-else.example");
    assert.ok(noLoop.location.startsWith("https://accounts.google.com/"), "once moved (c=1) it never redirects again");
  });

  // ------------------------------------------------------ Voice Enhancer allowance
  const enh = (c, path, body) => req("/api/enhance" + path, { cookie: c, method: body ? "POST" : "GET", body });

  await test("the Voice Enhancer allowance: 5 a month up to 10 minutes for everyone, 30 up to 30 minutes with a plan", async () => {
    const free = await signIn({ sub: "g-enh1", email: "enh1@example.com", name: "Enh One" });
    const m = await me(free);
    assert.deepStrictEqual({ tier: m.enhance.tier, limit: m.enhance.limit, used: m.enhance.used, remaining: m.enhance.remaining, maxSeconds: m.enhance.maxSeconds }, { tier: "free", limit: 5, used: 0, remaining: 5, maxSeconds: 600 });
    const d = new Date(); assert.strictEqual(m.enhance.resetsAt, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1), "resets on the 1st (UTC)");
    const paid = await signIn({ sub: "g-enh2", email: "enh2@example.com", name: "Enh Two" });
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: (await me(paid)).user.id } });
    const p = (await me(paid)).enhance;
    assert.deepStrictEqual({ tier: p.tier, limit: p.limit, maxSeconds: p.maxSeconds }, { tier: "paid", limit: 30, maxSeconds: 1800 });
    assert.strictEqual((await enh(null, "/start", { seconds: 60 })).status, 401, "needs a signed-in account");
  });

  await test("a free account is refused audio longer than 10 minutes, and the refusal costs nothing", async () => {
    const c = await signIn({ sub: "g-enh3", email: "enh3@example.com", name: "Enh Three" });
    const long = await enh(c, "/start", { seconds: 601 + 3 });
    assert.strictEqual(long.status, 403);
    const j = await long.json(); assert.strictEqual(j.code, "too_long"); assert.ok(/10 minutes/.test(j.error), j.error);
    assert.strictEqual((await me(c)).enhance.used, 0, "nothing was counted");
    assert.strictEqual((await enh(c, "/start", { seconds: 600 })).status, 200, "exactly 10:00 is allowed");
    for (const bad of [0, -5, "abc", null, 99999]) assert.strictEqual((await enh(c, "/start", { seconds: bad })).status, 400, `bad length ${bad}`);
  });

  await test("the 6th free run in a month is refused; giving a run back frees the slot", async () => {
    const c = await signIn({ sub: "g-enh4", email: "enh4@example.com", name: "Enh Four" });
    const ids = [];
    for (let i = 0; i < 5; i++) { const r = await enh(c, "/start", { seconds: 120 }); assert.strictEqual(r.status, 200, "run " + (i + 1)); ids.push((await r.json()).id); }
    assert.strictEqual((await me(c)).enhance.remaining, 0);
    const sixth = await enh(c, "/start", { seconds: 120 }); assert.strictEqual(sixth.status, 429);
    const sj = await sixth.json(); assert.strictEqual(sj.code, "quota"); assert.ok(/reset on/.test(sj.error), sj.error);
    await enh(c, "/cancel", { id: ids[0] });
    assert.strictEqual((await me(c)).enhance.remaining, 1, "the cancelled run was given back");
    assert.strictEqual((await enh(c, "/start", { seconds: 120 })).status, 200);
    const other = await signIn({ sub: "g-enh5", email: "enh5@example.com", name: "Enh Five" });
    assert.strictEqual((await enh(other, "/cancel", { id: ids[1] })).status, 200);
    assert.strictEqual((await me(c)).enhance.used, 5, "nobody can give back someone else's run");
  });

  await test("ten simultaneous starts can never exceed the allowance", async () => {
    const c = await signIn({ sub: "g-enh6", email: "enh6@example.com", name: "Enh Six" });
    const rs = await Promise.all(Array.from({ length: 10 }, () => enh(c, "/start", { seconds: 60 })));
    const okCount = rs.filter((r) => r.status === 200).length;
    assert.strictEqual(okCount, 5, rs.map((r) => r.status).join());
    assert.ok(rs.filter((r) => r.status !== 200).every((r) => r.status === 429));
    assert.strictEqual((await me(c)).enhance.used, 5);
  });

  await test("last month's runs don't count, and a plan raises both limits", async () => {
    const c = await signIn({ sub: "g-enh7", email: "enh7@example.com", name: "Enh Seven" });
    const id = (await me(c)).user.id, d = new Date(), lastMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 5 * 864e5;
    for (let i = 0; i < 5; i++) await db.run(`INSERT INTO enhance_usage (id, user_id, created_at, seconds) VALUES (?, ?, ?, 60)`, ["old" + i + id, id, lastMonth]);
    assert.strictEqual((await me(c)).enhance.used, 0, "last month is forgotten");
    for (let i = 0; i < 5; i++) assert.strictEqual((await enh(c, "/start", { seconds: 60 })).status, 200);
    assert.strictEqual((await enh(c, "/start", { seconds: 60 })).status, 429);
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: id } });
    assert.strictEqual((await enh(c, "/start", { seconds: 1700 })).status, 200, "a plan allows 30 minutes");
    assert.strictEqual((await me(c)).enhance.remaining, 30 - 6);
    assert.strictEqual((await enh(c, "/start", { seconds: 1805 })).status, 403, "…but not more than 30");
  });

  await test("Basic: 40 enhancements a month in all, at most 30 of them in the Voice Enhancer; the Voice Editor can use the rest", async () => {
    const c = await signIn({ sub: "g-enh40", email: "enh40@example.com", name: "Enh Forty" });
    const id = (await me(c)).user.id;
    await req("/api/admin/users/activate", { cookie: adminCookie, method: "POST", body: { userId: id } });
    let info = (await me(c)).enhance; assert.deepStrictEqual([info.limit, info.remaining, info.total.limit, info.editorRemaining], [30, 30, 40, 40]);
    for (let i = 0; i < 5; i++) assert.strictEqual((await enh(c, "/start", { seconds: 60, source: "editor" })).status, 200);
    info = (await me(c)).enhance; assert.deepStrictEqual([info.remaining, info.editorRemaining], [30, 35], "5 used in the Editor: the Enhancer still has its 30");
    const rs = await Promise.all(Array.from({ length: 34 }, () => enh(c, "/start", { seconds: 60 }))); // more than 30 at once, in the Enhancer tab
    assert.strictEqual(rs.filter((r) => r.status === 200).length, 30, "never more than 30 in the Enhancer tab");
    const refused = await (await enh(c, "/start", { seconds: 60 })).json();
    assert.strictEqual(refused.code, "quota"); assert.ok(/in the Voice Enhancer/.test(refused.error) && /5 to use in the Voice Editor/.test(refused.error), refused.error);
    for (let i = 0; i < 5; i++) assert.strictEqual((await enh(c, "/start", { seconds: 60, source: "editor" })).status, 200, "the Editor uses what is left");
    const last = await enh(c, "/start", { seconds: 60, source: "editor" }); assert.strictEqual(last.status, 429, "40 in all");
    info = (await me(c)).enhance; assert.deepStrictEqual([info.total.used, info.remaining, info.editorRemaining], [40, 0, 0]);
  });

  await test("free accounts: the 5 a month are shared between the Voice Enhancer and the Voice Editor", async () => {
    const c = await signIn({ sub: "g-enhfree", email: "enhfree@example.com", name: "Enh Free" });
    for (let i = 0; i < 3; i++) assert.strictEqual((await enh(c, "/start", { seconds: 60, source: "editor" })).status, 200);
    let info = (await me(c)).enhance; assert.deepStrictEqual([info.remaining, info.used, info.editorRemaining], [2, 3, 2]);
    for (let i = 0; i < 2; i++) assert.strictEqual((await enh(c, "/start", { seconds: 60 })).status, 200);
    assert.strictEqual((await enh(c, "/start", { seconds: 60 })).status, 429);
    assert.strictEqual((await enh(c, "/start", { seconds: 60, source: "editor" })).status, 429);
  });

  await test("cross-site requests can't spend allowance, and deleting the account deletes the usage records", async () => {
    const c = await signIn({ sub: "g-enh8", email: "enh8@example.com", name: "Enh Eight" });
    const id = (await me(c)).user.id;
    assert.strictEqual((await req("/api/enhance/start", { cookie: c, method: "POST", body: { seconds: 60 }, headers: { origin: "https://evil.example" } })).status, 403);
    await enh(c, "/start", { seconds: 60 });
    assert.strictEqual((await db.all(`SELECT 1 FROM enhance_usage WHERE user_id = ?`, [id])).length, 1);
    await req("/api/account/delete", { cookie: c, method: "POST", body: { confirm: "DELETE" } });
    assert.strictEqual((await db.all(`SELECT 1 FROM enhance_usage WHERE user_id = ?`, [id])).length, 0);
  });

  await test("month boundaries are exact (UTC): the 31st at 23:59:59 and the 1st at 00:00:00 are different months", async () => {
    const { monthBounds } = require("../server/utils/config");
    const a = monthBounds(Date.UTC(2026, 9, 31, 23, 59, 59)), b = monthBounds(Date.UTC(2026, 10, 1, 0, 0, 0));
    assert.strictEqual(a.end, Date.UTC(2026, 10, 1)); assert.strictEqual(b.start, Date.UTC(2026, 10, 1));
    assert.strictEqual(monthBounds(Date.UTC(2026, 11, 15)).end, Date.UTC(2027, 0, 1), "December rolls into January of the next year");
  });

  await test("unknown API routes return JSON 404", async () => {
    const res = await req("/api/nope");
    assert.strictEqual(res.status, 404);
    assert.ok((await res.json()).error);
  });

  server.close();
  try { fs.unlinkSync(DB); } catch (e) {}
  console.log(`\n${passed} passed${process.exitCode ? " — with failures" : ""}\n`);
  process.exit(process.exitCode || 0);
})();
