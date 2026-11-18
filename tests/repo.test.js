// tests/repo.test.js — "will it deploy from GitHub?": every file the site needs must really be committed, and every file the server asks for must exist.
// (A folder called "data" used to be skipped by git, which left a file out of the repository and broke the Netlify build.)
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message.split("\n").slice(0, 6).join("\n    ")); } }

const walk = (d, out = []) => { for (const f of fs.readdirSync(d)) { if (f === "node_modules" || f === ".git") continue; const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p, out) : out.push(path.relative(root, p)); } return out; };
const files = walk(root).filter((f) => !f.startsWith("data" + path.sep) && !f.includes("__pycache__"));

// what git would skip, from .gitignore (the simple patterns this project uses)
const rules = fs.readFileSync(path.join(root, ".gitignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const ignored = (f) => rules.some((r) => {
  const parts = f.split(path.sep);
  if (r.startsWith("/") && r.endsWith("/")) return parts[0] === r.slice(1, -1);              // /data/ : only the top-level folder
  if (r.endsWith("/")) return parts.slice(0, -1).includes(r.slice(0, -1));                      // node_modules/ : a folder of that name anywhere
  if (r.startsWith("*.")) return f.endsWith(r.slice(1));
  return path.basename(f) === r;
});
const NEEDED = (f) => /^(public|server|netlify)[\\/]/.test(f) || /^scripts[\\/][^\\/]+\.js$/.test(f) || ["package.json", "package-lock.json", "netlify.toml", "README.md"].includes(f);

console.log("\nRepository tests\n");
test("git will not skip anything the site needs (public, server, netlify, the build scripts, package files, netlify.toml)", () => {
  const skipped = files.filter((f) => NEEDED(f) && ignored(f));
  assert.deepStrictEqual(skipped, [], "these would be left out of GitHub");
});
test("…even with the OLD .gitignore rule (data/ = every folder called data): nothing the site needs lives in a folder called data", () => {
  const inData = files.filter((f) => NEEDED(f) && f.split(path.sep).slice(0, -1).includes("data"));
  assert.deepStrictEqual(inData, []);
});
test("every JSON file the server or the functions require exists", () => {
  const missing = [];
  for (const f of files.filter((x) => /^(server|netlify)[\\/].*\.js$/.test(x))) {
    for (const m of fs.readFileSync(path.join(root, f), "utf8").matchAll(/require\(\s*["'](\.[^"']+\.json)["']\s*\)/g)) if (!fs.existsSync(path.resolve(root, path.dirname(f), m[1]))) missing.push(`${f} needs ${m[1]}`);
  }
  assert.deepStrictEqual(missing, []);
});
test("every relative require in the server and the functions points at a real file", () => {
  const missing = [];
  for (const f of files.filter((x) => /^(server|netlify)[\\/].*\.js$/.test(x))) {
    for (const m of fs.readFileSync(path.join(root, f), "utf8").matchAll(/require\(\s*["'](\.[^"']+)["']\s*\)/g)) {
      const base = path.resolve(root, path.dirname(f), m[1]);
      if (![base, base + ".js", base + ".json", path.join(base, "index.js")].some((c) => fs.existsSync(c) && fs.statSync(c).isFile())) missing.push(`${f} requires ${m[1]}`);
    }
  }
  assert.deepStrictEqual(missing, []);
});
test("the built site is committed: the public pages, the donated list and the sample redirects are all there", () => {
  for (const f of ["public/index.html", "public/voices.html", "public/voice/aria.html", "public/sitemap.xml", "public/llms.txt", "public/ai-catalog.json", "public/assets/lists/donated-voices.json"]) assert.ok(files.includes(f.replace(/\//g, path.sep)), f + " is missing");
  assert.ok(/DONATED SAMPLES/.test(fs.readFileSync(path.join(root, "netlify.toml"), "utf8")));
});
console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`); process.exit(failed ? 1 : 0);
