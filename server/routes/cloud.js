// server/routes/cloud.js — Cloud voices: speech made by OpenRouter (Fish Audio), for people with an active plan.
//
// How a generation works (the browser drives it; long text is sent in pieces so no single request runs long):
//   POST /api/cloud/start   → claims ONE of the month's generations (atomically) and returns a job id
//   POST /api/cloud/speech  → one piece of text → audio bytes (the server calls OpenRouter; the key never leaves here)
//   POST /api/cloud/finish  → "done", or "failed"/"cancelled" (which gives the generation back)
//
// What is kept: when a generation happened and how long its text was. Never the text, never the audio. A voice
// sample (for cloning) is stored only while its generation runs and is erased the moment it finishes.
const crypto = require("crypto");
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { baseUrl, monthBounds, dayBounds, cloudSettings, cloudInfo, CLOUD_LIMITS, planInfo, isAdminEmail } = require("../utils/config");

const router = express.Router();
router.use(requireAuth);

const JOB_TTL = 2 * 3600 * 1000; // a generation must finish within 2 hours
const MAX_REFERENCE_BYTES = 1.5 * 1024 * 1024;
const MIN_REFERENCE_BYTES = 20 * 1024;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;

const dayKey = (now) => "d:" + new Date(now).toISOString().slice(0, 10);
const minKey = (now) => "m:" + Math.floor(now / 60000);
const counts = `(status = 'done' OR (status = 'open' AND created_at > ?))`;

/** What this person has used: generations today (UTC day) and characters this month. */
async function usageFor(userId, now = Date.now()) {
  const day = dayBounds(now), month = monthBounds(now), live = now - JOB_TTL;
  const a = await db.get(`SELECT COUNT(*) AS n FROM cloud_jobs WHERE user_id = ? AND created_at >= ? AND created_at < ? AND ${counts}`, [userId, day.start, day.end, live]);
  const b = await db.get(`SELECT COALESCE(SUM(chars), 0) AS n FROM cloud_jobs WHERE user_id = ? AND created_at >= ? AND created_at < ? AND ${counts}`, [userId, month.start, month.end, live]);
  return { today: Number(a?.n) || 0, monthChars: Number(b?.n) || 0 };
}
const infoFor = async (user) => cloudInfo(user, await usageFor(user.id));

// -------------------------------------------------- shared request budget (keeps the whole site under the provider's limits)
async function budgetTake(bucket, amount, limit) {
  if (amount > limit) return false;
  await db.run(`INSERT OR IGNORE INTO cloud_budget (bucket, n) VALUES (?, 0)`, [bucket]);
  const r = await db.run(`UPDATE cloud_budget SET n = n + ? WHERE bucket = ? AND n + ? <= ?`, [amount, bucket, amount, limit]);
  return !!r.changes;
}
const budgetGive = (bucket, amount) => (amount > 0 ? db.run(`UPDATE cloud_budget SET n = MAX(0, n - ?) WHERE bucket = ?`, [amount, bucket]) : null);

async function sweep(now = Date.now()) {
  await db.run(`UPDATE cloud_jobs SET reference = NULL, reference_text = NULL WHERE reference IS NOT NULL AND created_at < ?`, [now - JOB_TTL]);
  await db.run(`UPDATE cloud_jobs SET status = 'expired' WHERE status = 'open' AND created_at < ?`, [now - JOB_TTL]);
  await db.run(`DELETE FROM cloud_budget WHERE bucket LIKE 'm:%' AND CAST(substr(bucket, 3) AS INTEGER) < ?`, [Math.floor(now / 60000) - 10]);
  await db.run(`DELETE FROM cloud_budget WHERE bucket LIKE 'd:%' AND bucket < ?`, [dayKey(now - 3 * 86400000)]);
}

/** Anything written to the logs is scrubbed of the API key (and anything shaped like one). */
const redact = (text, key) => String(text).split(key || "\u0000").join("[key]").replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]").replace(/\s+/g, " ");
const fail = (res, status, code, error, extra = {}) => res.status(status).json({ code, error, ...extra });
const dateLabel = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

// ------------------------------------------------------------------------------------------------ status
router.get("/", async (req, res) => {
  await sweep();
  const out = { cloud: await infoFor(req.user) };
  if (isAdminEmail(req.user.email)) {
    const c = cloudSettings();
    const row = await db.get(`SELECT n FROM cloud_budget WHERE bucket = ?`, [dayKey(Date.now())]);
    out.capacity = { usedToday: Number(row?.n) || 0, limitToday: c.dailyRequests, perMinute: c.perMinute };
  }
  res.set("Cache-Control", "no-store").json(out);
});

// ------------------------------------------------------------------------------------------------ start
router.post("/start", async (req, res) => {
  const c = cloudSettings();
  if (!c.launched) return fail(res, 503, "coming_soon", "Cloud voices are coming very soon. On device is unlimited and works today.");
  if (!c.configured) return fail(res, 503, "unavailable", "Cloud voices aren’t available right now. On device is still unlimited.");
  if (!planInfo(req.user).active) {
    return fail(res, 403, "plan_required", "Cloud voices come with the Basic plan. On device is always available.", { cloud: await infoFor(req.user) });
  }
  await sweep();

  const body = req.body || {};
  const chars = Math.round(Number(body.chars));
  if (!Number.isFinite(chars) || chars < 1) return fail(res, 400, "bad_request", "Write some text first.");
  if (chars > CLOUD_LIMITS.maxChars) {
    return fail(res, 403, "too_long", `Cloud generations can be up to ${CLOUD_LIMITS.maxChars.toLocaleString("en-US")} characters.`);
  }

  // style: free-text delivery instructions (tone, pacing, emotion)
  const style = String(body.style || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) || null;

  // the voice: one of the owner's voices, or a sample the person provides (cloning)
  let voice = null, reference = null, referenceText = null;
  if (body.reference) {
    if (!c.cloning) return fail(res, 403, "cloning_off", "Cloud voice cloning isn’t available right now.");
    if (body.consent !== true) return fail(res, 400, "consent", "Please confirm you own this voice or have permission to clone it.");
    const m = /^data:audio\/(?:wav|x-wav|wave);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(body.reference));
    const bytes = m ? Buffer.from(m[1], "base64") : null;
    if (!bytes || bytes.length < MIN_REFERENCE_BYTES || bytes.length > MAX_REFERENCE_BYTES || bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WAVE") {
      return fail(res, 400, "bad_sample", "That voice sample couldn’t be used. Use a clear recording of one person, about 10–30 seconds long.");
    }
    reference = `data:audio/wav;base64,${bytes.toString("base64")}`;
    referenceText = String(body.referenceText || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 1000) || null;
  } else {
    const idx = c.voices.findIndex((_, i) => `v${i}` === String(body.voice || "v0"));
    if (idx < 0) return fail(res, 400, "bad_voice", "Choose one of the listed voices.");
    voice = `v${idx}`;
  }

  const info = await infoFor(req.user);
  const quota = (i) => i.remainingToday <= 0
    ? fail(res, 429, "quota_day", `You’ve used today’s ${i.perDay} cloud generations. They come back tomorrow, and On device is unlimited.`, { cloud: i })
    : fail(res, 429, "quota_month", `That would go over this month’s ${i.monthCharLimit.toLocaleString("en-US")} cloud characters (${i.monthCharsLeft.toLocaleString("en-US")} left). They reset on ${dateLabel(i.monthResetsAt)}, and On device is unlimited.`, { cloud: i });
  if (info.remainingToday <= 0 || chars > info.monthCharsLeft) return quota(info);

  const now = Date.now();
  const pieces = Math.max(1, Math.ceil(chars / c.chunkChars));
  const reserved = Math.ceil(pieces * 1.2) + 1; // a little slack for retries
  const day = dayBounds(now), month = monthBounds(now);
  const id = crypto.randomUUID();

  // One atomic step: insert only while BOTH limits still hold (generations today, characters this month), so two
  // requests made at the same moment can never both slip through.
  const r = await db.run(
    `INSERT INTO cloud_jobs (id, user_id, created_at, chars, chunks_total, reserved, voice, style, reference, reference_text)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM cloud_jobs WHERE user_id = ? AND created_at >= ? AND created_at < ? AND ${counts}) < ?
       AND (SELECT COALESCE(SUM(chars), 0) FROM cloud_jobs WHERE user_id = ? AND created_at >= ? AND created_at < ? AND ${counts}) + ? <= ?`,
    [id, req.user.id, now, chars, pieces, reserved, voice, style, reference, referenceText,
     req.user.id, day.start, day.end, now - JOB_TTL, info.perDay,
     req.user.id, month.start, month.end, now - JOB_TTL, chars, info.monthCharLimit]
  );
  if (!r.changes) return quota(await infoFor(req.user));

  // keep the whole site under the provider's daily request limit
  if (!(await budgetTake(dayKey(now), reserved, c.dailyRequests))) {
    await db.run(`DELETE FROM cloud_jobs WHERE id = ?`, [id]);
    return fail(res, 503, "capacity", "Cloud voices are at full capacity for today. Try again tomorrow, or use On device (unlimited).", { cloud: await infoFor(req.user) });
  }
  res.json({ jobId: id, pieces, chunkChars: c.chunkChars, cloud: await infoFor(req.user) });
});

// ------------------------------------------------------------------------------------------------ speech (one piece)
function describeUpstream(status, cloning) {
  if (status === 401 || status === 403 || status === 402) return { http: 503, code: "unavailable", error: "Cloud voices are temporarily unavailable. Please try again later, or use On device." };
  if (status === 404) return cloning
    ? { http: 422, code: "cloning_unavailable", error: "Cloud voice cloning isn’t available right now. Try a built-in voice, or clone on device." }
    : { http: 503, code: "unavailable", error: "Cloud voices are temporarily unavailable. Please try again later, or use On device." };
  if (status === 400 || status === 422) return { http: 400, code: "rejected", error: cloning ? "The cloud voice couldn’t use this sample or text. Try a cleaner sample, or different wording." : "The cloud voice couldn’t process this text. Try different wording or a shorter piece." };
  if (status === 413) return { http: 413, code: "too_big", error: "That piece was too large for the cloud voice." };
  if (status === 429) return { http: 429, code: "busy", error: "Cloud voices are busy right now. Retrying…" };
  return { http: 502, code: "upstream", error: "The cloud voice had a problem. Retrying…" };
}

router.post("/speech", async (req, res) => {
  const c = cloudSettings();
  if (!c.launched) return fail(res, 503, "coming_soon", "Cloud voices are coming very soon.");
  if (!c.configured) return fail(res, 503, "unavailable", "Cloud voices aren’t available right now.");
  const now = Date.now();
  const jobId = String(req.body?.jobId || "");
  const text = typeof req.body?.text === "string" ? req.body.text.replace(/\u0000/g, "").trim() : "";
  if (!jobId || !text) return fail(res, 400, "bad_request", "Nothing to say.");
  if (text.length > Math.max(c.chunkChars * 2, 400)) return fail(res, 400, "too_big", "That piece is too long.");

  const job = await db.get(`SELECT * FROM cloud_jobs WHERE id = ? AND user_id = ?`, [jobId, req.user.id]);
  if (!job) return fail(res, 404, "no_job", "This generation wasn’t found. Please start again.");
  if (job.status !== "open" || job.created_at < now - JOB_TTL) return fail(res, 409, "job_closed", "This generation has ended. Please start again.");
  if (!planInfo(req.user).active) return fail(res, 403, "plan_required", "Your plan isn’t active.");

  // a generation may only speak as much text as it declared (a few characters of tolerance)
  const claimed = await db.run(`UPDATE cloud_jobs SET chars_used = chars_used + ? WHERE id = ? AND status = 'open' AND chars_used + ? <= chars + MAX(5, chars / 50)`, [text.length, jobId, text.length]);
  if (!claimed.changes) return fail(res, 403, "job_limit", "That is more text than this generation was started with.");
  const refund = () => db.run(`UPDATE cloud_jobs SET chars_used = MAX(0, chars_used - ?) WHERE id = ?`, [text.length, jobId]);

  if (!(await budgetTake(minKey(now), 1, c.perMinute))) {
    await refund();
    const wait = Math.max(2, 61 - Math.floor((now % 60000) / 1000));
    res.set("Retry-After", String(wait));
    return fail(res, 429, "busy", "Cloud voices are busy right now. Retrying…", { retryAfter: wait });
  }
  await db.run(`UPDATE cloud_jobs SET calls = calls + 1 WHERE id = ?`, [jobId]);

  const voiceIdx = job.voice ? Math.max(0, Number(String(job.voice).slice(1)) || 0) : 0;
  const upstreamBody = { model: c.model, input: text, response_format: "mp3", session_id: jobId, user: "u_" + crypto.createHash("sha256").update(req.user.id).digest("hex").slice(0, 20) };
  if (job.style) upstreamBody.instructions = job.style;
  if (job.reference) {
    upstreamBody.input_references = [{ type: "input_audio", input_audio: { data: job.reference, format: "wav" } }];
    if (job.reference_text) upstreamBody.input_references.push({ type: "text", text: job.reference_text });
  } else {
    upstreamBody.voice = (c.voices[voiceIdx] || c.voices[0]).id;
  }

  const cloning = !!job.reference;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), c.timeoutMs);
  let upstream;
  try {
    upstream = await fetch(`${c.baseUrl}/audio/speech`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json", "HTTP-Referer": baseUrl(), "X-Title": "KUKU Labs" },
      body: JSON.stringify(upstreamBody),
      signal: ac.signal,
    });
    if (!upstream.ok) {
      console.error(`[cloud] provider answered ${upstream.status}: ${redact((await upstream.text().catch(() => "")).slice(0, 200), c.key)}`); // never the key, never the text
      await refund();
      const d = describeUpstream(upstream.status, cloning);
      const retryAfter = Number(upstream.headers.get("retry-after")) || 0;
      if (retryAfter) res.set("Retry-After", String(Math.min(60, retryAfter)));
      return fail(res, d.http, d.code, d.error, retryAfter ? { retryAfter: Math.min(60, retryAfter) } : {});
    }
    const audio = Buffer.from(await upstream.arrayBuffer());
    if (!audio.length || audio.length > MAX_AUDIO_BYTES) {
      await refund();
      return fail(res, 502, "upstream", "The cloud voice returned something unusable. Retrying…");
    }
    await db.run(`UPDATE cloud_jobs SET chunks_ok = chunks_ok + 1 WHERE id = ?`, [jobId]);
    const type = String(upstream.headers.get("content-type") || "");
    res.status(200).set({ "Content-Type": /^audio\//.test(type) ? type : "audio/mpeg", "Cache-Control": "no-store", "X-Chunk-Index": String(Number(req.body?.index) || 0) }).end(audio);
  } catch (err) {
    await refund();
    if (err && err.name === "AbortError") return fail(res, 504, "timeout", "The cloud voice took too long on that piece. Retrying with a shorter piece…");
    console.error("[cloud] request failed:", err && err.message ? redact(String(err.message).slice(0, 120), c.key) : "unknown");
    return fail(res, 502, "network", "Couldn’t reach the cloud voice. Retrying…");
  } finally {
    clearTimeout(timer);
  }
});

// ------------------------------------------------------------------------------------------------ finish
router.post("/finish", async (req, res) => {
  const jobId = String(req.body?.jobId || "");
  const ok = req.body?.outcome === "done";
  const job = jobId ? await db.get(`SELECT * FROM cloud_jobs WHERE id = ? AND user_id = ?`, [jobId, req.user.id]) : null;
  if (job && job.status === "open") {
    // Only a complete result keeps the generation; anything else gives it back. Either way the voice sample is erased now.
    const complete = ok && job.chunks_ok > 0;
    await db.run(`UPDATE cloud_jobs SET status = ?, finished_at = ?, reference = NULL, reference_text = NULL WHERE id = ? AND status = 'open'`, [complete ? "done" : "refunded", Date.now(), jobId]);
    await budgetGive(dayKey(job.created_at), Math.max(0, job.reserved - job.calls));
  }
  res.json({ ok: true, cloud: await infoFor(req.user) });
});

module.exports = router;
module.exports.usageFor = usageFor;
