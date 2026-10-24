// donated.js — what a donated voice needs before the Pocket TTS 18M model can speak it: its recording turned into the model's own "voice" (an
// embedding), once, and then remembered in this browser so the next time it is instant.
//
// This is exactly what cloning does with a person's own recording (decode, pick the clearest 10 seconds, let the model learn it), only the
// recording here is one of the CC0 voices of the library. The embedding is tied to the exact model version, so a different model never reuses it.
import { engine, POCKET18, POCKET18_REV } from "./engine.js";
import { sampleUrl } from "./voice-catalog.js";
import { decodeToMono24k, bestWindow } from "./audio.js";

const CACHE = `kuku-donated-voices-v1-${POCKET18_REV.slice(0, 8)}`;
const memory = new Map();
const key = (id) => `/__donated/${encodeURIComponent(id)}`;
const open = () => (typeof caches !== "undefined" ? caches.open(CACHE).catch(() => null) : Promise.resolve(null));

async function fromStore(id) {
  try {
    const c = await open(); const hit = c && (await c.match(key(id)));
    if (!hit) return null;
    const shape = String(hit.headers.get("x-shape") || "").split(",").map(Number);
    const data = new Float32Array(await hit.arrayBuffer());
    return shape.length === 3 && shape.every((n) => n > 0) && data.length === shape[0] * shape[1] * shape[2] ? { data, shape } : null;
  } catch (e) { return null; }
}
async function toStore(id, emb) {
  try { const c = await open(); if (c) await c.put(key(id), new Response(emb.data.buffer.slice(0), { headers: { "x-shape": emb.shape.join(",") } })); } catch (e) { /* storage full: it is only a shortcut */ }
}

/** A quiet recording is brought up to a normal level first (the model hears loudness as part of the voice). */
export function leveled(pcm) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
  if (!(peak > 0) || peak >= 0.5) return pcm;
  const gain = Math.min(8, 0.9 / peak), out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

/** The voice as the engine wants it ({ id, name, language, embedding }), like a saved clone. The new model must already be loaded. */
export async function donatedRecord(v) {
  if (memory.has(v.id)) return memory.get(v.id);
  let embedding = await fromStore(v.id);
  if (!embedding) {
    const r = await fetch(sampleUrl(v));
    if (!r.ok) throw new Error(`The voice “${v.name}” couldn’t be downloaded (HTTP ${r.status}). Check your connection and try again.`);
    let pcm;
    try { pcm = await decodeToMono24k(await r.blob()); } catch (e) { throw new Error(`The voice “${v.name}” couldn’t be read.`); }
    embedding = await engine.encodeVoice(leveled(bestWindow(pcm).pcm));
    engine.noteCloned(v.id); // learning it made it the engine's current voice
    await toStore(v.id, embedding);
  }
  const rec = { id: v.id, name: v.name, language: POCKET18, embedding };
  memory.set(v.id, rec);
  return rec;
}
