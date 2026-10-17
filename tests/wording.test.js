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
test("the tool is called Thumbnail Generator on the home page, in the Studio and in the Terms", () => {
  const has = (f, s) => all.find(([n]) => n.replace(/\\/g, "/").endsWith(f))[1].includes(s);
  assert.ok(has("public/assets/js/home.js", "Thumbnail Generator"));
  assert.ok(has("public/assets/js/state.js", "Thumbnail Generator"));
  assert.ok(has("server/legal/content.js", "Thumbnail Generator"));
  assert.ok(/thumbnail generator/i.test(all.find(([n]) => n.replace(/\\/g, "/").endsWith("public/index.html"))[1]));
});
test("the Voice Enhancer is a live tool: third in the Studio list, and not marked 'coming soon'", () => {
  const state = all.find(([n]) => n.endsWith("state.js"))[1];
  const ids = [...state.matchAll(/\{ id: "(\w+)", label: "([^"]+)"[^}]*?(live: true)?\s*\}/g)].map((m) => [m[1], !!m[3]]);
  assert.strictEqual(ids[2][0], "enh");
  assert.ok(/id: "enh"[^}]*live: true/.test(state));
});
console.log(`\n${passed} passed\n`);
