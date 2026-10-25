# KUKU Labs

Text to speech and voice cloning in one studio. The voice model runs **on the
visitor's own device** (in the browser) using the VoiceForge engine
(Kyutai Pocket TTS via ONNX Runtime Web). Your server only handles sign-in,
who has an active plan, and handing the engine to people who are allowed to use it.

- **Live tools:** Text to Speech, Voice Cloning, and the **Voice Enhancer** (see "The Voice Enhancer" below).
- **Coming soon (UI visible, inactive):** Thumbnail Generator (for YouTube), Voice Cropping, Script Writer.
- **Plan:** Monthly, **$10**, unlimited text to speech and cloning for one month.
  You activate it by hand after you receive payment (see "Activating people").
- **Sign-in:** Google only.

---

## 1. Run it on your computer

```bash
npm install
cp .env.example .env        # then fill it in (sections 2 and 3 below)
npm run dev                 # http://localhost:3000
```

Check your setup at any time:

```bash
npm run check
```

It prints the exact Google redirect address to register and warns about anything missing.

Tests: `npm test` (server + engine-worker tests, no browser needed).

---

## 2. Make "Continue with Google" work

Google requires every app to have its own credentials, so this part can only be
done by you. About 10 minutes, free, no billing account.

1. Go to <https://console.cloud.google.com/> and create a project (any name).
2. Open **Google Auth Platform** (search for it in the top bar) and click **Get started**:
   - **App name**: KUKU Labs. **User support email**: yours.
   - **Audience**: choose **External**.
   - **Contact email**: yours. Accept the policy and **Create**.
3. In **Google Auth Platform → Clients → Create client**:
   - **Application type**: *Web application*.
   - **Authorized redirect URIs** — add every address you'll use, exactly:
     - `http://localhost:3000/api/auth/google/callback` (for your computer)
     - `https://YOUR-SITE.netlify.app/api/auth/google/callback` (your live site; use your own domain if you have one)
   - **Create**, then copy the **Client ID** and **Client secret** (the secret is shown once).
4. Put them in `.env` (and in Netlify, section 4):
   ```
   GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=xxxx
   ```
5. **Important — publish the app.** In **Google Auth Platform → Audience**, click
   **Publish app** so the status is **In production**. While it says *Testing*,
   Google only lets in the (max 100) test users you list by hand; everyone else
   gets "Error 403: access_denied" on Google's own page. KUKU Labs only asks for
   `openid`, `email` and `profile`, which do **not** need Google's verification review.

**If sign-in fails**, the login page shows a small code under the message:

| You see | Meaning | Fix |
|---|---|---|
| Google page: `redirect_uri_mismatch` | the address isn't registered exactly | add the address from `npm run check` (watch `http` vs `https` and trailing slashes) |
| Google page: `access_denied` / 403 | app still in *Testing* | step 5, or add the person as a test user |
| `invalid_client` | wrong Client ID or secret | re-copy both into `.env` / Netlify and redeploy |
| "isn't set up on this site yet" | `GOOGLE_CLIENT_ID` / `SECRET` missing | step 4 |

---

## 3. Settings (`.env`)

| Setting | What it's for |
|---|---|
| `APP_URL` | the public address of the site, no trailing slash. Local: `http://localhost:3000` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | section 2 |
| `ADMIN_EMAILS` | **you.** Comma-separated Google emails that get the Admin panel |
| `SUPPORT_CONTACT` | how people reach you to pay/activate, shown on the locked screen and Pricing. Use `mailto:you@gmail.com` or `https://wa.me/923001234567` |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | production database (section 4). Leave blank locally — a file in `data/` is used |

---

## 4. Put it online (Netlify + Turso, both free)

Netlify's servers have no permanent disk, so accounts and plans live in a small
hosted database (Turso). The order below matters.

**1. Put the files on GitHub — and check them.** Copy everything *inside* the
`kuku-labs` folder into your repository folder (GitHub Desktop: *Changes* → commit → *Push*).
Then open the repository on github.com. You must see these: `public`, `server`,
`netlify`, `scripts`, `tests`, `package.json`, `package-lock.json`, `netlify.toml`.
**If `public` is missing, Netlify fails with "Deploy directory 'public' does not exist".**
You must *not* see `.env` or `node_modules` (they're ignored on purpose).

**2. Database.** At <https://turso.tech> sign in (GitHub login works) → create a
database → copy its **URL** (looks like `libsql://kuku-yourname.turso.io`) and
generate an **auth token** (no expiry). Command-line users: `turso db show NAME --url`
and `turso db tokens create NAME -e none`.

**3. Netlify settings.** Your project → **Environment variables** → add:

| Name | Value |
|---|---|
| `APP_URL` | the exact address people will use, e.g. `https://kukulabs.netlify.app` (no trailing `/`) |
| `GOOGLE_CLIENT_ID` | from Google (section 2) |
| `GOOGLE_CLIENT_SECRET` | from Google (section 2) |
| `ADMIN_EMAILS` | your Google email — add more admins by separating with commas |
| `SUPPORT_CONTACT` | e.g. `https://wa.me/923001234567` (your number, no `+`, no leading 0) |
| `TURSO_DATABASE_URL` | the `libsql://…` address |
| `TURSO_AUTH_TOKEN` | the token |

**4. Deploy.** *Deploys → Trigger deploy → Deploy project.* Settings only apply to a *new* deploy.
Open `https://YOUR-ADDRESS/api/health` — it should show `{"ok":true}`.

**5. Google.** Add `https://YOUR-ADDRESS/api/auth/google/callback` to the client's
*Authorized redirect URIs* and make sure the app is **In production** (section 2).

**6. First sign-in.** Open the site → *Log in* → Google. You'll see **Admin** in the Studio
list. Activate **your own email** for a month, then try Text to Speech and Voice Cloning.

---

## The Voice Enhancer

Studio-grade clean-up for speech, running **entirely on the visitor's device** (nothing is uploaded).

**What it does, in order:** measures the recording → removes mains hum (50/60 Hz, found automatically) → removes noise and part of
the room echo with **DeepFilterNet3** (a state-of-the-art neural enhancer, full 48 kHz) → "studio tone" EQ → softens harsh "s" sounds →
evens out loud and quiet passages → sets the loudness to a broadcast standard (**LUFS**, ITU-R BS.1770) under a **true-peak limiter**
(never clips). Presets: Podcast, Interview, Noisy place, Voice-over, Light touch; every control can be changed.

**Allowance:** 5 a month (each up to 10 minutes) for any signed-in account; 30 a month (each up to 30 minutes) while a plan is active.
Counted per calendar month (UTC). Change the numbers in `ENHANCE_LIMITS` in `server/utils/config.js` (and the wording in `server/legal/content.js`).

**How it's built / verified:** the three neural networks are the official DeepFilterNet3 release (MIT / Apache-2.0, in
`public/assets/models/dfn3/` with their licences, 8.6 MB, downloaded once then cached by the browser). The signal processing around them
was re-implemented in JavaScript from the official reference code and **checked against the official command-line program: identical results
(69.9 dB below the signal), +14 dB over the noisy input on the official test clip**. Loudness is checked against `pyloudnorm`, true peak
against SciPy. It runs with ONNX Runtime Web (WebAssembly); at this model size WebGPU would not be faster.
Sources are in `src/enhance/`; after editing them run `npm run build:enhancer` (it rewrites `public/assets/js/enhance/worker.js`).

**Honest limits:** it is not Adobe Podcast's proprietary generative model: it removes noise and a good part of the room sound very well, but it will
not "rebuild" a recording that is already badly distorted or very reverberant. Very long files (30 min) need a computer with enough memory; phones
are fine for short clips.

---

## Netlify settings: the complete list

Add these in Netlify → **Site configuration → Environment variables → Add a variable**. Leave the scopes on their default (all), because `APP_URL` is read when the site is built *and* by the server. Tick **Contains secret values** for every secret (you will not be able to read it again, so keep a copy in a password manager). Variables written in `netlify.toml` (like `NODE_VERSION`) are for the build only: set everything else in the Netlify page. After adding or changing any variable, press **Deploys → Trigger deploy → Clear cache and deploy site**, then open `/api/setup-check`: it should say `"ok": true` with no `problems` and no `warnings`.

| Name | What to put | Where to get it | Needed? |
|---|---|---|---|
| `APP_URL` | `https://kukulabs.online` (no slash at the end) | your own address | **yes** |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | the two values | Google Cloud Console → APIs & Services → Credentials → your *OAuth client ID* (Web). Its "Authorized redirect URI" must be the `googleRedirectUri` shown by `/api/setup-check` | **yes** |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | `libsql://…` and a token | turso.tech → your database → copy the URL; create a token for it | **yes** (Netlify has no disk) |
| `ADMIN_EMAILS` | your Google email(s), comma-separated | you | **yes** (to open the admin page) |
| `CONTACT_EMAIL` | the address shown on the legal pages | you | **yes** |
| `STRIPE_SECRET_KEY` | the restricted key `rk_live_…` (or `rk_test_…` while testing) | Stripe → Developers → API keys → *Create restricted key*: Checkout Sessions **Write**, Subscriptions **Write**, Invoices **Read**, Coupons **Write** | to sell |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | Stripe → Developers → Webhooks → add endpoint `https://kukulabs.online/api/stripe/webhook` with the events `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded` → *Signing secret* | to sell (payments switch on only when **both** Stripe values are set) |
| `AFFILIATE_SECRET` | 64 random characters that **you make up** | see below | **yes, in practice** |
| `AFFILIATE_HOLD_DAYS` | `7` (days before a commission becomes payable; `0` = at once) | you | no |
| `AFFILIATE_WHATSAPP` | `923368877992` (digits only, with the country code) | already the default | no |
| `POCKET18` | leave unset (the new model is on); `off` switches it off | you | no |
| `AFFILIATE_NOTIFY_EMAIL` | where payout-request emails go | defaults to `CONTACT_EMAIL` | no (needs the email settings) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | your email provider's details | Gmail, Brevo or Resend (see "Emailing your users") | no (needed for "Email everyone" and payout emails) |
| `LEGAL_NAME`, `LEGAL_COUNTRY` | for example `KUKU Labs`, `Pakistan` | you | no |
| `SUPPORT_CONTACT`, `SUPPORT_LABEL` | for example `https://wa.me/923368877992`, `WhatsApp` | you | no |
| `STRIPE_PRICE_ID`, `STRIPE_PRICE_ID_YEARLY` | leave empty | the built-in prices work in test and live | no |
| `STRIPE_REFERRAL_COUPON_ID`, `STRIPE_REFERRAL_COUPON_ID_YEARLY` | leave empty | the server makes the two coupons itself when the key has *Coupons: Write* | no |

**Do not set:** `SESSION_SECRET` (use `AFFILIATE_SECRET` instead), `PORT`, `DB_FILE`, `GOOGLE_REDIRECT_URI`, `NODE_VERSION` (already in `netlify.toml`), `AWS_LAMBDA_JS_RUNTIME`.

**`AFFILIATE_SECRET` is not given to you by anyone: you create it.** It is a long random password that the server uses to sign the affiliate money records. To make one: open any web page, press F12, open the *Console* tab, paste the line below and press Enter (if the browser asks, type `allow pasting` first), then copy the 64 letters and numbers it prints, without the quotes. A password manager's "generate 64 random characters" works just as well.

```js
Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
```

Save a copy in your password manager. **Set it once, before the first affiliate earns anything, and never change or lose it:** a different value makes every existing affiliate record look tampered with and freezes their payouts. If you ever must change it (for example because it leaked), ask for the re-signing tool first.

## Payments (Stripe subscriptions)

**What is on sale:** the **Basic** plan as a **subscription that renews automatically**: **$10 a month** or **$100 a year**, until the person cancels. On Stripe's checkout page it appears only as **"Basic plan"** or **"Basic plan (yearly)"**.
**Pro** ($20 / $200) is shown as "Coming soon" and **cannot be bought**: the server only accepts the plan names in `PLANS` (`server/utils/config.js`), so a made-up or Pro plan name is refused. The browser can only name a plan, never a price or a length.

**How it works.** *Subscribe* (`#/buy?plan=monthly|yearly`) → `POST /api/stripe/checkout` creates a Checkout Session in **subscription mode** → the customer pays on Stripe's own page (your site never sees a card) → Stripe sends signed messages to `/api/stripe/webhook`:

| Stripe event | What the server does |
|---|---|
| `checkout.session.completed` | links the Stripe customer and subscription to the account (it does **not** switch the plan on) |
| `invoice.paid` | **the moment the plan switches on**: the first payment and every renewal each add one period (a month or a year), once per invoice |
| `invoice.payment_failed` | marks the subscription "past due" (Stripe retries and emails the customer); the plan isn't cut, it just isn't extended |
| `customer.subscription.updated` | mirrors "ends at the end of the period" / resumed |
| `customer.subscription.deleted` | the subscription has ended: access stops right then |
| `charge.refunded` | a **full** refund takes that period back off (partial refunds and disputes are left for you) |

The page the customer returns to also asks Stripe "did it go through?" (`/api/stripe/sync`) if the webhook is slow, with the same once-only handling. A renewal is charged about an hour after a period ends, so **3 days of slack are added once**, on the first payment (`SUB_GRACE_MS`); when a subscription ends, access stops at that moment.

**Cancel and resume.** Account page → **Cancel subscription** (`POST /api/stripe/cancel`, Stripe's "cancel at period end"): no more renewals, and the plan stays on until the period already paid for ends. **Keep my subscription** (`/api/stripe/resume`) undoes it before then. **Deleting an account first ends its subscription**; if Stripe can't be reached the account is *not* deleted (so nobody is charged for an account that no longer exists). The Terms and Privacy Policy describe renewal and cancellation: have a lawyer read them.

**Real-money safety.** What was bought is decided by the server's plan list, never by numbers in the message, and the amount actually paid (before tax) must equal the plan's price in the right currency. If it doesn't (a Price in Stripe pointed at the wrong plan) **nothing is switched on by itself**: the payment is recorded as *Needs review*, the log says `PAYMENT NEEDS REVIEW`, and it is flagged at the top of **Admin → Payments** (the latest 100 payments, TEST and LIVE kept apart). `/api/setup-check` shows `paymentsEnabled`, `stripeMode` and warns about a live key with a non-https `APP_URL`.

**The checkout page's look.** Each session carries `branding_settings`: your logo (`public/assets/brand/kuku-logo.png`) and icon (`kuku-icon.png`), white background, black pill button, the Inter font, name "KUKU Labs". It is only sent when the site is on https (Stripe fetches the images); if Stripe refuses it the checkout still opens in your account's own look. Stripe's **invoices, receipts and emails** use your Dashboard branding instead: set the same logo and colours in Dashboard → Settings → Branding.

### Set-up in test mode
In Netlify → Site configuration → Environment variables (tick *Contains secret values*): `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (`whsec_...`). Payments switch on only when **both** are set.
1. **A restricted key** (Developers → API keys → Create restricted key) with: *Checkout Sessions: Write*, *Subscriptions: Write* (to cancel and resume), *Invoices: Read* (to confirm a payment on the return page and to match refunds). Without *Subscriptions: Write* the "Cancel subscription" button fails with a friendly message.
2. **A webhook endpoint** (Developers → Webhooks → Add endpoint): URL `https://kukulabs.online/api/stripe/webhook`, events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`. (An endpoint made for the old one-time payments must be edited: it didn't have the invoice and subscription events.)
3. In Stripe's Dashboard turn on **customer emails for failed payments and receipts** (Settings → Billing → Revenue recovery / Customer emails): Stripe sends them, this site doesn't.
Test card: `4242 4242 4242 4242`. Prices you create yourself (optional `STRIPE_PRICE_ID` / `STRIPE_PRICE_ID_YEARLY`) must be **recurring** (every month / every year).

### Going live with REAL payments: checklist
Test mode and live mode are separate worlds in Stripe, so every step is repeated in **live** mode.
1. **Activate your Stripe account** (business details and the bank account for payouts).
2. In live mode create the **restricted key** above (`rk_live_...`).
3. In live mode add the **webhook endpoint** (same URL, same six events) and copy its signing secret. **Delete or disable the TEST endpoint.**
4. In Netlify **replace** `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` with the live values and redeploy. Leave the `STRIPE_PRICE_ID*` settings empty (the built-in prices work in both modes); if you use Prices, create them again in live mode as **recurring**: the server checks the amount, so a wrong one is flagged for review instead of selling the wrong plan.
5. Open `/api/setup-check`: `"stripeMode": "live"`, no problems, `APP_URL` is `https://...`.
6. **Subscribe yourself** with your own card ($10), check the plan switched on and Admin → Payments shows it under LIVE, then press **Cancel subscription** on your Account page and check it says the plan stays until the end of the period. Then refund the payment in the Stripe Dashboard and check the month came back off.
7. **Tidy the test data:** end the plans of your test accounts in Admin → People. Test payments stay in the list, tagged TEST.
8. Set Stripe's Public details (business name, support email, terms and privacy links) and Branding (same logo and colours).
9. **Tax:** none is collected. If you must charge VAT or sales tax, switch on Stripe Tax: the price check is made before tax.
10. **Disputes:** Stripe emails you and the log shows `A PAYMENT WAS DISPUTED`; the plan isn't changed automatically.
**Plans bought before subscriptions** (one-time) are untouched: they end by themselves, and those people can subscribe to continue.

Tests: `tests/stripe.test.js` (signatures, renewals, wrong amounts, failures, cancel/resume, refunds, branding, account deletion).

## Affiliate program

**What it is.** Anyone with an account can become an affiliate: pick a **coupon code** and get a personal **link**. A new subscriber who uses either pays **less on their first payment**: **$8 instead of $10** for the first month, or **$90 instead of $100** for the first year. The affiliate earns **$2 for each such sale** (monthly or yearly; ten sales = $20). A payout can be requested once **$20** is payable. It is built for creators: tech YouTubers, newsletters, communities.

**Where it appears**
- *Account page*: an **Affiliate program** card next to the account settings (join, or open the dashboard).
- `#/affiliate`: join (a screen with the rules and "by pressing the button below you agree to our Affiliate Terms and Conditions"), choose the code (once, permanent), then the dashboard: earnings, payable, pending, paid, link clicks, people who bought, sales, the code and link with Copy buttons, recent sales, and the payout button (greyed out until $20 is payable).
- *The top bar* shows **Affiliate** for anyone whose affiliate account is active.
- `/affiliate-program` (public, in the footer of every page) and `/affiliate-terms` (the full terms).
- *Admin page → Affiliates*: everyone, with clicks, buyers, sales, earned, on hold, payable and paid; a badge for each open payout request (with its reference); search by email, code or reference; **Details** (every sale with the buyer, payouts, and an activity trail); **Mark paid**; suspend / ban; and the owner-only bonus switch.

**The payout.** The affiliate presses **Request payout**. That records a request with a reference (like `KP-7QX2MA`), and shows a ready-written WhatsApp message to **+92 336 8877992** (change it with `AFFILIATE_WHATSAPP`) containing their name, email, code, the reference and the amount, so you can find them at once. If email is set up (the SMTP settings) you also get an email with the same text (reply-to is the affiliate). You pay them yourself, then in Admin → Affiliates press **Mark $X as paid**: the money moves from *payable* to *paid*, payable becomes $0.00, and the request closes. Nothing is ever paid automatically.

**How a sale is credited.** The checkout carries the affiliate (set by the server, never by the browser) and Stripe's one-time $2 coupon. Stripe's signed `invoice.paid` message then credits the affiliate **inside the same all-or-nothing step that records the payment**: one invoice can only ever earn one commission. Nothing else creates earnings: clicks never earn money. A full refund takes the commission back.
Not credited: the affiliate's own purchases (same account, or the same address with dots or a `+tag`), someone who has paid before, someone already referred by another affiliate, a paused or banned affiliate, a made-up id. A referral can only start on a person's **first** invoice.

**The owner-only bonus (not mentioned anywhere on the site).** In Admin → Affiliates → *Details* → **Monthly bonus (6 months)**: for that affiliate, every paid invoice of a person they referred earns another $2, for up to 6 months from the first sale. If the person cancels, no more invoices arrive and nothing more is earned (earnings already made stay). It never appears on the affiliate's own pages, in their data, or in the terms.

**Stripe set-up.** The discounts are Stripe coupons (`duration: once`): $2 off for the monthly plan and $10 off for the yearly plan. The server creates each the first time it is needed and remembers it (separately for test and live): that needs the restricted key to have **Coupons: Write**. If you would rather not give the key that permission, create the coupons yourself in the Dashboard (Products → Coupons: $2.00 off and $10.00 off, duration *once*) and put their ids in `STRIPE_REFERRAL_COUPON_ID` (monthly) and `STRIPE_REFERRAL_COUPON_ID_YEARLY`. No new webhook events are needed.

### How secure it is, and where it is not
What stops tampering:
1. **The browser never sends money.** Who someone is comes from their session; every figure is computed on the server. Codes and links are accepted only as real strings in a strict format.
2. **Only Stripe's signed messages create earnings** (the webhook checks Stripe's signature; the amount paid must match the plan's price, as for every payment).
3. **One commission per invoice** (a database rule), created in the same transaction as the payment, and reversed on a full refund.
4. **Signed ledger.** Every commission and payout row carries an HMAC made with a server-side secret (`AFFILIATE_SECRET`, or derived from `SESSION_SECRET`). If a row is edited, forged, or a reversed sale is flipped back to active, the signature no longer matches: the row counts for nothing, that person's payouts freeze, and the admin page shows a warning. Someone who can edit the database but does not have the secret cannot fix the signatures.
5. **Payouts are append-only entries** made only by an admin; "payable" is always *computed*, never stored; two simultaneous clicks on *Mark paid* pay once.
6. **Tamper guard.** An affiliate whose request contains fields no honest page sends (money, status, ids, "bonus"...) gets a strike; three strikes **pause** the account automatically (earnings frozen), and the owner sees it. A human decides on a ban. A ban signs the person out everywhere at once, blocks the email (in any spelling: capitals, `+tag`, Gmail dots) from signing in again, and cancels their open payout request.
7. **Codes and links are unique** (database rule, also under simultaneous requests), permanent, and never the same as each other.
8. **Money is held** for 7 days (refund window), and an account with unpaid earnings can't be deleted.
9. Every important action is written to an audit trail (who, what, when).

**Limits you should know about (nothing is 100%)**
- *Fake second accounts.* Someone can make another Google account and buy through their own code (they pay $8, earn $2). We block the same account and the same address in other spellings, only count a first payment, require the money to really arrive, take back refunds, and hold payouts for 7 days, but a determined person with a genuinely different identity and a real card can still do it. Their cost is real money; check unusual patterns before paying (Admin → Details shows each buyer's email).
- *Whoever has the keys.* Someone with your `AFFILIATE_SECRET`/`SESSION_SECRET` **and** database access, or control of your admin Google account (admins can mark payouts as paid), can forge anything. Protect those, turn on 2-step verification for the admin Google account, and never share the settings.
- *Chargebacks after a payout.* A sale can be disputed after the hold ends. The commission is reversed in your ledger only if Stripe sends a refund event; disputes are logged but handled by you.
- *Click counts can be inflated* by scripts (bots are filtered by simple rules; one click per visitor per day). They earn nothing, but don't treat them as proof of reach.
- *Rate limits* are per server instance (best effort on Netlify's serverless functions).
- Automatic detection only catches **obvious** tampering signals; it is a guard, not a guarantee.

Tests: `tests/affiliate.test.js` (23 checks: codes, guard, discounts, crediting rules, bonus, refunds, clicks, payouts, signed-row tampering, bans, deletion).

## Search engine optimisation (SEO)

**What is generated** (`npm run build:seo`, run automatically on every Netlify deploy): the home page head; 16 public pages from `scripts/seo-content.js` (Text to Speech, Voice Cloning, Voice Enhancer, **Unlimited Text to Speech**, Pricing, Affiliate program, two guides, the **voice library**, five language pages and the character voices); **a page for every voice** (`/voice/<name>`, from the voice list: 102 today); `sitemap.xml` (every address, with the right dates), `robots.txt` and `llms.txt` (a plain summary for AI assistants). Every page has its own title and description, a canonical address, social-sharing tags, and structured data (organisation, website, page, breadcrumbs, FAQ, software, and for the guides an Article). Nothing invented is ever put in structured data: no star ratings and no reviews.

**Writing and changing pages.** Edit `scripts/seo-content.js`. `{{VOICES}}` is replaced by the number of voices and `{{N}}` by the number on that page, so the text can't fall behind the list. `[text](/page)` makes a link. `tests/seo.test.js` fails if a title is missing or too long, two pages share a title or description, a page is thin, a link is broken, a voice has no page, or the committed files are out of date (run `npm run build:seo`). `tests/claims.test.js` fails if a price, limit, cookie, stored item or outside host in the legal text stops matching the code.

**What only you can do** (nobody can promise a ranking; the competition for words like "unlimited text to speech" is strong, and it takes weeks to months):
1. **Google Search Console** (search.google.com/search-console): add `https://kukulabs.online`, verify it (the DNS method covers every address), then *Sitemaps → add `sitemap.xml`*. Do the same in **Bing Webmaster Tools** (it also feeds other search engines).
2. After a deploy, in Search Console use *URL inspection* on `/unlimited-text-to-speech` and press *Request indexing*.
3. **Links from other sites** matter most: the affiliate program is your best tool (creators link to you), plus honest listings (Product Hunt, AI-tool directories), a demo video on YouTube with the link in the description, and a short post that explains how the site works.
4. Add the real name and address of the business to a short **About** page if you can: it builds trust with readers and search engines alike.
5. Check the **French, German, Spanish and Portuguese** pages by listening: how well your own text comes out in those languages hasn't been verified, and the pages say "hear it first". If a language isn't good enough, remove its page from `seo-content.js`.
6. Keep the site fast and mobile-friendly (it is built that way), publish a new guide now and then, and update the dates in `seo-content.js` when a page really changes (a wrong date is ignored by Google).

## Credits and licences

The public **Credits** page (`/credits`, linked from every footer) credits Kyutai (Pocket TTS, CC BY 4.0, with the changes made), the export tool, Gradium (Phonon, the voice list and samples, Apache 2.0) and the software we load. CC BY 4.0 **requires** this credit, so keep it when you add models or voices, and add each new one (`credits()` in `server/legal/content.js`; `tests/claims.test.js` checks it).

## The voice models: Phonon and Pocket TTS 18M, in one library

**Two engines, one library.** The Voice Library lists **328 voices** in one list: Gradium's **102 Phonon voices** and **226 donated voices**. Clicking a voice decides the model: a Phonon voice is spoken by Phonon, a donated voice by **Kyutai's Pocket TTS 18.2M** (`english_18m_refl_2026-10`, reward fine-tuned, English only, CC BY 4.0). **Voice cloning in English uses the 18M model too**; cloning in German, Italian, Portuguese and Spanish (and any clone made before this change) keeps using the larger multilingual models, which load only when needed.

**When the Studio opens** (for an account with an active plan) both models download one after the other behind ONE loading screen with ONE progress bar: Phonon first (30% of the bar), then the 18M model (about 75 MB: transformer 13 MB, decoder 11 MB, encoder 39 MB, text 8 MB, flow 3 MB). They never start at the same moment (that is what runs phones out of memory). Files are kept in the browser's cache, so later visits download nothing. An account without a plan loads the 18M model the first time a donated voice is used (after its free voice is started).

**The 18M engine is pinned and checked.** It loads from `maxime/pocket-tts-18m-onnx` at commit `9b874ef8…`, and every file is checked against its SHA-256 (in `server/engine/inference-worker.js`) before it is used or kept. The model's description is built into the worker. Its sampling head is the one-step "drifting" kind (the older models take several steps); the end-of-speech score must pass −1.0 and the step must be at least 6, then 5 more frames for a short text and 3 for a long one; a chunk stops at tokens ÷ 3 per second + 2 seconds. `tests/pocket18.test.js` runs the real worker against stand-in models that enforce the model's real input and output names, types and shapes. **That proves the plumbing, not how it sounds: listen to it** (see below). The stand-in models enforce the rules the exporter documents for the real model: the language model\'s cache is a **fixed, zero-filled buffer** allocated up front with room for the voice prompt, one piece of text and its speech frames (the model writes into it at `state_offset`; an empty cache that "grows" gives noise instead of speech), and the voice encoder takes audio in **whole blocks of 1920 samples** (anything else makes the model throw only a number, such as `59968200`). Version 5.0.0 to 5.0.2 broke both rules, which is why donated voices sounded random and cloning failed; 5.0.3 follows them.

**A donated voice** is a CC0 recording from the Unmute voice donation project (`kyutai/tts-voices`, folder `voice-donations`, pinned to commit `323332d3…`). When it is first used, its recording is turned into the model's own voice (the same steps as cloning: decode, the clearest 10 seconds, let the model learn it; quiet recordings are levelled first) and **remembered in the browser** (`kuku-donated-voices-v1-…`), so the next time is instant.

**Privacy: no donor name is ever shown.** 189 of the 228 recordings are named after their donors (real names and user names). Every voice here has a generated name and an anonymous id (`don-` + 8 characters). A sample is reached at `/samples/<id>.wav`, which is a **redirect rule in `netlify.toml`** (between the DONATED SAMPLES markers; Netlify handles it by itself: no code and no server) to the recording at the pinned commit. The recordings' real file names exist only in those rules and in `scripts/data/donated-voices.survey.json`: **keep your GitHub repository private** (or delete the survey file) if you do not want them public. `tests/donated-catalog.test.js` fails if a donor name, a file name or a recording address appears in anything the website serves. Two recordings were left out for a technical problem (one clipped, one almost silent). Names and descriptions were made from measurements (pitch, brightness, pace, clarity) and not by listening, and **no voice is labelled male, female, old or young**: change names in `scripts/data/name-pools.json`, then run `node scripts/build-donated-catalog.js` (it rewrites the list and the redirect rules). To survey voices again use `tools/kuku_colab_setup.py` in Google Colab.

**Deploying from GitHub:** `.gitignore` only skips the top-level `data/` folder and `node_modules/`. `tests/repo.test.js` fails if any file the site needs would be left out of git, or if the server requires a file that doesn't exist: run `npm test` before you push.

**Which version is live?** Open `https://kukulabs.online/api/health`: it shows `"version": "5.0.3"` (the `version` in `package.json`). If it shows an older number, the new files are not what Netlify is serving: check that the deploy finished and that you deployed the new zip. Scripts and styles are always re-checked by the browser, so a deploy shows at once.

**If it still sounds wrong:** set `POCKET18=off` in the site settings and redeploy (the library goes back to the 102 Phonon voices, English cloning goes back to the older model, and the public pages are rebuilt without the donated voices), then tell me what you hear (random sounds, robotic, cut off, silent, an error message). The real model could not be run where this was written, so the engine follows its documentation exactly but has only been tested against stand-ins.

**The switch.** `POCKET18=off` in the site settings brings the older English model back for everything and hides the donated voices (no code change needed). Use it if the new model doesn't sound right to you.

**Before you rely on it, listen:** (1) a donated voice reading a normal paragraph, short and long; (2) numbers, dates and acronyms: the export was made on 20 October, and Kyutai replaced the weights in place on 21 October to fix digits, acronyms and swear words, so check that the export has that fix; (3) cloning your own voice in English. If the decoder's start state turns out to need a different fill, the engine retries once with NaN-filled windows by itself; if anything sounds robotic or clipped at the start, tell me.

## Voices: the Voice Library (102 Phonon voices) + the classic engine (Pocket TTS)

**What speaks what**
| Voice | Engine | Where it runs |
|---|---|---|
| **Library voices** (all 102 Phonon voices), the "My voices" in the studio | **Phonon 31M** (`phonon-tts`), WebAssembly in a worker | the visitor's browser: fast |
| **Cloned voices** (any language they were cloned in) | the **classic engine** (Pocket TTS, as before) | the visitor's browser |
| **Classic voices** (Italian and the older built-in voices; also the automatic fallback when Phonon can't run in a browser) | the classic engine | the visitor's browser |

Nothing here goes to a server of yours: no Colab, no Cloudflare, no API key, no paid service. (This project has never had such a backend: the classic engine has always run inside the visitor's browser, served by `/api/engine/worker.js`.)

**The Voice Library** (`#/voices`, open to everyone) lists all 102 voices (90 Gradium catalogue voices in 7 locales plus 12 English character voices) with search (by name or what a voice is like; accents are ignored; "British", "Mexican"… work), language filters and female/male filters. **Every voice has its own page** (`#/voices/<id>`) with its description, a sample to hear, **Add to my studio**, **Use in Text to Speech** and similar voices. Adding needs an account (and brings you back to the voice after signing in). The studio starts with 8 voices (Zoey, Harper, Easton, Micah, Freya, Maeve, Toby, Hugh); the list lives in the browser, per account, like cloned voices (`public/assets/js/my-voices.js`).

**The Text to Speech screen:** the text, then a **dock** (the chosen voice + Generate) that stays pinned under the top bar while you scroll, then **your audio** right under it, then the voices: **My cloned voices** first, **My voices** below (each with a ▶ Sample and a Details link). No drawers. Pressing a voice selects it; ✕ removes it from your studio (never from the library); "Add voices" leads to the library.

**Where the voices come from.** `scripts/data/phonon-voices.jsonl` is a verbatim copy of Gradium's `gradium/phonon-voices` list (Apache-2.0). `npm run build:voices` turns it into `public/assets/vendor/phonon-voices-<rev>/voices.json` and **refuses to build unless every sample path matches** `tests/data/phonon-voices-samples.txt`, an independent copy of the sample list as the repository's own page shows it. Every address (a voice's file, its sample) is pinned to ONE commit (`CATALOG_REV` in `voice-catalog.js`). To update: replace the .jsonl and the sample list, set the new commit, run the script, run `npm test`.

**Samples** are the official Ogg Opus clips (made by Gradium with Phonon 31M), fetched from Hugging Face the first time you press ▶ and then kept in the browser. One plays at a time. A browser that can't play Ogg Opus (older Safari) gets a short sample made on the device with the voice itself instead (it loads the speech model once). **Voice files** (a small `.safetensors` each) are fetched only for voices you actually use, and kept too.

**How the engine is chosen** (`public/assets/js/voices.js`, pure functions, tested in `tests/voices.test.js`): a cloned voice is always the classic engine; a library voice carries `engine: "phonon"`, a classic voice `engine: "pocket"`. Display names are never used to route. The text language the speech model is told follows the **voice** ("en", "fr", "de", "es", "pt"); switching between voices of different languages swaps the model's language (one model in memory at a time; the files are cached, so it is quick).

**Loaded only when needed.** Opening the Studio or the library loads *no* voice model. The fast engine loads the first time you press Generate (real downloaded bytes are shown, never an invented percentage) and is then reused; the classic engine loads only when a cloned voice (or the Clone tool, or a classic voice) needs it. Memory is freed on sign-out, when a free voice is finished and when a plan ends.

**What is downloaded, and from where**
- the runtime (`phonon-tts` 0.4.0, 8.4 MB, single-threaded builds): from **your own site**, `/assets/vendor/phonon-0.4.0/` (cached for a year: the folder name carries the version);
- the voice list: **from your own site** (31 KB), so browsing the library needs no outside request;
- the voice model **Phonon 31M** (English-first, **Apache 2.0**, public) from Hugging Face, **once**, kept in Cache Storage;
- a voice's file and sample from `huggingface.co/gradium/phonon-voices` (pinned commit), when used.
The security policy and Netlify headers needed **no change** (WebAssembly, same-site workers, the Hugging Face hosts, and `blob:` audio were already allowed).

**Settings** (`OPTIONS` at the top of `public/assets/js/phonon.js`): `quant "q8"`, `device "cpu"`, `threads 1`.
- *Threads:* more than one thread needs "cross-origin isolation" headers (COOP/COEP) on the **whole site**. This site deliberately does not send them (an earlier attempt with another runtime stopped the voice model loading for everyone), so Phonon runs on one thread: still fast (the maker reports about 26× real time on one laptop core and 2.3× on a Raspberry Pi 5 core). `tests/engine-safety.test.js` and `tests/phonon.test.js` fail if those headers ever appear.
- *WebGPU:* change `device` to `"auto"` to let capable desktops use the graphics card. It is **opt-in** because it is not faster on every device; compare on your own devices before shipping it.
- *Browsers:* the runtime needs WebAssembly SIMD (all current Chrome, Edge, Firefox and Safari/iOS). Without it, or if the model can't be fetched, the voices card says so and offers **"Use classic voices instead"**, so nothing is ever left without a voice.

**Languages: please check this yourself.** The browser runs Phonon 31M, which is English-first. Gradium's catalog lists French, German, Spanish and Portuguese voices with samples "on Phonon S (31M)", and the library plays those samples, but how well *your own text* comes out in those languages with the on-device model is not something that could be verified here. The library says "listen to the sample first" on those voices. Test a few before promoting them.

**The sliders.** *Speed* is applied to the audio afterwards. *Calmness* sets Phonon's sampling temperature: 0.3 (the documented default) at the slider's default position, between 0.1 and 0.55 at the ends.

**Upgrading Phonon:** `npm install --save-dev --save-exact phonon-tts@X.Y.Z`, then `npm run vendor:phonon` (it only ever replaces old versions of the runtime, never the voice catalog), then change `PHONON_VERSION` in `public/assets/js/phonon.js`, then `npm test`. Only Phonon **31M** can be loaded in a browser; the 40M models are gated and licensed **CC BY-NC 4.0 (non-commercial)**: do not use them on a paid site.

**Manual test checklist** (needs internet, because the voice model comes from Hugging Face; use a paid or free account)
1. Open the Voice Library (Studio sidebar → Voice Library, or `#/voices`): 102 voices; press ▶ on a few (the first plays after a short download); open a voice's page.
2. Add two voices; open Text to Speech: they are in **My voices**. No loading screen appeared.
3. Pick a voice, press Generate. The first time you see "Downloading the voice model, once… N of M MB"; then audio appears right under the text, playable and downloadable (a 24 kHz WAV). Generate again: it starts at once.
4. Generate with a French (or German, Spanish, Portuguese) voice and **listen**: decide whether you are happy with other languages.
5. Clone a voice (Voice Cloning). It appears under **My cloned voices, above My voices**. Select it and press Generate: now the classic engine's usual loading screen appears, then the speech.
6. Scroll down through the voices: Generate stays pinned and clickable.
7. Turn the network off after step 3: the fast voices still work (the model and the used voice files are cached). Turn it off before ever loading it: you get a clear message with *Try again* / *Use classic voices instead*.
8. Generate six times: only the last five remain (saved in the browser); reload: they are still there.

## Text to Speech: limits and usage

A generation can be up to **10,000 characters** with a plan (`MAX_CHARS` in `public/assets/js/state.js`, `DEVICE_MAX_CHARS` in `server/utils/config.js`) and **5,000** for the free voice (`TRIAL_CHARS`). Generations are unlimited. The browser reports each finished generation to `/api/usage/device` (a count and a length, never the text) so the Account page can show usage. The Account page's **Usage** card shows Text to Speech (today, this month, all time) and the Voice Enhancer. There is no Cloud generation: it was removed from the whole site.

## On-device generation speed (and what NOT to change)

The voice engine runs ONNX Runtime 1.18.0 (from jsDelivr) with **one thread** (`ort.env.wasm.numThreads = 1` in `server/engine/inference-worker.js`).
**Do not raise it.** A previous attempt to use several CPU threads (with cross-origin isolation headers) stopped the model from loading for everyone,
with `Uncaught [object ErrorEvent]`. That was reproduced with the real ONNX Runtime: with more than one thread the runtime's helper workers fail to start,
whether the runtime is loaded from a CDN or from this site. `tests/engine-safety.test.js` guards against it (one thread only, no cross-origin-isolation headers,
the served engine matches its source).

What keeps generation quick today: each on-device generation is limited to **10,000 characters** with a plan (about ten minutes of speech; 5,000 for the free voice), so it finishes in a
reasonable time on most devices. Real multi-threading would need a different runtime build or a newer
ONNX Runtime and must be tested against the real engine on a staging deploy first.

## Updating a site that is already live (nothing is lost)

Everything people have is kept in your Turso database and in their own browsers, and an update touches neither:
- **Paying customers keep their plan and stay signed in.** Plans, end dates, accounts and sessions are rows in the database; the new version
  upgrades the database by itself the first time it starts (it only *adds* tables and columns). This was tested by creating a paying customer with the
  previous version and opening the same database with this one: same session cookie, plan still active, same end date.
- **Cloned voices stay.** They are saved in each person's own browser; the update does not touch them.
- **What you do:** replace the files in your GitHub repository with this folder's contents (keep your repository's own `.git`), let Netlify deploy, and keep
  your existing environment variables (including `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `APP_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS`). Do **not** create a new
  Turso database, or you would start with no users. New optional settings (`SMTP_*`, `EMAIL_FROM`) are only needed for the "Email everyone" tool.
- Keep `APP_URL` set to `https://kukulabs.online`: the sitemap and page addresses are built from it on every deploy.

---

## Fast first load

The page frame (top bar) is in the HTML and the app draws public pages **without waiting** for the "who is signed in?" answer (it fixes the
buttons in place afterwards); the footer only appears together with the content; the font is self-hosted with a size-matched fallback; the first scripts are
preloaded; fonts/models/libraries are cached for a year and scripts/styles are cached with background refresh (`netlify.toml`). Measured on a throttled
connection (slow 3G, 4× slower processor, server answering 1.2 s late): layout shift score 0.35 → 0.00, first paint 3.3 s → 1.5 s.

---

## Getting found on Google (SEO)

**What is built in.** The home page and five real, crawlable pages (`/pricing`, `/text-to-speech`, `/voice-cloning`, `/voice-enhancer`,
`/thumbnail-generator`) each with its own title, description, canonical address, social-sharing card (`og-image.png`), structured data
(Organization, WebSite, page + breadcrumb, a FAQ that matches the visible questions, a software listing) and links to each other; `robots.txt`;
`sitemap.xml`; no third-party fonts; fast first paint (the top bar is in the HTML, scripts are preloaded, nothing jumps). Every deploy runs
`node scripts/build-seo.js`, which rewrites these files using **`APP_URL`** — so keep `APP_URL=https://kukulabs.online` (the address Google should use).
To change the words on a page edit `scripts/seo-content.js` (everything there must be true of the product) and run `npm run build:seo`.
`npm test` checks all of it (titles and descriptions the right length, valid structured data, working sitemap, no broken links, no third-party fonts).

**After you deploy, do this once:**
1. Open `https://kukulabs.online/sitemap.xml` and `/robots.txt` — both should show text, not an error.
2. Google Search Console → add `kukulabs.online` as a **Domain** property (the DNS record you added for Google sign-in works) → **Sitemaps** →
   type `sitemap.xml` → Submit. Then **URL Inspection** → paste each of `/`, `/voice-enhancer`, `/text-to-speech`, `/pricing` → **Request indexing**.
3. Bing Webmaster Tools → **Import from Google Search Console** (one click; also covers DuckDuckGo and Yahoo).
4. Check yourself: search.google.com/test/rich-results (structured data) and pagespeed.web.dev (speed). Indexing takes days to weeks; a new domain ranks slowly.

**Backlinks — the honest version.** A backlink is a link to your site from *someone else's* site, so no code can create them, and buying or faking them
(link farms, comment spam, "1,000 backlinks for $5") gets sites penalised by Google. What works, and costs nothing:
- **Submit to tool directories** (each gives a real link and some traffic): Product Hunt, AlternativeTo, There's An AI For That, Futurepedia, Toolify,
  SaaSHub, BetaList, Indie Hackers; and "Show HN" on Hacker News. Use the tool pages (`/voice-enhancer`, `/text-to-speech`) as the link, not only the home page.
- **Make something worth linking to.** The free Voice Enhancer is your best asset: post a short before/after clip on YouTube, TikTok, X or Reddit
  (read each community's self-promotion rules first) with the link, and write answers to real questions such as "how do I remove background noise from a recording".
- **Get mentioned by people who need it:** podcasters, YouTubers, voice-over artists, teachers, small studios. A friendly message and a free account for a review beats any trick.
- **Add your profiles.** Once you have social profiles (YouTube, X, LinkedIn…), add their addresses as `sameAs` in `scripts/build-seo.js` so Google connects them to the site.
- **Be patient and consistent:** a few good links beat many bad ones, and they build over months.

---

## Emailing your users

**Admin → Email everyone** sends an update (a new feature, a follow-up, anything) from your own address to everyone who has
signed in. You pick the audience (everyone / people with a plan / people without), write a subject and message (`{{name}}` becomes
each person's first name), press **Send me a test**, then send. It goes out in small batches with a progress bar; a send can be stopped
and continued ("Recent emails → Continue sending"), failures are listed with the reason and can be retried, and **no one is ever emailed twice**.

**Every email has a personal one-click unsubscribe link** (and the headers that make Gmail / Apple Mail show an "Unsubscribe" button next to
your name). People who unsubscribe are never emailed again, and everyone can also switch the emails off in **Account → Update emails**.
Someone you pre-activated by email who has never signed in is not emailed.

**Set it up once** (these go in Netlify → Environment variables, like your other settings, then redeploy):

| Provider | `SMTP_HOST` | `SMTP_PORT` | `SMTP_USER` | `SMTP_PASS` |
|---|---|---|---|---|
| **Gmail** (quickest; about 500 emails a day) | `smtp.gmail.com` | `587` | your full Gmail address | an **App Password** (Google account → Security → 2-Step Verification → App passwords; your normal password will not work) |
| **Brevo** (free: 300 a day; good for more) | `smtp-relay.brevo.com` | `587` | your Brevo login email | your Brevo **SMTP key** (SMTP & API page) |
| **Resend** | `smtp.resend.com` (also set `SMTP_SECURE` = `true` and port `465`) | `465` | `resend` | your Resend API key |

…plus `EMAIL_FROM` = e.g. `KUKU Labs <hello@kukulabs.online>`. With Gmail it must be that same Gmail address. With Brevo or Resend you first
verify your domain (they give you DNS records to add at your registrar); do that, or your emails will land in spam. (Check your provider's page for the
current host and port.) Use "Send me a test" until it arrives in your inbox.

**Good manners and the law:** keep these to updates about the service itself, always keep the unsubscribe link (the app adds it), and have a lawyer in your
country look at the rules for marketing email (for example CAN-SPAM in the US, and GDPR / ePrivacy in the EU). A message to people who signed in about
the product they signed in to is the safe kind. Your Privacy Policy already describes these emails.

Because a serverless function can only run for a few seconds, the page sends 10 emails per request and keeps asking until everyone is done, so **keep the page open
while it runs** (the progress bar says so). Closing it is safe: just open Admin again and press "Continue sending".

---

## 4-. Checking a live site: `/api/setup-check`

Open `https://YOUR-ADDRESS/api/setup-check`. It lists, in plain words, anything that is wrong
(`problems`), the **exact address to register in Google** (`googleRedirectUri`), and yes/no answers for
the contact email, Google keys and hosted database. It contains nothing secret.

- **Google says `redirect_uri_mismatch`** → copy `googleRedirectUri` from that page and add it, character for
  character, under *Authorized redirect URIs* in Google Cloud (Google Auth Platform → Clients → your client).
  Wait a few minutes. Open the site only on the `APP_URL` address (the page warns you if you don't).
- **A setting "isn't working"** → after adding or changing any variable in Netlify you must run
  *Deploys → Trigger deploy → Deploy project*; only then do the server functions see it.

### Signed in with Google, but landed on the wrong address and got "took too long"?

Sign-in has to start and finish on **one** address: the one in `APP_URL`. The anti-forgery cookie is created on
the address where sign-in starts, and a browser never shows it to a different address. If `APP_URL` is
`https://something.netlify.app` but people open `https://kukulabs.online`, Google sends them back to the
netlify.app address and the cookie isn't there. To fix it for good:

1. Netlify → Environment variables → **`APP_URL`** = exactly the address you want people to use, e.g. `https://kukulabs.online` (https, no `/` at the end).
2. Google Cloud → your client → **Authorized redirect URIs** → add `https://kukulabs.online/api/auth/google/callback` (keep the old ones).
3. Netlify → **Domain management** → make `kukulabs.online` the **primary domain**, so the netlify.app and `www` addresses redirect to it.
4. **Deploys → Trigger deploy → Deploy project.** Then test in a private window.

The server now also moves anyone who starts sign-in on a different address to the `APP_URL` one first, and the page tidies
Google's long parameters out of the address bar. `/api/setup-check` shows `APP_URL` next to the address you opened.

## 4c. The free voice

Every account that has **never had a plan** can make **one free voice**: a single Text to Speech generation of
up to **5,000 characters**, once. Voice cloning is not included. After logging in, Text to Speech shows a
"Make your free voice" card; pressing the button loads the model and opens a one-generation Studio.
The voice is not saved, so the page tells people to download it (and warns before they close the page if they haven't).

How it is enforced: **the server** decides who may have it. Claiming is atomic (two tabs can't both get it), and the
voice engine is only delivered during a 60-minute window after claiming; finishing the voice, or the hour running out,
closes it for good. **The page** enforces the 5,000-character limit and "generate once", because the model runs on the
visitor's own device — so a determined developer could get around those two, and someone could make several Google
accounts to get several free voices (the Terms forbid it, but it can't be technically prevented). To change it, edit
`TRIAL_CHARS` and `TRIAL_WINDOW_MS` in `server/utils/config.js`, and the wording in `server/legal/content.js`.
Accounts that already had a plan are not offered a free voice, and paying accounts never see it.

---

## 4a. Privacy Policy, Terms and Google's branding check

The site has real **/privacy** and **/terms** pages (not `#/…` routes), written from what the
app actually does and readable without JavaScript. They show the contact address from
`CONTACT_EMAIL` (**set it**; also optionally `LEGAL_NAME` and `LEGAL_COUNTRY`), then redeploy.
A test keeps the policy honest: it fails if the cookies, third-party hosts or stored database
fields change without the policy being updated.

**Please have a lawyer in your country read both pages once.** The three business decisions in
them are the refund wording (Terms → "Plans, payment and access"), the liability cap, and the
governing law — change them in `server/legal/content.js`.

**If Google says "Branding verification issues"** (home page not registered to you / privacy
policy lacks content), do this *in order*:
1. Connect `kukulabs.online` to the site (section 4b) and set `APP_URL` to it. Google cannot tie
   `something.netlify.app` to you, because Netlify owns that domain.
2. Prove you own the domain: <https://search.google.com/search-console> → **Add property → Domain** →
   `kukulabs.online` → add the **TXT record** it shows (at your registrar, or in Netlify DNS) → **Verify**.
   Use the **same Google account** that owns the Cloud project.
3. Google Auth Platform → **Branding**: app name exactly **KUKU Labs**; home page
   `https://kukulabs.online`; privacy policy `https://kukulabs.online/privacy`; terms
   `https://kukulabs.online/terms`; Authorized domains: `kukulabs.online`; support email: yours.
4. Press **Verify branding** and wait (Google says a few minutes; if it still shows the old error,
   wait 24 hours and retry).

---

## 4b. Use your own domain (example: kukulabs.online)

Do this after the site works on its `…netlify.app` address. No code changes are needed.

**A. Add the domain to Netlify**
1. Netlify → your site → **Domain management** → **Add a domain** (or "Add custom domain").
2. Type `kukulabs.online` and confirm. Netlify offers to add `www.kukulabs.online` too — say yes.
3. Make **`kukulabs.online` the primary domain** (Domain management → the domain's *Options* → *Set as primary*). The other one then redirects to it automatically, so everyone ends up on one address.

**B. Point the domain at Netlify — choose ONE way (never both)**

*Way 1 — let Netlify run the DNS (easiest, recommended).*
1. In Domain management, next to `kukulabs.online` choose **Options → Set up Netlify DNS** and follow the prompts. Netlify shows **four nameservers**.
2. Log in where you bought the domain and replace its nameservers with those four ("Custom DNS" / "Custom nameservers"). Remove the old ones.
3. Wait. It's usually under an hour, but can take up to 24–48 hours.
   *(If the domain already has other records you need, such as email, copy them into Netlify DNS first.)*

*Way 2 — keep DNS at your registrar and add records there.*
| Type | Name / Host | Value |
|---|---|---|
| **ALIAS** / ANAME / flattened CNAME (if your registrar offers it) | `@` | `apex-loadbalancer.netlify.com` |
| **A** (use this if there's no ALIAS option) | `@` | `75.2.60.5` |
| **CNAME** | `www` | `your-site-name.netlify.app` |

Type the CNAME value exactly, without a trailing dot, and delete any old `@` or `www` records that conflict.

**C. HTTPS**
Netlify issues the free certificate by itself once DNS is correct. In **Domain management → HTTPS**, if it says it's waiting, press **Verify DNS configuration**, then **Provision certificate**. Wait until `https://kukulabs.online` opens with a padlock.

**D. Tell the app and Google about the new address** (this is what makes sign-in work on the new domain)
1. Netlify → **Environment variables** → change `APP_URL` to `https://kukulabs.online` → **Deploy → Trigger deploy**.
2. Google Cloud console → your client → **Authorized redirect URIs** → add `https://kukulabs.online/api/auth/google/callback` (keep the `netlify.app` one if you like).
3. Run through sign-in on the new domain. Anyone already signed in on the old address signs in again, because logins belong to one address.

*Optional:* in Google Auth Platform → **Branding → Authorized domains**, add `kukulabs.online`. Don't upload a logo to Google's consent screen unless you're ready for Google's extra brand review.

---

## 5. Activating people (your month-by-month control)

Sign in with an email listed in `ADMIN_EMAILS` → **Studio → Admin**.

- **Activate someone:** type their Google email → *Activate 1 month*. It works even if they've never signed in; the plan is waiting for them.
- **Continue:** on their row, *Add 1 month* (if still active, the month is added **after** their remaining days — nothing is wasted) or *Continue 1 month* (if expired, it restarts from today).
- **End now:** cuts access immediately. They show as *Expired*, and you can continue them later.
- Every action is listed under *Recent activity*.

### Adding more admins

Admins are exactly the emails listed in `ADMIN_EMAILS`. Add more by separating them with commas
(spaces and capital letters don't matter):

```
ADMIN_EMAILS=you@gmail.com,partner@gmail.com,helper@gmail.com
```

On Netlify: *Environment variables → ADMIN_EMAILS → Edit → Save → Trigger deploy*. On your computer:
edit `.env` and restart. The person signs in with that exact Google account (if they were already
signed in, they sign out and in again) and **Admin** appears. To remove an admin, delete their email
and redeploy. Being an admin does **not** give a plan — activate them like anyone else. Admins can
activate or end anyone's plan, so only add people you trust.

When a plan ends: the Studio locks, and the voice engine is refused by the server, so
the model can't be loaded. A Studio that's already open notices within about 45
seconds (or the moment the person switches back to the tab). When you continue
them, they press *Check again* (or just reopen the tab) — no re-login needed.

---

## 6. What to know about the engine

- **First open of the Studio downloads the model** (large; the loading screen shows
  real progress). The browser keeps it afterwards, so later visits start much faster.
- It's the same engine and model files as the VoiceForge reference. **Check the
  model's licence terms for commercial use and any attribution it requires** before
  charging for the service.
- Cloned voices are stored **in the person's own browser**, per account — only the
  voice "fingerprint" is kept, not their recording. Clearing browser data removes them.
- Languages: English, German, Italian, Portuguese, Spanish (what the engine ships).
- The per-generation limits are **10,000 characters with a plan** (`MAX_CHARS` in `public/assets/js/state.js` and `DEVICE_MAX_CHARS` in `server/utils/config.js`) and **5,000 for the free voice** (`TRIAL_CHARS`). Generations are unlimited in number.
- If you edit `server/engine/inference-worker.js`, run `npm run build:engine`.
- **Content-Security-Policy.** The pages people type into never allow string evaluation. The voice-engine worker is the one exception: its tokenizer library (`sentencepiece.js`) builds helper functions with `new Function(...)` at start-up, so the worker is served with its own policy that adds `'unsafe-eval'`. A worker runs under the policy in *its own* response, so this doesn't loosen the pages, and the worker has no access to the page, your cookies or the account. The policy lives in one place, `server/utils/csp.js`; `netlify.toml` must match it (a test checks that). If the browser console ever shows "violates Content Security Policy", the blocked address belongs there.
  address belongs in `server/utils/csp.js` **and** `netlify.toml` (keep the two the same).
  The voice-engine worker is the only thing allowed `unsafe-eval` (its tokenizer needs it);
  the pages people use never are.

**About security, honestly:** because the model runs on the visitor's device, nothing
can make it impossible for a determined developer to copy the engine file while
their plan is active. What *is* enforced on the server: logged-out visitors and
expired accounts can't download the engine, sign-in is verified by Google, session
tokens are stored hashed, admin actions are limited to `ADMIN_EMAILS`, cross-site
requests are rejected, and strict security headers are on.

---

## 6b. Updating a site that's already running

- **On your computer:** unzip the new version over the old folder (keep your `.env` and the `data/` folder), run `npm install`, then restart `npm run dev`.
- **On Netlify:** replace the files in your repository folder (keep `.git`), then `git add .`, `git commit -m "update"`, `git push`. Netlify redeploys by itself.

## 7. Logo and icons

Your logo is in `public/logo.svg`; the favicon and phone home-screen icons are
generated from it. To regenerate: `pip install pillow && python3 scripts/make-icons.py`.

## 8. Project map

```
public/                 the whole website (served as-is)
  assets/js/app.js        router, nav, footer
  assets/js/studio.js     Studio shell, model loading, plan checks
  assets/js/tts.js        Text to Speech + generation
  assets/js/clone.js      Voice Cloning
  assets/js/results.js    generated-voice cards (the filling equalizer)
  assets/js/overlay.js    the white loading / cloning screens
  assets/js/admin.js      your Admin panel
server/                 Express API (sign-in, plans, admin, engine delivery)
  engine/                 the VoiceForge worker (patched) — served only to active plans
netlify/functions/api.js  runs the same server on Netlify
tests/                  server and engine-worker tests
```
