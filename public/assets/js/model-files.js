// model-files.js — downloads a voice model once, in pieces, and keeps it in this browser. Used inside the speech workers.
//
//   • Pieces are fetched several at a time and each one is kept as soon as it arrives, so a dropped connection or a closed tab never starts over.
//   • The finished file is compared with the SHA-256 its makers published. A copy that differs by one bit is thrown away and the next host is tried,
//     so it doesn't matter who runs the host.
//   • Nothing personal is sent: these are plain downloads of public files.
const CACHE = "kuku-models-v1";
const PIECE = 6 * 1024 * 1024;
const AT_ONCE = 4;
const TRIES = 5;
const STALL_MS = 25000; // no byte for this long: that request is given up and made again

const pieceKey = (sha, i) => `/__model/${sha}/${i}`;
const doneKey = (sha) => `/__model/${sha}/verified`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function openCache() {
  try { return await caches.open(CACHE); } catch (e) { return null; } // private mode in some browsers: the file is simply not kept
}

/** Is this file already in the browser, complete and checked? */
export async function isKept(file) {
  const cache = await openCache();
  try { return !!(cache && (await cache.match(doneKey(file.sha256)))); } catch (e) { return false; }
}

/** One range of the file. `onBytes(n)` hears about every arrival, and gets a negative number when a failed try is taken back. */
async function fetchPiece(url, from, to, whole, onBytes) {
  const ac = new AbortController();
  let timer = setTimeout(() => ac.abort(), STALL_MS), got = 0;
  try {
    const r = await fetch(url, { mode: "cors", signal: ac.signal, ...(whole ? {} : { headers: { Range: `bytes=${from}-${to - 1}` } }) });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    if (!whole && r.status !== 206) { ac.abort(); throw Object.assign(new Error("no ranges"), { noRanges: true }); }
    const out = new Uint8Array(to - from);
    if (!r.body) { const all = new Uint8Array(await r.arrayBuffer()); if (all.length !== out.length) throw new Error("wrong size"); onBytes(all.length); return all; }
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(timer); timer = setTimeout(() => ac.abort(), STALL_MS);
      if (got + value.length > out.length) throw new Error("wrong size");
      out.set(value, got); got += value.length; onBytes(value.length);
    }
    if (got !== out.length) throw new Error("cut short");
    return out;
  } catch (e) {
    if (got) onBytes(-got);
    throw e;
  } finally { clearTimeout(timer); }
}

/**
 * The file's bytes. file: { name, size, sha256 }; hosts: folders to try in order (all hold the same file).
 * onProgress({ loaded, total, cached }) counts real bytes.
 */
export async function modelFile(file, hosts, onProgress = () => {}) {
  const { size, sha256 } = file;
  const cache = await openCache();
  const out = new Uint8Array(size);
  const count = Math.ceil(size / PIECE);
  const range = (i) => [i * PIECE, Math.min(size, (i + 1) * PIECE)];
  const have = new Array(count).fill(false);
  let loaded = 0;
  const report = (cached) => onProgress({ loaded: Math.max(0, Math.min(size, loaded)), total: size, cached: !!cached });

  if (cache) {
    await Promise.all(have.map(async (_, i) => {
      try {
        const hit = await cache.match(pieceKey(sha256, i));
        if (!hit) return;
        const b = new Uint8Array(await hit.arrayBuffer()), [from, to] = range(i);
        if (b.length !== to - from) return;
        out.set(b, from); have[i] = true; loaded += b.length;
      } catch (e) { /* that piece is fetched again */ }
    }));
    if (have.every(Boolean) && (await isKept(file))) { report(true); return out; }
  }
  report(false);

  let lastError = null;
  for (let h = 0; h < hosts.length; h++) {
    const url = hosts[h] + file.name;
    try {
      const todo = have.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
      let noRanges = false;
      const lane = async () => {
        for (let i; !noRanges && (i = todo.shift()) !== undefined;) {
          const [from, to] = range(i);
          for (let t = 1; ; t++) {
            try {
              const b = await fetchPiece(url, from, to, false, (n) => { loaded += n; report(); });
              out.set(b, from); have[i] = true;
              if (cache) cache.put(pieceKey(sha256, i), new Response(b)).catch(() => {}); // storage full: this visit still works
              break;
            } catch (e) {
              if (e.noRanges) { noRanges = true; return; }
              if (t >= TRIES || (e.status && e.status !== 429 && e.status < 500)) throw e;
              await wait(400 * 2 ** t + Math.random() * 300);
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, lane));
      if (noRanges) { // a host that only sends whole files
        loaded = 0;
        const all = await fetchPiece(url, 0, size, true, (n) => { loaded += n; report(); });
        out.set(all); have.fill(true);
        if (cache) for (let i = 0; i < count; i++) { const [a, b] = range(i); cache.put(pieceKey(sha256, i), new Response(all.slice(a, b))).catch(() => {}); }
      }
      if (hex(await crypto.subtle.digest("SHA-256", out)) !== sha256) throw new Error("the file is damaged");
      if (cache) await cache.put(doneKey(sha256), new Response("1")).catch(() => {});
      loaded = size; report();
      return out;
    } catch (e) {
      lastError = e;
      if (/damaged/.test(e.message)) { // start this file again from the next host
        have.fill(false); loaded = 0;
        if (cache) for (let i = 0; i < count; i++) cache.delete(pieceKey(sha256, i)).catch(() => {});
      }
    }
  }
  throw new Error(`Couldn’t download the voice model (${(lastError && lastError.message) || "no connection"}).`);
}
