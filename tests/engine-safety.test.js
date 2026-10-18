// tests/engine-safety.test.js — guards that keep the on-device voice model LOADING.
//
// History: an attempt to make generation faster (several CPU threads + cross-origin isolation) stopped the model from loading
// for everyone ("Uncaught [object ErrorEvent]"). It was reproduced with the real ONNX Runtime 1.18.0: with more than one
// thread the runtime's helper workers fail to start, whether the runtime comes from a CDN or from this site. These tests make
// sure that cannot come back by accident.
const fs = require("fs");
const path = require("path");
const os = require("os");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
let n = 0, passed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { process.exitCode = 1; console.log(`  ✗ ${name}\n    ${e.message}`); } n++; }

(async () => {
  console.log("\nEngine safety tests\n");
  const worker = read("server/engine/inference-worker.js");

  await test("the voice engine always asks the runtime for exactly ONE thread", () => {
    const sets = [...worker.matchAll(/numThreads\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
    assert.ok(sets.length >= 1, "the thread setting exists");
    assert.ok(sets.every((v) => v === "1"), `every thread setting must be 1, found: ${sets.join(" | ")}`);
    assert.ok(!/numThreads[^;]*crossOriginIsolated|crossOriginIsolated[^;]*numThreads/s.test(worker.replace(/\/\/[^\n]*/g, "")), "threads must not depend on cross-origin isolation");
  });
  await test("the engine that is actually served is exactly this source (npm run build:engine was run)", () => {
    assert.strictEqual(require("../server/engine/workerSource"), worker);
  });
  await test("the runtime is still the one that was tested: ONNX Runtime 1.18.0 from jsDelivr", () => {
    assert.ok(/const ORT_VERSION = "1\.18\.0";/.test(worker) && /cdn\.jsdelivr\.net\/npm\/onnxruntime-web@\$\{ORT_VERSION\}\/dist\//.test(worker));
  });
  await test("nothing makes the site cross-origin isolated (no COEP / credentialless header in the code or the Netlify settings)", () => {
    const files = ["server/app.js", "server/routes/engine.js", "server/utils/csp.js", "netlify.toml", "netlify/functions/api.js"];
    for (const f of files) assert.ok(!/Cross-Origin-Embedder-Policy|credentialless/i.test(read(f)), `${f} sets an embedder policy`);
  });
  await test("the live pages and the engine's worker are served without an embedder policy", async () => {
    const PORT = 4316;
    Object.assign(process.env, { PORT: String(PORT), APP_URL: `http://localhost:${PORT}`, DB_FILE: path.join(os.tmpdir(), `kuku-safety-${Date.now()}.db`), GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", CONTACT_EMAIL: "hello@kukulabs.test" });
    const server = require("../server/app").listen(PORT);
    try {
      for (const p of ["/", "/assets/js/enhance/worker.js", "/pricing"]) {
        const r = await fetch(`http://localhost:${PORT}${p}`);
        assert.strictEqual(r.headers.get("cross-origin-embedder-policy"), null, p);
      }
    } finally { server.close(); }
  });
  await test("a person who has never chosen a mode starts On device, so the voice engine loads as it always did", () => {
    const st = read("public/assets/js/state.js");
    assert.ok(/getItem\("kuku_tts_mode"\) === "cloud" \? "cloud" : "device"/.test(st));
  });
  console.log(`\n${passed} passed${passed === n ? "" : `, ${n - passed} FAILED`}\n`);
  process.exit(process.exitCode || 0);
})();
