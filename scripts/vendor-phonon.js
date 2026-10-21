#!/usr/bin/env node
// scripts/vendor-phonon.js — `npm run vendor:phonon`
//
// Copies the BROWSER runtime of the `phonon-tts` package into public/assets/vendor/phonon-<version>/ so your own site serves it
// (a Web Worker must come from the same address as the page, and serving it yourself means no third-party CDN can break it).
// The result is committed, so Netlify needs no build step for it. Run this again only when you upgrade the package.
//
// Only the single-threaded build is copied. Multi-threading needs "cross-origin isolation" headers (COOP/COEP) on the whole site, which
// this site deliberately does not use (see README: "On-device generation speed"), so the 8.6 MB threaded builds would never be fetched.
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "node_modules", "phonon-tts");
const VENDOR = path.join(__dirname, "..", "public", "assets", "vendor");
const FILES = [
  "index.js", "worker.js", "fetch.js", "hub.js", "wav.js", "threads.js", "device.js", "simd.js",
  "wasm/phonon_tts.js", "wasm/phonon_tts_bg.wasm", "wasm/phonon_tts_simd_bg.wasm",
  "LICENSE-MIT", "LICENSE-APACHE",
];

const pkg = JSON.parse(fs.readFileSync(path.join(SRC, "package.json"), "utf8"));
const out = path.join(VENDOR, `phonon-${pkg.version}`);
for (const d of fs.readdirSync(VENDOR)) if (/^phonon-\d/.test(d) && d !== `phonon-${pkg.version}`) fs.rmSync(path.join(VENDOR, d), { recursive: true, force: true }); // old versions
fs.rmSync(out, { recursive: true, force: true });
let bytes = 0;
for (const f of FILES) {
  const to = path.join(out, f);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(SRC, f), to);
  bytes += fs.statSync(to).size;
}
fs.writeFileSync(path.join(out, "NOTICE.txt"), `phonon-tts ${pkg.version} — browser runtime, copied unchanged from the npm package (https://www.npmjs.com/package/phonon-tts).
Code licence: ${pkg.license} (see LICENSE-MIT and LICENSE-APACHE here). Source: https://github.com/gradium-ai/xn-ptts

Only the single-threaded WebAssembly builds are included (the multi-threaded builds need cross-origin isolation, which this site does not use).
The voice model is NOT part of this folder: the browser downloads Phonon 31M (English, Apache 2.0) from Hugging Face on first use and keeps it in its cache.
Regenerate with: npm run vendor:phonon
`);
console.log(`phonon-tts ${pkg.version}: ${FILES.length} files, ${(bytes / 1048576).toFixed(1)} MB → ${path.relative(process.cwd(), out)}`);
