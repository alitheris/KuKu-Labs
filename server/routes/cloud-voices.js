// server/routes/cloud-voices.js — the premium cloud voices: the library, speaking, and cloning.
//
//   GET    /api/cloud/voices              the cloud voice library (anyone: samples can be heard without a plan)
//   GET    /api/cloud/voices/:id/sample   one voice's sample (played through this server)
//   GET    /api/cloud/usage               this month's cloud characters and cloud clones          (signed in)
//   POST   /api/cloud/speak               { text, voiceId | cloneId, language } → MP3 audio       (Basic or Pro)
//   GET    /api/cloud/clones              this account's cloud-cloned voices                      (signed in)
//   POST   /api/cloud/clones/challenge    { fullName } → the phrase to read aloud                 (Basic or Pro)
//   POST   /api/cloud/clones              { challengeId, name, gender, locale, sample, consentRecording, consent: true } (WAV, base64)
//   DELETE /api/cloud/clones/:id
//
// Unlike Private Text to Speech, these send the text (and, for cloning, the recordings) to our cloud speech provider. The Studio says so
// next to every cloud tool, and nothing is sent until the person presses the button. The provider's name and addresses never reach a page.
const express = require("express");
const crypto = require("crypto");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { planInfo, CLOUD } = require("../utils/config");
const Provider = require("../utils/cloud-provider");
const Catalog = require("../utils/cloud-catalog");
const Usage = require("../utils/cloud-usage");
const Events = require("../utils/events");

const router = express.Router();
const n = (x) => Number(x).toLocaleString("en-US");
const fail = (res, status, code, error, extra = {}) => res.status(status).json({ code, error, ...extra });
const sendError = (res, e) => {
  if (e instanceof Provider.CloudError) { if (e.retryAfter) res.set("Retry-After", String(Math.min(120, e.retryAfter))); return fail(res, e.status, e.code, e.message); }
  console.error("[cloud]", e && e.message);
  return fail(res, 500, "error", "Something went wrong. Please try again.");
};
const languages = () => Provider.LANGUAGES.map((code) => ({ code, name: Catalog.localeInfo(code).language })).sort((a, b) => a.name.localeCompare(b.name));
const userKey = (id) => crypto.createHmac("sha256", process.env.SESSION_SECRET || "kuku-development-only-secret").update("cloud-user|" + id).digest("hex").slice(0, 32);

// ------------------------------------------------------------------------------------------------ the library (open to everyone)
router.get("/voices", async (req, res) => {
  if (!Provider.configured()) return res.set("Cache-Control", "no-store").json({ enabled: false, voices: [], languages: languages() });
  try {
    const list = await Catalog.voices();
    res.set("Cache-Control", "public, max-age=600").json({ enabled: true, voices: list.map(Catalog.publicVoice), languages: languages() });
  } catch (e) { fail(res, 503, "unavailable", "The cloud voices couldn’t be loaded just now. Please try again in a minute."); }
});

router.get("/voices/:id/sample", async (req, res) => {
  const v = /^[A-Za-z0-9_.-]{1,80}$/.test(req.params.id) ? await Catalog.byId(req.params.id).catch(() => null) : null;
  if (!v || !v.preview) return res.status(404).json({ error: "No sample for this voice." });
  try {
    const s = await Provider.fetchSample(v.preview);
    res.set({ "Content-Type": s.type, "Cache-Control": "public, max-age=604800, immutable", "Netlify-CDN-Cache-Control": "public, max-age=604800, durable", "Cross-Origin-Resource-Policy": "same-origin" }).send(s.body);
  } catch (e) { res.status(404).json({ error: "The sample isn’t available." }); }
});

// ------------------------------------------------------------------------------------------------ everything below needs an account
router.use(requireAuth);

router.get("/usage", async (req, res) => res.set("Cache-Control", "no-store").json({ cloud: await Usage.info(req.user) }));

const LOCALE = /^[a-z]{2}(-[A-Z]{2})?$/;
router.post("/speak", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!Provider.configured()) return fail(res, 503, "not_configured", "Cloud voices aren’t set up on this site yet.");
  const limit = Usage.limitFor(req.user);
  const trial = !limit && !req.body?.cloneId ? Usage.trialFor(req.user) : 0; // no plan: the one-time trial, library voices only
  if (!limit && !trial) return fail(res, 403, "plan_required", "Cloud voices come with the Basic and Pro plans. Private Text to Speech is free.", { cloud: await Usage.info(req.user) });
  const text = String(req.body?.text || "").replace(/\u0000/g, "").trim();
  if (!text) return fail(res, 400, "empty", "Write something to generate first.");
  if (text.length > CLOUD.maxPerRequest) return fail(res, 400, "too_long", `One piece can be up to ${n(CLOUD.maxPerRequest)} characters.`);
  const language = String(req.body?.language || "");
  const speed = Math.min(2, Math.max(0.5, Number(req.body?.speed) || 1)), pitch = Math.min(20, Math.max(-20, Math.round(Number(req.body?.pitch) || 0)));
  const loudness = req.body?.loudness === true;
  if (language && !(LOCALE.test(language) && Provider.LANGUAGES.includes(language.slice(0, 2)))) return fail(res, 400, "language", "Choose a language from the list.");

  let voice = null, kind = "tts", voiceRef = "";
  if (req.body?.cloneId) {
    const c = await db.get(`SELECT * FROM cloud_clones WHERE id = ? AND user_id = ?`, [String(req.body.cloneId), req.user.id]);
    if (!c) return fail(res, 404, "voice_gone", "That cloned voice isn’t in your account any more.");
    voice = { id: c.provider_id, locale: c.locale, models: [] }; kind = "clone"; voiceRef = "clone";
  } else {
    const v = await Catalog.byId(String(req.body?.voiceId || "")).catch(() => null);
    if (!v) return fail(res, 404, "voice_gone", "That voice isn’t available. Choose another one.");
    voice = v; voiceRef = v.id;
  }

  const rid = await Usage.reserve(req.user, text.length, kind);
  if (!rid) {
    const cloud = await Usage.info(req.user);
    if (trial) {
      const left = cloud.trial ? cloud.trial.remaining : 0;
      return fail(res, 429, "trial_used", left > 0
        ? `That is ${n(text.length)} characters and your free premium trial has ${n(left)} left. Shorten the text, or get Basic for ${n(CLOUD.limits.basic)} premium characters a month.`
        : `You’ve used your free premium trial. Basic includes ${n(CLOUD.limits.basic)} premium characters a month, and Private Text to Speech stays free.`, { cloud });
    }
    return fail(res, 429, "cloud_limit", cloud.remaining > 0
      ? `That is ${n(text.length)} characters and you have ${n(cloud.remaining)} cloud characters left this month. Shorten the text, or use Private Text to Speech (unlimited).`
      : `You’ve used this month’s ${n(cloud.limit)} cloud characters. They come back on the 1st. Private Text to Speech stays unlimited.`, { cloud });
  }
  try {
    const out = await Provider.synthesize({ text, voice, language, userKey: userKey(req.user.id), speed, pitch, loudness });
    await Usage.settle(rid, text.length, out.billable);
    const cloud = await Usage.info(req.user);
    if (req.body?.last) Events.record("generate_completed", { voice_id: voiceRef, chars: Number(req.body.total) || text.length, engine: "cloud", tier: cloud.tier || (trial ? "trial" : "free") }, { userId: req.user.id }).catch(() => {});
    const allowance = trial && cloud.trial ? cloud.trial : cloud; // a trial reports what is left of the trial
    res.set({ "Content-Type": "audio/mpeg", "X-Cloud-Remaining": String(allowance.remaining), "X-Cloud-Limit": String(allowance.limit), ...(trial ? { "X-Cloud-Trial": "1" } : {}) }).send(out.audio);
  } catch (e) {
    await Usage.release(rid).catch(() => {}); // nothing was made: the characters come back
    sendError(res, e);
  }
});

// ------------------------------------------------------------------------------------------------ cloud cloning
const cloneView = (c) => ({ id: c.id, name: c.name, gender: c.gender, locale: c.locale, language: Catalog.localeInfo(c.locale).language, createdAt: c.created_at });
router.get("/clones", async (req, res) => {
  const rows = await db.all(`SELECT * FROM cloud_clones WHERE user_id = ? ORDER BY created_at DESC`, [req.user.id]);
  res.set("Cache-Control", "no-store").json({ clones: rows.map(cloneView), cloud: await Usage.info(req.user) });
});

async function mayClone(req, res) {
  if (!Provider.configured()) { fail(res, 503, "not_configured", "Cloud voices aren’t set up on this site yet."); return false; }
  const max = Usage.clonesMaxFor(req.user);
  if (!max) { fail(res, 403, "plan_required", "Cloud voice cloning comes with the Basic and Pro plans. Private Voice Cloning is free."); return false; }
  if ((await Usage.cloneCount(req.user.id)) >= max) { fail(res, 409, "clone_limit", `Your plan holds ${max} cloud voice${max === 1 ? "" : "s"}. Delete one to make room${planInfo(req.user).tier === "basic" ? ", or move to Pro for more" : ""}.`); return false; }
  return true;
}

router.post("/clones/challenge", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!(await mayClone(req, res))) return;
  const fullName = String(req.body?.fullName || "").replace(/\s+/g, " ").trim();
  if (fullName.length < 2 || Buffer.byteLength(fullName) > 120) return fail(res, 400, "name", "Enter the full name of the person whose voice it is.");
  const today = await db.get(`SELECT COUNT(*) AS n FROM cloud_challenges WHERE user_id = ? AND created_at > ?`, [req.user.id, Date.now() - 86400000]);
  if (Number(today.n) >= 10) return fail(res, 429, "slow_down", "You’ve asked for many phrases today. Please try again tomorrow.");
  try {
    const ch = await Provider.consentChallenge(fullName, crypto.randomUUID());
    const id = "cc" + crypto.randomBytes(12).toString("hex");
    await db.run(`INSERT INTO cloud_challenges (id, user_id, provider_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`, [id, req.user.id, ch.id, Date.now(), ch.expiresAt]);
    res.json({ id, phrase: ch.phrase, expiresAt: ch.expiresAt });
  } catch (e) { sendError(res, e); }
});

/** Seconds of audio in a 16-bit PCM WAV, or null when it isn't one. */
function wavSeconds(buf) {
  if (!buf || buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let o = 12, rate = 0, channels = 0, bits = 0;
  while (o + 8 <= buf.length) {
    const id = buf.toString("ascii", o, o + 4), size = buf.readUInt32LE(o + 4);
    if (id === "fmt ") { if (buf.readUInt16LE(o + 8) !== 1) return null; channels = buf.readUInt16LE(o + 10); rate = buf.readUInt32LE(o + 12); bits = buf.readUInt16LE(o + 22); }
    if (id === "data") return rate && channels && bits ? Math.min(size, buf.length - o - 8) / (rate * channels * (bits / 8)) : null;
    o += 8 + size + (size % 2);
  }
  return null;
}
const decode = (v) => { if (typeof v !== "string" || v.length > 6_000_000) return null; try { return Buffer.from(v, "base64"); } catch (e) { return null; } };

/** Mounted in app.js with its own, larger body limit (two short recordings). */
async function createClone(req, res) {
  res.set("Cache-Control", "no-store");
  if (!req.user) return fail(res, 401, "signin", "Please sign in.");
  if (!(await mayClone(req, res))) return;
  const b = req.body || {};
  if (b.consent !== true) return fail(res, 400, "consent", "Confirm that this is your voice, or that you have the speaker’s permission.");
  const name = String(b.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return fail(res, 400, "name", "Give the voice a name.");
  const gender = ["male", "female", "not_specified"].includes(b.gender) ? b.gender : "not_specified";
  const locale = LOCALE.test(String(b.locale || "")) && Provider.LANGUAGES.includes(String(b.locale).slice(0, 2)) ? String(b.locale) : "en-US";
  const sample = decode(b.sample), consent = decode(b.consentRecording);
  const ss = wavSeconds(sample), cs = wavSeconds(consent);
  if (ss == null || cs == null) return fail(res, 400, "audio", "The recordings couldn’t be read. Please record or choose them again.");
  if (ss < 9.5 || ss > 61) return fail(res, 400, "sample_length", "The voice sample must be 10 to 60 seconds of clear speech.");
  if (cs < 4.5 || cs > 31) return fail(res, 400, "consent_length", "The phrase recording must be 5 to 30 seconds long.");
  if (sample.length > 5 * 1024 * 1024) return fail(res, 413, "too_big", "The voice sample is too large. Use a shorter recording.");
  const ch = await db.get(`SELECT * FROM cloud_challenges WHERE id = ? AND user_id = ?`, [String(b.challengeId || ""), req.user.id]);
  if (!ch || ch.used_at) return fail(res, 409, "consent_challenge_already_used", "This phrase was already used. Get a new phrase and record it again.");
  if (Number(ch.expires_at) < Date.now()) return fail(res, 409, "consent_challenge_expired", "The phrase has expired. Get a new phrase and record it again.");
  await db.run(`UPDATE cloud_challenges SET used_at = ? WHERE id = ?`, [Date.now(), ch.id]); // single use, whatever happens next
  try {
    const v = await Provider.createVoice({ name, gender, locale, sample, consentRecording: consent, challengeId: ch.provider_id, idempotencyKey: ch.id });
    const id = "cv" + crypto.randomBytes(10).toString("hex");
    await db.run(`INSERT INTO cloud_clones (id, user_id, provider_id, name, gender, locale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [id, req.user.id, v.id, name, gender, locale, Date.now()]);
    const row = await db.get(`SELECT * FROM cloud_clones WHERE id = ?`, [id]);
    res.status(201).json({ clone: cloneView(row), cloud: await Usage.info(req.user) });
  } catch (e) { sendError(res, e); }
}

router.delete("/clones/:id", async (req, res) => {
  const c = await db.get(`SELECT * FROM cloud_clones WHERE id = ? AND user_id = ?`, [String(req.params.id), req.user.id]);
  if (!c) return fail(res, 404, "not_found", "That voice isn’t in your account.");
  try { await Provider.deleteVoice(c.provider_id); } catch (e) { return sendError(res, e); }
  await db.run(`DELETE FROM cloud_clones WHERE id = ?`, [c.id]);
  res.json({ ok: true, cloud: await Usage.info(req.user) });
});

/** Deleting an account: its cloud voices are deleted at the provider too (best effort), then every cloud record. */
async function forgetUser(userId) {
  const rows = await db.all(`SELECT provider_id FROM cloud_clones WHERE user_id = ?`, [userId]);
  for (const r of rows) { try { await Provider.deleteVoice(r.provider_id); } catch (e) { console.error("[cloud] a cloned voice couldn’t be deleted at the provider:", e && e.code); } }
  await db.run(`DELETE FROM cloud_clones WHERE user_id = ?`, [userId]);
  await db.run(`DELETE FROM cloud_challenges WHERE user_id = ?`, [userId]);
  await db.run(`DELETE FROM cloud_usage WHERE user_id = ?`, [userId]);
}

module.exports = { router, createClone, forgetUser, wavSeconds };
