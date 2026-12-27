// my-voices.js — the voices a person has added to THEIR studio from the library. Kept in this browser, per account (like cloned voices):
// just a short list of voice ids. A new account starts with a small starter set so the Studio is usable straight away.
const KEY = (uid) => `kuku_my_voices_v1:${uid || "guest"}`;
const ID = /^[A-Za-z0-9_-]{8,32}$/;
/** The main voices a studio starts with: Amelia and Oscar. */
export const MAIN = ["ntts-amelia", "ntts-oscar"];
/** …and eight more: US and UK, female and male (Zoey, Harper, Easton, Micah, Freya, Maeve, Toby, Hugh). */
export const STARTER = [...MAIN, "NbpkqMVS3CJeq2j8", "4SZHfMpw-p46Ywgs", "LMDIYE0Oa377Qh6Z", "40QrMVgAxFiUnP9f", "GgfEkEJtxZR7gnpy", "6PWnV0Nq4wu7RVBT", "dME3IWyZBvmh1n1q", "YyKcxPG7iIgS3jsK"];

export function getMine(uid) {
  try {
    const raw = localStorage.getItem(KEY(uid));
    if (raw == null) return [...STARTER];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [...STARTER];
    const mine = [...new Set(list.filter((x) => typeof x === "string" && ID.test(x)))];
    return withMain(uid, mine);
  } catch (e) { return [...STARTER]; }
}
/** A list saved before the main voices existed gets them once, at the top; after that it is entirely the person's own (removed means removed). */
function withMain(uid, mine) {
  const k = `kuku_main_voices_v1:${uid || "guest"}`;
  if (localStorage.getItem(k)) return mine;
  const list = [...new Set([...MAIN, ...mine])];
  localStorage.setItem(k, "1");
  localStorage.setItem(KEY(uid), JSON.stringify(list));
  return list;
}
function save(uid, list) {
  try { localStorage.setItem(`kuku_main_voices_v1:${uid || "guest"}`, "1"); } catch (e) { /* private mode */ }
  try { localStorage.setItem(KEY(uid), JSON.stringify(list)); } catch (e) { /* private mode: it lasts until the page closes */ }
  try { window.dispatchEvent(new CustomEvent("kuku:myvoices")); } catch (e) { /* not a browser */ }
}
/** How many voices the person has added to the ones every studio starts with. */
export const addedCount = (uid) => getMine(uid).filter((id) => !STARTER.includes(id)).length;
export const hasVoice = (uid, id) => getMine(uid).includes(id);
export function addVoice(uid, id) {
  if (!ID.test(String(id))) return false;
  const list = getMine(uid);
  if (!list.includes(id)) save(uid, [...list, id]);
  return true;
}
export function removeVoice(uid, id) { save(uid, getMine(uid).filter((x) => x !== id)); }
/** Forgets the list (account deletion). */
export function clearMine(uid) { try { localStorage.removeItem(KEY(uid)); localStorage.removeItem(`kuku_main_voices_v1:${uid || "guest"}`); } catch (e) { /* nothing to clear */ } }
/** Signing in after trying without an account: voices the guest added to their studio are added to the account's list. */
export function adoptGuestVoices(uid) {
  if (!uid || uid === "guest") return;
  try {
    const raw = localStorage.getItem(KEY("guest"));
    if (raw == null) return;
    localStorage.removeItem(KEY("guest"));
    const extra = getMineFrom(raw).filter((id) => !STARTER.includes(id));
    if (extra.length) save(uid, [...new Set([...getMine(uid), ...extra])]);
  } catch (e) { /* no storage */ }
}
function getMineFrom(raw) { try { const l = JSON.parse(raw); return Array.isArray(l) ? l.filter((x) => typeof x === "string" && ID.test(x)) : []; } catch (e) { return []; } }
