// tests/netlify.test.js — run with `npm test`.
// Drives the app through the exact entry point Netlify uses (netlify/functions/api.js),
// with Lambda-style events, to catch problems that only appear online: which URL the
// function is handed, how cookies travel, and whether visitors are told apart.

const os = require("os");
const path = require("path");
const assert = require("assert");

process.env.DB_FILE = path.join(os.tmpdir(), `kuku-netlify-${Date.now()}.db`);
Object.assign(process.env, {
  APP_URL: "https://kuku.example.app",
  GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "secret",
  ADMIN_EMAILS: "boss@example.com, second.admin@example.com",
});

let profile = null;
const realFetch = global.fetch;
global.fetch = async (url, o) => {
  const u = String(url);
  if (u.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "t" }), { status: 200 });
  if (u.startsWith("https://openidconnect.googleapis.com")) return new Response(JSON.stringify(profile), { status: 200 });
  return realFetch(url, o);
};

const { handler } = require("../netlify/functions/api");

const FN = "/.netlify/functions/api"; // the shape Netlify's rewrite can hand over
let ipCounter = 0;
async function call(method, p, { cookie, body, ip = `198.51.100.${++ipCounter}`, rewritten = true } = {}) {
  const [pathname, query = ""] = p.split("?"); // Netlify sends the query string separately
  const event = {
    httpMethod: method,
    path: rewritten ? FN + pathname.replace(/^\/api/, "") : pathname, // /api/health  ->  /.netlify/functions/api/health
    rawUrl: "https://kuku.example.app" + p,
    headers: {
      host: "kuku.example.app",
      "x-forwarded-proto": "https",
      "x-nf-client-connection-ip": ip,
      ...(cookie ? { cookie } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    multiValueHeaders: {},
    queryStringParameters: Object.fromEntries(new URLSearchParams(query)),
    body: body ? JSON.stringify(body) : null,
    isBase64Encoded: false,
  };
  const res = await handler(event, {});
  const setCookies = [].concat((res.multiValueHeaders && res.multiValueHeaders["set-cookie"]) || [], res.headers && res.headers["set-cookie"] ? [res.headers["set-cookie"]] : []);
  const header = (n) => (res.headers && res.headers[n]) || (res.multiValueHeaders && res.multiValueHeaders[n] && res.multiValueHeaders[n][0]);
  return { status: res.statusCode, body: res.body, header, cookies: setCookies.map((c) => c.split(";")[0]), rawCookies: setCookies };
}

async function signIn(p, ip) {
  profile = { email_verified: true, ...p };
  const start = await call("GET", "/api/auth/google", { ip });
  assert.strictEqual(start.status, 302);
  const state = new URL(start.header("location")).searchParams.get("state");
  const stateCookie = start.cookies.find((c) => c.startsWith("kuku_oauth_state="));
  assert.ok(stateCookie, "state cookie reaches the browser through the function response");
  const cb = await call("GET", `/api/auth/google/callback?code=abc&state=${state}`, { cookie: stateCookie, ip });
  assert.strictEqual(cb.status, 302);
  assert.ok(/^\/#\/studio(\?welcome=1)?$/.test(cb.header("location")), cb.header("location")); // (a new account: with the welcome)
  const session = cb.cookies.find((c) => c.startsWith("kuku_session="));
  assert.ok(session, "session cookie reaches the browser");
  return { session, raw: cb.rawCookies.find((c) => c.startsWith("kuku_session=")) };
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.stack || e.message}`); process.exitCode = 1; }
}

(async () => {
  console.log("\nNetlify function tests\n");

  await test("works whichever URL shape Netlify hands over (original or rewritten)", async () => {
    for (const rewritten of [false, true]) {
      const r = await call("GET", "/api/health", { rewritten });
      assert.strictEqual(r.status, 200, `rewritten=${rewritten}`);
      assert.deepStrictEqual(JSON.parse(r.body), { ok: true });
    }
  });

  let admin, user;
  await test("Google sign-in completes through the function (cookies survive the event format)", async () => {
    admin = await signIn({ sub: "g-boss", email: "boss@example.com", name: "Boss" });
    assert.ok(/HttpOnly/i.test(admin.raw) && /Secure/i.test(admin.raw) && /SameSite=Lax/i.test(admin.raw), "session cookie is HttpOnly, Secure, SameSite=Lax: " + admin.raw);
    const me = JSON.parse((await call("GET", "/api/me", { cookie: admin.session })).body);
    assert.strictEqual(me.user.email, "boss@example.com");
  });

  await test("every email in ADMIN_EMAILS is an admin (comma list, spaces and capitals ignored)", async () => {
    const second = await signIn({ sub: "g-second", email: "Second.Admin@Example.com", name: "Second" });
    const me = JSON.parse((await call("GET", "/api/me", { cookie: second.session })).body);
    assert.strictEqual(me.user.isAdmin, true);
    user = await signIn({ sub: "g-pat", email: "pat@example.com", name: "Pat" });
    assert.strictEqual(JSON.parse((await call("GET", "/api/me", { cookie: user.session })).body).user.isAdmin, false);
  });

  await test("a non-admin cannot reach the admin API; an admin can activate a month", async () => {
    assert.strictEqual((await call("GET", "/api/admin/users", { cookie: user.session })).status, 403);
    const act = await call("POST", "/api/admin/users/activate", { cookie: admin.session, body: { email: "pat@example.com", months: 1 } });
    assert.strictEqual(act.status, 200);
    assert.strictEqual(JSON.parse(act.body).user.active, true);
  });

  await test("the engine is delivered to signed-in accounts, with its own policy", async () => {
    const stranger = await signIn({ sub: "g-new", email: "newcomer@example.com", name: "New" });
    assert.strictEqual((await call("GET", "/api/engine/worker.js", { cookie: stranger.session })).status, 200); // a signed-in free account gets the engine (its weekly allowance is kept by the server)
    const eng = await call("GET", "/api/engine/worker.js", { cookie: user.session });
    assert.strictEqual(eng.status, 200);
    assert.ok(eng.header("content-security-policy").includes("'unsafe-eval'"), "worker policy allows the tokenizer");
    assert.ok(eng.body.includes("KUKU Labs build of the VoiceForge inference worker"));
  });

  await test("visitors are counted separately (one person can't lock everyone out)", async () => {
    const A = "203.0.113.10", B = "203.0.113.11";
    let last;
    for (let i = 0; i < 65; i++) last = await call("GET", "/api/auth/google", { ip: A });
    assert.strictEqual(last.status, 429, "the noisy visitor is limited");
    const other = await call("GET", "/api/auth/google", { ip: B });
    assert.strictEqual(other.status, 302, "a different visitor is unaffected");
  });

  await test("the privacy policy and terms are served through the function, whichever URL shape arrives", async () => {
    for (const rewritten of [false, true]) {
      for (const p of ["/privacy", "/terms"]) {
        const r = await call("GET", rewritten ? "/api/legal" + p : p, { rewritten });
        assert.strictEqual(r.status, 200, `${p} rewritten=${rewritten}`);
        assert.ok(r.body.includes("<h2") && !/<script/i.test(r.body), `${p} is a full, script-free page`);
        assert.ok((r.header("content-type") || "").includes("text/html"));
      }
    }
  });

  console.log(`\n${passed} passed${process.exitCode ? " — with failures" : ""}\n`);

  process.exit(process.exitCode || 0);
})();
