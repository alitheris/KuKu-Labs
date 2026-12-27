// preload.js — gets the voice model ready in the background, so nobody stands in front of a loading screen: the Studio opens at once, and the model
// arrives while people write. It is started when the Studio opens, or a moment earlier when someone is about to open it (a "Try it" button is
// pointed at or touched). Never on a data-saving or slow connection unless the model is already in the browser: there, pressing Generate starts it.
import { neutts } from "./neutts.js";

/** May a download this size start without being asked for? */
export function goodConnection(c = typeof navigator !== "undefined" ? navigator.connection : null) {
  if (!c) return true; // (Safari and Firefox don't say)
  // ("3g" doesn't count as slow on its own: Chrome says it of fast lines too, until it has seen enough traffic)
  return !c.saveData && !/(^|-)2g$/.test(c.effectiveType || "") && c.type !== "cellular";
}
let tried = false;
/** Starts loading the main voices, quietly. Resolves true when it has started (or was already done). */
export async function warmUp() {
  if (!neutts.supported()) return false;
  if (neutts.isLoaded() || neutts.isLoading()) return true;
  if (!goodConnection() && !(await neutts.kept())) return false;
  if (tried) return false; // a failed quiet try isn't repeated: Generate tries again, and says what is wrong
  tried = true;
  neutts.load().catch(() => {});
  return true;
}
/** On a page with buttons that lead to the Studio: warm up as soon as one is pointed at, touched or focused. */
export function warmOnIntent(root, selector) {
  const go = (e) => { if (e.target.closest && e.target.closest(selector)) { off(); warmUp(); } };
  const off = () => ["pointerover", "touchstart", "focusin"].forEach((t) => root.removeEventListener(t, go));
  ["pointerover", "touchstart", "focusin"].forEach((t) => root.addEventListener(t, go, { passive: true }));
  return off;
}
