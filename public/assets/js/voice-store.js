// voice-store.js — cloned voices live in this browser (IndexedDB), per account.
// Only the voice "fingerprint" is stored; the original recording isn't kept.
const DB = "kuku-voices";
const STORE = "voices";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("user", "userId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export const voiceKey = (userId, name) => `${userId}:${name.trim().toLowerCase()}`;

export async function listVoices(userId) {
  const rows = await tx("readonly", (s) => s.index("user").getAll(userId));
  return (rows || []).sort((a, b) => b.createdAt - a.createdAt);
}

export const saveVoice = (voice) => tx("readwrite", (s) => s.put(voice));
export const deleteVoice = (id) => tx("readwrite", (s) => s.delete(id));
