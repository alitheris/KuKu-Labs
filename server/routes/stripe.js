// server/routes/stripe.js — subscribe to the Basic plan (monthly or yearly) with Stripe Checkout; it renews by itself until the person cancels.
//
//   POST /api/stripe/checkout  → creates a Stripe Checkout Session in subscription mode and returns its address (the browser goes there to pay)
//   POST /api/stripe/webhook   → Stripe tells us what happened: THIS is what switches the plan on (every PAID INVOICE adds one period, the first
//                                and every renewal), notes a failed renewal, and ends it when the subscription ends. The signature is verified
//                                first; without a valid one nothing happens.
//   POST /api/stripe/sync      → the page you land on after paying asks "did it go through?". It only asks Stripe and runs the same once-only
//                                handling, so a slow or missing webhook never leaves a customer waiting.
//   POST /api/stripe/cancel    → stop renewing: the plan stays on until the end of the period already paid for
//   POST /api/stripe/resume    → changed their mind before it ended: keep renewing
//
// The price and length are set HERE, on the server. The browser can only name a plan ("monthly" or "yearly"); it can't change what it costs.
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../utils/guards");
const { stripeSettings, planInfo, baseUrl, PLANS, subscriptionInfo } = require("../utils/config");
const S = require("../utils/stripe");
const A = require("../utils/affiliate");
const C = require("../utils/coupons");
const P = require("../utils/pricing");
const { stripeClient, newIntegrationId, APP_TAG } = S;

const router = express.Router();
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,250}$/;
const fail = (res, status, code, error) => res.status(status).json({ code, error });
const safeLog = (...a) => console.error(...a.map((x) => String(x).replace(/[sr]k_(live|test)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+/g, "[secret]").slice(0, 240)));
const freshUser = (id) => db.get(`SELECT * FROM users WHERE id = ?`, [id]);

// ------------------------------------------------------------------------------------------------ start a subscription
router.post("/checkout", requireAuth, async (req, res) => {
  const s = stripeSettings();
  const client = stripeClient();
  if (!s.enabled || !client) return fail(res, 503, "unavailable", "Online payment isn’t available yet. Please contact us to activate your plan.");
  const key = String(req.body?.plan || "monthly");
  if (!Object.prototype.hasOwnProperty.call(PLANS, key)) return fail(res, 400, "bad_plan", "That plan can’t be bought.");
  const plan = PLANS[key];
  const pro = plan.tier === "pro"; // Pro: coupon codes and referral discounts are for Basic; a sale can be for Pro too
  if (pro && req.body?.code) return fail(res, 400, "referral", "Codes are for the Basic plan. Remove the code to subscribe to Pro.");
  const user = await freshUser(req.user.id);
  const sub = subscriptionInfo(user);
  if (sub && sub.live) return fail(res, 409, "subscribed", sub.cancelAtPeriodEnd ? "Your subscription is set to end. You can keep it going from your Account page." : "You already have a subscription. You can manage it from your Account page.");
  const base = baseUrl(req);
  // the regular price is the owner's (admin page), else the built-in one. A Stripe Price set in the settings is used only while the
  // price is the built-in one: once the owner changes it, the checkout carries the new amount itself.
  const price = await P.basePrice(plan.key);
  const priceId = price === plan.amountCents ? s.priceIds[plan.key] : null;
  const item = priceId
    ? { price: priceId, quantity: 1 }
    : { price_data: { currency: plan.currency, unit_amount: price, recurring: { interval: plan.interval }, product_data: { name: plan.name } }, quantity: 1 };
  // A coupon code (typed) or a referral link (remembered by the browser) gives $2 off the FIRST payment, and tells every invoice of this subscription
  // who referred the buyer. Both are decided here, on the server: the browser only names a code.
  // The owner's own coupon codes come first: a custom price set in the admin page (it never pays an affiliate).
  const own = pro ? null : await C.byCode(req.body?.code);
  if (own) {
    const why = C.unusable(own);
    if (why) return fail(res, 400, "referral", why);
    if (own.plan !== plan.key) return fail(res, 400, "referral", `That code is for the ${own.plan} plan. Switch to ${own.plan === "yearly" ? "Yearly" : "Monthly"} to use it.`);
    if (await C.usedBy(own.id, user.id)) return fail(res, 400, "referral", "You’ve already used this code. Each code can be used once per person.");
  }
  let referral = null;
  if (!own && !pro) { try { referral = await A.resolveReferral(user, { code: req.body?.code, ref: req.body?.ref }); } catch (e) { if (e instanceof A.ReferralError) return fail(res, 400, "referral", e.message); throw e; } }
  const meta = { app: APP_TAG, user_id: user.id, plan: plan.key, months: String(plan.months), price_cents: String(price) }; // (renewals are checked against this price)
  if (referral) { meta.affiliate_id = referral.affiliate.id; meta.affiliate_via = referral.via; }
  if (own) meta.owner_coupon = own.id;
  const params = {
    mode: "subscription",
    line_items: [item],
    client_reference_id: user.id,
    customer_email: user.email,
    success_url: `${base}/#/account?paid=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/#/account?canceled=1`,
    metadata: meta,
    subscription_data: { metadata: meta }, // reaches every invoice of this subscription, so a renewal knows whose plan it is
    submit_type: "subscribe",
    integration_identifier: newIntegrationId(plan.key),
  };
  if (own) {
    params.discounts = [{ coupon: own.stripe_coupon_id }];
    // a card is asked for unless the coupon is free and the owner chose "no card" (then Stripe only asks if something is ever due)
    params.payment_method_collection = C.needsCard(own) ? "always" : "if_required";
  }
  // a sale (admin page) is applied to everyone who doesn't use one of the owner's codes. With an affiliate's code or link the buyer gets
  // whichever is bigger (the sale or the affiliate discount), and the affiliate still earns. The server decides: the browser never names a discount.
  const sale = own ? null : await P.saleFor(plan.key); // a sale can be on Basic, Pro or both (the owner chooses in the admin page)
  const saleOff = sale ? price - P.salePrice(price, sale.percent) : 0;
  const saleCoupon = sale && (!referral || saleOff >= A.DISCOUNT_CENTS[plan.key]) ? sale.couponId : null;
  if (saleCoupon) params.discounts = [{ coupon: saleCoupon }];
  else if (referral) {
    try { params.discounts = [{ coupon: await A.referralCouponId(client, s.mode, plan.key) }]; } catch (e) {
      safeLog("[stripe] couldn't prepare the referral discount:", e && (e.type || e.name), e && e.message);
      return fail(res, 502, "discount", "We couldn’t apply the discount just now. You can try again, or remove the code to subscribe at the regular price.");
    }
  }
  const brand = S.brandingSettings(base);
  try {
    let session;
    try {
      session = await client.checkout.sessions.create(brand ? { ...params, branding_settings: brand } : params);
    } catch (e) {
      // the page's look is a nicety: if Stripe can't use the logo (unreachable image, older API...) the checkout still opens, in the account's own look
      if (brand && e && e.type === "StripeInvalidRequestError" && /brand|logo|icon|image|url/i.test(String(e.message))) {
        safeLog("[stripe] checkout branding was refused, opening the checkout without it:", e.message);
        session = await client.checkout.sessions.create(params);
      } else throw e;
    }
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
    let session;
    try { session = await client.checkout.sessions.retrieve(id, { expand: ["invoice"] }); } catch (e) { session = await client.checkout.sessions.retrieve(id); } // (no permission to read invoices: the webhook will do it)
    if (session.client_reference_id !== req.user.id) return fail(res, 403, "not_yours", "That payment belongs to a different account."); // nobody can claim someone else's payment
    let result;
    if (session.mode === "subscription") {
      result = await S.linkCheckoutSession(session);
      const inv = session.invoice && typeof session.invoice === "object" ? session.invoice : null;
      if (inv) { const r = await S.fulfillInvoice(inv, { client }); if (r.status !== "ignored") result = r; }
      if (result.status === "linked") result = { status: "waiting" };
    } else result = await S.fulfillPaymentSession(session);
    const user = await freshUser(req.user.id);
    res.json({ status: result.status, plan: planInfo(user) });
  } catch (e) {
    safeLog("[stripe] couldn't check a payment:", e && (e.type || e.name), e && e.message);
    fail(res, 502, "stripe", "We couldn’t check that payment just now.");
  }
});

// ------------------------------------------------------------------------------------------------ stop / keep renewing
async function setRenewal(req, res, stop) {
  const client = stripeClient();
  if (!client || !stripeSettings().enabled) return fail(res, 503, "unavailable", "Online payment isn’t available.");
  const user = await freshUser(req.user.id);
  if (!user || !user.stripe_subscription_id) return fail(res, 404, "no_subscription", "You don’t have a subscription to change.");
  try {
    const sub = await client.subscriptions.update(user.stripe_subscription_id, { cancel_at_period_end: stop });
    await S.syncSubscription(sub); // keeps our copy right (and, if it had already ended, ends the plan)
    const fresh = await freshUser(user.id);
    res.json({ subscription: subscriptionInfo(fresh), plan: planInfo(fresh) });
  } catch (e) {
    if (e && e.code === "resource_missing") { // it no longer exists in Stripe: it has ended
      await S.endSubscription({ id: user.stripe_subscription_id, metadata: { app: APP_TAG, user_id: user.id } });
      const fresh = await freshUser(user.id);
      return res.json({ subscription: subscriptionInfo(fresh), plan: planInfo(fresh) });
    }
    safeLog("[stripe] couldn't change a subscription:", e && (e.type || e.name), e && e.message);
    fail(res, 502, "stripe", "We couldn’t change your subscription just now. Please try again, or contact us and we’ll do it for you.");
  }
}
router.post("/cancel", requireAuth, (req, res) => setRenewal(req, res, true));
router.post("/resume", requireAuth, (req, res) => setRenewal(req, res, false));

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
    const obj = event.data.object;
    let r = null;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        r = obj && obj.mode === "subscription" ? await S.linkCheckoutSession(obj) : await S.fulfillPaymentSession(obj); // (a one-time payment from before subscriptions)
        break;
      case "invoice.paid":
      case "invoice.payment_succeeded":
        r = await S.fulfillInvoice(obj, { client }); // the first payment and every renewal
        break;
      case "invoice.payment_failed":
        r = await S.markPaymentFailed(obj);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
        r = await S.syncSubscription(obj);
        break;
      case "customer.subscription.deleted":
        r = await S.endSubscription(obj);
        break;
      case "charge.refunded":
        r = await S.handleChargeRefunded(obj, { client });
        break;
      case "checkout.session.async_payment_failed":
        console.log("[stripe] a delayed payment failed: no plan was switched on");
        break;
      case "charge.dispute.created":
        console.error("[stripe] A PAYMENT WAS DISPUTED: check the Stripe Dashboard (Disputes). The plan was not changed automatically.");
        break;
      default:
        break; // any other event: nothing to do
    }
    if (r) console.log(`[stripe] ${event.type} → ${r.status}`);
    res.json({ received: true });
  } catch (e) {
    safeLog("[stripe] couldn't process a webhook (Stripe will try again):", e && e.message);
    res.status(500).json({ error: "retry" }); // anything but 2xx makes Stripe resend it, for up to three days
  }
}

module.exports = { router, webhook };
