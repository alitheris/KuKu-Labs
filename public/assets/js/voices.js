// voices.js — which engine speaks which voice, how the voice list is laid out, and the Voice Library's vocabulary.
//
// Pure functions (no browser, no imports), so they can be tested on their own. The rules:
//   • a CLONED voice is always spoken by the classic engine ("pocket"): it is the one that can clone and play cloned voices;
//   • a BUILT-IN voice is a library voice (all 102 Phonon voices) spoken by the fast engine ("phonon"); only when the fast engine can't run
//     here (or the person chooses "classic voices", e.g. for Italian) are the classic engine's own built-in voices listed instead;
//   • in the list, CLONED voices come first and BUILT-IN voices ("My voices") come underneath.
export const ENGINE_POCKET = "pocket";
export const ENGINE_PHONON = "phonon";
export const ENGINE_DONATED = "donated"; // a donated voice: a library voice that the Pocket TTS 18M model speaks (it travels as the classic engine does)
/** Which engine a LIBRARY voice (Phonon or donated) belongs to. */
export const libEngine = (v) => (v && v.engine === ENGINE_DONATED ? ENGINE_DONATED : ENGINE_PHONON);
/** Which engine will speak this voice. Decided from the voice's own record, never from its display name. */
export function engineOf(voice) {
  if (!voice) return null;
  if (voice.kind === "cloned") return ENGINE_POCKET;
  return voice.engine === ENGINE_PHONON ? ENGINE_PHONON : ENGINE_POCKET;
}

// ------------------------------------------------------------------ the Voice Library's vocabulary (see voice-catalog.js)
/** How each locale is shown, and which filter group it belongs to. */
export const LOCALES = {
  "en-us": { label: "English (US)", group: "en" },
  "en-gb": { label: "English (UK)", group: "en" },
  "en-open": { label: "English", group: "en" }, // the donated voices
  characters: { label: "Character", group: "characters" },
  "fr-fr": { label: "French", group: "fr" },
  "de-de": { label: "German", group: "de" },
  "es-es": { label: "Spanish (Spain)", group: "es" },
  "es-mx": { label: "Spanish (Mexico)", group: "es" },
  "pt-br": { label: "Portuguese (Brazil)", group: "pt" },
};
export const GROUPS = [
  { id: "all", label: "All" }, { id: "en", label: "English" }, { id: "characters", label: "Characters" }, { id: "fr", label: "French" },
  { id: "de", label: "German" }, { id: "es", label: "Spanish" }, { id: "pt", label: "Portuguese" },
];
export const localeLabel = (v) => (LOCALES[v.locale] && LOCALES[v.locale].label) || String(v.locale || "");
export const groupOf = (v) => (LOCALES[v.locale] && LOCALES[v.locale].group) || v.lang;
const capWord = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
/** "English (US) · Female · Adult" (characters have no gender or age). */
export const describeVoice = (v) => [localeLabel(v), capWord(v.gender), v.age].filter(Boolean).join(" · ");
/** The language the speech model is told the text is in (it reads numbers, dates and symbols that way). */
export const phononLang = (v) => ({ en: "en", fr: "fr", de: "de", es: "es", pt: "pt" })[v && v.lang] || "en";

/** Words people use for where a voice is from, so "British" or "Mexican" find voices whose description doesn't happen to say it. */
const LOCALE_WORDS = { "en-open": "english donated community", "en-us": "american", "en-gb": "british england", "fr-fr": "french france parisian", "de-de": "german germany", "es-es": "spanish spain castilian peninsular", "es-mx": "spanish mexican mexico", "pt-br": "portuguese brazilian brazil", characters: "character fantasy story" };
const fold = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Library filter: free text (name, description, language, age...), a language group, a gender, and optionally "only these ids". */
export function matchesVoice(v, { q = "", group = "all", gender = "all", ids = null } = {}) {
  if (ids && !ids.has(v.id)) return false;
  if (group !== "all" && groupOf(v) !== group) return false;
  if (gender !== "all" && v.gender !== gender) return false;
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([v.name, v.about, localeLabel(v), LOCALE_WORDS[v.locale], v.gender, v.age].join(" "));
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
 *   mode "fast":    the built-in voices are the library voices the person added to their studio ("My voices", the fast engine)
 *   mode "classic": the built-in voices are the classic engine's own list (other languages, or when the fast engine can't run here)
 *   cloned:         saved clones (in classic mode only the chosen language's; in fast mode all, each carries its language)
 */
export function buildSections({ cloned = [], mine = [], classicNames = [], mode = "fast", language, canClone = true, donatedLanguage = null }) {
  const sections = [];
  if (canClone) {
    const list = mode === "classic" && language ? cloned.filter((v) => v.language === language) : cloned;
    sections.push({
      id: "cloned",
      title: "My cloned voices",
      empty: "No cloned voices yet. Create a voice clone to use your own voice.",
      voices: list.map((v) => ({ kind: "cloned", engine: ENGINE_POCKET, id: v.id, name: v.name, language: v.language })),
    });
  }
  sections.push(mode === "fast"
    ? { id: "builtin", title: "My voices", note: "Fast · runs on your device", empty: "No voices in your studio yet. Browse the library to add some.", voices: mine.map((v) => ({ kind: "builtin", engine: libEngine(v), name: v.id, label: v.name })) }
    : { id: "builtin", title: "Classic voices", note: "Classic · takes longer", voices: [...(donatedLanguage && language === donatedLanguage ? mine.filter((v) => v.engine === ENGINE_DONATED).map((v) => ({ kind: "builtin", engine: ENGINE_DONATED, name: v.id, label: v.name })) : []), ...classicNames.map((name) => ({ kind: "builtin", engine: ENGINE_POCKET, name, label: name }))] });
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
