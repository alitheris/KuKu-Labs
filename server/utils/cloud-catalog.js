// server/utils/cloud-catalog.js — the premium cloud voices, as the site shows them.
//
// The provider's catalog is fetched once a day (kept in the database, so a cold start doesn't wait for it) and turned into what the Voice
// Library and Cloud Text to Speech need: a name, the language and accent, a short description, and a colour of its own for every voice.
// The provider's sample addresses stay on the server (samples are played through /api/cloud/voices/:id/sample).
const crypto = require("crypto");
const db = require("../db");
const Provider = require("./cloud-provider");

const KEY = "cloud_catalog_v1";
const TTL = 24 * 3600 * 1000;
let memory = null; // { at, voices }
let loading = null;

const langNames = new Intl.DisplayNames(["en"], { type: "language" });
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const safe = (f, x) => { try { return f(x) || ""; } catch (e) { return ""; } };
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** "en-GB" → { language: "English", accent: "British", region: "United Kingdom" } */
const ACCENTS = { US: "American", GB: "British", AU: "Australian", CA: "Canadian", IE: "Irish", IN: "Indian", NZ: "New Zealand", ZA: "South African", SG: "Singaporean", NG: "Nigerian", PH: "Filipino", KE: "Kenyan", ES: "Spain", MX: "Mexican", AR: "Argentinian", CO: "Colombian", CL: "Chilean", FR: "France", BE: "Belgian", CH: "Swiss", DE: "Germany", AT: "Austrian", BR: "Brazilian", PT: "Portugal", IT: "Italy", JP: "Japan", KR: "Korea", CN: "Mainland China", TW: "Taiwan", HK: "Hong Kong", PK: "Pakistani", SA: "Saudi", AE: "Emirati", EG: "Egyptian" };
function localeInfo(locale) {
  const [lang, region] = String(locale || "en-US").split(/[-_]/);
  const language = safe((x) => langNames.of(x), lang.toLowerCase()) || lang;
  const reg = region ? region.toUpperCase() : "";
  const accent = reg ? ACCENTS[reg] || safe((x) => regionNames.of(x), reg) : "";
  return { lang: lang.toLowerCase(), language, region: reg ? safe((x) => regionNames.of(x), reg) : "", accent };
}

// ---- descriptions: made from what the catalog says about each voice (its tags), so every one is its own.
// Tags look like "timbre:warm", "style:friendly", "pitch:low", "age:young-adult", "use-case:podcast", "content-type:fiction",
// "fictiongenre:mystery", "accent:british", "label:new-voice". Anything unknown is ignored rather than guessed at.
const USES = {
  "audiobook-long-form": "long audiobooks", audiobook: "audiobooks", "marketing-content": "marketing", "social-media": "social videos",
  "video-narration": "video narration", advertisement: "ads", podcast: "podcasts", "conversational-ai": "AI assistants", "voice-agent": "voice agents",
  conversational: "conversation", gaming: "games", "e-learning": "e-learning", "customer-service-ivr": "phone menus", work: "workplace videos",
  animation: "animation", meditation: "meditation", narration: "narration", "non-fiction": "non-fiction", movies: "film", news: "news",
};
const CONTENT = { fiction: "fiction", "non-fiction": "non-fiction", "article-longform": "long articles", news: "news", research: "research reading", study: "study material" };
const GENRES = { romance: "romance stories", mystery: "mysteries", fantasy: "fantasy" };
const AGES = { "young-adult": "a young-adult sound", "middle-aged": "a mature sound", senior: "an older sound" };
const ACCENTS_TAG = { "american-neutral": "American", british: "British", indian: "Indian", australian: "Australian", nigerian: "Nigerian", "american-african-american": "African American" };
const words = (s) => String(s || "").replace(/-/g, " ").trim().toLowerCase();
function readTags(tags) {
  const out = { styles: [], timbres: [], pitch: "", age: "", uses: [], accent: "", isNew: false };
  for (const raw of Array.isArray(tags) ? tags : []) {
    const m = /^([a-z-]+):(.+)$/i.exec(String(raw || "").trim());
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].toLowerCase();
    if (key === "style" && val !== "neutral" && val !== "young") out.styles.push(words(val));
    else if (key === "timbre" && val !== "neutral") out.timbres.push(words(val));
    else if (key === "pitch" && (val === "low" || val === "high")) out.pitch = val === "low" ? "low-pitched" : "high-pitched";
    else if (key === "age" && AGES[val]) out.age = val;
    else if (key === "use-case" && USES[val]) out.uses.push(val);
    else if (key === "content-type" && CONTENT[val]) out.uses.push("ct:" + val);
    else if (key === "fictiongenre" && GENRES[val]) out.uses.push("fg:" + val);
    else if (key === "accent" && ACCENTS_TAG[val]) out.accent = ACCENTS_TAG[val];
    else if (key === "label" && val === "new-voice") out.isNew = true;
  }
  out.traits = [...new Set([...out.styles, ...out.timbres])].slice(0, 2);
  return out;
}
const useLabel = (u) => (u.startsWith("ct:") ? CONTENT[u.slice(3)] : u.startsWith("fg:") ? GENRES[u.slice(3)] : USES[u]);
const list = (a) => (a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const DEFAULT_USES = [["narration", "explainers", "YouTube videos"], ["podcasts", "ads", "social videos"], ["audiobooks", "stories", "lessons"], ["explainers", "ads", "voiceovers"], ["lessons", "narration", "workplace videos"]];
/** "Beatrice is a warm, emotive British female voice with a young-adult sound. A strong choice for voice agents, film and podcasts." */
function describe(v, info, seedNum, freq = {}) {
  const tg = readTags(v.tags);
  const who = v.gender === "female" ? "female" : v.gender === "male" ? "male" : "";
  const adj = [...tg.traits, tg.pitch].filter(Boolean);
  const accent = info.lang === "en" ? tg.accent || info.accent : "";
  const kind = [accent, info.lang === "en" ? "" : info.language, who].filter(Boolean).join(" ");
  const lead = [adj.length ? adj.join(", ") : "", kind].filter(Boolean).join(" ");
  const where = info.lang !== "en" && info.region ? ` from ${/^(United|Netherlands|Philippines|Czech|Dominican|Gambia|Bahamas)/.test(info.region) ? "the " : ""}${info.region}` : "";
  const sound = tg.age ? ` with ${AGES[tg.age]}` : "";
  const first = `${v.display_name} is ${/^[aeiou]/i.test(lead) ? "an" : "a"} ${lead} voice${where}${sound}.`.replace(/\s+/g, " ");
  // the uses this voice has that fewest other voices have come first: they say the most about it
  const uses = [...new Set(tg.uses)].sort((x, y) => (freq[x] || 0) - (freq[y] || 0) || x.localeCompare(y)).map(useLabel).filter(Boolean);
  const good = [...new Set(uses)].slice(0, 3);
  return `${first} A strong choice for ${list(good.length ? good : DEFAULT_USES[seedNum % DEFAULT_USES.length])}.`;
}

// ---- a colour of its own for every voice: two hues and an angle, made from its id, with any clash moved along until it is free
function gradients(ids) {
  const taken = new Set(), out = new Map();
  for (const id of [...ids].sort()) {
    const h = crypto.createHash("sha256").update(id).digest();
    let h1 = h.readUInt16BE(0) % 360;
    const spread = 35 + (h[2] % 110), angle = [120, 135, 150, 165, 200, 225][h[3] % 6];
    const sat = 62 + (h[4] % 24), light1 = 70 + (h[5] % 14), light2 = 48 + (h[6] % 16);
    let keyStr;
    for (let tries = 0; tries < 360; tries++) { keyStr = `${h1}:${(h1 + spread) % 360}:${angle}`; if (!taken.has(keyStr)) break; h1 = (h1 + 1) % 360; }
    taken.add(keyStr);
    out.set(id, `linear-gradient(${angle}deg,hsl(${h1} ${sat}% ${light1}%),hsl(${(h1 + spread) % 360} ${Math.min(90, sat + 6)}% ${light2}%))`);
  }
  return out;
}

/** The provider's raw voices → what the site shows (plus the server-only sample address). */
function shape(raw) {
  const voices = raw.filter((v) => v && v.id && v.display_name && v.type !== "personal");
  const grads = gradients(voices.map((v) => String(v.id)));
  const freq = {};
  for (const v of voices) for (const u of new Set(readTags(v.tags).uses)) freq[u] = (freq[u] || 0) + 1;
  return voices.map((v, i) => {
    const info = localeInfo(v.locale);
    const models = (v.models || []).map((m) => m && m.name).filter(Boolean);
    const preview = v.preview_audio || ((v.models || []).flatMap((m) => m.languages || []).find((l) => l && l.preview_audio) || {}).preview_audio || "";
    const tg = readTags(v.tags);
    return {
      id: String(v.id), name: String(v.display_name).slice(0, 60), gender: ["male", "female"].includes(v.gender) ? v.gender : "neutral",
      locale: String(v.locale || "en-US"), lang: info.lang, language: info.language, region: info.region,
      age: tg.age ? cap(tg.age.replace(/-/g, " ")) : "", style: [...tg.traits, tg.pitch].filter(Boolean).map(cap), isNew: tg.isNew, accent: info.lang === "en" ? tg.accent || info.accent : info.accent,
      description: describe(v, info, i, freq), gradient: grads.get(String(v.id)),
      featured: Number.isInteger(v.staff_pick_rank) ? v.staff_pick_rank : null, models, preview: preview ? String(preview) : "",
    };
  }).sort((a, b) => (a.featured ? 0 : 1) - (b.featured ? 0 : 1) || (a.lang === "en" ? 0 : 1) - (b.lang === "en" ? 0 : 1) || (a.featured || 0) - (b.featured || 0) || a.name.localeCompare(b.name)); // staff picks first, then English, then A to Z
}

async function load({ force = false } = {}) {
  const now = Date.now();
  if (!force && memory && now - memory.at < TTL) return memory;
  if (!force && !memory) {
    const row = await db.get(`SELECT value FROM app_settings WHERE key = ?`, [KEY]).catch(() => null);
    if (row) { try { memory = JSON.parse(row.value); } catch (e) { memory = null; } }
    if (memory && now - memory.at < TTL) return memory;
  }
  if (!Provider.configured()) return memory || { at: 0, voices: [] };
  if (!loading) {
    loading = (async () => {
      try {
        const voices = shape(await Provider.listVoices());
        if (!voices.length) throw new Error("empty catalog");
        memory = { at: Date.now(), voices };
        await db.run(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [KEY, JSON.stringify(memory)]);
      } catch (e) {
        console.error("[cloud] the voice list couldn’t be refreshed:", e && (e.code || e.message));
        if (!memory) throw e; // nothing to fall back on
      } finally { loading = null; }
      return memory;
    })();
  }
  return loading;
}

async function voices() { return (await load()).voices; }
async function byId(id) { return (await voices()).find((v) => v.id === id) || null; }
/** What a browser may see of a voice (no sample address). */
const publicVoice = (v) => { const { preview, models, ...rest } = v; return { ...rest, sample: !!preview }; };
function reset() { memory = null; loading = null; }

module.exports = { load, voices, byId, publicVoice, localeInfo, describe, gradients, shape, reset, KEY };
