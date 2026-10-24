// server/routes/voices.js — the donated voices' samples.
//
// The recordings come from the Unmute voice donation project (kyutai/tts-voices, folder voice-donations, CC0). Most files are named after the
// people who donated them, so those names must never reach a page, a search result or an address on this site: a voice is known here only by an
// anonymous id, and THIS route (the only place that knows which file is which) sends the browser on to the recording, pinned to one commit.
const express = require("express");
const map = require("../data/donated-files.json");

const router = express.Router();
router.get("/donated/:id/sample", (req, res) => {
  const file = /^don-[0-9a-f]{8}$/.test(req.params.id) ? map.files[req.params.id] : null;
  if (!file) return res.status(404).json({ error: "Not found." });
  res.set("Cache-Control", "public, max-age=86400").redirect(302, `https://huggingface.co/${map.repo}/resolve/${map.rev}/${encodeURI(file)}`);
});

module.exports = router;
