#!/usr/bin/env node
// scripts/build-cloud-voices.js — `npm run build:cloud-voices`: refreshes scripts/data/cloud-voices.json, the snapshot of the premium cloud
// voice catalog that the public pages list (names, languages, descriptions, colours). Needs SPEECHIFY_API_KEY (in .env or the environment).
// Sample addresses are left out: samples play through this site (/api/cloud/voices/:id/sample).
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const Provider = require("../server/utils/cloud-provider");
const Catalog = require("../server/utils/cloud-catalog");

(async () => {
  if (!Provider.configured()) { console.error("SPEECHIFY_API_KEY isn't set: the snapshot was not changed."); process.exit(1); }
  const shaped = Catalog.shape(await Provider.listVoices());
  const keep = ["id", "name", "gender", "locale", "lang", "language", "accent", "region", "age", "style", "description", "featured", "gradient"];
  const voices = shaped.map((v) => Object.fromEntries(keep.map((k) => [k, v[k]])));
  const out = { note: "A snapshot of the premium cloud voice catalog, for the public pages (built by scripts/build-seo.js). Refresh with: npm run build:cloud-voices (needs SPEECHIFY_API_KEY). No sample addresses: samples play through /api/cloud/voices/:id/sample.", taken: new Date().toISOString().slice(0, 10), voices };
  fs.writeFileSync(path.join(__dirname, "data", "cloud-voices.json"), JSON.stringify(out));
  console.log(`cloud-voices.json: ${voices.length} voices`);
})().catch((e) => { console.error("The snapshot couldn’t be refreshed:", e.code || e.message); process.exit(1); });
