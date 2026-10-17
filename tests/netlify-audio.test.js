// tests/netlify-audio.test.js — Cloud voices send audio back through the Netlify function wrapper.
// Audio is binary: unless the wrapper is told so, it turns the bytes into text and the audio arrives corrupted.
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const express = require("express");
const serverless = require("serverless-http");
let n = 0, passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.message}`); } n++; }
const event = (p) => ({ httpMethod: "GET", path: p, headers: { host: "x.test" }, multiValueHeaders: {}, queryStringParameters: {}, body: null, isBase64Encoded: false });
const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i).concat([0xff, 0xfb, 0x90, 0x00, 0xc3, 0x28, 0xa0, 0xa1]));
const mk = (opts) => { const a = express(); a.get("/audio", (req, res) => res.type("audio/mpeg").send(bytes)); a.get("/wav", (req, res) => res.type("audio/wav").send(bytes)); a.get("/json", (req, res) => res.json({ ok: true })); return opts ? serverless(a, opts) : serverless(a); };
(async () => {
  console.log("\nNetlify audio tests\n");
  await test("the real function wrapper declares audio as binary", () => {
    assert.ok(/binary:\s*\[\s*"audio\/\*"\s*\]/.test(fs.readFileSync(path.join(__dirname, "..", "netlify", "functions", "api.js"), "utf8")));
  });
  await test("with that setting, audio comes back as base64 that decodes to exactly the same bytes (every byte value)", async () => {
    const h = mk({ binary: ["audio/*"] });
    for (const p of ["/audio", "/wav"]) { const r = await h(event(p), {}); assert.strictEqual(r.isBase64Encoded, true, p); assert.ok(Buffer.from(r.body, "base64").equals(bytes), p + " decodes to the same audio"); }
  });
  await test("(without it, the same audio is corrupted — this is the bug the setting prevents)", async () => {
    const r = await mk()(event("/audio"), {});
    assert.ok(!(r.isBase64Encoded && Buffer.from(r.body, "base64").equals(bytes)), "unexpectedly intact: the setting may no longer be needed");
  });
  await test("ordinary JSON answers are not affected", async () => {
    const r = await mk({ binary: ["audio/*"] })(event("/json"), {});
    assert.strictEqual(r.isBase64Encoded, false); assert.deepStrictEqual(JSON.parse(r.body), { ok: true });
  });
  console.log(`\n${passed} passed${passed === n ? "" : `, ${n - passed} FAILED`}\n`);
  process.exit(process.exitCode || 0);
})();
