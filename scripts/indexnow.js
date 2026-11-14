#!/usr/bin/env node
// scripts/indexnow.js — tells Bing (and through it ChatGPT search and Copilot), Yandex and other IndexNow engines that the pages changed.
// Runs after the build on Netlify, only for the production deploy. It never fails a deploy: any problem is printed and ignored.
const fs = require("fs");
const path = require("path");

const BASE = (process.env.APP_URL || process.env.URL || "https://kukulabs.online").trim().replace(/\/+$/, "");
const KEY = "7c4f1d9e2b6a48c3a5e0f8d1b2c3e4f5"; // the same key build-seo.js serves at /<key>.txt

(async () => {
  if (process.env.CONTEXT !== "production") return console.log("IndexNow: skipped (not a production deploy)");
  try {
    const sm = fs.readFileSync(path.join(__dirname, "..", "public", "sitemap.xml"), "utf8");
    const urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u.startsWith(BASE)).slice(0, 10000);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: new URL(BASE).host, key: KEY, keyLocation: `${BASE}/${KEY}.txt`, urlList: urls }),
    });
    clearTimeout(timer);
    console.log(`IndexNow: ${urls.length} URLs sent → HTTP ${r.status}`);
  } catch (e) {
    console.log("IndexNow: not sent (" + (e && e.message) + "). The deploy carries on.");
  }
})();
