// shell.js — the page frame: the top bar and the footer.
//
// Pure functions (no DOM, no imports) so the SAME markup is used by the app (app.js) and by the build script
// that writes the static pages (scripts/build-seo.js). `mark` is the logo SVG, passed in by the caller.
//   spa: true  → links are in-app (#/studio) ;  spa: false → links work from any static page (/#/studio)

/** upgrade: this signed-in person has no plan yet, so the button on the right leads to the plans (Log out is a plain link next to it, and in the footer). */
export function navHtml({ signedIn = false, upgrade = false, spa = true, mark = "" } = {}) {
  const at = (p) => (spa ? `#/${p}` : `/#/${p}`);
  return `<div class="nav-wrap"><div class="nav"${signedIn ? ' data-in="1"' : ""}>
    <a href="${spa ? "#/" : "/"}" class="brand" aria-label="KUKU Labs home">${mark}<span>KUKU Labs</span></a>
    <div class="nav-links">
      ${signedIn ? `<a href="${at("studio")}">Studio</a>` : ""}
      <a href="${spa ? "#/voices" : "/voices"}" class="${signedIn ? "opt" : ""}">Voices</a>
      <a href="/pricing" class="${signedIn ? "opt" : ""}">Pricing</a>
      ${signedIn ? `<a href="${at("account")}">Account</a>` : ""}
      <a href="${signedIn ? at("affiliate") : "/affiliate-program"}" class="opt">Affiliate</a>
    </div>
    <div class="nav-end">${signedIn
      ? `<button class="nav-in opt" id="navOut">Log out</button>${upgrade ? `<a href="${at("buy")}" class="nav-pill" data-pw="nav">Go unlimited</a>` : `<a href="${at("studio")}" class="nav-pill">Open Studio</a>`}`
      : `<a href="${at("login")}" class="nav-in">Log in</a><a href="${at("studio")}" class="nav-pill">Start free</a>`}</div>
  </div></div>`;
}

const L = 'style="color:#6e6e73"';
export function footHtml({ signedIn = false, spa = true } = {}) {
  const studio = spa ? "#/studio" : "/#/studio", account = spa ? "#/account" : "/#/account", login = spa ? "#/login" : "/#/login";
  return `<div class="foot">
      <div style="max-width:300px"><div style="font-weight:600;font-size:17px;letter-spacing:-.02em">KUKU Labs</div><p style="color:#6e6e73;line-height:1.55;font-size:14px">Text to speech, voice cloning and audio clean-up, in your browser.</p></div>
      <div class="foot-cols">
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Tools</span>${signedIn ? `<a href="${studio}" ${L}>Studio</a>` : ""}<a href="/text-to-speech" ${L}>Text to Speech</a><a href="/voice-cloning" ${L}>Voice Cloning</a><a href="/voice-enhancer" ${L}>Voice Enhancer</a><a href="/voice-editor" ${L}>Voice Editor</a><a href="/thumbnail-generator" ${L}>Thumbnail Generator</a><a href="/pricing" ${L}>Pricing</a></div>
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Company</span><a href="/terms" ${L}>Terms &amp; Conditions</a><a href="/affiliate-program" ${L}>Affiliate program</a><a href="/credits" ${L}>Credits</a><a href="/privacy" ${L}>Privacy Policy</a>${signedIn ? `<a href="${account}" ${L}>Account</a><a href="${spa ? "#/" : "/"}" id="footLogin" data-out="1" ${L}>Log out</a>` : `<a href="${login}" ${L}>Log in</a>`}</div>
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Explore</span><a href="/voices" ${L}>Voice library</a><a href="/premium-ai-voices" ${L}>Premium AI voices</a><a href="/urdu-text-to-speech" ${L}>Urdu text to speech</a><a href="/hindi-text-to-speech" ${L}>Hindi text to speech</a><a href="/arabic-text-to-speech" ${L}>Arabic text to speech</a><a href="/elevenlabs-alternative" ${L}>ElevenLabs alternative</a><a href="/murf-alternative" ${L}>Murf AI alternative</a><a href="/unlimited-text-to-speech" ${L}>Unlimited text to speech</a><a href="/english-text-to-speech" ${L}>English voices</a><a href="/french-text-to-speech" ${L}>French voices</a><a href="/german-text-to-speech" ${L}>German voices</a><a href="/spanish-text-to-speech" ${L}>Spanish voices</a><a href="/portuguese-text-to-speech" ${L}>Portuguese voices</a><a href="/how-to-clone-a-voice" ${L}>How to clone a voice</a><a href="/remove-background-noise-from-audio" ${L}>Remove background noise</a><a href="/text-to-speech-for-youtube" ${L}>Text to speech for YouTube</a></div>
      </div>
    </div>
    <div class="foot-copy">© 2026 KUKU Labs. All rights reserved.</div>`;
}

export const FOOT_STYLE = "background:#f5f5f7;padding:56px 24px;border-top:1px solid rgba(0,0,0,.06)";
