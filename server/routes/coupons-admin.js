// server/routes/coupons-admin.js — the owner's own coupon codes (admins only). See server/utils/coupons.js.
//
//   GET  /api/admin/coupons             every coupon, with how many people have used it
//   POST /api/admin/coupons             make one: { code?, plan, priceCents, duration, months?, maxUses?, expiresAt?, note? }
//   POST /api/admin/coupons/:id/delete  delete it here and in Stripe: it stops working at once
const express = require("express");
const { requireAdmin } = require("../utils/guards");
const { stripeSettings } = require("../utils/config");
const { stripeClient } = require("../utils/stripe");
const C = require("../utils/coupons");

const router = express.Router();
router.use(requireAdmin);
const ID = /^[A-Za-z0-9-]{8,64}$/;
const shape = (r) => ({
  id: r.id, code: r.code, plan: r.plan, priceCents: Number(r.price_cents), duration: r.duration, months: r.months == null ? null : Number(r.months),
  maxUses: r.max_uses == null ? null : Number(r.max_uses), uses: Number(r.uses), expiresAt: r.expires_at == null ? null : Number(r.expires_at),
  mode: r.mode, note: r.note, cardRequired: C.needsCard(r), createdAt: Number(r.created_at), createdBy: r.created_by, text: C.describe(r).text, unusable: C.unusable(r),
});

router.get("/", async (req, res) => {
  const s = stripeSettings();
  res.set("Cache-Control", "no-store").json({ coupons: (await C.list()).map(shape), payments: !!(s.enabled && stripeClient()), mode: s.mode || null });
});

router.post("/", async (req, res) => {
  const client = stripeClient();
  if (!client || !stripeSettings().enabled) return res.status(503).json({ error: "Online payment isn’t set up, so coupons can’t be made. (To give someone a plan for free, use “Activate 1 month” above.)" });
  try { res.json({ coupon: shape(await C.create(client, req.body, req.user.email)) }); }
  catch (e) { if (e instanceof C.CouponError) return res.status(e.status).json({ error: e.message }); throw e; }
});

router.post("/:id/delete", async (req, res) => {
  if (!ID.test(req.params.id)) return res.status(400).json({ error: "Unknown coupon." });
  try { const r = await C.remove(stripeClient(), req.params.id); if (!r) return res.status(404).json({ error: "That coupon no longer exists." }); res.json({ ok: true }); }
  catch (e) { if (e instanceof C.CouponError) return res.status(e.status).json({ error: e.message }); throw e; }
});

module.exports = router;
