// ed-generate.js — speech made inside the Voice Editor, with the same engines as Text to Speech, on this device:
// the library voices with Phonon (fast), and cloned voices with the classic engine (Pocket TTS; it needs an active plan).
// Free accounts use their one free voice here (the same one as in Text to Speech: claimed, used once, then gone).
import { api } from "./api.js";
import { ctx } from "./ctx.js";
import { phonon, friendlyError } from "./phonon.js";
import { engine } from "./engine.js";
import { splitText, calmSettings, stretch, SR } from "./audio.js";
import { phononLang, phononTemperature } from "./voices.js";
import { voiceFileUrl } from "./voice-catalog.js";
import { toProjectRate } from "./ed-audio.js";

export const MAX_CHARS = 10000;
const planActive = () => !!(ctx.plan && ctx.plan.active);

/** What this account can generate here right now: { ok, max, note } (note explains a "no", or what a free voice means). */
export function allowance() {
  if (planActive()) return { ok: true, max: MAX_CHARS, unlimited: true, note: "Unlimited with your plan · up to 10,000 characters each" };
  const t = ctx.trial || {};
  if (t.state === "available" || t.state === "started") return { ok: true, max: t.maxChars || 5000, free: true, note: `Your one free voice · up to ${(t.maxChars || 5000).toLocaleString()} characters` };
  return { ok: false, max: 0, note: "You’ve used your free voice. Basic makes generation unlimited, here and in Text to Speech." };
}

let running = null; // { cancel }
export function cancel() { if (running) running.cancel(); }

/**
 * Speaks `text` with `voice` ({ kind: "library", lv } or { kind: "cloned", saved }). Returns { channels (48 kHz), seconds }.
 * onStatus(text, fraction) reports what is happening.
 */
export async function generate({ text, voice, speed = 1, calm = 40, onStatus = () => {} }) {
  const a = allowance();
  if (!a.ok) throw new Error(a.note);
  text = String(text || "").trim();
  if (!text) throw new Error("Write something to generate first.");
  if (text.length > a.max) throw new Error(`That is ${text.length.toLocaleString()} characters. ${a.free ? "Your free voice" : "One generation"} can be up to ${a.max.toLocaleString()}.`);
  if (voice.kind === "cloned" && !planActive()) throw new Error("Cloned voices need an active plan.");
  if (a.free && ctx.trial.state === "available") { // the free voice starts now (the server decides, once)
    const r = await api.post("/api/trial/claim", {});
    ctx.trial = r.trial;
  }

  let cancelled = false;
  running = { cancel: () => { cancelled = true; if (voice.kind === "library") phonon.stop(); else engine.stop(); } };
  try {
    const K = calmSettings(calm), chunks = splitText(text), total = chunks.reduce((s, c) => s + c.length, 0);
    let say;
    if (voice.kind === "library") {
      const lang = phononLang(voice.lv);
      try {
        if (!phonon.isLoaded(lang)) await phonon.load({ lang, onProgress: (p) => onStatus(p.total ? `Downloading the voice model… ${Math.round((p.loaded / p.total) * 100)}%` : "Downloading the voice model…", 0.05) });
        onStatus(`Getting the voice “${voice.lv.name}”…`, 0.08);
        await phonon.ensureVoice({ id: voice.lv.id, url: voiceFileUrl(voice.lv) });
      } catch (e) { throw new Error(friendlyError(e)); }
      say = async (chunk, cb) => { const st = await phonon.synth(chunk, { voice: voice.lv.id, temperature: phononTemperature(calm) }, cb); if (st && st.cancelled) throw new Error("cancelled"); };
    } else {
      onStatus("Loading the voice engine…", 0.04);
      if (!engine.ready) await engine.start((p) => onStatus(`Loading the voice engine… ${Math.round(p * 100)}%`, 0.04 + p * 0.06), voice.saved.language);
      if (engine.language !== voice.saved.language) await engine.setLanguage(voice.saved.language);
      await engine.useSaved(voice.saved);
      engine.setParams(K);
      say = (chunk, cb) => engine.generate(chunk, "custom", cb);
    }
    if (cancelled) throw new Error("cancelled");

    const gap = new Float32Array(Math.round(SR * K.gap)), parts = [];
    let done = 0;
    for (let i = 0; i < chunks.length; i++) {
      if (cancelled) throw new Error("cancelled");
      const bufs = [];
      let got = 0;
      await say(chunks[i], (d) => { bufs.push(d); got += d.length; onStatus("Generating…", 0.1 + 0.88 * Math.min(1, (done + Math.min(chunks[i].length, (got / SR) * 14)) / total)); });
      const raw = new Float32Array(got); let o = 0; for (const b of bufs) { raw.set(b, o); o += b.length; }
      parts.push(stretch(raw, Math.min(2, Math.max(0.5, speed))));
      if (i < chunks.length - 1) parts.push(gap);
      done += chunks[i].length;
    }
    const n = parts.reduce((s, p) => s + p.length, 0), pcm = new Float32Array(n);
    let o = 0; for (const p of parts) { pcm.set(p, o); o += p.length; }
    const channels = await toProjectRate([pcm], SR);
    const seconds = n / SR;
    api.post("/api/usage/device", { id: `ed${Date.now()}${Math.random().toString(36).slice(2, 6)}`, chars: text.length, seconds: Math.round(seconds) }).catch(() => {}); // a count, never the text
    if (a.free) { try { const r = await api.post("/api/trial/finish", {}); ctx.trial = r.trial; } catch (e) { /* the window closes by itself */ } }
    onStatus("Done", 1);
    return { channels, seconds };
  } finally {
    running = null;
  }
}
