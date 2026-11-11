// server/utils/stripe.js — Stripe subscriptions (and the older one-time payments) → automatic plan activation.
//
// A payment switches a plan on in ONE all-or-nothing database step (record the payment, extend the plan, write the audit
// trail), and the payments table's primary key (the Checkout Session id) makes it happen once, however many times Stripe
// repeats its message or two arrive at the same moment.
const crypto = require("crypto");
const Events = require("./events");
const Stripe = require("stripe");
const db = require("../db");
const { stripeSettings, addMonths, baseUrl, PLANS, SUB_GRACE_MS } = require("./config");
const Affiliate = require("./affiliate");
const Coupons = require("./coupons");

const APP_TAG = "kuku-labs"; // stamped on every session we create, so we never act on someone else's payments in a shared account

let cached = { key: null, client: null };
/** One client per key, made lazily, never from a hard-coded key. Uses fetch so it behaves the same on Netlify and in tests. */
function stripeClient() {
  const { key } = stripeSettings();
  if (!key) return null;
  if (cached.key !== key) {
    cached = { key, client: new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 2, appInfo: { name: "KUKU Labs", url: baseUrl() } }) };
  }
  return cached.client;
}

/** A label that tags our Checkout sessions in the Stripe Dashboard: a name plus 8 random letters. */
function newIntegrationId(planKey = "monthly") {
  const letters = Array.from(crypto.randomBytes(8), (b) => "abcdefghijklmnopqrstuvwxyz"[b % 26]).join("");
  return `kuku-${planKey}-plan-${letters}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Two payments for the same account arriving together briefly queue for the database: try again a few times. */
async function withRetry(fn) {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); } catch (e) {
      if (attempt >= 6 || !/busy|locked/i.test(String(e && e.message))) throw e;
      await sleep(40 * 2 ** attempt + Math.random() * 40);
    }
  }
}

const piOf = (v) => (typeof v === "string" ? v : v && v.id) || null;

/**
 * (An older, one-time payment.) Switches the plan on for a paid Checkout Session. Safe to call any number of times.
 * Returns { status: "fulfilled" | "already" | "orphan" | "unpaid" | "ignored", expiresAt? }.
 */
async function fulfillPaymentSession(session) {
  if (!session || session.object !== "checkout.session" || session.mode !== "payment") return { status: "ignored" };
  if (!session.metadata || session.metadata.app !== APP_TAG) return { status: "ignored" }; // not one of ours
  if (session.payment_status === "unpaid") return { status: "unpaid" }; // a delayed payment method that hasn't come through yet
  // What was bought is decided by OUR plan list, never by numbers inside the message: the length comes from the plan, and the amount
  // actually paid must match the plan's price. If it doesn't (a Price in Stripe pointed at the wrong plan, a wrong currency...) nothing
  // is switched on by itself: the payment is recorded as "review" and you decide (the admin page lists it).
  const plan = Object.prototype.hasOwnProperty.call(PLANS, session.metadata.plan) ? PLANS[session.metadata.plan] : null;
  const paidCents = session.amount_subtotal != null ? session.amount_subtotal : session.amount_total; // before tax, so Stripe Tax can be switched on later
  const looksRight = !!plan && paidCents === plan.amountCents && String(session.currency || "").toLowerCase() === plan.currency;
  const months = plan ? plan.months : 1;
  const userId = session.client_reference_id || session.metadata.user_id || null;
  const email = (session.customer_details && session.customer_details.email) || session.customer_email || null;

  return withRetry(() => db.transaction(async (tx) => {
    if (await tx.get(`SELECT session_id FROM payments WHERE session_id = ?`, [session.id])) return { status: "already" };
    const now = Date.now();
    const user = userId ? await tx.get(`SELECT * FROM users WHERE id = ?`, [userId]) : null;
    const base = [session.id, piOf(session.payment_intent), user ? user.id : null, email, session.amount_total == null ? null : session.amount_total, session.currency || null, months];
    if (!looksRight) { // paid, but not what the plan costs: keep the record, switch nothing on, and say so loudly
      await tx.run(`INSERT INTO payments (session_id, payment_intent, user_id, email, amount, currency, months, status, livemode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'review', ?, ?)`, [...base, session.livemode ? 1 : 0, now]);
      console.error(`[stripe] PAYMENT NEEDS REVIEW: ${session.id} paid ${paidCents} ${session.currency} for plan "${session.metadata.plan}", which doesn't match what that plan costs. Nothing was switched on. Check it in the Stripe Dashboard and, if it is fine, activate the plan by hand in the admin page.`);
      return { status: "review" };
    }
    if (!user) { // paid, but the account is gone: keep the record so you can see it (and refund it) in Stripe
      await tx.run(`INSERT INTO payments (session_id, payment_intent, user_id, email, amount, currency, months, status, livemode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'orphan', ?, ?)`, [...base, session.livemode ? 1 : 0, now]);
      return { status: "orphan" };
    }
    const before = Number(user.plan_expires_at) || 0;
    const after = addMonths(Math.max(now, before), months); // an active plan gets a month added to its end; an ended one starts now
    await tx.run(`INSERT INTO payments (session_id, payment_intent, user_id, email, amount, currency, months, status, livemode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?)`, [...base, session.livemode ? 1 : 0, now]);
    await tx.run(`UPDATE users SET plan_expires_at = ? WHERE id = ?`, [after, user.id]);
    await tx.run(`INSERT INTO activations (id, user_id, admin_email, action, months, expires_before, expires_after, created_at) VALUES (?, ?, 'stripe', 'stripe_payment', ?, ?, ?, ?)`, [crypto.randomUUID(), user.id, months, before, after, now]);
    return { status: "fulfilled", userId: user.id, expiresAt: after };
  }));
}

/** A full refund takes the month back off the plan. Partial refunds change nothing (the owner decides those). */
async function handleChargeRefunded(charge, { client } = {}) {
  const intent = piOf(charge && charge.payment_intent);
  if (!intent) return { status: "ignored" };
  if (!charge.refunded) return { status: "partial" };
  // a subscription payment is recorded under its invoice's id: if it wasn't stored with its payment intent, ask Stripe which invoice this paid
  let invoiceId = null;
  if (client && client.invoicePayments) {
    try {
      const l = await client.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: intent }, status: "paid", limit: 1 });
      invoiceId = piOf(l && l.data && l.data[0] && l.data[0].invoice);
    } catch (e) { /* no permission to look: the owner can take the time back by hand */ }
  }
  return withRetry(() => db.transaction(async (tx) => {
    let pay = await tx.get(`SELECT * FROM payments WHERE payment_intent = ?`, [intent]);
    if (!pay && invoiceId) pay = await tx.get(`SELECT * FROM payments WHERE session_id = ?`, [invoiceId]);
    if (!pay) return { status: "unknown" };
    if (pay.status !== "paid") return { status: pay.status === "refunded" ? "already" : "ignored" };
    const now = Date.now();
    await tx.run(`UPDATE payments SET status = 'refunded', refunded_at = ? WHERE session_id = ? AND status = 'paid'`, [now, pay.session_id]);
    await Affiliate.reverseForInvoiceTx(tx, pay.session_id, now); // a refunded sale earns nothing
    const user = pay.user_id ? await tx.get(`SELECT * FROM users WHERE id = ?`, [pay.user_id]) : null;
    if (!user) return { status: "refunded" };
    const before = Number(user.plan_expires_at) || 0;
    const after = addMonths(before, -pay.months); // may land in the past: the plan simply ends
    await tx.run(`UPDATE users SET plan_expires_at = ? WHERE id = ?`, [after, user.id]);
    await tx.run(`INSERT INTO activations (id, user_id, admin_email, action, months, expires_before, expires_after, created_at) VALUES (?, ?, 'stripe', 'stripe_refund', ?, ?, ?, ?)`, [crypto.randomUUID(), user.id, -pay.months, before, after, now]);
    return { status: "refunded", userId: user.id, expiresAt: after };
  }));
}

// ------------------------------------------------------------------------------------------------ subscriptions
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const msOf = (sec) => (sec ? Number(sec) * 1000 : null);

/** Which subscription an invoice belongs to (current and older API shapes). */
const subIdOfInvoice = (inv) => piOf((inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.subscription) || inv.subscription);
const subMetaOfInvoice = (inv) => (inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.metadata) || (inv.subscription_details && inv.subscription_details.metadata) || {};
const intentOfInvoice = (inv) => {
  const direct = piOf(inv.payment_intent);
  if (direct) return direct;
  const first = inv.payments && inv.payments.data && inv.payments.data[0];
  return piOf(first && first.payment && first.payment.payment_intent);
};
const periodEndOfInvoice = (inv) => { const l = inv.lines && inv.lines.data && inv.lines.data[0]; return msOf(l && l.period && l.period.end); };
const periodEndOfSub = (sub) => msOf((sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end) || sub.current_period_end);

async function userForSubscription(tx, { userId, subId, customerId }) {
  let u = userId ? await tx.get(`SELECT * FROM users WHERE id = ?`, [userId]) : null;
  if (!u && subId) u = await tx.get(`SELECT * FROM users WHERE stripe_subscription_id = ?`, [subId]);
  if (!u && customerId) u = await tx.get(`SELECT * FROM users WHERE stripe_customer_id = ?`, [customerId]);
  return u || null;
}
const audit = (tx, userId, action, months, before, after) => tx.run(`INSERT INTO activations (id, user_id, admin_email, action, months, expires_before, expires_after, created_at) VALUES (?, ?, 'stripe', ?, ?, ?, ?, ?)`, [crypto.randomUUID(), userId, action, months, before, after, Date.now()]);

/** The checkout finished: remember whose subscription this is. (The plan itself is switched on by the PAID INVOICE, below.) */
async function linkCheckoutSession(session) {
  if (!session || session.object !== "checkout.session" || session.mode !== "subscription") return { status: "ignored" };
  if (!session.metadata || session.metadata.app !== APP_TAG) return { status: "ignored" };
  const userId = session.client_reference_id || session.metadata.user_id || null;
  if (!userId) return { status: "ignored" };
  const plan = has(PLANS, session.metadata.plan) ? session.metadata.plan : null;
  await withRetry(() => db.run(`UPDATE users SET stripe_customer_id = COALESCE(?, stripe_customer_id), stripe_subscription_id = COALESCE(?, stripe_subscription_id), sub_plan = COALESCE(?, sub_plan), sub_status = CASE WHEN ? = 'paid' THEN 'active' ELSE COALESCE(sub_status, 'incomplete') END WHERE id = ?`, [piOf(session.customer), piOf(session.subscription), plan, session.payment_status, userId]));
  return { status: "linked" };
}

/**
 * A subscription invoice was PAID (the first one, and every renewal): add the period to the plan, once per invoice (the invoice id is the
 * payments table's key, so Stripe repeating itself never adds it twice). As with a one-time payment, the amount actually paid must match the plan.
 */
async function fulfillInvoice(invoice, { client } = {}) {
  if (!invoice || invoice.object !== "invoice") return { status: "ignored" };
  const subId = subIdOfInvoice(invoice);
  if (!subId) return { status: "ignored" }; // not a subscription invoice
  let meta = subMetaOfInvoice(invoice);
  if (meta.app !== APP_TAG && client) { try { meta = (await client.subscriptions.retrieve(subId)).metadata || {}; } catch (e) { /* no permission: treated as not ours */ } }
  if (meta.app !== APP_TAG) return { status: "ignored" }; // not one of ours
  // a $0 invoice counts only when it comes from one of the owner's coupons (a free plan); anything else free is not a payment
  if (invoice.status !== "paid" || !(invoice.amount_paid > 0 || (invoice.amount_paid === 0 && meta.owner_coupon))) return { status: "ignored" };
  const plan = has(PLANS, meta.plan) ? PLANS[meta.plan] : null;
  const paidCents = invoice.subtotal != null ? invoice.subtotal : invoice.amount_paid; // before tax, so Stripe Tax can be switched on later
  // the price the subscription was made at (written on it by our checkout); older subscriptions: the built-in price
  const signedUp = Number(meta.price_cents);
  const expected = Number.isInteger(signedUp) && signedUp >= 100 ? signedUp : plan ? plan.amountCents : NaN;
  const looksRight = !!plan && paidCents === expected && String(invoice.currency || "").toLowerCase() === plan.currency;
  const months = plan ? plan.months : 1;
  const customerId = piOf(invoice.customer);
  const email = invoice.customer_email || null;
  const first = invoice.billing_reason === "subscription_create";

  const result = await withRetry(() => db.transaction(async (tx) => {
    if (await tx.get(`SELECT session_id FROM payments WHERE session_id = ?`, [invoice.id])) return { status: "already" };
    const now = Date.now();
    const user = await userForSubscription(tx, { userId: meta.user_id, subId, customerId });
    const base = [invoice.id, intentOfInvoice(invoice), user ? user.id : null, email, invoice.amount_paid, invoice.currency || null, months];
    const tail = [invoice.livemode ? 1 : 0, now];
    if (!looksRight) {
      await tx.run(`INSERT INTO payments (session_id, payment_intent, user_id, email, amount, currency, months, status, livemode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'review', ?, ?)`, [...base, ...tail]);
      console.error(`[stripe] PAYMENT NEEDS REVIEW: invoice ${invoice.id} paid ${paidCents} ${invoice.currency} for plan "${meta.plan}", which doesn't match what that plan costs. Nothing was switched on. Check it in the Stripe Dashboard and, if it is fine, activate the plan by hand in the admin page.`);
      return { status: "review" };
    }
    if (!user) {
      await tx.run(`INSERT INTO payments (session_id, payment_intent, user_id, email, amount, currency, months, status, livemode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'orphan', ?, ?)`, [...base, ...tail]);
      return { status: "orphan" };
    }
    const before = Number(user.plan_expires_at) || 0;
    // to the same date next month: a renewal (paid a little after the old date) continues from that date; a new plan starts now (or at the
    // end of time already given)
    const after = addMonths(!first && before > now - SUB_GRACE_MS ? before : Math.max(now, before), months);
    await tx.run(`INSERT INTO payments (session_id, payment_intent, user_id, email, amount, currency, months, status, livemode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?)`, [...base, ...tail]);
    await tx.run(`UPDATE users SET plan_expires_at = ?, stripe_customer_id = COALESCE(?, stripe_customer_id), stripe_subscription_id = ?, sub_status = 'active', sub_plan = ?, sub_renews_at = COALESCE(?, sub_renews_at) WHERE id = ?`, [after, customerId, subId, plan.key, periodEndOfInvoice(invoice), user.id]);
    await audit(tx, user.id, first ? "stripe_payment" : "stripe_renewal", months, before, after);
    const credit = await Affiliate.creditInTx(tx, { invoice, user, meta, first, now }); // the referrer earns, in the same all-or-nothing step
    if (first && meta.owner_coupon) await Coupons.countUseTx(tx, meta.owner_coupon, user.id); // one more person used the owner's coupon (each person once)
    return { status: "fulfilled", userId: user.id, expiresAt: after, renewal: !first, affiliate: credit && credit.status };
  }));
  // the plan is on: record the sale (once per invoice, whichever of the webhook or the "did it go through?" check got here first)
  if (result && result.status === "fulfilled") await Events.purchase({ invoice, userId: result.userId, planKey: plan.key, renewal: result.renewal, coupon: meta.owner_coupon ? "owner_coupon" : meta.affiliate_id ? "referral" : "", affiliate: !!meta.affiliate_id });
  return result;
}

/** A renewal payment failed: mark it (Stripe retries and emails the customer). The plan is not cut: it simply isn't extended. */
async function markPaymentFailed(invoice) {
  const subId = invoice && subIdOfInvoice(invoice);
  if (!subId || subMetaOfInvoice(invoice).app !== APP_TAG) return { status: "ignored" };
  const r = await withRetry(() => db.run(`UPDATE users SET sub_status = 'past_due' WHERE stripe_subscription_id = ?`, [subId]));
  return { status: "past_due", changed: r && r.rowsAffected };
}

/** The subscription changed in Stripe (set to end, resumed, past due...): keep our copy of its state. */
async function syncSubscription(sub) {
  if (!sub || sub.object !== "subscription") return { status: "ignored" };
  if (["canceled", "incomplete_expired"].includes(sub.status)) return endSubscription(sub);
  return withRetry(() => db.transaction(async (tx) => {
    const meta = sub.metadata || {};
    const user = await userForSubscription(tx, { userId: meta.app === APP_TAG ? meta.user_id : null, subId: sub.id, customerId: null });
    if (!user) return { status: "ignored" };
    if (user.stripe_subscription_id && user.stripe_subscription_id !== sub.id) return { status: "other" }; // an older subscription: not the current one
    const ending = !!(sub.cancel_at_period_end || sub.cancel_at);
    await tx.run(`UPDATE users SET stripe_subscription_id = ?, stripe_customer_id = COALESCE(?, stripe_customer_id), sub_status = ?, sub_cancel_at_period_end = ?, sub_renews_at = COALESCE(?, sub_renews_at), sub_plan = COALESCE(?, sub_plan) WHERE id = ?`, [sub.id, piOf(sub.customer), sub.status, ending ? 1 : 0, periodEndOfSub(sub), has(PLANS, meta.plan) ? meta.plan : null, user.id]);
    return { status: "synced", cancelAtPeriodEnd: ending };
  }));
}

/** The subscription has ENDED (cancelled and the paid period is over, or cancelled at once): access stops now. */
async function endSubscription(sub) {
  const result = await withRetry(() => db.transaction(async (tx) => {
    const meta = sub.metadata || {};
    const user = await userForSubscription(tx, { userId: meta.app === APP_TAG ? meta.user_id : null, subId: sub.id, customerId: null });
    if (!user) return { status: "ignored" };
    if (user.stripe_subscription_id && user.stripe_subscription_id !== sub.id) return { status: "other" };
    const now = Date.now(), before = Number(user.plan_expires_at) || 0;
    const endedAt = msOf(sub.ended_at) || now;
    const after = Math.min(before, endedAt);
    await tx.run(`UPDATE users SET sub_status = 'canceled', sub_cancel_at_period_end = 0, plan_expires_at = ? WHERE id = ?`, [after, user.id]);
    if (after !== before) await audit(tx, user.id, "stripe_cancel", 0, before, after);
    return { status: "ended", userId: user.id, expiresAt: after };
  }));
  if (result && result.status === "ended") {
    const reason = sub.cancellation_details && (sub.cancellation_details.feedback || sub.cancellation_details.reason);
    await Events.subscriptionCancelled({ subId: sub.id, userId: result.userId, startedAt: msOf(sub.start_date || sub.created), reason });
  }
  return result;
}

/** What the Stripe checkout page looks like: your logo, black and white. Only when the site is on https (Stripe fetches the images). */
function brandingSettings(base) {
  if (!/^https:\/\//.test(String(base || ""))) return null;
  return {
    display_name: "KUKU Labs",
    logo: { type: "url", url: `${base}/assets/brand/kuku-logo.png` },
    icon: { type: "url", url: `${base}/assets/brand/kuku-icon.png` },
    background_color: "#ffffff",
    button_color: "#1d1d1f",
    border_style: "pill",
    font_family: "inter",
  };
}

module.exports = { APP_TAG, stripeClient, newIntegrationId, fulfillPaymentSession, linkCheckoutSession, fulfillInvoice, markPaymentFailed, syncSubscription, endSubscription, handleChargeRefunded, brandingSettings, piOf };
