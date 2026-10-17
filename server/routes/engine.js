// server/routes/engine.js
//
// The VoiceForge inference worker is the code that actually drives the voice
// model. It is NOT a public static file: it's delivered per-request, and only
// to a signed-in account whose plan is active *right now*. When a plan expires,
// the next time the Studio opens the engine simply won't load.
//
// (The model itself runs on the visitor's own device, so no server-side check
// can make this literally unbreakable for a determined developer — this closes
// the casual routes: logged-out visitors, expired accounts, and anyone who just
// opens DevTools and removes an overlay.)

const express = require("express");
const { requireEngineAccess } = require("../utils/guards");
const workerSource = require("../engine/workerSource");
const { directives, toHeader } = require("../utils/csp");

const router = express.Router();

router.get("/worker.js", requireEngineAccess, (req, res) => {
  res
    .set("Content-Type", "application/javascript; charset=utf-8")
    // A worker runs under the policy in ITS OWN response, not the page's. This one
    // adds 'unsafe-eval' (needed by the tokenizer library) for the worker only.
    .set("Content-Security-Policy", toHeader(directives({ workerEval: true })))
    // the page that starts this worker is cross-origin isolated (see app.js), so the worker must say so too
    .set("Cross-Origin-Embedder-Policy", "credentialless")
    .set("Cache-Control", "private, no-store")
    .send(workerSource);
});

module.exports = router;
