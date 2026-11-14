// server/utils/cloud-provider.js — the connection to the cloud speech provider behind "Cloud Text to Speech" and "Cloud Voice Cloning".
//
// Only the server talks to the provider: the API key is read from the environment (SPEECHIFY_API_KEY) and never reaches a browser, and
// nothing the browser receives names the provider (audio and samples are passed through this server; errors are reworded here).
//
// Models: an English voice speaking English uses simba-3.2 (the provider's English model); every other combination (another language, or
// an English voice speaking another language) uses simba-3.5, which covers 48 languages. If 3.2 refuses a voice, 3.5 is tried once.
const API_VERSION = "2026-09-13";
const base = () => (process.env.CLOUD_TTS_BASE_URL || "https://api.speechify.ai").replace(/\/+$/, "");
const apiKey = () => String(process.env.SPEECHIFY_API_KEY || process.env.CLOUD_TTS_API_KEY || "").trim();
const configured = () => !!apiKey();

const MODEL_ENGLISH = "simba-3.2";
const MODEL_MULTI = "simba-3.5";

/** The languages the multilingual model speaks (ISO 639-1). */
const LANGUAGES = ["ar", "be", "bn", "bs", "my", "ca", "zh", "hr", "cs", "da", "nl", "en", "fi", "fr", "ka", "de", "el", "gu", "he", "hi", "hu", "id", "it", "ja", "kk", "ko", "la", "ms", "mr", "no", "fa", "pl", "pt", "ro", "ru", "sr", "sk", "sl", "es", "sv", "tl", "ta", "te", "th", "tr", "uk", "ur", "vi"];

/** Which model to use for this voice speaking this language. */
function modelFor(voice, language) {
  const voiceEnglish = /^en\b/i.test(String(voice.locale || "en-US"));
  const textEnglish = !language || /^en\b/i.test(String(language));
  if (voiceEnglish && textEnglish && (!voice.models || !voice.models.length || voice.models.includes(MODEL_ENGLISH))) return MODEL_ENGLISH;
  return MODEL_MULTI;
}

/** A provider failure, in words that are safe to show (never the provider's own message or name). */
class CloudError extends Error {
  constructor(message, { status = 502, code = "cloud_error", retryAfter = null, upstream = null } = {}) { super(message); this.status = status; this.code = code; this.retryAfter = retryAfter; this.upstream = upstream; }
}
function explain(status, code, retryAfter) {
  // the provider account's plan doesn't include cloning (the owner can switch it on with the provider): say so plainly, and log it for the owner
  if (code === "voice_cloning_not_included") {
    console.error("[cloud] OWNER: voice cloning isn't included in the cloud provider plan. Upgrade the provider plan to switch Cloud Voice Cloning on.");
    return new CloudError("Cloud voice cloning isn’t available right now. Please try again later.", { status: 503, code: "cloning_unavailable", upstream: code });
  }
  if (status === 429) return new CloudError("The cloud voices are busy right now. Please try again in a few seconds.", { status: 503, code: "busy", retryAfter, upstream: code });
  if (status === 402 || ["spend_cap_exceeded", "spend_budget_exceeded", "funded_balance_required", "payment_required"].includes(code)) return new CloudError("Cloud voices are paused for a moment on our side. Please try again later, or use Private Text to Speech meanwhile.", { status: 503, code: "paused", upstream: code });
  if (code === "content_policy_violation") return new CloudError("This text can’t be spoken by the cloud voices. Please change it and try again.", { status: 422, code: "content", upstream: code });
  const consent = {
    consent_phrase_mismatch: "The recording of the phrase doesn’t match it. Read the phrase exactly as shown, and record it again.",
    consent_speaker_mismatch: "The phrase was read by a different voice from the sample. The same person must record both.",
    consent_recording_unusable: "The phrase recording couldn’t be used: it was too quiet, too short or too long. Record it again (5 to 30 seconds).",
    consent_challenge_expired: "The phrase has expired. Get a new phrase and record it again.",
    consent_challenge_already_used: "This phrase was already used. Get a new phrase and record it again.",
    consent_challenge_not_found: "This phrase wasn’t found. Get a new phrase and record it again.",
    consent_verification_unavailable: "The consent check isn’t available for a moment. Please try again shortly with the same recordings.",
    voice_cloning_unavailable_in_region: "Cloud voice cloning isn’t available in your region.",
    too_many_voices: "No more cloud voices can be created right now. Delete one you don’t use, or try again later.",
  };
  if (consent[code]) return new CloudError(consent[code], { status: code === "consent_verification_unavailable" ? 503 : 422, code: code.startsWith("consent") ? code : "clone_refused", upstream: code });
  if (status === 404) return new CloudError("That voice isn’t available any more. Choose another voice.", { status: 404, code: "voice_gone", upstream: code });
  if (status === 400 || status === 413 || status === 422) return new CloudError("The cloud voice couldn’t make this audio. Please try again, or shorten the text.", { status: 400, code: "refused", upstream: code });
  if (status === 401 || status === 403) return new CloudError("Cloud voices aren’t available right now. Please try again later.", { status: 503, code: "unavailable", upstream: code });
  return new CloudError("The cloud voices didn’t answer. Please try again in a moment.", { status: 502, code: "upstream", upstream: code });
}

async function call(path, { method = "GET", json, form, timeout = 25000, idempotencyKey } = {}) {
  if (!configured()) throw new CloudError("Cloud voices aren’t set up on this site yet.", { status: 503, code: "not_configured" });
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  let r;
  try {
    r = await fetch(base() + path, {
      method,
      signal: ctl.signal,
      headers: { Authorization: `Bearer ${apiKey()}`, "Speechify-Version": API_VERSION, ...(json ? { "Content-Type": "application/json" } : {}), ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) },
      body: json ? JSON.stringify(json) : form || undefined,
    });
  } catch (e) {
    throw new CloudError(e && e.name === "AbortError" ? "The cloud voice took too long. Please try again, or shorten the text." : "The cloud voices couldn’t be reached. Please try again in a moment.", { status: 504, code: "timeout" });
  } finally { clearTimeout(t); }
  if (r.ok) return r;
  let code = "";
  try { const j = await r.json(); code = (j && j.error && j.error.code) || ""; } catch (e) { /* not JSON */ }
  console.error(`[cloud] ${method} ${path.split("?")[0]} → ${r.status}${code ? ` ${code}` : ""}`); // never the key, never the text
  throw explain(r.status, code, Number(r.headers.get("retry-after")) || null);
}

/** Every voice in the shared catalog (all pages). */
async function listVoices() {
  const out = [];
  let cursor = null;
  for (let page = 0; page < 40; page++) {
    const q = new URLSearchParams({ type: "shared", limit: "200" });
    if (cursor) q.set("cursor", cursor);
    const j = await (await call(`/v1/voices?${q}`, { timeout: 20000 })).json();
    const list = Array.isArray(j) ? j : j.voices || [];
    out.push(...list);
    if (Array.isArray(j) || !j.has_more || !j.next_cursor) break;
    cursor = j.next_cursor;
  }
  return out;
}

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/**
 * The text as the provider reads it: always escaped and wrapped in <speak>, so a "<" typed by someone is read as text, never as markup.
 * Speed and pitch are relative changes ("-30%" slower, "+50%" faster: checked against the provider; markup isn't billed).
 */
function toSsml(text, { speed = 1, pitch = 0 } = {}) {
  const rate = Math.round((speed - 1) * 100), p = Math.round(pitch);
  const attrs = [rate ? `rate="${rate > 0 ? "+" : ""}${rate}%"` : "", p ? `pitch="${p > 0 ? "+" : ""}${p}%"` : ""].filter(Boolean).join(" ");
  return attrs ? `<speak><prosody ${attrs}>${xml(text)}</prosody></speak>` : `<speak>${xml(text)}</speak>`;
}

/**
 * Speaks `text` (at most 2,000 characters a request) and returns { audio: Buffer (MP3, 24 kHz), billable, model }.
 * `voice`: { id, locale, models? }. `language`: an ISO code to speak in, or "" for the voice's own.
 * `speed` 0.5–2 (1 = natural), `pitch` -20…+20 (%), `loudness`: even out the volume to -14 LUFS.
 */
async function synthesize({ text, voice, language, userKey, speed = 1, pitch = 0, loudness = false }) {
  const send = async (model) => {
    const body = { input: toSsml(text, { speed, pitch }), voice_id: voice.id, model, output_format: "mp3_24000_128", options: { text_normalization: true, loudness_normalization: !!loudness } };
    if (language) body.language = language;
    if (userKey) body.safety_identifier = userKey; // an opaque per-person code (never an email), so the provider can limit one person, not everyone
    const j = await (await call("/v1/audio/speech", { method: "POST", json: body })).json();
    if (!j || typeof j.audio_data !== "string") throw new CloudError("The cloud voice sent no audio. Please try again.", { status: 502, code: "empty" });
    return { audio: Buffer.from(j.audio_data, "base64"), billable: Number(j.billable_characters_count), model };
  };
  const model = modelFor(voice, language);
  try { return await send(model); } catch (e) {
    if (model === MODEL_ENGLISH && e instanceof CloudError && e.code === "refused") return send(MODEL_MULTI); // the English model refused this voice: the multilingual one can speak it
    throw e;
  }
}

/** Step 1 of cloning: a phrase the speaker must read aloud. { id, phrase, expiresAt } */
async function consentChallenge(fullName, idempotencyKey) {
  const j = await (await call("/v1/voices/consent-challenges", { method: "POST", json: { full_name: fullName }, idempotencyKey })).json();
  return { id: String(j.id), phrase: String(j.phrase), expiresAt: Date.parse(j.expires_at) || Date.now() + 10 * 60 * 1000 };
}

/** Step 2: the voice. `sample` and `consentRecording` are WAV Buffers. Returns the provider's voice { id, locale, gender }. */
async function createVoice({ name, gender, locale, sample, consentRecording, challengeId, idempotencyKey }) {
  const form = new FormData();
  form.set("name", name);
  form.set("gender", gender);
  form.set("locale", locale);
  form.set("consent_challenge_id", challengeId);
  form.set("sample", new Blob([sample], { type: "audio/wav" }), "sample.wav");
  form.set("consent_recording", new Blob([consentRecording], { type: "audio/wav" }), "consent.wav");
  const j = await (await call("/v1/voices", { method: "POST", form, timeout: 45000, idempotencyKey })).json();
  return { id: String(j.id), locale: j.locale || locale, gender: j.gender || gender };
}

async function deleteVoice(id) {
  try { await call(`/v1/voices/${encodeURIComponent(id)}`, { method: "DELETE" }); return true; } catch (e) {
    if (e instanceof CloudError && e.code === "voice_gone") return true; // already gone
    throw e;
  }
}

/** A voice's sample (the provider's preview recording), as { body: Buffer, type }. Only URLs from the provider's own catalog are fetched. */
async function fetchSample(url) {
  const u = String(url);
  // https only (a stand-in provider on its own test address excepted)
  if (!/^https:\/\//i.test(u) && !(process.env.CLOUD_TTS_BASE_URL && u.startsWith(new URL(base()).origin + "/"))) throw new CloudError("No sample.", { status: 404, code: "no_sample" });
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow" });
    if (!r.ok) throw new CloudError("The sample isn’t available.", { status: 404, code: "no_sample" });
    const type = String(r.headers.get("content-type") || "audio/mpeg").split(";")[0];
    if (!/^audio\//.test(type)) throw new CloudError("The sample isn’t available.", { status: 404, code: "no_sample" });
    const body = Buffer.from(await r.arrayBuffer());
    if (body.length > 4 * 1024 * 1024) throw new CloudError("The sample isn’t available.", { status: 404, code: "no_sample" });
    return { body, type };
  } catch (e) {
    if (e instanceof CloudError) throw e;
    throw new CloudError("The sample isn’t available.", { status: 404, code: "no_sample" });
  } finally { clearTimeout(t); }
}

module.exports = { toSsml, configured, LANGUAGES, MODEL_ENGLISH, MODEL_MULTI, modelFor, CloudError, listVoices, synthesize, consentChallenge, createVoice, deleteVoice, fetchSample };
