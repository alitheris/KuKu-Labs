// server/routes/events.js — the browser reports funnel events; the admin page reads the funnel.
//
//   POST /api/events            → { events: [{ name, params, page }] } (up to 20). Open to visitors: no account is needed to be counted.
//   GET  /api/admin/funnel      → the seven funnel steps for the last N days, and the N days before them (admins only)
//
// Only names and parameters on the allowlist (server/utils/events.js) are saved. The money events can't be sent from a browser at all.
const express = require("express");
const db = require("../db");
const E = require("../utils/events");
const { requireAdmin } = require("../utils/guards");

const publicRouter = express.Router();
publicRouter.post("/", async (req, res) => {
  const list = Array.isArray(req.body?.events) ? req.body.events.slice(0, 20) : [];
  let saved = 0;
  if (list.length) {
    const visitor = req.user ? null : await E.visitorKey(req);
    for (const ev of list) {
      const name = String(ev?.name || "");
      if (!E.SPEC[name] || E.SERVER_ONLY.has(name)) continue; // unknown, or one only the server may write
      let dedup = null;
      if (E.ONCE_PER_USER.has(name)) {
        if (!req.user) continue; // these belong to an account
        dedup = `${name}:${req.user.id}`;
      }
      if (await E.record(name, ev.params, { userId: req.user ? req.user.id : null, visitor, page: ev.page, dedup })) { saved++; continue; }
      // The server counted the sign-up the moment the account was made; the browser then adds the one thing only it knows: the page the
      // visit started on. (Added once, to that same row: never a second sign-up.)
      if (name === "sign_up" && dedup) {
        const entry = E.cleanParams(name, ev.params).entry_page;
        const row = entry ? await db.get(`SELECT id, params FROM events WHERE dedup_key = ?`, [dedup]) : null;
        let had = {};
        try { had = row ? JSON.parse(row.params || "{}") : {}; } catch (e) { had = {}; }
        if (row && !had.entry_page) await db.run(`UPDATE events SET params = ? WHERE id = ?`, [JSON.stringify({ ...had, entry_page: entry }), row.id]);
      }
    }
  }
  res.set("Cache-Control", "no-store").json({ ok: true, saved });
});

const admin = express.Router();
admin.use(requireAdmin);
admin.get("/", async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const now = Date.now(), span = days * 86400000;
  const [current, previous] = await Promise.all([E.funnel(now - span, now), E.funnel(now - 2 * span, now - span)]);
  res.set("Cache-Control", "no-store").json({ days, steps: current.map((s, i) => ({ ...s, previousPeople: previous[i].people })) });
});

module.exports = { publicRouter, admin };
