// ed-store.js — the Voice Editor's storage, in THIS browser (IndexedDB). Nothing is uploaded.
//   projects: { id, userId, name, updatedAt, data }   (data = tracks and clips: small JSON)
//   assets:   { id, userId, name, sampleRate, channels: [Float32Array…], createdAt }   (the audio itself)
// Best-effort: without storage (private mode, full disk) the editor still works, it just doesn't remember.
const DB = "kuku-editor";

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no storage"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("projects", { keyPath: "id" }).createIndex("byUser", "userId");
      db.createObjectStore("assets", { keyPath: "id" }).createIndex("byUser", "userId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const asPromise = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

async function withStore(name, mode, fn) {
  const db = await open();
  try { const t = db.transaction(name, mode); const out = await fn(t.objectStore(name)); await done(t); return out; } finally { db.close(); }
}

export const saveProject = (p) => withStore("projects", "readwrite", (s) => { s.put(p); });
export const getProject = (id) => withStore("projects", "readonly", (s) => asPromise(s.get(id)));
export const deleteProject = (id) => withStore("projects", "readwrite", (s) => { s.delete(id); });
/** This person's projects, most recent first (without their data). */
export async function listProjects(userId) {
  const rows = await withStore("projects", "readonly", (s) => asPromise(s.index("byUser").getAll(userId)));
  return rows.sort((a, b) => b.updatedAt - a.updatedAt).map(({ data, ...meta }) => meta);
}

export const saveAsset = (a) => withStore("assets", "readwrite", (s) => { s.put(a); });
export const getAsset = (id) => withStore("assets", "readonly", (s) => asPromise(s.get(id)));
export const deleteAsset = (id) => withStore("assets", "readwrite", (s) => { s.delete(id); });

/** Removes audio no project uses any more (kept tidy so the browser's storage doesn't fill up). */
export async function pruneAssets(userId, keep) {
  const ids = await withStore("assets", "readonly", (s) => asPromise(s.index("byUser").getAllKeys(userId)));
  const gone = ids.filter((id) => !keep.has(id));
  if (gone.length) await withStore("assets", "readwrite", (s) => { gone.forEach((id) => s.delete(id)); });
  return gone.length;
}
