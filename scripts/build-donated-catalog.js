// scripts/build-donated-catalog.js — turns the survey of the Unmute voice donations (CC0, kyutai/tts-voices → voice-donations, 228 recordings)
// into the voices of the library that the Pocket TTS 18M engine speaks.
//
//   in : scripts/data/donated-voices.survey.json  (measurements, from tools/kuku_colab_setup.py)
//        scripts/data/name-pools.json             (the names new voices may be given)
//   out: public/assets/vendor/donated-voices-<rev>/voices.json   what the website shows: anonymous ids, generated names, descriptions
//        server/data/donated-files.json          which recording each id is (stays on the server)
//
// PRIVACY: most recordings are named after their donors (real names and user names). Those names are NEVER used: every voice gets a generated name,
// an anonymous id, and the recording's file name never leaves the server (the sample is reached through /api/voices/donated/<id>/sample).
// Voices with a technical problem (clipped, mostly silence, unreadable) are left out, and counted in the report.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const survey = read("scripts/data/donated-voices.survey.json");
const { pools, spare } = read("scripts/data/name-pools.json");
const vendor = fs.readdirSync(path.join(root, "public/assets/vendor")).find((d) => /^phonon-voices-/.test(d));
const phononNames = read(`public/assets/vendor/${vendor}/voices.json`).voices.map((v) => v.name);

const EXCLUDE = new Set(["clipped", "mostly_silence", "silent", "unreadable", "too_short", "little_voiced_speech"]);
const fold = (s) => String(s).toLowerCase();
const poolNames = new Set([...Object.values(pools).flat(), ...spare].map(fold));
const ORDER = ["clear", "warm", "bright", "deep", "lively"];

function build() {
  const recs = [...survey.voices].sort((a, b) => a.file.localeCompare(b.file));
  const kept = recs.filter((v) => !v.flags.some((f) => EXCLUDE.has(f)));
  const excluded = recs.filter((v) => !kept.includes(v));
  const used = new Set(phononNames.map(fold));
  // a name the survey generated itself (from the pools) is kept; a name that came from a donor's file is replaced
  const names = new Map();
  for (const v of kept) if (poolNames.has(fold(v.name)) && !used.has(fold(v.name))) { names.set(v.file, v.name); used.add(fold(v.name)); }
  const left = Object.fromEntries(Object.entries(pools).map(([k, list]) => [k, list.filter((n) => !used.has(fold(n)))]));
  let spareLeft = spare.filter((n) => !used.has(fold(n))), extra = 0;
  const take = (band) => {
    for (const b of [band, ...ORDER.filter((x) => x !== band)]) while (left[b].length) { const n = left[b].shift(); if (!used.has(fold(n))) { used.add(fold(n)); return n; } }
    while (spareLeft.length) { const n = spareLeft.shift(); if (!used.has(fold(n))) { used.add(fold(n)); return n; } }
    return `Voice ${PHONON_PLUS + ++extra}`;
  };
  const PHONON_PLUS = phononNames.length;
  for (const v of kept) if (!names.has(v.file)) names.set(v.file, take(v.band));

  const id = (file) => "don-" + crypto.createHash("sha256").update(file).digest("hex").slice(0, 8);
  const voices = kept.map((v) => ({ id: id(v.file), name: names.get(v.file), lang: "en", locale: "en-open", engine: "donated", about: v.about, band: v.band, tags: v.tags }));
  const files = Object.fromEntries(kept.map((v) => [id(v.file), v.file]));
  return { voices, files, excluded: excluded.length, total: recs.length, rev: survey.source.revision };
}

if (require.main === module) {
  const { voices, files, excluded, total, rev } = build();
  const dir = path.join(root, "public/assets/vendor", `donated-voices-${rev.slice(0, 8)}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "voices.json"), JSON.stringify({ rev, repo: "kyutai/tts-voices", license: "CC0-1.0", count: voices.length, voices }) + "\n");
  fs.writeFileSync(path.join(root, "server/data/donated-files.json"), JSON.stringify({ rev, repo: "kyutai/tts-voices", files }) + "\n");
  console.log(`donated voices: ${voices.length} of ${total} (${excluded} left out for a technical problem); folder ${path.relative(root, dir)}`);
}
module.exports = { build };
