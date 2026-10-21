// server/utils/stripe.js — Stripe Checkout payments → automatic plan activation.
//
// A payment switches a plan on in ONE all-or-nothing database step (record the payment, extend the plan, write the audit
// trail), and the payments table's primary key (the Checkout Session id) makes it happen once, however many times Stripe
// repeats its message or two arrive at the same moment.
const crypto = require("crypto");
const Stripe = require("stripe");
const db = require("../db");
const { stripeSettings, addMonths, baseUrl, PLANS } = require("./config");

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
 * Switches the plan on for a paid Checkout Session. Safe to call any number of times, from the webhook or the return page.
 * Returns { status: "fulfilled" | "already" | "orphan" | "unpaid" | "ignored", expiresAt? }.
 */
async function fulfillCheckoutSession(session) {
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
async function handleChargeRefunded(charge) {
  const intent = piOf(charge && charge.payment_intent);
  if (!intent) return { status: "ignored" };
  if (!charge.refunded) return { status: "partial" };
  return withRetry(() => db.transaction(async (tx) => {
    const pay = await tx.get(`SELECT * FROM payments WHERE payment_intent = ?`, [intent]);
    if (!pay) return { status: "unknown" };
    if (pay.status !== "paid") return { status: pay.status === "refunded" ? "already" : "ignored" };
    const now = Date.now();
    await tx.run(`UPDATE payments SET status = 'refunded', refunded_at = ? WHERE session_id = ? AND status = 'paid'`, [now, pay.session_id]);
    const user = pay.user_id ? await tx.get(`SELECT * FROM users WHERE id = ?`, [pay.user_id]) : null;
    if (!user) return { status: "refunded" };
    const before = Number(user.plan_expires_at) || 0;
    const after = addMonths(before, -pay.months); // may land in the past: the plan simply ends
    await tx.run(`UPDATE users SET plan_expires_at = ? WHERE id = ?`, [after, user.id]);
    await tx.run(`INSERT INTO activations (id, user_id, admin_email, action, months, expires_before, expires_after, created_at) VALUES (?, ?, 'stripe', 'stripe_refund', ?, ?, ?, ?)`, [crypto.randomUUID(), user.id, -pay.months, before, after, now]);
    return { status: "refunded", userId: user.id, expiresAt: after };
  }));
}

module.exports = { APP_TAG, stripeClient, newIntegrationId, fulfillCheckoutSession, handleChargeRefunded };
