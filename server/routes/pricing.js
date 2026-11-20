// server/routes/pricing.js — plan prices and the sale.
//
//   GET  /api/pricing                    (everyone) what the plans cost now, and the sale if one is on: the pages show it
//   GET  /api/admin/pricing              (admins) the same, plus the stored sale and whether payments are set up
//   POST /api/admin/pricing/price        (admins) { plan, cents | null } a plan's regular price for new subscribers (null: back to the built-in one)
//   POST /api/admin/pricing/sale         (admins) { percent, plans, duration, months?, endsAt?, label? } start a sale (replaces the one running)
//   POST /api/admin/pricing/sale/end     (admins) end the sale now
//   GET  /api/admin/pricing/promo        (admins) the offer pop-ups for free users
//   POST /api/admin/pricing/promo        (admins) { enabled, code, message, afterGeneration, onLimit, onPaidPages } save them
const express = require("express");
const { requireAdmin } = require("../utils/guards");
const { stripeSettings } = require("../utils/config");
const { stripeClient } = require("../utils/stripe");
const P = require("../utils/pricing");
const Promo = require("../utils/promo");

const publicRouter = express.Router();
publicRouter.get("/", async (req, res) => {
  res.set("Cache-Control", "public, max-age=60").json({ ...(await P.current()), promo: await Promo.publicPromo() }); // a minute: a new sale or price shows quickly
});

const admin = express.Router();
admin.use(requireAdmin);
const fail = (res, e) => { if (e instanceof P.PricingError) return res.status(e.status).json({ error: e.message }); throw e; };

admin.get("/", async (req, res) => {
  const s = stripeSettings();
  res.set("Cache-Control", "no-store").json({ ...(await P.current()), payments: !!(s.enabled && stripeClient()), mode: s.mode || null, limits: P.LIMITS });
});
admin.post("/price", async (req, res) => {
  try { await P.setPrice(String(req.body?.plan || ""), req.body?.cents); res.json(await P.current()); } catch (e) { fail(res, e); }
});
admin.post("/sale", async (req, res) => {
  const client = stripeClient();
  if (!client || !stripeSettings().enabled) return res.status(503).json({ error: "Online payment isn’t set up, so a sale can’t be started." });
  try { await P.startSale(client, req.body, req.user.email); res.json(await P.current()); } catch (e) { fail(res, e); }
});
admin.get("/promo", async (req, res) => res.set("Cache-Control", "no-store").json(await Promo.adminView()));
admin.post("/promo", async (req, res) => {
  try { res.json(await Promo.save(req.body)); } catch (e) { if (e instanceof Promo.PromoError) return res.status(e.status).json({ error: e.message }); throw e; }
});
admin.post("/sale/end", async (req, res) => {
  await P.endSale(stripeClient());
  res.json(await P.current());
});

module.exports = { publicRouter, admin };
