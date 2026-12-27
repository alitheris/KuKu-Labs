// voices.js — which engine speaks which voice, how the voice list is laid out, and the Voice Library's vocabulary.
//
// Pure functions (no browser, no imports), so they can be tested on their own. The rules:
//   • the MAIN engine is NeuTTS ("neutts"): it speaks its own library voices and every voice cloned from now on;
//   • the 102 Phonon voices of the library are spoken by Phonon ("phonon");
//   • voices cloned before NeuTTS exist only in the classic engine's own form ("pocket"), so it goes on speaking those, and its own old built-in
//     voices when the person asks for "classic voices" (or when neither of the other engines can run here);
//   • in the list, CLONED voices come first and BUILT-IN voices ("My voices") come underneath.
export const ENGINE_POCKET = "pocket";
export const ENGINE_PHONON = "phonon";
export const ENGINE_NEUTTS = "neutts";
/** Which engine will speak this voice. Decided from the voice's own record, never from its display name. */
export function engineOf(voice) {
  if (!voice) return null;
  if (voice.engine === ENGINE_NEUTTS) return ENGINE_NEUTTS;
  if (voice.kind === "cloned") return ENGINE_POCKET;
  return voice.engine === ENGINE_PHONON ? ENGINE_PHONON : ENGINE_POCKET;
}

// ------------------------------------------------------------------ the Voice Library's vocabulary (see voice-catalog.js)
/** How each locale is shown, and which filter group it belongs to. */
export const LOCALES = {
  "en-us": { label: "English (US)", group: "en" },
  "en-gb": { label: "English (UK)", group: "en" },
  characters: { label: "Character", group: "characters" },
  "fr-ca": { label: "French (Quebec)", group: "fr" },
  "fr-fr": { label: "French", group: "fr" },
  "de-de": { label: "German", group: "de" },
  "es-es": { label: "Spanish (Spain)", group: "es" },
  "es-mx": { label: "Spanish (Mexico)", group: "es" },
  "es-419": { label: "Spanish (Latin America)", group: "es" },
  "pt-br": { label: "Portuguese (Brazil)", group: "pt" },
  "it-it": { label: "Italian", group: "it" },
  "ko-kr": { label: "Korean", group: "ko" },
  // recordings that don't say where the speaker is from: the language is known, an accent isn't claimed
  "en-open": { label: "English", group: "en" }, "fr-open": { label: "French", group: "fr" }, "de-open": { label: "German", group: "de" }, "es-open": { label: "Spanish", group: "es" },
  "pt-open": { label: "Portuguese", group: "pt" }, "it-open": { label: "Italian", group: "it" }, "ko-open": { label: "Korean", group: "ko" },
};
export const GROUPS = [
  { id: "all", label: "All" }, { id: "en", label: "English" }, { id: "characters", label: "Characters" }, { id: "fr", label: "French" },
  { id: "de", label: "German" }, { id: "es", label: "Spanish" }, { id: "pt", label: "Portuguese" },
  { id: "it", label: "Italian" }, { id: "ko", label: "Korean" },
];
export const localeLabel = (v) => (LOCALES[v.locale] && LOCALES[v.locale].label) || String(v.locale || "");
export const groupOf = (v) => (LOCALES[v.locale] && LOCALES[v.locale].group) || v.lang;
const capWord = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
/** "English (US) · Female · Adult" (characters have no gender or age). */
export const describeVoice = (v) => [localeLabel(v), capWord(v.gender) || traits(v), v.age].filter(Boolean).join(" · ");
/** What a voice sounds like in two or three words, for the recordings that say nothing about the speaker: "Low, warm". */
export const traits = (v) => { const m = /^An? ([a-z\- ,]+?) voice with an? (\w+)/i.exec(v.about || ""); return m ? capWord(m[1]) : ""; };

// What a voice is good for, worked out from how its description says it speaks. A suggestion: every voice can read anything.
export const USES = [
  { id: "narration", label: "Narration", re: /narrat|(steady|relaxed) pace|\bcalm\b|settled|documentary|measured|velvet/i },
  { id: "story", label: "Stories", re: /relaxed pace and an expressive|steady pace and an expressive|story|stories|audiobook|ancient|wizard|dramatic|whisper/i },
  { id: "ads", label: "Ads and shorts", re: /lively pace and an expressive|music bed|over (a loud )?music|brand|punchy|sparky|commercial|advert|upbeat/i },
  { id: "lesson", label: "Lessons", re: /and an even, steady|explainer|trivia|educat|teach|everyday reading|tutorial/i },
  { id: "support", label: "Assistants", re: /customer|support|assistant|receptionist|handset|phone|service/i },
];
export const usesOf = (v) => USES.filter((u) => u.re.test(v.about || "")).map((u) => u.id);
/** The language the speech model is told the text is in (it reads numbers, dates and symbols that way). */
export const phononLang = (v) => ({ en: "en", fr: "fr", de: "de", es: "es", pt: "pt" })[v && v.lang] || "en";

/** Words people use for where a voice is from, so "British" or "Mexican" find voices whose description doesn't happen to say it. */
const LOCALE_WORDS = { "en-us": "american", "en-gb": "british england", "fr-fr": "french france parisian", "de-de": "german germany", "es-es": "spanish spain castilian peninsular", "es-mx": "spanish mexican mexico", "pt-br": "portuguese brazilian brazil", "es-419": "spanish latin american latino", "it-it": "italian italy", "ko-kr": "korean korea", characters: "character fantasy story" };
const fold = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Library filter: free text (name, description, language, age...), a language group, a gender, and optionally "only these ids". */
export function matchesVoice(v, { q = "", group = "all", gender = "all", use = "all", ids = null } = {}) {
  if (ids && !ids.has(v.id)) return false;
  if (group !== "all" && groupOf(v) !== group) return false;
  if (gender !== "all" && v.gender !== gender) return false;
  if (use !== "all" && !usesOf(v).includes(use)) return false;
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([v.name, v.about, localeLabel(v), LOCALE_WORDS[v.locale], v.gender, v.age, ...USES.filter((u) => u.re.test(v.about || "")).map((u) => u.label)].join(" "));
  return words.every((w) => hay.includes(w));
}

/** "default" → "Default", "voice_01" → "Voice 01". Names that already have capitals are left as they are. */
export function prettyVoiceName(raw) {
  const s = String(raw == null ? "" : raw).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return "Voice";
  return s === s.toLowerCase() ? s.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : s;
}

const sameVoice = (a, b) => !!a && !!b && a.kind === b.kind && (a.kind === "cloned" ? a.id === b.id : a.engine === b.engine && a.name === b.name);

/**
 * The two sections of the voice picker, in order: cloned voices FIRST, the built-in voices underneath.
 *   mode "fast":    the built-in voices are the library voices the person added to their studio ("My voices"; each names its own engine)
 *   mode "classic": the built-in voices are the classic engine's own list (other languages, or when the fast engine can't run here)
 *   cloned:         saved clones (in classic mode only the chosen language's; in fast mode all, each carries its language)
 */
export function buildSections({ cloned = [], mine = [], classicNames = [], mode = "fast", language, canClone = true }) {
  const sections = [];
  if (canClone) {
    const list = mode === "classic" && language ? cloned.filter((v) => v.engine === ENGINE_NEUTTS || v.language === language) : cloned;
    sections.push({
      id: "cloned",
      title: "My cloned voices",
      empty: "No cloned voices yet. Create a voice clone to use your own voice.",
      voices: list.map((v) => ({ kind: "cloned", engine: v.engine === ENGINE_NEUTTS ? ENGINE_NEUTTS : ENGINE_POCKET, id: v.id, name: v.name, language: v.language })),
    });
  }
  sections.push(mode === "fast"
    ? { id: "builtin", title: "My voices", note: "Fast · runs on your device", empty: "No voices in your studio yet. Browse the library to add some.", voices: mine.map((v) => ({ kind: "builtin", engine: v.engine === ENGINE_NEUTTS ? ENGINE_NEUTTS : ENGINE_PHONON, name: v.id, label: v.name })) }
    : { id: "builtin", title: "Classic voices", note: "Classic · takes longer", voices: classicNames.map((name) => ({ kind: "builtin", engine: ENGINE_POCKET, name, label: name })) });
  return sections;
}

/** Is the current choice still on offer in these sections? */
export function stillOffered(selection, sections) {
  return sections.some((s) => s.voices.some((v) => sameVoice(selection, v)));
}

/** What to select when nothing (valid) is selected: the built-in section's default voice (if it has one), else its first voice. Never a cloned voice. */
export function defaultSelection(sections, defaultName) {
  const b = sections.find((s) => s.id === "builtin");
  if (!b || !b.voices.length) return null;
  return b.voices.find((v) => v.name === defaultName) || b.voices[0];
}

/**
 * The "Calmness" slider (0 = expressive … 100 = very calm) as Phonon's sampling temperature. The documented default is 0.3, which sits at the
 * slider's default position (40); the ends stay inside a gentle range so the voice never turns unstable.
 */
export function phononTemperature(calm) {
  const c = Math.min(1, Math.max(0, (Number(calm) || 0) / 100));
  const t = c <= 0.4 ? 0.55 - 0.625 * c : 0.3 - (c - 0.4) / 3;
  return Math.round(t * 1000) / 1000;
}

// ------------------------------------------------------------------ text in a language the private voices don't speak
/**
 * Which language to suggest a premium cloud voice for, judging by the letters: "Urdu", "Hindi", "Arabic"... or "" when the private voices can
 * read it. (Urdu and Arabic share an alphabet: letters only Urdu uses decide.)
 */
export function needsCloudVoice(text) {
  const t = String(text || ""), n = (re) => (t.match(re) || []).length, letters = n(/\p{L}/gu);
  if (letters < 4) return "";
  const share = (re) => n(re) / letters > 0.3;
  if (share(/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/g)) return n(/[\u0679\u0688\u0691\u06ba\u06be\u06c1\u06d2]/g) ? "Urdu" : "Arabic";
  const scripts = [["Hindi", /[\u0900-\u097f]/g], ["Bengali", /[\u0980-\u09ff]/g], ["Tamil", /[\u0b80-\u0bff]/g], ["Telugu", /[\u0c00-\u0c7f]/g], ["Gujarati", /[\u0a80-\u0aff]/g], ["Russian", /[\u0400-\u04ff]/g], ["Japanese", /[\u3040-\u30ff]/g], ["Chinese", /[\u4e00-\u9fff]/g], ["Thai", /[\u0e00-\u0e7f]/g], ["Greek", /[\u0370-\u03ff]/g], ["Hebrew", /[\u0590-\u05ff]/g]];
  const hit = scripts.find(([, re]) => share(re));
  return hit ? hit[0] : "";
}
