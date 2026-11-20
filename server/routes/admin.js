// server/routes/admin.js
// The owner's control panel: activate (or continue) someone's access for a
// month at a time, or cut it off. Only emails listed in ADMIN_EMAILS can use it.
const express = require("express");
const crypto = require("crypto");
const db = require("../db");
const { requireAdmin } = require("../utils/guards");
const { planInfo, addMonths, stripeSettings, CLOUD } = require("../utils/config");

const router = express.Router();
router.use(requireAdmin);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function shape(u) {
  const plan = planInfo(u);
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    createdAt: u.created_at,
    lastLogin: u.last_login || null,
    expiresAt: plan.expiresAt,
    active: plan.active,
    tier: plan.tier, // "basic" | "pro" | null
    hasSignedIn: !!u.google_id,
  };
}

/** A calendar month (UTC) from "YYYY-MM", or this month: { key, start, end }. */
function monthOf(q, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(q || ""));
  const d = new Date(now);
  const y = m ? Number(m[1]) : d.getUTCFullYear(), mo = m ? Number(m[2]) - 1 : d.getUTCMonth();
  if (mo < 0 || mo > 11 || y < 2020 || y > 2100) return monthOf("", now);
  return { key: `${y}-${String(mo + 1).padStart(2, "0")}`, start: Date.UTC(y, mo, 1), end: Date.UTC(y, mo + 1, 1) };
}

/**
 * What each person used in that month: Private Text to Speech (characters and generations, as the browser reported them; free accounts'
 * reservations count too) and cloud characters (plan characters; the one-time trial is shown apart, all-time). Never text or audio.
 */
async function usageByUser(month) {
  const priv = await db.all(`SELECT user_id, COUNT(*) AS n, COALESCE(SUM(chars), 0) AS chars FROM tts_usage WHERE created_at >= ? AND created_at < ? GROUP BY user_id`, [month.start, month.end]);
  const cloud = await db.all(`SELECT user_id, COALESCE(SUM(chars), 0) AS chars FROM cloud_usage WHERE created_at >= ? AND created_at < ? AND kind != 'trial' GROUP BY user_id`, [month.start, month.end]);
  const trial = await db.all(`SELECT user_id, COALESCE(SUM(chars), 0) AS chars FROM cloud_usage WHERE kind = 'trial' GROUP BY user_id`);
  const map = new Map();
  const at = (id) => { if (!map.has(id)) map.set(id, { privateChars: 0, privateGenerations: 0, cloudChars: 0, trialChars: 0 }); return map.get(id); };
  for (const r of priv) Object.assign(at(r.user_id), { privateChars: Number(r.chars) || 0, privateGenerations: Number(r.n) || 0 });
  for (const r of cloud) at(r.user_id).cloudChars = Number(r.chars) || 0;
  for (const r of trial) at(r.user_id).trialChars = Number(r.chars) || 0;
  return map;
}
const EMPTY_USAGE = { privateChars: 0, privateGenerations: 0, cloudChars: 0, trialChars: 0 };

async function logAction(userId, adminEmail, action, months, before, after) {
  await db.run(
    `INSERT INTO activations (id, user_id, admin_email, action, months, expires_before, expires_after, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, adminEmail, action, months, before, after, Date.now()]
  );
}

// ------------------------------------------------------------------ users
// The newest 200 people, or everyone with ?all=1; ?paid=1 lists only people with an active plan. `total` counts every account, with how
// many have an active plan right now. Each person comes with what they used in ?month=YYYY-MM (default: this month, UTC).
router.get("/users", async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const limit = req.query.all === "1" ? 50000 : 200;
  const paid = req.query.paid === "1", now = Date.now();
  const where = [], args = [];
  if (q) { where.push(`(lower(email) LIKE ? OR lower(name) LIKE ?)`); args.push(`%${q}%`, `%${q}%`); }
  if (paid) { where.push(`plan_expires_at > ?`); args.push(now); }
  const rows = await db.all(`SELECT * FROM users ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ?`, [...args, limit]);
  const t = await db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN plan_expires_at > ? THEN 1 ELSE 0 END), 0) AS paying FROM users`, [now]);
  const month = monthOf(req.query.month, now), usage = await usageByUser(month);
  const users = rows.map((u) => {
    const s = shape(u), use = usage.get(u.id) || EMPTY_USAGE;
    return { ...s, usage: { ...use, cloudLimit: s.active ? CLOUD.limits[s.tier] || 0 : 0 } };
  });
  const sum = (k) => users.reduce((a, u) => a + u.usage[k], 0);
  res.set("Cache-Control", "no-store").json({
    users, total: Number(t.n) || 0, paying: Number(t.paying) || 0, all: limit > 200, paid,
    month: month.key, monthTotals: { privateChars: sum("privateChars"), privateGenerations: sum("privateGenerations"), cloudChars: sum("cloudChars") }, // for the people listed
  });
});

// ------------------------------------------------------------------ interested free users
// People WITHOUT an active plan who use the site the most in the last ?days=7|30|90: the ones worth an offer email. A score adds up what
// they did (characters, generations, days they came back, the premium trial) and weighs the strongest buying signals most: hitting the
// free limit, opening the plans page and starting a checkout. Counts only: never their text.
const SIGNALS = ["free_limit_reached", "paywall_viewed", "begin_checkout", "pricing_viewed"];
router.get("/interested", async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const now = Date.now(), from = now - days * 864e5;
  const rows = await db.all(
    `SELECT id, email, name, created_at, last_login, email_opt_out FROM users
     WHERE (plan_expires_at IS NULL OR plan_expires_at <= ?) AND banned_at IS NULL`, [now]);
  if (!rows.length) return res.set("Cache-Control", "no-store").json({ days, users: [] });
  const map = new Map(rows.map((u) => [u.id, { u, chars: 0, gens: 0, trial: 0, dayset: new Set(), last: 0, limit: 0, paywall: 0, checkout: 0, pricing: 0 }]));
  const day = (t) => Math.floor(Number(t) / 864e5);
  for (const r of await db.all(`SELECT user_id, created_at, chars FROM tts_usage WHERE created_at >= ?`, [from])) {
    const m = map.get(r.user_id); if (!m) continue;
    m.chars += Number(r.chars) || 0; m.gens++; m.dayset.add(day(r.created_at)); m.last = Math.max(m.last, Number(r.created_at));
  }
  for (const r of await db.all(`SELECT user_id, created_at, chars, kind FROM cloud_usage WHERE created_at >= ?`, [from])) {
    const m = map.get(r.user_id); if (!m) continue;
    if (r.kind === "trial") m.trial += Number(r.chars) || 0; else m.chars += Number(r.chars) || 0;
    m.gens++; m.dayset.add(day(r.created_at)); m.last = Math.max(m.last, Number(r.created_at));
  }
  for (const r of await db.all(`SELECT user_id, name, COUNT(*) AS n, MAX(created_at) AS last FROM events WHERE created_at >= ? AND user_id IS NOT NULL AND name IN (${SIGNALS.map(() => "?").join(",")}) GROUP BY user_id, name`, [from, ...SIGNALS])) {
    const m = map.get(r.user_id); if (!m) continue;
    const n = Number(r.n) || 0;
    if (r.name === "free_limit_reached") m.limit += n; else if (r.name === "paywall_viewed") m.paywall += n; else if (r.name === "begin_checkout") m.checkout += n; else m.pricing += n;
    m.last = Math.max(m.last, Number(r.last) || 0);
  }
  const users = [...map.values()].map((m) => {
    const activeDays = m.dayset.size;
    const score = Math.round(m.chars / 500 + m.gens * 2 + activeDays * 8 + m.trial / 100 + Math.min(m.limit, 5) * 15 + Math.min(m.paywall, 10) * 3 + Math.min(m.pricing, 5) * 6 + Math.min(m.checkout, 3) * 40);
    return { id: m.u.id, email: m.u.email, name: m.u.name, joinedAt: m.u.created_at, lastActive: m.last || m.u.last_login || null, canEmail: !m.u.email_opt_out,
      chars: m.chars, generations: m.gens, activeDays, trialChars: m.trial, limitHits: m.limit, paywallViews: m.paywall, pricingViews: m.pricing, checkoutsStarted: m.checkout, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.chars - a.chars).slice(0, 200);
  res.set("Cache-Control", "no-store").json({ days, users });
});

// ------------------------------------------------------- activate / continue
// Adds `months` (default 1) on top of whatever time they have left, so
// continuing someone early never wastes days. Works by user id, or by email
// for someone who hasn't signed in yet (their plan is waiting when they do).
router.post("/users/activate", async (req, res) => {
  const months = Math.min(12, Math.max(1, parseInt(req.body?.months, 10) || 1));
  let user = null;

  if (req.body?.userId) {
    user = await db.get(`SELECT * FROM users WHERE id = ?`, [String(req.body.userId)]);
  } else if (req.body?.email) {
    const email = String(req.body.email).trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "That email address doesn't look right." });
    user = await db.get(`SELECT * FROM users WHERE email = ?`, [email]);
    if (!user) {
      const id = crypto.randomUUID();
      await db.run(
        `INSERT INTO users (id, email, name, google_id, created_at, plan_expires_at) VALUES (?, ?, ?, NULL, ?, 0)`,
        [id, email, email.split("@")[0], Date.now()]
      );
      user = await db.get(`SELECT * FROM users WHERE id = ?`, [id]);
    }
  }
  if (!user) return res.status(404).json({ error: "User not found." });

  const before = Number(user.plan_expires_at) || 0;
  const after = addMonths(Math.max(Date.now(), before), months);
  await db.run(`UPDATE users SET plan_expires_at = ? WHERE id = ?`, [after, user.id]);
  await logAction(user.id, req.user.email, "activate", months, before, after);

  res.json({ user: shape(await db.get(`SELECT * FROM users WHERE id = ?`, [user.id])) });
});

// ------------------------------------------------------------------ revoke
router.post("/users/revoke", async (req, res) => {
  const user = await db.get(`SELECT * FROM users WHERE id = ?`, [String(req.body?.userId || "")]);
  if (!user) return res.status(404).json({ error: "User not found." });

  // Ends the plan right now, but keeps the fact that they once had one — so it
  // shows as "expired" (and offers "Continue") rather than "never activated".
  // Sessions only prove identity; the plan is re-checked on every protected call.
  const before = Number(user.plan_expires_at) || 0;
  const after = before > 0 ? Math.min(before, Date.now() - 1000) : 0;
  await db.run(`UPDATE users SET plan_expires_at = ? WHERE id = ?`, [after, user.id]);
  await logAction(user.id, req.user.email, "revoke", null, before, after);

  res.json({ user: shape(await db.get(`SELECT * FROM users WHERE id = ?`, [user.id])) });
});

// --------------------------------------------------------------------- log
router.use("/email", require("./email"));

router.get("/log", async (req, res) => {
  const rows = await db.all(
    `SELECT a.*, u.email AS user_email FROM activations a
     LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 50`
  );
  res.json({
    log: rows.map((r) => ({
      id: r.id,
      userEmail: r.user_email,
      adminEmail: r.admin_email,
      action: r.action,
      months: r.months,
      expiresAfter: r.expires_after,
      createdAt: r.created_at,
    })),
  });
});

// Payments taken through Stripe: the latest 100, and totals kept apart for TEST and LIVE money.
router.get("/payments", async (req, res) => {
  const rows = await db.all(`SELECT p.session_id, p.amount, p.currency, p.months, p.status, p.livemode, p.created_at, p.refunded_at, COALESCE(u.email, p.email) AS email
                             FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 100`);
  const sums = await db.all(`SELECT livemode, status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS cents FROM payments GROUP BY livemode, status`);
  const totals = { live: {}, test: {} };
  for (const r of sums) totals[r.livemode ? "live" : "test"][r.status] = { n: Number(r.n), cents: Number(r.cents) };
  res.set("Cache-Control", "no-store").json({
    mode: stripeSettings().mode,
    enabled: stripeSettings().enabled,
    totals,
    needsReview: Number((await db.get(`SELECT COUNT(*) AS n FROM payments WHERE status IN ('review', 'orphan') AND livemode = ?`, [stripeSettings().mode === "live" ? 1 : 0]))?.n) || 0,
    payments: rows.map((r) => ({ id: String(r.session_id).slice(-10), at: r.created_at, email: r.email || null, amount: r.amount, currency: r.currency, months: r.months, status: r.status, live: !!r.livemode, refundedAt: r.refunded_at || null })),
  });
});

module.exports = router;
