# KUKU Labs

Text to speech and voice cloning in one studio. The voice model runs **on the
visitor's own device** (in the browser) using the VoiceForge engine
(Kyutai Pocket TTS via ONNX Runtime Web). Your server only handles sign-in,
who has an active plan, and handing the engine to people who are allowed to use it.

- **Live tools:** Text to Speech, Voice Cloning (saved in a "Cloned voices" section).
- **Coming soon (UI visible, inactive):** Photo Generation, Voice Cropping, Voice Enhancer, Script Writer.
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

## 4. Put it online (Netlify + Turso, both have free tiers)

Netlify's servers have no permanent disk, so accounts and plans live in a small hosted database (Turso).

**Database**
1. Sign up at <https://turso.tech>, create a database (any name, nearest region).
2. Copy its **URL** (`libsql://…`) and create an **auth token**.

**Site**
1. Put this folder in a GitHub repository.
2. In Netlify: **Add new site → Import an existing project** → pick the repo. The build settings come from `netlify.toml`; nothing to change.
3. **Site configuration → Environment variables** — add: `APP_URL` (your Netlify address, `https://…`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAILS`, `SUPPORT_CONTACT`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`.
4. Add your live callback address to the Google client (section 2, step 3), then **Deploy**.
5. Open the site, sign in with your admin Google account, and you'll see **Admin** in the Studio sidebar.

---

## 5. Activating people (your month-by-month control)

Sign in with an email listed in `ADMIN_EMAILS` → **Studio → Admin**.

- **Activate someone:** type their Google email → *Activate 1 month*. It works even if they've never signed in; the plan is waiting for them.
- **Continue:** on their row, *Add 1 month* (if still active, the month is added **after** their remaining days — nothing is wasted) or *Continue 1 month* (if expired, it restarts from today).
- **End now:** cuts access immediately. They show as *Expired*, and you can continue them later.
- Every action is listed under *Recent activity*.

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
- The 5,000-character limit per generation is `MAX_CHARS` in `public/assets/js/state.js`.
- If you edit `server/engine/inference-worker.js`, run `npm run build:engine`.
- If the browser console shows "violates Content Security Policy", the blocked
  address belongs in the lists in `server/app.js` **and** `netlify.toml`.

**About security, honestly:** because the model runs on the visitor's device, nothing
can make it impossible for a determined developer to copy the engine file while
their plan is active. What *is* enforced on the server: logged-out visitors and
expired accounts can't download the engine, sign-in is verified by Google, session
tokens are stored hashed, admin actions are limited to `ADMIN_EMAILS`, cross-site
requests are rejected, and strict security headers are on.

---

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
