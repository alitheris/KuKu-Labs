// scripts/seo-voices.js — the voice library as data for the public pages (a page for every voice), read by scripts/build-seo.js and tests/seo.test.js.
// The voices, their descriptions and their sample recordings are Gradium's (Apache-2.0): see /credits.
const fs = require("fs");
const path = require("path");

const VENDOR = path.join(__dirname, "..", "public", "assets", "vendor");
const UPDATED = "2026-10-24"; // when the voice pages' text last changed (the sitemap says so; never use today's date: the build must give the same files every time)

const LOCALES = { "en-us": "English (US)", "en-gb": "English (UK)", "fr-fr": "French", "de-de": "German", "es-es": "Spanish (Spain)", "es-mx": "Spanish (Mexico)", "pt-br": "Portuguese (Brazil)", characters: "English character voice", "en-open": "English" };
// which public page lists each kind of voice
const HUB = { "en-us": "english-text-to-speech", "en-gb": "english-text-to-speech", "fr-fr": "french-text-to-speech", "de-de": "german-text-to-speech", "es-es": "spanish-text-to-speech", "es-mx": "spanish-text-to-speech", "pt-br": "portuguese-text-to-speech", characters: "character-voices", "en-open": "english-text-to-speech" };

const slugify = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const clip = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const cut = s.slice(0, n - 1); return cut.slice(0, Math.max(cut.lastIndexOf(" "), n - 30)).replace(/[,;:\s-]+$/, "") + "…"; };

function load() {
  const dir = fs.readdirSync(VENDOR).find((d) => /^phonon-voices-/.test(d));
  return JSON.parse(fs.readFileSync(path.join(VENDOR, dir, "voices.json"), "utf8"));
}
/** The donated voices (the Unmute voice donation project, CC0): known only by anonymous ids and generated names (see scripts/build-donated-catalog.js). */
function loadDonated() {
  const file = path.join(__dirname, "..", "public", "assets", "lists", "donated-voices.json");
  if (process.env.DONATED_VOICES !== "on") return { voices: [] }; // the Studio doesn't offer the donated voices (no engine speaks them), so the public pages don't list them either
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { voices: [] };
}

/** Every voice with what a page needs: a unique, stable address, the language label, the page that lists it and the sample's address. */
function voiceEntries() {
  const data = load(), taken = new Set();
  const donated = loadDonated().voices.map((v) => ({ ...v, sample: null }));
  return [...data.voices, ...donated].map((v) => {
    let slug = slugify(v.name) || "voice";
    if (taken.has(slug)) slug += "-" + String(v.id).slice(0, 4).toLowerCase(); // two voices with the same name: the second gets a short suffix
    taken.add(slug);
    // a donated voice's sample is reached through this site (the recordings are named after their donors: a redirect rule in netlify.toml hides that)
    const sampleUrl = v.engine === "donated" ? `/samples/${v.id}.wav` : `https://huggingface.co/${data.repo || "gradium/phonon-voices"}/resolve/${data.rev}/${v.sample}`;
    return { ...v, slug, localeLabel: LOCALES[v.locale] || v.locale, hub: HUB[v.locale], sampleUrl };
  });
}

/** Up to n other voices from the same page: the same kind first (language and gender), in catalogue order starting after this one, so the lists differ from voice to voice. */
function similar(v, all, n = 6) {
  const pool = all.filter((x) => x.hub === v.hub && x.id !== v.id);
  const at = all.findIndex((x) => x.id === v.id);
  const rank = (x) => (x.locale === v.locale && x.gender === v.gender ? 0 : x.locale === v.locale ? 1 : 2);
  const after = (x) => (all.indexOf(x) - at + all.length) % all.length;
  return pool.sort((a, b) => rank(a) - rank(b) || after(a) - after(b)).slice(0, n);
}

module.exports = { load, loadDonated, voiceEntries, similar, LOCALES, HUB, UPDATED, slugify, clip };
