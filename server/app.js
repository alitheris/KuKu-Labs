// server/app.js
// The whole backend. server/index.js runs it locally; netlify/functions/api.js
// wraps the same app for Netlify. (On Netlify the CDN serves /public directly
// and only /api/* reaches this app.)

require("dotenv").config();

const path = require("path");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");

const { attachUser } = require("./utils/guards");
const { baseUrl, configuredUrl, contactEmail, emailConfig, stripeSettings, nodePatched } = require("./utils/config");
const googleUtil = require("./utils/google");
const { directives: cspDirectives } = require("./utils/csp");
const auth = require("./routes/auth");
const admin = require("./routes/admin");
const engine = require("./routes/engine");
const legal = require("./routes/legal");
const affiliate = require("./routes/affiliate");
const affiliateAdmin = require("./routes/affiliate-admin");
const couponsAdmin = require("./routes/coupons-admin");
const pricing = require("./routes/pricing");
const unsubscribe = require("./routes/unsubscribe");
const account = require("./routes/account");
const enhance = require("./routes/enhance");
const usage = require("./routes/usage");
const stripeRoutes = require("./routes/stripe");
const events = require("./routes/events");
const guest = require("./routes/guest");
const authEmail = require("./routes/auth-email");
const cloud = require("./routes/cloud-voices");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// On Netlify the function can be handed either the original /api/... address or the
// rewritten /.netlify/functions/api/... one. Treat both as /api/... so routes always match.
const FUNCTION_PREFIX = "/.netlify/functions/api";
app.use((req, res, next) => {
  if (req.url.startsWith(FUNCTION_PREFIX)) req.url = "/api" + req.url.slice(FUNCTION_PREFIX.length);
  next();
});

if (!nodePatched()) console.error("[security] This Node.js release is older than the October 2026 security releases (22.23.4 / 24.22.1 / 26.12.1). Redeploy to pick up the patched version.");
if (!require("./utils/affiliate").secretConfigured()) console.error("[security] AFFILIATE_SECRET / SESSION_SECRET isn't set: affiliate records are signed with a built-in key. Set one.");

// -------------------------------------------------------------- no compressed request bodies
// Neither a browser nor Stripe compresses what it sends us, so any "Content-Encoding" on a REQUEST is refused outright, before anything reads the body.
// (Node's Brotli decoder had a remote-code-execution flaw, CVE-2026-111497: refusing encoded input removes that way in, on whatever Node version runs.)
app.use((req, res, next) => {
  const enc = String(req.headers["content-encoding"] || "").trim().toLowerCase();
  if (enc && enc !== "identity") return res.status(415).json({ error: "Compressed request bodies aren’t accepted." });
  next();
});

// -------------------------------------------------------------- security headers
// The Content-Security-Policy lives in utils/csp.js (shared with the engine route).
// If the browser console ever shows "violates Content Security Policy", the blocked
// host belongs in that file — and in netlify.toml, which repeats it for static pages.
app.use(
  helmet({
    contentSecurityPolicy: { directives: cspDirectives() },
    // COEP would block the cross-origin model/runtime downloads.
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "same-origin" },
  })
);

// Stripe's "payment succeeded" message. It must be read as raw bytes (the signature covers them), so it is handled here,
// before the JSON parser. It is not a browser request: the signature is its only way in, and it is checked first.
app.post("/api/stripe/webhook", express.raw({ type: "application/json", limit: "1mb" }), stripeRoutes.webhook);

// Requests are small (100 KB). One exception: creating a cloud-cloned voice carries two short recordings (up to about 4 MB).
const smallJson = express.json({ limit: "100kb" }), cloneJson = express.json({ limit: "6mb" });
app.use((req, res, next) => (req.method === "POST" && req.path === "/api/cloud/clones" ? cloneJson : smallJson)(req, res, next));
app.use(cookieParser());

// ----------------------------------------------------------- CSRF: same-origin only
// State-changing requests must come from this site. Browsers always send an
// Origin header on cross-site POSTs, so a mismatch is a forged request.
app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const host = new URL(origin).host;
    const allowed = [req.headers.host, req.headers["x-forwarded-host"], new URL(baseUrl(req)).host];
    if (allowed.includes(host)) return next();
  } catch (e) {}
  res.status(403).json({ error: "Cross-site request blocked." });
});

app.use(attachUser);

// ------------------------------------------------------------------- rate limits
// Who is asking? Inside a Netlify function Express can't see the network socket, so it
// has no address to count by (and everyone would share one counter). Netlify attaches
// the real visitor address to every request; fall back to Express's own when it's absent.
const clientKey = (req) =>
  req.headers["x-nf-client-connection-ip"] ||
  req.ip ||
  String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
  "unknown";

const limiter = (limit, windowMs = 15 * 60 * 1000) =>
  rateLimit({
    windowMs,
    limit,
    keyGenerator: clientKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Try again in a few minutes." },
  });

app.use("/api", limiter(600));
app.use("/api/auth", limiter(60));
app.use("/api/admin", limiter(300));

// ------------------------------------------------------------------------ routes
app.use(legal); // /privacy and /terms (real pages, readable without JavaScript)
app.use(unsubscribe); // the link at the bottom of every update email
app.get("/api/me", auth.me);
app.use("/api/account", account);
app.use("/api/enhance", enhance);
app.use("/api/usage", usage);
app.use("/api/events", limiter(240, 10 * 60 * 1000), events.publicRouter); // funnel events from the browser (allowlisted names and figures only)
app.use("/api/stripe", limiter(40, 60 * 60 * 1000), stripeRoutes.router);
app.use("/api/auth", auth.router);
app.use("/api/auth/magic", limiter(12, 15 * 60 * 1000)); // sign-in links: asking for one, and using one
app.use("/api/auth/password", limiter(20, 15 * 60 * 1000));
app.use("/api/auth", authEmail);
app.use("/api/guest", limiter(90, 10 * 60 * 1000), guest); // Text to Speech without an account
app.post("/api/cloud/clones", limiter(10, 60 * 60 * 1000), cloud.createClone); // a cloud-cloned voice (its own, larger body limit: see above)
app.use("/api/cloud/speak", limiter(240, 10 * 60 * 1000));
app.use("/api/cloud", limiter(600, 10 * 60 * 1000), cloud.router); // premium cloud voices
app.use("/api/affiliate", limiter(240, 10 * 60 * 1000), affiliate);
app.use("/api/admin/affiliates", affiliateAdmin);
app.use("/api/admin/coupons", couponsAdmin);
app.use("/api/admin/pricing", pricing.admin);
app.use("/api/admin/funnel", events.admin);
app.use("/api/pricing", pricing.publicRouter);
app.use("/api/admin", admin);
app.use("/api/engine", engine);
app.get("/api/health", (req, res) => res.json({ ok: true }));

// "Is my live site set up right?" — the facts you need when sign-in or the legal pages misbehave.
// Public on purpose (you can't sign in to check when sign-in is what's broken), so it holds
// nothing secret: addresses that are already visible in the browser, and yes/no answers.
app.get("/api/setup-check", (req, res) => {
  const visiting = `${req.protocol}://${req.get("host")}`;
  const configured = configuredUrl();
  const problems = [];
  if (!configured) problems.push("APP_URL isn't set — set it to your site's address (for example https://kukulabs.online).");
  else if (configured !== visiting) problems.push(`APP_URL is ${configured} but you opened ${visiting}. Sign-in only works on the APP_URL address — use that one, or change APP_URL.`);
  if (!googleUtil.configured()) problems.push("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET aren't both set.");
  if (!contactEmail()) problems.push("CONTACT_EMAIL isn't set (or the site hasn't been redeployed since you added it).");
  if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) problems.push("TURSO_DATABASE_URL / TURSO_AUTH_TOKEN aren't both set — accounts can't be saved online without them.");
  const pay = stripeSettings();
  if (pay.hasKey !== pay.hasWebhookSecret) problems.push("Payments: only one of STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET is set. Both are needed, so the Buy button stays hidden until you add the other.");
  if (pay.hasKey && pay.mode === "unknown") problems.push("STRIPE_SECRET_KEY doesn't look like a Stripe key (it should start with sk_ or rk_).");
  if (pay.mode === "live" && configured && !/^https:\/\//.test(configured)) problems.push("You're using a LIVE Stripe key, but APP_URL isn't an https:// address. Live payments need https.");
  // things worth fixing that don't stop the site from working (so they don't turn "ok" off)
  const warnings = [];
  if (!nodePatched()) warnings.push("This server runs a Node.js release older than the October 2026 security releases (22.23.4, 24.22.1 or 26.12.1). Redeploy the site so it picks up the patched Node.js, and check the version in the deploy log.");
  if (!require("./utils/affiliate").secretConfigured()) warnings.push("AFFILIATE_SECRET (or SESSION_SECRET) isn't set, so the affiliate money records are signed with a key that is in the source code. Set one in your site's settings (and never change it afterwards).");
  res.set("Cache-Control", "no-store").json({
    ok: problems.length === 0,
    problems,
    warnings,
    nodePatched: nodePatched(), // yes/no only (never the version)
    affiliateSecretSet: require("./utils/affiliate").secretConfigured(),
    youOpened: visiting,
    appUrl: configured || null,
    // This exact text must be listed under "Authorized redirect URIs" in Google Cloud.
    googleRedirectUri: googleUtil.redirectUri(req),
    googleConfigured: googleUtil.configured(),
    stripeKeySet: stripeSettings().hasKey, // yes/no only (never the key)
    stripeWebhookSecretSet: stripeSettings().hasWebhookSecret,
    paymentsEnabled: stripeSettings().enabled, // both of the above
    stripeMode: stripeSettings().mode, // "test" or "live" (taken from the key's prefix)
    contactEmailSet: !!contactEmail(),
    emailConfigured: emailConfig().configured, // optional: needed only for Admin -> "Email everyone"
    databaseIsHosted: !!(process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN),
  });
});
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

// Error handler: never leak internals.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  // a request that is too big or isn't valid JSON is the sender's problem, not a crash
  if (err && err.type === "entity.too.large") return res.status(413).json({ error: "That request is too large." });
  if (err && err.type === "entity.parse.failed") return res.status(400).json({ error: "That request couldn’t be read." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong." });
});

// ---------------------------------------------------- static site (local dev only)
const PUBLIC_DIR = path.join(__dirname, "..", "public");
// pretty addresses, as on Netlify: /pricing serves pricing.html
// express skips dot-folders: Chrome's prefetch proxy asks for this one (Netlify serves it from public/.well-known)
app.get("/.well-known/traffic-advice", (req, res) => res.type("application/trafficadvice+json").sendFile(path.join(PUBLIC_DIR, ".well-known", "traffic-advice")));
app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html")));

module.exports = app;
