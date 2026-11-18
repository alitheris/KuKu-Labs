// tests/hardening.test.js — the Node.js October 2026 security releases (CVE-2026-111497, a Brotli decoder flaw that allows remote code execution),
// and the safeguards around them: no compressed request bodies, a Node version that is checked and pinned, and a warning when the signing secret is unset.
const os = require("os");
const path = require("path");
const fs = require("fs");
const zlib = require("zlib");
const assert = require("assert");

const PORT = 4331;
const DB_FILE = path.join(os.tmpdir(), `kuku-hard-${Date.now()}.db`);
Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE, GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test" });
delete process.env.AFFILIATE_SECRET; delete process.env.SESSION_SECRET;
console.error = () => {}; const origLog = console.log; const out = (...a) => origLog(...a); console.log = () => {};
const app = require("../server/app"); const { nodePatched } = require("../server/utils/config");
const B = `http://localhost:${PORT}`; const root = path.join(__dirname, ".."); let n = 0, passed = 0;
async function test(name, fn) { try { await fn(); passed++; out(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; out(`  ✗ ${name}\n    ${e.message}`); } n++; }
const json = JSON.stringify({ ref: "ABCDEFGH" });
const send = (p, enc, body) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", origin: B, ...(enc === null ? {} : { "content-encoding": enc }) }, body });

(async () => {
  const server = app.listen(PORT); out("\nHardening tests\n");
  await test("a request body that claims ANY compression is refused with 415 before anything reads it (Brotli, gzip, deflate, zstd, mixed, odd capitals)", async () => {
    const bodies = { br: zlib.brotliCompressSync(Buffer.from(json)), gzip: zlib.gzipSync(json), deflate: zlib.deflateSync(json), zstd: Buffer.from("not really zstd"), "identity, br": zlib.brotliCompressSync(Buffer.from(json)), BR: zlib.brotliCompressSync(Buffer.from(json)), " Gzip ": zlib.gzipSync(json), "x-unknown": Buffer.from(json) };
    for (const p of ["/api/affiliate/click", "/api/stripe/webhook", "/api/auth/logout", "/api/usage/device", "/api/does-not-exist"]) {
      for (const [enc, body] of Object.entries(bodies)) { const r = await send(p, enc, body); assert.strictEqual(r.status, 415, `${p} with Content-Encoding "${enc}" gave ${r.status}`); assert.ok(/Compressed request bodies/.test(await r.text())); }
    }
  });
  await test("a Brotli GET (a header on a request with no body) is refused too, and the refusal is a clean 415, not a crash", async () => {
    const r = await fetch(B + "/api/setup-check", { headers: { "content-encoding": "br" } }); assert.strictEqual(r.status, 415);
  });
  await test("ordinary requests (no header, or 'identity') still work", async () => {
    assert.strictEqual((await send("/api/affiliate/click", null, json)).status, 204);
    assert.strictEqual((await send("/api/affiliate/click", "identity", json)).status, 204);
    assert.strictEqual((await send("/api/affiliate/click", " Identity ", json)).status, 204);
    assert.strictEqual((await fetch(B + "/api/health")).status, 200);
  });
  await test("nodePatched(): exactly the fixed releases (and later ones of the same line) count; older and end-of-life lines don't", () => {
    const table = { "22.23.4": true, "22.23.3": false, "22.22.2": false, "22.24.0": true, "22.23.10": true, "24.22.1": true, "24.22.0": false, "24.21.9": false, "24.23.0": true, "26.12.1": true, "26.12.0": false, "26.13.0": true, "25.9.9": false, "23.11.0": false, "21.7.3": false, "20.19.5": false, "18.20.8": false, "27.0.0": true, "28.1.0": true };
    for (const [v, want] of Object.entries(table)) assert.strictEqual(nodePatched(v), want, v);
    assert.strictEqual(typeof nodePatched(), "boolean", "and it can look at the Node.js that is running");
  });
  await test("the setup check reports warnings (never the version number), without turning 'ok' off; and warns when no signing secret is set", async () => {
    let j = await (await fetch(B + "/api/setup-check")).json(), raw = JSON.stringify(j);
    assert.ok(Array.isArray(j.warnings) && typeof j.nodePatched === "boolean" && j.affiliateSecretSet === false);
    assert.ok(j.warnings.some((w) => /AFFILIATE_SECRET/.test(w)), "no secret → a warning");
    assert.strictEqual(j.warnings.some((w) => /Node\.js release older/.test(w)), !j.nodePatched, "the Node warning appears exactly when this Node is unpatched");
    assert.ok(!raw.includes(process.versions.node), "the exact Node version is not published");
    process.env.AFFILIATE_SECRET = "a-secret-of-my-own"; j = await (await fetch(B + "/api/setup-check")).json();
    assert.ok(j.affiliateSecretSet === true && !j.warnings.some((w) => /AFFILIATE_SECRET/.test(w)) && !JSON.stringify(j).includes("a-secret-of-my-own"), "set → no warning, and the secret is never shown");
    delete process.env.AFFILIATE_SECRET;
  });
  await test("the project pins a patched Node.js line the same way everywhere (.nvmrc, Netlify's build, package.json), and never pins an old Lambda runtime", () => {
    const nvmrc = fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim(), toml = fs.readFileSync(path.join(root, "netlify.toml"), "utf8"), pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    assert.ok(/^(22|24|26)$/.test(nvmrc), ".nvmrc is a major version that has a fix: " + nvmrc);
    const m = /\[build\.environment\][^[]*NODE_VERSION\s*=\s*"(\d+)"/.exec(toml); assert.ok(m, "netlify.toml sets NODE_VERSION for the build"); assert.strictEqual(m[1], nvmrc, "the build and .nvmrc agree, and it is a MAJOR (so every build takes the newest patch)");
    assert.ok(!/^\s*AWS_LAMBDA_JS_RUNTIME/m.test(toml), "no pinned Lambda runtime");
    for (const v of ["22.23.4", "24.22.1", "26.12.1"]) assert.ok(pkg.engines.node.includes(v), `engines names ${v}`);
  });
  await test("nothing in the server decodes compressed input itself (no Brotli, gzip or inflate calls on request data)", () => {
    const bad = [];
    (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith(".js") && /\b(brotliDecompress|createBrotliDecompress|gunzip|inflate|unzip)(Sync)?\s*\(/.test(fs.readFileSync(p, "utf8"))) bad.push(path.relative(root, p)); } })(path.join(root, "server"));
    assert.deepStrictEqual(bad, []);
  });

  server.close(); setTimeout(() => { out(`\n${passed} passed${passed < n ? `, ${n - passed} FAILED` : ""}\n`); try { fs.unlinkSync(DB_FILE); } catch (e) { /* fine */ } process.exit(process.exitCode || 0); }, 200);
})();
