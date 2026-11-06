// The engine-selection layer, the voice picker's layout rules, and the Voice Library's filters.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + (e.message || e).split("\n")[0]); } }

(async () => {
  // voices.js is a plain browser module with no imports, so it can be loaded here as it is
  const src = fs.readFileSync(path.join(__dirname, "..", "public", "assets", "js", "voices.js"), "utf8");
  const V = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "public", "assets", "vendor", "phonon-voices-0ee17205", "voices.json"), "utf8")).voices;
  const lib = (name) => catalog.find((v) => v.name === name);
  const clone = (id, name, language = "english_2026-04") => ({ id, name, language });

  await test("a cloned voice is ALWAYS spoken by the classic engine, whatever its record says", () => {
    assert.strictEqual(V.engineOf({ kind: "cloned", id: "c1", name: "Phonon", engine: "phonon" }), "pocket");
    assert.strictEqual(V.engineOf({ kind: "cloned", id: "c1" }), "pocket");
  });
  await test("a built-in voice goes to the engine named in ITS record; unknown or missing means the classic engine", () => {
    assert.strictEqual(V.engineOf({ kind: "builtin", engine: "phonon", name: "x" }), "phonon");
    assert.strictEqual(V.engineOf({ kind: "builtin", engine: "pocket", name: "alba" }), "pocket");
    assert.strictEqual(V.engineOf({ kind: "builtin", name: "alba" }), "pocket");
    assert.strictEqual(V.engineOf({ kind: "builtin", engine: "something-else", name: "x" }), "pocket");
    assert.strictEqual(V.engineOf(null), null);
  });
  await test("the engine is never guessed from a display name (a voice CALLED \"Cloned\" or \"phonon\" is still routed by its record)", () => {
    assert.strictEqual(V.engineOf({ kind: "builtin", engine: "phonon", name: "Cloned" }), "phonon");
    assert.strictEqual(V.engineOf({ kind: "builtin", engine: "pocket", name: "phonon" }), "pocket");
    assert.strictEqual(V.engineOf({ kind: "cloned", id: "x", name: "Default" }), "pocket");
  });

  await test("THE LAYOUT: cloned voices come first, then My voices (the library voices added to the studio, on the fast engine)", () => {
    const s = V.buildSections({ cloned: [clone("c1", "Mine")], mine: [lib("Zoey"), lib("Toby")], mode: "fast" });
    assert.deepStrictEqual(s.map((x) => x.id), ["cloned", "builtin"]);
    assert.strictEqual(s[1].title, "My voices");
    assert.deepStrictEqual(s[0].voices.map((v) => [v.kind, v.engine, v.id, v.name]), [["cloned", "pocket", "c1", "Mine"]]);
    assert.deepStrictEqual(s[1].voices.map((v) => [v.kind, v.engine, v.name, v.label]), [["builtin", "phonon", lib("Zoey").id, "Zoey"], ["builtin", "phonon", lib("Toby").id, "Toby"]]);
  });
  await test("with no clones the cloned section is still first, with the gentle empty message; My voices stays available", () => {
    const s = V.buildSections({ cloned: [], mine: [lib("Zoey")], mode: "fast" });
    assert.strictEqual(s[0].id, "cloned");
    assert.strictEqual(s[0].voices.length, 0);
    assert.strictEqual(s[0].empty, "No cloned voices yet. Create a voice clone to use your own voice.");
    assert.strictEqual(s[1].voices.length, 1);
  });
  await test("with nothing added yet, My voices says how to get some", () => {
    const s = V.buildSections({ cloned: [], mine: [], mode: "fast" });
    assert.ok(/Browse the library/.test(s[1].empty) && s[1].voices.length === 0);
  });
  await test("in the fast layout every clone is listed (each in its own language); in the classic layout only the chosen language's", () => {
    const cl = [clone("a", "En"), clone("b", "De", "german")];
    assert.deepStrictEqual(V.buildSections({ cloned: cl, mine: [], mode: "fast", language: "german" })[0].voices.map((v) => v.id), ["a", "b"]);
    assert.deepStrictEqual(V.buildSections({ cloned: cl, classicNames: ["alba"], mode: "classic", language: "german" })[0].voices.map((v) => v.id), ["b"]);
  });
  await test("where cloning isn't part of the access (the free voice) there is no cloned section at all", () => {
    assert.deepStrictEqual(V.buildSections({ cloned: [clone("a", "En")], mine: [lib("Zoey")], mode: "fast", canClone: false }).map((x) => x.id), ["builtin"]);
  });
  await test("the classic layout lists the classic engine's own voices, and says so", () => {
    const s = V.buildSections({ cloned: [], classicNames: ["alba", "marius"], mode: "classic", language: "english_2026-04" });
    assert.strictEqual(s[1].title, "Classic voices");
    assert.deepStrictEqual(s[1].voices.map((v) => [v.engine, v.name]), [["pocket", "alba"], ["pocket", "marius"]]);
  });

  await test("the default choice is the first voice of the built-in section — and NEVER a cloned voice", () => {
    const s = V.buildSections({ cloned: [clone("c1", "Mine")], mine: [lib("Zoey"), lib("Toby")], mode: "fast" });
    assert.strictEqual(V.defaultSelection(s, null).name, lib("Zoey").id);
    assert.strictEqual(V.defaultSelection(s, lib("Toby").id).name, lib("Toby").id, "or the one asked for");
    assert.strictEqual(V.defaultSelection(V.buildSections({ cloned: [clone("c1", "Mine")], mine: [], mode: "fast" }), null), null, "nothing to pick when no voice is in the studio");
  });
  await test("a selection stays valid only while it is on offer (a removed voice, a deleted clone, another engine)", () => {
    const s = V.buildSections({ cloned: [clone("c1", "Mine")], mine: [lib("Zoey")], mode: "fast" });
    assert.ok(V.stillOffered({ kind: "cloned", id: "c1" }, s));
    assert.ok(!V.stillOffered({ kind: "cloned", id: "gone" }, s));
    assert.ok(V.stillOffered({ kind: "builtin", engine: "phonon", name: lib("Zoey").id }, s));
    assert.ok(!V.stillOffered({ kind: "builtin", engine: "phonon", name: lib("Toby").id }, s), "Toby was not added");
    assert.ok(!V.stillOffered({ kind: "builtin", engine: "pocket", name: lib("Zoey").id }, s), "same name, different engine: not the same voice");
    assert.ok(!V.stillOffered(null, s));
  });

  await test("the library's vocabulary: every locale has a label and a filter group, and the filter groups cover all 37 English voices", () => {
    for (const v of catalog) { assert.ok(V.LOCALES[v.locale], v.locale); assert.ok(V.GROUPS.some((g) => g.id === V.groupOf(v)), v.name); }
    const by = (g) => catalog.filter((v) => V.groupOf(v) === g).length;
    assert.deepStrictEqual(["en", "characters"].map(by), [25, 12]);
    assert.ok(catalog.every((v) => v.lang === "en"), "the speech model speaks English: only English voices are offered");
    assert.deepStrictEqual(V.GROUPS.map((g) => g.id), ["all", "en", "characters"], "no filter for a language the library doesn't have");
  });
  await test("a voice is described tidily: \"English (US) · Female · Adult\"; characters have no gender or age", () => {
    assert.strictEqual(V.describeVoice(lib("Zoey")), "English (US) · Female · Adult");
    assert.strictEqual(V.describeVoice({ locale: "fr-fr", gender: "female", age: "Young" }), "French · Female · Young");
    assert.strictEqual(V.describeVoice(lib("Azgorath")), "Character");
  });
  await test("the text language the speech model is told follows the voice", () => {
    assert.deepStrictEqual([lib("Zoey"), { lang: "fr" }, { lang: "de" }, { lang: "es" }, { lang: "pt" }, lib("Azgorath")].map(V.phononLang), ["en", "fr", "de", "es", "pt", "en"]);
    assert.strictEqual(V.phononLang(null), "en");
  });
  await test("library search: by name (ignoring accents), by what a voice is like, by language; combined with the filters", () => {
    const n = (o) => catalog.filter((v) => V.matchesVoice(v, o)).length;
    assert.strictEqual(n({}), 37);
    const noemie = { name: "Noémie", about: "", locale: "fr-fr", gender: "female", age: "Young" };
    assert.ok(V.matchesVoice(noemie, { q: "noemie" }) && V.matchesVoice(noemie, { q: "NOÉMIE" }), "no accent needed");
    assert.ok(n({ q: "british" }) >= 6 && catalog.filter((v) => V.matchesVoice(v, { q: "british" })).every((v) => /british|english \(uk\)/i.test(v.about + V.localeLabel(v))));
    assert.strictEqual(n({ q: "female young" }) > 0 && n({ q: "female young" }) < n({ q: "female" }), true, "every word must match");
    assert.strictEqual(n({ group: "en" }), 25); assert.strictEqual(n({ group: "characters" }), 12);
    assert.strictEqual(n({ gender: "female" }) + n({ gender: "male" }), 25, "every English voice has a gender (characters don't)");
    assert.strictEqual(n({ group: "en", gender: "male", q: "british" }) > 0, true);
    assert.strictEqual(n({ q: "zzzzqqq" }), 0);
    assert.strictEqual(n({ ids: new Set([lib("Zoey").id, lib("Toby").id]) }), 2, "only the voices in the studio");
  });

  await test("voice names are shown tidily; names that already have capitals are left alone", () => {
    assert.deepStrictEqual(["default", "zoey", "voice_01", "two-words", "Freya", "ALBA", "", null, "  "].map(V.prettyVoiceName), ["Default", "Zoey", "Voice 01", "Two Words", "Freya", "ALBA", "Voice", "Voice", "Voice"]);
  });
  await test("the calmness slider becomes a gentle sampling temperature: the documented default (0.3) at the slider's default (40), never extreme", () => {
    assert.strictEqual(V.phononTemperature(40), 0.3);
    let last = 1;
    for (let c = 0; c <= 100; c += 5) { const t = V.phononTemperature(c); assert.ok(t >= 0.1 && t <= 0.55, `${c} → ${t}`); assert.ok(t <= last + 1e-9, "never rises as the voice gets calmer"); last = t; }
    assert.strictEqual(V.phononTemperature(-50), V.phononTemperature(0));
    assert.strictEqual(V.phononTemperature(500), V.phononTemperature(100));
    assert.strictEqual(V.phononTemperature(NaN), V.phononTemperature(0));
  });

  console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ""}`);
  process.exit(failed ? 1 : 0);
})();
