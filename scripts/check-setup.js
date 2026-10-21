// scripts/check-setup.js — `npm run check`. Tells you what's configured and what isn't.
require("dotenv").config();
const { configuredUrl, adminEmails } = require("../server/utils/config");
const { redirectUri } = require("../server/utils/google");

const ok = (m) => console.log(`  ✓ ${m}`);
const bad = (m) => (console.log(`  ✗ ${m}`), problems++);
const note = (m) => console.log(`  • ${m}`);
let problems = 0;

console.log("\nKUKU Labs — setup check\n");

const url = configuredUrl();
if (!url) bad("APP_URL is not set (use http://localhost:3000 locally, your https:// address when live)");
else ok(`APP_URL = ${url}`);
if (url && /^https?:\/\/localhost/.test(url)) note("APP_URL is a localhost address — fine for your computer, but change it on Netlify");

console.log("\nGoogle sign-in");
const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
if (!id || !secret) bad("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing — see README section 2");
else {
  ok("Client ID and secret are set");
  if (!/\.apps\.googleusercontent\.com$/.test(id)) bad("GOOGLE_CLIENT_ID doesn't end in .apps.googleusercontent.com — check you copied the Client ID, not something else");
}
console.log(`  → Register this EXACT address under "Authorized redirect URIs" in Google:\n      ${redirectUri()}`);
note("Also make sure the app's Audience says 'In production' (not 'Testing'), or only listed test users can sign in");

console.log("\nYou (the owner)");
const admins = adminEmails();
if (!admins.length) bad("ADMIN_EMAILS is empty — nobody will see the Admin panel");
else ok(`Admin: ${admins.join(", ")}`);
const { contactEmail } = require("../server/utils/config");
if (!contactEmail()) bad("CONTACT_EMAIL is empty — your Privacy Policy and Terms (/privacy, /terms) must show how to reach you, and Google checks for it");
else ok(`Legal pages show this contact address: ${contactEmail()}`);
if (!process.env.LEGAL_COUNTRY) note("LEGAL_COUNTRY is empty — the Terms will say 'the country in which the operator is established'. Set it (e.g. Pakistan) for a clearer governing-law clause");
if (!process.env.SUPPORT_CONTACT) note("SUPPORT_CONTACT is empty — people won't see how to contact you to activate their plan");
else ok(`Contact link: ${process.env.SUPPORT_CONTACT}`);

const { emailConfig } = require("../server/utils/config");
const cloud = require("../server/utils/config").cloudSettings();
if (cloud.configured) ok(`Cloud voices: OpenRouter key is set (model ${cloud.model}; ${cloud.voices.length} voice${cloud.voices.length === 1 ? "" : "s"}; ${cloud.dailyRequests} requests/day budget)`);
else note("OPENROUTER_API_KEY isn't set — optional; Cloud voices show as \"not available right now\" until it is (On device keeps working)");
const pay = require("../server/utils/config").stripeSettings();
if (pay.mode === "live" && !/^https:\/\//.test(process.env.APP_URL || "")) bad("You have a LIVE Stripe key, but APP_URL isn't an https:// address. Live payments need https.");
if (!cloud.launched) note("Cloud voices show as \"coming very soon\" until you set CLOUD_LAUNCHED=on");
if (pay.enabled) ok(`Payments: Stripe is ready (${pay.mode} mode): people can buy the Basic plan and it switches on by itself`);
else if (pay.hasKey || pay.hasWebhookSecret) bad(`Payments: only one of STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET is set. Both are needed, so payments stay switched off until you add the other`);
else note("STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET aren't set — optional; the Buy button stays hidden and people are asked to contact you to pay");
if (emailConfig().configured) ok(`Update emails will be sent from ${emailConfig().from} via ${emailConfig().host}`);
else note("Email (SMTP_HOST / EMAIL_FROM …) isn't set — optional; the Admin tool \"Email everyone\" will show setup steps until it is");

console.log("\nDatabase");
if (process.env.TURSO_DATABASE_URL) {
  ok("Turso (hosted) database");
  if (!process.env.TURSO_AUTH_TOKEN) bad("TURSO_AUTH_TOKEN is missing");
} else note("No Turso settings — using a local file in data/ (right for your computer; Netlify needs Turso)");

console.log(problems ? `\n${problems} thing${problems === 1 ? "" : "s"} to fix.\n` : "\nAll good.\n");
process.exit(problems ? 1 : 0);
