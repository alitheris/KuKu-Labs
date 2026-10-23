// referral.js — remembers who sent a visitor ("?ref=CODE" on a link) for 30 days, and counts the visit once a day.
// What is remembered is only a code; the SERVER decides whether it is real, whether it still counts, and what it is worth.
const KEY = "kuku_ref";
const DAYS = 30;
const OK = /^[A-Za-z0-9]{6,16}$/;

export function captureReferral() {
  try {
    const p = new URLSearchParams(location.search);
    const ref = p.get("ref");
    if (!ref) return;
    p.delete("ref");
    const q = p.toString();
    history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash); // a clean address, whatever happens next
    if (!OK.test(ref)) return;
    const code = ref.toUpperCase();
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
    const day = new Date().toISOString().slice(0, 10), k = `kuku_ref_click:${code}`;
    if (localStorage.getItem(k) === day) return; // already counted today
    localStorage.setItem(k, day);
    fetch("/api/affiliate/click", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref: code }), credentials: "same-origin", keepalive: true }).catch(() => {});
  } catch (e) { /* private mode or no storage: nothing to remember */ }
}

/** The remembered link code (or null), if it is still fresh. */
export function storedReferral() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || "null");
    if (r && OK.test(r.code) && Date.now() - Number(r.at) < DAYS * 86400000) return r.code;
  } catch (e) { /* unreadable */ }
  return null;
}
export function forgetReferral() { try { localStorage.removeItem(KEY); } catch (e) { /* nothing */ } }
