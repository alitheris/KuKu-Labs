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

## Payments (Stripe)

People buy the Monthly plan with **Stripe Checkout** (Stripe's own hosted page: your site never sees a card), and **the plan switches on automatically**.
How it works: *Buy* (`#/buy`) → `POST /api/stripe/checkout` creates a Checkout Session (the price, $10 for one month, is set on the server) → the customer pays on
Stripe → **Stripe sends a signed message to `/api/stripe/webhook`** → the server verifies the signature and, in one all-or-nothing database step, records the payment,
adds one month to the plan (to the end of the current plan, or from today if it had ended) and writes the audit line. A payment can only ever switch a plan on **once**
(the Checkout Session id is the primary key of the `payments` table), however many times Stripe repeats the message. A full refund in Stripe takes that month
back off; partial refunds and disputes are left for you to decide in the Dashboard. The page the customer returns to also asks Stripe "did it go through?" if the
message is slow, using the same once-only activation. Admin activation by hand still works.

**Set-up (test mode first, then live).** In Netlify → Site configuration → Environment variables (tick *Contains secret values*): `STRIPE_SECRET_KEY` (a restricted key, `rk_...`, with
*Checkout Sessions: Write*) and `STRIPE_WEBHOOK_SECRET` (`whsec_...`). In the Stripe Dashboard (Developers → Webhooks → Add endpoint): URL
`https://kukulabs.online/api/stripe/webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`.
Payments switch on only when **both** values are set (`/api/setup-check` shows `paymentsEnabled` and the mode, never the values). Test with card `4242 4242 4242 4242`.
**Test mode and live mode are separate:** to go live, repeat it with your *live* key and a *live* webhook endpoint and replace the two values. Never put keys in code or in GitHub.
Tests: `tests/stripe.test.js` (signatures, once-only activation, refunds, the Netlify raw-body path).

## Text to Speech: On device and Cloud

**On device** runs the voice model in the visitor's own browser: private, unlimited, up to **10,000 characters** per generation with the Monthly plan (5,000 for the free voice). **Cloud** is made by OpenRouter → Fish Audio: faster, with voice cloning and style control, but **not private** (the text and any
voice sample go to those companies, which may train on them; the Privacy Policy and Terms say so). Cloud comes with the Monthly plan:
**2 generations a day, up to 5,000 characters each, 300,000 characters a month** (`CLOUD_LIMITS` in `server/utils/config.js`; the day and month are UTC).
A failed or cancelled generation is given back.

**Setting it up (Netlify → Site configuration → Environment variables):** `OPENROUTER_API_KEY` is the only required one (create it at
openrouter.ai/settings/keys). The key stays on the server: the browser only talks to `/api/cloud/*`. Optional: `CLOUD_TTS_MODEL` (default
`fish-audio/s2.1-pro-free`), `CLOUD_VOICES` (`Name=voiceid; Name=voiceid`, ids from fish.audio), `CLOUD_CLONING` (`on`/`off`), `CLOUD_RECOMMENDED_CHARS`
(long-text warning, default 3000), `CLOUD_CHUNK_CHARS` (text is sent in pieces of this size, default 1000; lower it if generations time out),
`CLOUD_DAILY_REQUESTS` / `CLOUD_REQUESTS_PER_MINUTE` (keeps the whole site under OpenRouter's limits). See `.env.example`.

**Know before you launch:** the "-free" model is meant for testing / low volume. OpenRouter limits free models to 20 requests a minute and 50 a day
(1,000 a day once you have bought $10 of credits), shared by your whole site. One 5,000-character generation is about 5-7 requests, so set
`CLOUD_DAILY_REQUESTS=45` until you have bought credits (the default 900 assumes you have), or switch `CLOUD_TTS_MODEL` to the paid model.
Cloud voice cloning uses OpenRouter's `input_references`; if the provider does not support it for your model, set `CLOUD_CLONING=off`.
**First test after deploying:** open `/api/setup-check` (it shows `cloudConfigured: true`), then make one short Cloud generation as a paid account.

**Usage on the Account page:** Cloud (generations today, characters this month), On device (how many generations and characters, and a bar that grows with use
but never fills, because it is unlimited) and the Voice Enhancer (runs and minutes). The browser reports each finished on-device generation to
`/api/usage/device` (a count and a length, never the text or audio); `GET /api/usage` feeds the page.

## On-device generation speed (and what NOT to change)

The voice engine runs ONNX Runtime 1.18.0 (from jsDelivr) with **one thread** (`ort.env.wasm.numThreads = 1` in `server/engine/inference-worker.js`).
**Do not raise it.** A previous attempt to use several CPU threads (with cross-origin isolation headers) stopped the model from loading for everyone,
with `Uncaught [object ErrorEvent]`. That was reproduced with the real ONNX Runtime: with more than one thread the runtime's helper workers fail to start,
whether the runtime is loaded from a CDN or from this site. `tests/engine-safety.test.js` guards against it (one thread only, no cross-origin-isolation headers,
the served engine matches its source).

What keeps generation quick today: each on-device generation is limited to **10,000 characters** with a plan (about ten minutes of speech; 5,000 for the free voice), so it finishes in a
reasonable time on most devices, and Cloud mode is there for people who want it faster. Real multi-threading would need a different runtime build or a newer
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
- The per-generation limits are **10,000 characters On device with a plan** (`MAX_CHARS` in `public/assets/js/state.js` and `DEVICE_MAX_CHARS` in `server/utils/config.js`), **5,000 for the free voice** (`TRIAL_CHARS`) and **5,000 in the Cloud** (`CLOUD_LIMITS`). On device is unlimited in how many you make.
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
