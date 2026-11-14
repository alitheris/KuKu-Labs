// shell.js — the page frame: the top bar and the footer.
//
// Pure functions (no DOM, no imports) so the SAME markup is used by the app (app.js) and by the build script
// that writes the static pages (scripts/build-seo.js). `mark` is the logo SVG, passed in by the caller.
//   spa: true  → links are in-app (#/studio) ;  spa: false → links work from any static page (/#/studio)

// (The Affiliate link is shown to everyone: visitors get the program page, signed-in people their affiliate dashboard.)
export function navHtml({ signedIn = false, spa = true, mark = "" } = {}) {
  const home = spa ? "#/" : "/", studio = spa ? "#/studio" : "/#/studio", account = spa ? "#/account" : "/#/account", login = spa ? "#/login" : "/#/login";
  return `<div class="nav-wrap"><div class="nav"${signedIn ? ' data-in="1"' : ""}>
    <a href="${home}" class="brand" aria-label="KUKU Labs home">${mark}<span>KUKU Labs</span></a>
    <div class="nav-links">
      <a href="${home}" id="navTools" class="opt">Tools</a>
      ${signedIn ? `<a href="${studio}">Studio</a><a href="${account}">Account</a>` : ""}
      <a href="${signedIn ? (spa ? "#/affiliate" : "/#/affiliate") : "/affiliate-program"}" class="nav-aff" title="Earn $2 for every subscriber you bring">Affiliate</a>
      <a href="/pricing" class="opt-s">Pricing</a>
      <a href="/terms" class="opt">Terms</a>
    </div>
    ${signedIn ? `<button class="nav-pill" id="navOut">Log out</button>` : `<a href="${login}" class="nav-pill">Log in</a>`}
  </div></div>`;
}

const L = 'style="color:#6e6e73"';
export function footHtml({ signedIn = false, spa = true } = {}) {
  const studio = spa ? "#/studio" : "/#/studio", account = spa ? "#/account" : "/#/account", login = spa ? "#/login" : "/#/login";
  return `<div class="foot">
      <div style="max-width:300px"><div style="font-weight:600;font-size:17px;letter-spacing:-.02em">KUKU Labs</div><p style="color:#6e6e73;line-height:1.55;font-size:14px">Text to speech, voice cloning and a voice enhancer that run in your browser.</p></div>
      <div class="foot-cols">
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Tools</span>${signedIn ? `<a href="${studio}" ${L}>Studio</a>` : ""}<a href="/text-to-speech" ${L}>Text to Speech</a><a href="/voice-cloning" ${L}>Voice Cloning</a><a href="/voice-enhancer" ${L}>Voice Enhancer</a><a href="/voice-editor" ${L}>Voice Editor</a><a href="/thumbnail-generator" ${L}>Thumbnail Generator</a><a href="/pricing" ${L}>Pricing</a></div>
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Company</span><a href="/terms" ${L}>Terms &amp; Conditions</a><a href="/affiliate-program" ${L}>Affiliate program</a><a href="/credits" ${L}>Credits</a><a href="/privacy" ${L}>Privacy Policy</a>${signedIn ? `<a href="${account}" ${L}>Account</a><a href="${spa ? "#/" : "/"}" id="footLogin" data-out="1" ${L}>Log out</a>` : `<a href="${login}" ${L}>Log in</a>`}</div>
        <div style="display:flex;flex-direction:column;gap:12px"><span style="color:#1d1d1f;font-weight:600">Explore</span><a href="/voices" ${L}>Voice library</a><a href="/premium-ai-voices" ${L}>Premium AI voices</a><a href="/urdu-text-to-speech" ${L}>Urdu text to speech</a><a href="/hindi-text-to-speech" ${L}>Hindi text to speech</a><a href="/arabic-text-to-speech" ${L}>Arabic text to speech</a><a href="/elevenlabs-alternative" ${L}>ElevenLabs alternative</a><a href="/murf-alternative" ${L}>Murf AI alternative</a><a href="/unlimited-text-to-speech" ${L}>Unlimited text to speech</a><a href="/english-text-to-speech" ${L}>English voices</a><a href="/french-text-to-speech" ${L}>French voices</a><a href="/german-text-to-speech" ${L}>German voices</a><a href="/spanish-text-to-speech" ${L}>Spanish voices</a><a href="/portuguese-text-to-speech" ${L}>Portuguese voices</a><a href="/how-to-clone-a-voice" ${L}>How to clone a voice</a><a href="/text-to-speech-for-youtube" ${L}>Text to speech for YouTube</a></div>
      </div>
    </div>
    <div class="foot-copy">© 2026 KUKU Labs. All rights reserved.</div>`;
}

export const FOOT_STYLE = "background:#f5f5f7;padding:56px 24px;border-top:1px solid rgba(0,0,0,.06)";
