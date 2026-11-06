#!/usr/bin/env node
// scripts/build-voice-catalog.js — `npm run build:voices`
//
// Builds the Voice Library's catalog (the English Phonon voices; see MODEL_LANGS below) from Gradium's official list, scripts/data/phonon-voices.jsonl — a verbatim copy of
// https://huggingface.co/gradium/phonon-voices (voices.jsonl), Apache-2.0 — into public/assets/vendor/phonon-voices-<rev>/voices.json.
//
// Every address in the catalog is pinned to ONE commit of that repository (REV), so a voice, and its sample, can never change under you.
// The sample path of each voice follows the repository's documented naming rule:
//   samples/<language>/<locale>/<gender>/<rank>_<name>_<voice id>.ogg     (characters: samples/en/characters/<name>_<voice id>.ogg)
// and the build REFUSES to finish unless every computed path matches tests/data/phonon-voices-samples.txt, an independent copy of the
// sample list as the repository's own page shows it. To update: replace the .jsonl, set REV, update that list, run this.
const fs = require("fs");
const path = require("path");

const REV = "0ee17205f254b5abc43b266c8a0f215565c352f7"; // gradium/phonon-voices @ this commit
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "public", "assets", "vendor", `phonon-voices-${REV.slice(0, 8)}`);

const slug = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const rows = fs.readFileSync(path.join(__dirname, "data", "phonon-voices.jsonl"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

// rank = position within (locale, gender), in the order of the list
const seen = {};
const voices = rows.map((r) => {
  const key = `${r.locale}/${r.gender}`;
  const rank = (seen[key] = (seen[key] || 0) + 1);
  const sample = r.locale === "characters"
    ? `samples/${r.language}/characters/${slug(r.name)}_${r.voice_id}.ogg`
    : `samples/${r.language}/${r.locale}/${r.gender}/${rank}_${slug(r.name)}_${r.voice_id}.ogg`;
  return { id: r.voice_id, name: r.name, lang: r.language, locale: r.locale, gender: r.gender || null, age: r.age || null, about: r.description || "", sample };
});

const ORDER = ["en-us", "en-gb", "characters", "fr-fr", "de-de", "es-es", "es-mx", "pt-br"];
voices.sort((a, b) => ORDER.indexOf(a.locale) - ORDER.indexOf(b.locale) || (a.gender === b.gender ? 0 : a.gender === "female" ? -1 : 1)); // stable: keeps rank order inside each group

// --- checks: counts from the official table, and every sample path against the independent list
const official = fs.readFileSync(path.join(ROOT, "tests", "data", "phonon-voices-samples.txt"), "utf8").split("\n").filter(Boolean);
const mine = new Set(voices.map((v) => v.sample));
const missing = official.filter((s) => !mine.has(s)), extra = [...mine].filter((s) => !official.includes(s));
if (voices.length !== 102 || official.length !== 102 || missing.length || extra.length) {
  console.error(`catalog does not match the official list: ${voices.length} voices; missing from catalog: ${JSON.stringify(missing)}; not in the official list: ${JSON.stringify(extra)}`);
  process.exit(1);
}

// --- which voices the site offers: only those the speech model can really speak. The site runs phonon-31m-en (the one Phonon model whose
// licence, Apache-2.0, allows a paid service), and it speaks English only: a French or German voice read by it sounds wrong. So the library
// keeps the English voices and the English character voices. (The multilingual Phonon models are CC BY-NC 4.0: not for commercial use.)
// German, Spanish, Portuguese and Italian are spoken by the classic engine instead.
const MODEL_LANGS = ["en"];
const offered = voices.filter((v) => MODEL_LANGS.includes(v.lang));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const catalog = { repo: "gradium/phonon-voices", rev: REV, license: "Apache-2.0", count: offered.length, voices: offered };
fs.writeFileSync(path.join(OUT, "voices.json"), JSON.stringify(catalog));
fs.writeFileSync(path.join(OUT, "NOTICE.txt"), `Phonon voice catalog — ${offered.length} voices: the English voices and the English character voices of the ${voices.length} in the official list
(the site's speech model, phonon-31m-en, speaks English only).
Source: https://huggingface.co/gradium/phonon-voices @ ${REV} (voices.jsonl), by Gradium, licence Apache-2.0.
This file lists the voices (name, language, locale, gender, age, description, and the path of each voice's sample).
The voice files (.safetensors) and the samples (.ogg) are NOT copied here: the browser fetches them from Hugging Face, pinned to that commit.
Regenerate with: npm run build:voices
`);
for (const d of fs.readdirSync(path.join(ROOT, "public", "assets", "vendor"))) if (/^phonon-voices-/.test(d) && d !== path.basename(OUT)) fs.rmSync(path.join(ROOT, "public", "assets", "vendor", d), { recursive: true, force: true });
const byLocale = offered.reduce((a, v) => ((a[v.locale] = (a[v.locale] || 0) + 1), a), {});
console.log(`${offered.length} of ${voices.length} voices → ${path.relative(ROOT, OUT)}/voices.json (${(fs.statSync(path.join(OUT, "voices.json")).size / 1024).toFixed(0)} KB). ${JSON.stringify(byLocale)}. All ${official.length} sample paths match the official list.`);
