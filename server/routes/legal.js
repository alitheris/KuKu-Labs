// server/routes/legal.js — /privacy and /terms as real, server-rendered pages.
// (They must be real addresses, not "#/…" routes: Google's checker, search engines
// and anyone who shares the link all need a URL that returns the actual text.)
const express = require("express");
const { legalConfig } = require("../utils/config");
const { privacy, terms, affiliateTerms, credits } = require("../legal/content");
const { renderPage } = require("../legal/render");

const router = express.Router();

const page = (which) => (req, res) => {
  const cfg = legalConfig(req);
  const doc = which === "privacy" ? privacy(cfg) : which === "affiliate-terms" ? affiliateTerms(cfg) : which === "credits" ? credits(cfg) : terms(cfg);
  res
    .set("Content-Type", "text/html; charset=utf-8")
    .set("Cache-Control", "public, max-age=300")
    .send(renderPage(doc, which, cfg));
};

// Two addresses each: the public one, and the one Netlify's rewrite hands to the function.
router.get(["/privacy", "/api/legal/privacy"], page("privacy"));
router.get(["/terms", "/api/legal/terms"], page("terms"));
router.get(["/affiliate-terms", "/api/legal/affiliate-terms"], page("affiliate-terms"));
router.get(["/credits", "/api/legal/credits"], page("credits"));

module.exports = router;
