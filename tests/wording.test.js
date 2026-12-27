// tests/wording.test.js — the old tool name must not appear anywhere a visitor (or search engine) can see it.
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const SCAN = ["public", "server", "src", "README.md", "netlify.toml"];
const SKIP = new Set(["node_modules", "models"]);
const EXT = /\.(js|mjs|html|css|md|json|toml|webmanifest|svg)$/;

function* files(p) {
  const full = path.join(ROOT, p);
  if (!fs.existsSync(full)) return;
  if (fs.statSync(full).isFile()) { yield full; return; }
  for (const e of fs.readdirSync(full)) if (!SKIP.has(e)) yield* files(path.join(p, e));
}

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); process.exitCode = 1; } };
console.log("\nWording tests\n");

const all = [];
for (const p of SCAN) for (const f of files(p)) if (EXT.test(f)) all.push([path.relative(ROOT, f), fs.readFileSync(f, "utf8")]);

test(`the word "photo" appears nowhere in the ${all.length} site files`, () => {
  const hits = all.filter(([, t]) => /photo/i.test(t)).map(([f]) => f);
  assert.deepStrictEqual(hits, [], "still mentioned in: " + hits.join(", "));
});
test("the planned tool is called Thumbnail Generator in the code and in the Terms (not on the home page until it exists)", () => {
  const has = (f, s) => all.find(([n]) => n.replace(/\\/g, "/").endsWith(f))[1].includes(s);
  assert.ok(!has("public/assets/js/home.js", "Thumbnail Generator") && !has("public/assets/js/home-view.js", "Thumbnail Generator"));
  assert.ok(has("public/assets/js/state.js", "Thumbnail Generator"));
  assert.ok(has("server/legal/content.js", "Thumbnail Generator"));
});
test("the Studio lists the private tools, then the two cloud tools, then the Voice Enhancer (live, not 'coming soon')", () => {
  const state = all.find(([n]) => n.endsWith("state.js"))[1];
  const ids = [...state.matchAll(/\{ id: "(\w+)", label: "([^"]+)"[^}]*?(live: true)?\s*\}/g)].map((m) => [m[1], !!m[3]]);
  assert.deepStrictEqual(ids.slice(0, 5).map((x) => x[0]), ["tts", "clone", "ctts", "cclone", "enh"]);
  assert.ok(/label: "Private Text to Speech"/.test(state) && /label: "Cloud Text to Speech"/.test(state) && /label: "Cloud Voice Cloning"/.test(state));
  assert.ok(/id: "enh"[^}]*live: true/.test(state));
});
console.log(`\n${passed} passed\n`);
