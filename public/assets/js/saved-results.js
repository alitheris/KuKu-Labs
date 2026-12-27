// saved-results.js — your last five generations, kept in THIS browser (IndexedDB) so a reload doesn't lose them.
//
// They never leave the device. Every finished generation is kept (free accounts too). When a sixth is made the
// oldest is deleted. They are removed when you sign out, delete your account, or clear your browser's site data.
// Everything here is best-effort: if the browser has no storage (private mode, full disk) the Studio simply works as before.
export const KEEP_RESULTS = 5;
const DB = "kuku-results";
const STORE = "results";

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no storage"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const st = req.result.createObjectStore(STORE, { keyPath: "id" });
      st.createIndex("byUser", ["userId", "createdAt"]); // one person's results, oldest first
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const mineRange = (userId) => IDBKeyRange.bound([userId, 0], [userId, Number.MAX_SAFE_INTEGER]);
const done = (t) => new Promise((resolve, reject) => { t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
const asPromise = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

/** Keeps a finished generation, then deletes anything beyond this person's newest five. */
export async function saveResult(userId, r) {
  const data = await r.blob.arrayBuffer(); // an ArrayBuffer is stored (the most widely supported form)
  const db = await open();
  try {
    const t = db.transaction(STORE, "readwrite");
    const st = t.objectStore(STORE);
    st.put({ id: r.id, userId, createdAt: r.createdAt || Date.now(), voiceLabel: r.voiceLabel, seconds: r.seconds, peaks: Array.from(r.peaks || []), filename: r.filename, words: r.words || null, type: (r.blob && r.blob.type) || "audio/wav", data });
    const keys = await asPromise(st.index("byUser").getAllKeys(mineRange(userId))); // primary keys, oldest first (includes the one just put)
    // getAllKeys on an index returns primary keys; the newest are last
    keys.slice(0, Math.max(0, keys.length - KEEP_RESULTS)).forEach((k) => st.delete(k));
    await done(t);
  } finally { db.close(); }
}

/** This person's saved generations, newest first. */
export async function listSaved(userId) {
  const db = await open();
  try {
    const rows = await asPromise(db.transaction(STORE, "readonly").objectStore(STORE).index("byUser").getAll(mineRange(userId)));
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, KEEP_RESULTS);
  } finally { db.close(); }
}

export async function removeSaved(userId, id) {
  const db = await open();
  try { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).delete(id); await done(t); } finally { db.close(); }
}

/** Removes everything this person has saved here (sign-out, account deletion). */
export async function clearSaved(userId) {
  const db = await open();
  try {
    const t = db.transaction(STORE, "readwrite"), st = t.objectStore(STORE);
    const keys = await asPromise(st.index("byUser").getAllKeys(mineRange(userId)));
    keys.forEach((k) => st.delete(k));
    await done(t);
  } finally { db.close(); }
}

/**
 * Puts the saved generations back into the Studio's list (once per sign-in). Returns the ones it added, newest first,
 * so the screen can draw them. Never throws: no storage just means nothing to restore.
 */
export async function restoreInto(S, userId) {
  if (!userId || S.restoredFor === userId) return [];
  S.restoredFor = userId;
  let rows = [];
  try { rows = await listSaved(userId); } catch (e) { return []; }
  const have = new Set(S.results.map((r) => r.id));
  const added = [];
  for (const row of rows) {
    if (have.has(row.id)) continue;
    const blob = new Blob([row.data], { type: row.type || "audio/wav" });
    const r = { id: row.id, status: "done", pct: 1, left: null, seed: Math.random() * 10, voiceLabel: row.voiceLabel, cancelled: false, view: null, blob, url: URL.createObjectURL(blob), seconds: row.seconds, peaks: row.peaks, filename: row.filename, words: row.words || null, createdAt: row.createdAt, restored: true };
    S.results.push(r);
    added.push(r);
  }
  S.results.sort((a, b) => (b.createdAt || Date.now()) - (a.createdAt || Date.now()));
  return added;
}

/** Signing in after trying without an account: the guest's saved generations become this account's (still only in this browser). */
export async function adoptGuest(userId) {
  if (!userId || userId === "guest") return 0;
  const db = await open();
  try {
    const t = db.transaction(STORE, "readwrite"), st = t.objectStore(STORE);
    const rows = await asPromise(st.index("byUser").getAll(mineRange("guest")));
    rows.forEach((row) => st.put({ ...row, userId }));
    const keys = await asPromise(st.index("byUser").getAllKeys(mineRange(userId)));
    keys.slice(0, Math.max(0, keys.length - KEEP_RESULTS)).forEach((k) => st.delete(k));
    await done(t);
    return rows.length;
  } finally { db.close(); }
}
