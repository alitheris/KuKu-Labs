// server/routes/guest.js — Text to Speech without an account (see server/utils/guest.js for how the allowance is counted).
//
//   GET  /api/guest          → what this visitor has left today
//   POST /api/guest/reserve  → before generating: one try of `chars` characters is taken (or refused, with the reason and the next step)
//   POST /api/guest/release  → the generation failed or was stopped: the try is given back
const express = require("express");
const G = require("../utils/guest");
const { GUEST, FREE_WEEKLY_CHARS } = require("../utils/config");

const router = express.Router();
const n = (x) => Number(x).toLocaleString("en-US");
const when = (ms) => { const h = Math.max(1, Math.ceil((ms - Date.now()) / 3600000)); return h >= 24 ? "tomorrow" : `in about ${h} hour${h === 1 ? "" : "s"}`; };

router.get("/", async (req, res) => res.set("Cache-Control", "no-store").json({ guest: await G.info(req) }));

router.post("/reserve", async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.user) return res.status(409).json({ code: "signed_in", error: "You’re signed in: your account’s allowance applies." });
  const chars = Math.round(Number(req.body?.chars));
  if (!Number.isFinite(chars) || chars < 1) return res.status(400).json({ code: "empty", error: "Write something to generate first." });
  if (chars > GUEST.maxChars) {
    return res.status(400).json({ code: "too_long", error: `Without an account one voiceover can be up to ${n(GUEST.maxChars)} characters. A free account gives you ${n(FREE_WEEKLY_CHARS)} characters a week.`, guest: await G.info(req) });
  }
  const r = await G.reserve(req, res, chars);
  const guest = await G.info(req, r.device);
  if (r.refused) {
    const back = guest.resetsAt ? ` They come back ${when(guest.resetsAt)}.` : "";
    return res.status(429).json({
      code: r.refused === "device" ? "guest_limit" : "address_limit",
      error: r.refused === "device"
        ? `You’ve used today’s ${GUEST.dailyGenerations} tries without an account.${back} A free account gives you ${n(FREE_WEEKLY_CHARS)} characters a week.`
        : `Too many tries without an account have come from your network today.${back} A free account gives you ${n(FREE_WEEKLY_CHARS)} characters a week.`,
      guest,
    });
  }
  res.json({ ok: true, id: r.id, guest });
});

router.post("/release", async (req, res) => {
  await G.release(req, req.body?.id);
  res.set("Cache-Control", "no-store").json({ ok: true, guest: await G.info(req) });
});

module.exports = router;
