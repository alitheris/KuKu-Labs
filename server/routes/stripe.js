// server/routes/stripe.js — pay for the Basic plan (monthly or yearly) with Stripe Checkout; the plan switches on by itself.
//
//   POST /api/stripe/checkout  → creates a Stripe Checkout Session and returns its address (the browser goes there to pay)
//   POST /api/stripe/webhook   → Stripe tells us the payment succeeded. THIS is what switches the plan on. The signature is
//                                verified first; without a valid one nothing happens.
//   POST /api/stripe/sync      → the page you land on after paying asks "did it go through?". It only asks Stripe and runs
//                                the same once-only fulfillment, so a slow or missing webhook never leaves a customer waiting.
//
// The price and length are set HERE, on the server. The browser can only name a plan ("monthly" or "yearly"); it can't change what it costs.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { stripeSettings, planInfo, addMonths, baseUrl, PLANS, MAX_MONTHS_AHEAD } = require("../utils/config");
const { stripeClient, newIntegrationId, fulfillCheckoutSession, handleChargeRefunded, APP_TAG } = require("../utils/stripe");

const router = express.Router();
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,250}$/;
const fail = (res, status, code, error) => res.status(status).json({ code, error });
const safeLog = (...a) => console.error(...a.map((x) => String(x).replace(/[sr]k_(live|test)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+/g, "[secret]").slice(0, 240)));

// ------------------------------------------------------------------------------------------------ start a payment
router.post("/checkout", requireAuth, async (req, res) => {
  const s = stripeSettings();
  const client = stripeClient();
  if (!s.enabled || !client) return fail(res, 503, "unavailable", "Online payment isn’t available yet. Please contact us to activate your plan.");
  const key = String(req.body?.plan || "monthly");
  if (!Object.prototype.hasOwnProperty.call(PLANS, key)) return fail(res, 400, "bad_plan", "That plan can’t be bought yet."); // e.g. Pro: coming soon
  const plan = PLANS[key];
  const user = req.user;
  const end = Number(user.plan_expires_at) || 0;
  if (addMonths(Math.max(Date.now(), end), plan.months) > addMonths(Date.now(), MAX_MONTHS_AHEAD)) {
    return fail(res, 409, "enough", "You already have a lot of plan time, so buying this now would take you more than two years ahead. Come back when it’s running lower.");
  }
  const base = baseUrl(req);
  const priceId = s.priceIds[plan.key];
  const item = priceId
    ? { price: priceId, quantity: 1 }
    : { price_data: { currency: plan.currency, unit_amount: plan.amountCents, product_data: { name: plan.name, description: plan.description } }, quantity: 1 };
  try {
    const session = await client.checkout.sessions.create({
      mode: "payment",
      line_items: [item],
      client_reference_id: user.id,
      customer_email: user.email,
      success_url: `${base}/#/account?paid=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/#/account?canceled=1`,
      metadata: { app: APP_TAG, user_id: user.id, plan: plan.key, months: String(plan.months) },
      payment_intent_data: { description: plan.name, receipt_email: user.email, metadata: { app: APP_TAG, user_id: user.id } },
      integration_identifier: newIntegrationId(plan.key),
    });
    res.json({ url: session.url });
  } catch (e) {
    safeLog("[stripe] couldn't create a checkout session:", e && (e.type || e.name), e && e.message);
    fail(res, 502, "stripe", "We couldn’t start the checkout. Please try again in a moment.");
  }
});

// ------------------------------------------------------------------------------------------------ the return page asks
router.post("/sync", requireAuth, async (req, res) => {
  const client = stripeClient();
  const id = String(req.body?.sessionId || "");
  if (!client || !stripeSettings().enabled) return fail(res, 503, "unavailable", "Online payment isn’t available.");
  if (!SESSION_ID.test(id)) return fail(res, 400, "bad_request", "That payment reference isn’t valid.");
  try {
    const session = await client.checkout.sessions.retrieve(id);
    if (session.client_reference_id !== req.user.id) return fail(res, 403, "not_yours", "That payment belongs to a different account."); // nobody can claim someone else's payment
    const result = await fulfillCheckoutSession(session);
    const user = await db.get(`SELECT * FROM users WHERE id = ?`, [req.user.id]);
    res.json({ status: result.status, plan: planInfo(user) });
  } catch (e) {
    safeLog("[stripe] couldn't check a payment:", e && (e.type || e.name), e && e.message);
    fail(res, 502, "stripe", "We couldn’t check that payment just now.");
  }
});

// ------------------------------------------------------------------------------------------------ Stripe tells us
/** Mounted in app.js BEFORE the JSON parser: the signature is computed over the exact bytes Stripe sent. */
async function webhook(req, res) {
  const s = stripeSettings();
  const client = stripeClient();
  if (!client || !s.webhookSecret) return res.status(503).send("Payments aren't set up.");
  let event;
  try {
    event = client.webhooks.constructEvent(req.body, req.headers["stripe-signature"], s.webhookSecret);
  } catch (e) {
    safeLog("[stripe] rejected a webhook with a bad signature");
    return res.status(400).send("Bad signature.");
  }
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const r = await fulfillCheckoutSession(event.data.object); // only acts when payment_status isn't "unpaid"
        console.log(`[stripe] ${event.type} → ${r.status}`);
        break;
      }
      case "checkout.session.async_payment_failed":
        console.log("[stripe] a delayed payment failed: no plan was switched on");
        break;
      case "charge.refunded": {
        const r = await handleChargeRefunded(event.data.object);
        console.log(`[stripe] charge.refunded → ${r.status}`);
        break;
      }
      case "charge.dispute.created":
        console.error("[stripe] A PAYMENT WAS DISPUTED: check the Stripe Dashboard (Disputes). The plan was not changed automatically.");
        break;
      default:
        break; // any other event: nothing to do
    }
    res.json({ received: true });
  } catch (e) {
    safeLog("[stripe] couldn't process a webhook (Stripe will try again):", e && e.message);
    res.status(500).json({ error: "retry" }); // anything but 2xx makes Stripe resend it, for up to three days
  }
}

module.exports = { router, webhook };
