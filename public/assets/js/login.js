// login.js — the sign-in card. "Continue with Google" starts the real flow.
import { mark } from "./logo.js";
import { ctx } from "./ctx.js";
import { esc } from "./api.js";

const MESSAGES = {
  cancelled: "Google sign-in was cancelled.",
  expired: "That sign-in took too long. Please try again.",
  unverified: "Your Google email address isn’t verified, so we can’t sign you in with it.",
  not_configured: "Google sign-in isn’t set up on this site yet.",
  failed: "We couldn’t sign you in with Google. Please try again.",
};

export function mount(view, { params }) {
  const err = params.get("error");
  const code = params.get("code");
  const msg = err ? MESSAGES[err] || MESSAGES.failed : "";
  const enabled = ctx.config.googleEnabled !== false;

  view.innerHTML = `
  <section class="login-wrap" style="min-height:100vh;display:flex;align-items:center;justify-content:center;position:relative;box-sizing:border-box;overflow:hidden">
    <div class="glow" style="position:absolute;left:50%;top:50%;width:900px;height:600px;transform:translate(-50%,-50%);background:radial-gradient(closest-side at 30% 50%,rgba(110,150,255,.3),transparent),radial-gradient(closest-side at 70% 45%,rgba(255,170,200,.26),transparent),radial-gradient(closest-side at 50% 80%,rgba(150,225,215,.3),transparent);filter:blur(50px);pointer-events:none"></div>
    <div class="login-card" style="position:relative;width:100%;max-width:420px;border-radius:32px;background:rgba(255,255,255,.62);backdrop-filter:blur(30px) saturate(180%);-webkit-backdrop-filter:blur(30px) saturate(180%);border:1px solid rgba(255,255,255,.9);box-shadow:0 1px 0 #fff inset,0 40px 90px -30px rgba(40,60,120,.25),0 0 0 .5px rgba(0,0,0,.07);text-align:center;animation:kin 1.2s cubic-bezier(.16,1,.3,1) both;box-sizing:border-box">
      <span style="display:inline-flex;align-items:center;justify-content:center">${mark(54)}</span>
      <h1 style="margin:24px 0 0;font-size:30px;letter-spacing:-.04em;font-weight:600">Welcome to KUKU Labs</h1>
      <p style="margin:10px 0 0;color:#515154;line-height:1.5">Log in or create your account with Google.</p>
      <a href="/api/auth/google" id="googleBtn" class="gbtn"><span style="font-weight:700;font-size:18px;font-family:Arial,sans-serif;color:#4285F4">G</span>Continue with Google</a>
      <p id="loginErr" role="alert" style="margin:18px 0 0;color:#c0392b;font-size:14px;line-height:1.5;${msg ? "" : "display:none"}">${esc(msg)}${code ? `<br><span style="color:#86868b;font-size:12px">(${esc(code)})</span>` : ""}</p>
      <p style="margin:24px 0 0;color:#86868b;font-size:13px;line-height:1.6">By continuing you agree to our <a href="#/terms">Terms &amp; Conditions</a>.</p>
    </div>
  </section>`;

  if (!enabled) {
    const e = view.querySelector("#loginErr");
    e.style.display = "block";
    e.textContent = MESSAGES.not_configured;
  }
}
