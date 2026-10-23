// Every script the browser loads must be able to load: each named import must be exported by the module it names, and every module it points
// at must exist. (A broken import stops that whole page from starting, and nothing else in the test suite runs browser code, so this guards it.)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "public", "assets", "js");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.message || e).split("\n")[0]); } }

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
const text = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
const exportsOf = (t) => {
  const names = new Set([...t.matchAll(/export (?:async )?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/g)].map((m) => m[1]));
  for (const m of t.matchAll(/export \{([^}]*)\}/g)) m[1].split(",").map((x) => x.trim()).filter(Boolean).forEach((x) => names.add(x.split(" as ").pop()));
  return names;
};
const exp = Object.fromEntries(files.map((f) => [f, exportsOf(text[f])]));

test("every named import in the app's scripts is exported by the module it names", () => {
  const problems = [];
  for (const f of files) {
    for (const m of text[f].matchAll(/import \{([^}]*)\} from "\.\/([A-Za-z0-9_.-]+)"/g)) {
      if (!exp[m[2]]) { problems.push(`${f}: no module ${m[2]}`); continue; }
      for (const n of m[1].split(",").map((x) => x.trim().split(" as ")[0]).filter(Boolean)) if (!exp[m[2]].has(n)) problems.push(`${f} imports "${n}", which ${m[2]} doesn't export`);
    }
  }
  assert.deepStrictEqual(problems, []);
});
test("every module that is loaded on demand (import(\"./x.js\")) exists", () => {
  const problems = [];
  for (const f of files) for (const m of text[f].matchAll(/import\(\s*["']\.\/([A-Za-z0-9_.-]+)["']\s*\)/g)) if (!text[m[1]]) problems.push(`${f} loads ${m[1]}`);
  assert.deepStrictEqual(problems, []);
});
test("nothing refers to the removed Cloud screen", () => {
  const left = files.filter((f) => /from "\.\/cloud\.js"|mountCloud|mountModeBar|savedMode|saveMode/.test(text[f]));
  assert.deepStrictEqual(left, []);
  assert.ok(!fs.existsSync(path.join(dir, "cloud.js")));
});
console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
