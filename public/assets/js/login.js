// login.js — the sign-in card: Google, an emailed sign-in link (no password to remember), or a password for people who set one.
// An account is created the first time someone signs in with Google or with a link. A password never creates one: it is set afterwards,
// on the Account page, once the address has been proven.
import { mark } from "./logo.js";
import { ctx } from "./ctx.js";
import { api, esc } from "./api.js";

const MESSAGES = {
  cancelled: "Google sign-in was cancelled.",
  expired: "That sign-in took too long, or it started on a different web address. Please open the site’s main address and try again.",
  unverified: "Your Google email address isn’t verified, so we can’t sign you in with it.",
  not_configured: "Google sign-in isn’t set up on this site yet.",
  failed: "We couldn’t sign you in with Google. Please try again.",
  link_expired: "That sign-in link has been used or is more than 15 minutes old. Enter your email and we’ll send a new one.",
};

export function mount(view, { params }) {
  const err = params.get("error");
  const code = params.get("code");
  const msg = err ? MESSAGES[err] || MESSAGES.failed : "";
  const google = ctx.config.googleEnabled !== false;
  const email = !!ctx.config.emailLoginEnabled;
  let mode = "link"; // "link" (email me a sign-in link) or "password"

  view.innerHTML = `
  <section class="login-wrap" style="min-height:100vh;display:flex;align-items:center;justify-content:center;position:relative;box-sizing:border-box;overflow:hidden">
    <div class="glow" style="position:absolute;left:50%;top:50%;width:900px;height:600px;transform:translate(-50%,-50%);background:radial-gradient(closest-side at 30% 50%,rgba(110,150,255,.3),transparent),radial-gradient(closest-side at 70% 45%,rgba(255,170,200,.26),transparent),radial-gradient(closest-side at 50% 80%,rgba(150,225,215,.3),transparent);filter:blur(50px);pointer-events:none"></div>
    <div class="login-card" style="position:relative;width:100%;max-width:420px;border-radius:32px;background:rgba(255,255,255,.62);backdrop-filter:blur(30px) saturate(180%);-webkit-backdrop-filter:blur(30px) saturate(180%);border:1px solid rgba(255,255,255,.9);box-shadow:0 1px 0 #fff inset,0 40px 90px -30px rgba(40,60,120,.25),0 0 0 .5px rgba(0,0,0,.07);text-align:center;animation:kin 1.2s cubic-bezier(.16,1,.3,1) both;box-sizing:border-box">
      <span style="display:inline-flex;align-items:center;justify-content:center">${mark(54)}</span>
      <h1 style="margin:24px 0 0;font-size:30px;letter-spacing:-.04em;font-weight:600">Welcome to KUKU Labs</h1>
      <p style="margin:10px 0 0;color:#515154;line-height:1.5">${email ? "Sign in or create your free account. No password needed." : "Log in or create your account with Google."}</p>
      <p id="loginErr" role="alert" style="margin:18px 0 0;color:#c0392b;font-size:14px;line-height:1.5;${msg ? "" : "display:none"}">${esc(msg)}${code ? `<br><span style="color:#86868b;font-size:12px">(${esc(code)})</span>` : ""}</p>
      ${email ? `
      <form id="mailForm" class="lg-form" novalidate>
        <label class="lg-lbl" for="lgEmail">Email</label>
        <input id="lgEmail" class="inp" type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" required>
        <div id="pwRow" hidden>
          <label class="lg-lbl" for="lgPass">Password</label>
          <input id="lgPass" class="inp" type="password" name="password" autocomplete="current-password">
        </div>
        <button class="act" id="lgGo" type="submit">Email me a sign-in link</button>
        <p id="lgMsg" class="lg-msg" role="status" aria-live="polite" hidden></p>
        <button type="button" class="linkbtn lg-switch" id="lgSwitch">Use a password instead</button>
      </form>
      <div class="lg-or" aria-hidden="true"><span>or</span></div>` : ""}
      <a href="/api/auth/google" id="googleBtn" class="gbtn"${email ? ' style="margin-top:0"' : ""}><svg class="g-logo" width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Continue with Google</span></a>
      <p style="margin:24px 0 0;color:#86868b;font-size:13px;line-height:1.6">By continuing you agree to our <a href="/terms">Terms &amp; Conditions</a> and <a href="/privacy">Privacy Policy</a>. <a href="#/studio">Try it first, without an account</a>.</p>
    </div>
  </section>`;

  const $ = (s) => view.querySelector(s);
  if (!google) {
    $("#googleBtn").hidden = true;
    const or = $(".lg-or"); if (or) or.hidden = true;
    if (!email) { const e = $("#loginErr"); e.style.display = "block"; e.textContent = MESSAGES.not_configured; }
  }
  if (!email) return;

  const form = $("#mailForm"), mail = $("#lgEmail"), pass = $("#lgPass"), go = $("#lgGo"), out = $("#lgMsg");
  const say = (text, bad) => { out.hidden = !text; out.textContent = text || ""; out.classList.toggle("bad", !!bad); };
  function paintMode() {
    $("#pwRow").hidden = mode !== "password";
    go.textContent = mode === "password" ? "Sign in" : "Email me a sign-in link";
    $("#lgSwitch").textContent = mode === "password" ? "Email me a sign-in link instead" : "Use a password instead";
    say("");
  }
  $("#lgSwitch").addEventListener("click", () => { mode = mode === "password" ? "link" : "password"; paintMode(); (mode === "password" && mail.value ? pass : mail).focus(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const address = mail.value.trim();
    if (!address) { say("Enter your email address first.", true); return mail.focus(); }
    if (mode === "password" && !pass.value) { say("Enter your password, or use a sign-in link instead.", true); return pass.focus(); }
    go.disabled = true;
    const label = go.textContent;
    go.textContent = mode === "password" ? "Signing in…" : "Sending…";
    try {
      if (mode === "password") {
        await api.post("/api/auth/password", { email: address, password: pass.value });
        await ctx.refresh();
        let next = null;
        try { next = sessionStorage.getItem("kuku_after_login"); } catch (er) { /* private mode */ }
        location.hash = /^#\/(buy(\?plan=(pro_)?(monthly|yearly))?|studio(\?tool=(tts|ctts|enh|clone|cclone))?|voices(\/[\w-]+)?)$/.test(next || "") ? next : "#/studio";
        return;
      }
      const r = await api.post("/api/auth/magic", { email: address });
      form.classList.add("sent");
      say(`${r.message} Open it on this device and you’re in. Nothing arrived? Check spam, or press the button again in a minute.`);
      go.textContent = "Send it again";
    } catch (er) {
      say(er.message || "That didn’t work. Check your connection and try again.", true);
      go.textContent = label;
    } finally { go.disabled = false; }
  });
  mail.focus({ preventScroll: true });
}
