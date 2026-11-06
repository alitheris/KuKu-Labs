// The fast built-in voices: the vendored runtime is the right version, unmodified, complete, and set up the safe way.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.message || e).split("\n")[0]); } }
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

const pkg = JSON.parse(read("package.json"));
const version = (read("public/assets/js/phonon.js").match(/PHONON_VERSION = "([^"]+)"/) || [])[1];
const dir = path.join(ROOT, "public", "assets", "vendor", `phonon-${version}`);

test("the package is pinned to an exact version, and phonon.js points at the same version", () => {
  assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.devDependencies["phonon-tts"]), "an exact version, not a range: " + pkg.devDependencies["phonon-tts"]);
  assert.strictEqual(version, pkg.devDependencies["phonon-tts"]);
});
test("the runtime is served from this site: every file the browser needs is in the versioned folder", () => {
  for (const f of ["index.js", "worker.js", "fetch.js", "hub.js", "wav.js", "threads.js", "device.js", "simd.js", "wasm/phonon_tts.js", "wasm/phonon_tts_bg.wasm", "wasm/phonon_tts_simd_bg.wasm", "LICENSE-MIT", "LICENSE-APACHE", "NOTICE.txt"]) assert.ok(fs.existsSync(path.join(dir, f)), "missing " + f);
});
test("the WebAssembly files are real WebAssembly (not an error page or an empty file)", () => {
  for (const f of ["wasm/phonon_tts_bg.wasm", "wasm/phonon_tts_simd_bg.wasm"]) {
    const b = fs.readFileSync(path.join(dir, f));
    assert.ok(b.length > 1_000_000, f + " is suspiciously small");
    assert.deepStrictEqual([...b.subarray(0, 4)], [0, 97, 115, 109], f + " doesn't start with the WebAssembly magic bytes");
  }
});
test("the files are the package's own, unmodified (when the package is installed)", () => {
  const src = path.join(ROOT, "node_modules", "phonon-tts");
  if (!fs.existsSync(src)) return console.log("    (package not installed: byte comparison skipped)");
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(src, "package.json"), "utf8")).version, version);
  for (const f of ["index.js", "worker.js", "fetch.js", "hub.js", "wav.js", "threads.js", "device.js", "simd.js", "wasm/phonon_tts.js", "wasm/phonon_tts_bg.wasm", "wasm/phonon_tts_simd_bg.wasm"]) assert.strictEqual(sha(path.join(dir, f)), sha(path.join(src, f)), f + " differs from the package");
});
test("no other version of the runtime is left lying around", () => {
  const others = fs.readdirSync(path.join(ROOT, "public", "assets", "vendor")).filter((d) => /^phonon-\d/.test(d) && d !== `phonon-${version}`);
  assert.deepStrictEqual(others, []);
});
test("licences travel with the code (MIT OR Apache-2.0), and the notice says the voice model is separate and Apache-2.0", () => {
  assert.ok(/Apache License/.test(fs.readFileSync(path.join(dir, "LICENSE-APACHE"), "utf8")), "Apache licence text");
  assert.ok(/Permission is hereby granted, free of charge/.test(fs.readFileSync(path.join(dir, "LICENSE-MIT"), "utf8")), "MIT licence text");
  const n = fs.readFileSync(path.join(dir, "NOTICE.txt"), "utf8");
  assert.ok(/MIT OR Apache-2\.0/.test(n) && /Phonon 31M/.test(n) && /Apache 2\.0/.test(n));
});

const phonon = read("public/assets/js/phonon.js");
test("it runs the safe, simple way: one thread, on the CPU — no cross-origin isolation needed; the full model on computers, the light one on phones", () => {
  const o = phonon.match(/const OPTIONS = \{([^}]*)\}/)[1];
  assert.ok(/threads: 1\b/.test(o) && /device: "cpu"/.test(o) && /quant: quantFor\(\)/.test(o), o); // (the text language comes from each voice)
  // quantFor, run as written in phonon.js, for the devices that matter
  const src = phonon.slice(phonon.indexOf("export function quantFor"), phonon.indexOf("const OPTIONS"));
  const quantFor = new Function(src.replace("export function quantFor", "return function quantFor").replace(/nav = typeof navigator[^)]*\)/, "nav)"))();
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
  const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
  const desk = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
  assert.deepStrictEqual([
    quantFor({ userAgent: desk, deviceMemory: 8 }), quantFor({ userAgent: desk }), quantFor({ userAgent: desk, deviceMemory: 2 }),
    quantFor({ userAgent: iphone }), quantFor({ userAgent: android, deviceMemory: 8 }), quantFor({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 }),
  ], ["f32", "f32", "q8", "q8", "q8", "q8"]);
});
test("the site still sends NO cross-origin-isolation headers (they once stopped the voice model loading for everyone)", () => {
  const all = read("netlify.toml") + read("server/app.js") + read("server/routes/engine.js") + read("server/utils/csp.js");
  assert.ok(!/Cross-Origin-(Opener|Embedder)-Policy/i.test(all), "a COOP/COEP header appeared");
});
test("the multi-threaded builds (8.6 MB that would never be fetched) are not shipped", () => {
  assert.ok(!fs.existsSync(path.join(dir, "wasm-threads")));
});
test("only the small model host is contacted by the runtime itself (the voice model comes from Hugging Face, which the security policy already allows)", () => {
  const hosts = new Set();
  for (const f of ["index.js", "worker.js", "fetch.js", "hub.js"]) for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/https?:\/\/[A-Za-z0-9.-]+/g)) hosts.add(m[0]);
  assert.deepStrictEqual([...hosts].filter((h) => !/huggingface\.co$/.test(h) && !/w3\.org|mozilla|github|example/.test(h)), [], "the runtime talks to an unexpected host");
  const { directives } = require("../server/utils/csp");
  assert.ok(directives().connectSrc.includes("https://huggingface.co") && directives().connectSrc.includes("https://*.hf.co"));
});
test("nothing is loaded up front: the runtime is only imported when needed (no static import of it anywhere)", () => {
  for (const f of fs.readdirSync(path.join(ROOT, "public", "assets", "js")).filter((x) => x.endsWith(".js"))) {
    const s = read("public/assets/js", f);
    assert.ok(!/^import [^\n]*vendor\/phonon/m.test(s), f + " imports the runtime statically");
  }
  assert.ok(/import\(`\$\{BASE\}index\.js`\)/.test(phonon) && /import\(`\$\{BASE\}hub\.js`\)/.test(phonon));
});

console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
