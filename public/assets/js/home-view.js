// home-view.js — the home page's markup. A pure function (no DOM), used twice with the same result: by the build script, which writes it into
// index.html (so the page is readable at once, and by crawlers that run no JavaScript), and by home.js, which makes it work.
// f: the site's numbers (site-facts.js, written by the build script from the limits and prices the server enforces).
import { DEMOS, CLONE, ENHANCE } from "./home-demos.js";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bars = (p) => p.map((h) => `<i style="height:${h}%"></i>`).join("");
const mmss = (s) => `0:${String(Math.round(s)).padStart(2, "0")}`;

/** Pages this page links to: [address, words]. (scripts/build-seo.js stops if one of them doesn't exist.) */
export const LANGUAGE_LINKS = [["urdu-text-to-speech", "Urdu"], ["hindi-text-to-speech", "Hindi"], ["arabic-text-to-speech", "Arabic"], ["english-text-to-speech", "English"], ["spanish-text-to-speech", "Spanish"], ["french-text-to-speech", "French"], ["german-text-to-speech", "German"], ["portuguese-text-to-speech", "Portuguese"]];
export const GUIDE_LINKS = [["remove-background-noise-from-audio", "How to remove background noise from audio"], ["how-to-clone-a-voice", "How to clone a voice"], ["text-to-speech-for-youtube", "Text to speech for YouTube"], ["private-vs-cloud-text-to-speech", "Private or cloud text to speech?"], ["elevenlabs-alternative", "KUKU Labs and ElevenLabs compared"], ["murf-alternative", "KUKU Labs and Murf compared"], ["unlimited-text-to-speech", "Unlimited text to speech"], ["unlimited-voice-cloning", "Unlimited voice cloning"]];

const player = (id, c, label) => `<div class="hp" data-clip="${id}" data-src="${c.src}"><button type="button" class="hp-play" aria-label="Play: ${esc(label)}"><span aria-hidden="true">▶</span></button><div class="hp-body"><div class="hp-label">${esc(label)}</div><div class="hp-bars" aria-hidden="true">${bars(c.peaks)}</div></div><span class="hp-time">${mmss(c.seconds)}</span></div>`;

export function faq(f) {
  return [
    ["Is Basic really unlimited?", `Yes, for the private voices and private voice cloning. They run on your own device, so we don’t pay for each voiceover and don’t have to count them. One voiceover can be up to ${f.maxChars} characters, and you can make as many as you like. Premium cloud voices are made on a provider’s servers, so they have a monthly allowance: ${f.cloudBasic} characters on Basic and ${f.cloudPro} on Pro.`],
    ["Can I use the audio in YouTube videos, ads and client work?", "Yes. You own the audio you make here, as far as the law allows, and we claim no rights in it. If you clone a voice, it has to be your own or one you have permission to use. Some platforms ask you to label realistic synthetic speech, so check their current rules."],
    ["What do I need to run it?", "A recent version of Chrome, Edge, Firefox or Safari, on a computer or a phone. The main voices are downloaded once, about 80 MB, and stay in your browser after that. The premium cloud voices need no download."],
    ["Which languages can it speak?", `Private voices speak English, French, German, Spanish, Portuguese, Italian and Korean. Premium cloud voices speak ${f.cloudLanguages} languages, including Urdu, Hindi, Arabic and Bengali.`],
    ["How do I cancel?", "Open your Account page and press Cancel subscription. You keep your plan until the end of the time you paid for."],
    ["What happens to my text and recordings?", "With private voices, voice cloning and the Voice Enhancer, they stay on your device. If you choose a premium cloud voice, your text is sent to our cloud speech provider to make the audio, and the screen says so."],
  ];
}

/** The three plans. `p` holds the prices as words; home.js replaces them when the owner has changed one or started a sale. */
function plans(f, signedIn) {
  const buy = (k) => `/#/buy?plan=${k}`;
  return `<div class="hx-plans">
    <div class="hx-plan"><h3>Free</h3><div class="hx-price">$0</div><p class="hx-per">For trying it out and small jobs</p>
      <ul><li>${f.freeChars} characters every week</li><li>Every private voice</li><li>Voice cloning</li><li>Unlimited Voice Enhancer</li><li>MP3, WAV and subtitle files</li><li>${f.cloudTrial} premium characters to try, once</li></ul>
      <a class="btn-ghost" data-cta href="#/studio">${signedIn ? "Open Studio" : "Start free"}</a></div>
    <div class="hx-plan on"><h3>Basic <span>Recommended</span></h3><div class="hx-price"><b data-price="monthly">${f.priceM}</b><small>a month</small></div><p class="hx-per">or ${f.priceY} a year, which saves ${f.saveY}</p>
      <ul><li>Unlimited private voiceovers</li><li>Unlimited voice cloning</li><li>Up to ${f.maxChars} characters each</li><li>${f.cloudBasic} premium characters a month</li><li>Everything in Free</li></ul>
      <a class="btn-dark" href="${buy("monthly")}">Get Basic</a></div>
    <div class="hx-plan"><h3>Pro</h3><div class="hx-price"><b data-price="pro_monthly">${f.priceProM}</b><small>a month</small></div><p class="hx-per">or ${f.priceProY} a year, which saves ${f.saveProY}</p>
      <ul><li>Everything in Basic</li><li>${f.cloudPro} premium characters a month</li><li>${f.cloudLanguages} languages, including Urdu, Hindi and Arabic</li><li>Up to ${f.clonesPro} cloud-cloned voices</li></ul>
      <a class="btn-ghost" href="${buy("pro_monthly")}">Get Pro</a></div>
  </div>`;
}

export function homeHtml(f, { signedIn = false } = {}) {
  const d = DEMOS[0], start = signedIn ? "Open Studio" : "Start free";
  return `<div class="hx" data-home>
<section class="hx-hero">
  <a href="/pricing#plans" class="hero-new hero-sale" data-sale-pill hidden></a>
  <h1>Unlimited voiceovers.<br>One flat price.</h1>
  <p class="hx-sub">Write a script, choose a voice and download the audio. <span data-price="monthly">${f.priceM}</span> a month for as many voiceovers as you want to make, and free to start.</p>
  <div class="hx-demo" id="demo">
    <div class="hx-chips" role="group" aria-label="Choose an example">${DEMOS.map((x, i) => `<button type="button" data-demo="${i}" aria-pressed="${i === 0}"><b>${esc(x.name)}</b><span>${esc(x.label)}</span></button>`).join("")}</div>
    <textarea id="demoText" rows="3" maxlength="${f.guestChars.replace(/\D/g, "")}" aria-label="Text to read out loud" spellcheck="false">${esc(d.text)}</textarea>
    <div class="hx-bar">
      <button type="button" class="hx-play" id="demoPlay"><span aria-hidden="true">▶</span> <span id="demoLabel">Play</span></button>
      <div class="hp-bars" id="demoBars" aria-hidden="true">${bars(d.peaks)}</div>
      <span class="hp-time" id="demoTime">${mmss(d.seconds)}</span>
    </div>
    <p class="hx-hint" id="demoHint">Click the text and write your own words to hear them.</p>
  </div>
  <div class="hx-cta"><a class="btn-dark" data-cta href="#/studio">${start}</a><a class="btn-ghost" href="/pricing">See pricing</a></div>
  <p class="hero-trust"><span>No account or card needed to try</span><span>Cancel any time</span><span>You own the audio</span></p>
</section>

<section class="hx-sec" id="voices">
  <div class="hx-head"><h2>${f.voices} natural voices, sorted by the job.</h2>
    <p>Listen to a few. They all read the same two sentences, and they are unlimited on a plan.</p></div>
  <div class="hv-cols">${f.featured.map((g) => `<div class="hv-col"><h3>${esc(g.label)}</h3>${g.voices.map((v) => `<div class="hv" data-src="${esc(v.sample)}"><button type="button" class="hv-play" aria-label="Hear ${esc(v.name)}"><span aria-hidden="true">▶</span></button><div class="hv-id"><b>${esc(v.name)}</b><span>${esc(v.traits)}</span></div><button type="button" class="hv-use" data-usevoice="${esc(v.id)}" aria-label="Use ${esc(v.name)}">Use</button></div>`).join("")}<a class="hv-more" href="#/voices?use=${g.id}">More for ${esc(g.label.toLowerCase())}</a></div>`).join("")}</div>
</section>

<section class="hx-sec alt">
  <div class="hx-split">
    <div><p class="hx-eye">Voice cloning</p><h2>A few seconds of speech, and it’s your voice.</h2>
      <p>Record yourself or upload a file. KUKU Labs finds the clearest part, works out the words by itself and builds the voice on your device. Then it reads anything you write.</p>
      <a class="btn-ghost" href="#/studio?tool=clone">Clone a voice</a></div>
    <div class="hx-panel">${player("orig", CLONE.original, "The recording")}${player("clone", CLONE.clone, "Its clone, reading a new sentence")}<p class="hx-cap">“${esc(CLONE.clone.text)}”</p></div>
  </div>
</section>

<section class="hx-sec">
  <div class="hx-split rev">
    <div><p class="hx-eye">Voice Enhancer</p><h2>Take the room out of your recording.</h2>
      <p>It removes fans, hiss and echo, and evens out the volume. Recordings can be up to ${f.enhMin} minutes long. It costs nothing and has no monthly limit.</p>
      <a class="btn-ghost" href="#/studio?tool=enh">Clean up a recording</a></div>
    <div class="hx-panel" id="ab" data-before="${ENHANCE.before.src}" data-after="${ENHANCE.after.src}">
      <div class="hx-ab" role="group" aria-label="Before or after"><button type="button" data-ab="before" aria-pressed="true">Before</button><button type="button" data-ab="after" aria-pressed="false">After</button></div>
      <div class="hx-abbars"><div class="hp-bars" data-for="before" aria-hidden="true">${bars(ENHANCE.before.peaks)}</div><div class="hp-bars" data-for="after" aria-hidden="true">${bars(ENHANCE.after.peaks)}</div></div>
      <button type="button" class="hx-play" id="abPlay"><span aria-hidden="true">▶</span> <span>Play</span></button>
      <p class="hx-cap">Switch while it plays. We added noise and echo to a clean recording, then ran it through the Voice Enhancer.</p></div>
  </div>
</section>

<section class="hx-sec alt">
  <div class="hx-head"><h2>${f.cloudVoices} more voices in ${f.cloudLanguages} languages.</h2>
    <p>Premium cloud voices add native speakers of Urdu, Hindi, Arabic and more. Every plan includes some, and Pro includes ${f.cloudPro} characters a month.</p></div>
  <div class="hx-langs">${LANGUAGE_LINKS.map(([s, l]) => `<a href="/${s}">${l}</a>`).join("")}<a href="/premium-ai-voices">All ${f.cloudLanguages} languages</a></div>
  <div class="hx-cta"><a class="btn-ghost" href="#/voices?tab=cloud">Listen to the premium voices</a></div>
  <div class="hx-facts">
    <div><h3>Subtitles included</h3><p>Voiceovers from the main voices come with an SRT file, timed to the words. Drop it into your video editor.</p></div>
    <div><h3>An editor for the rest</h3><p>Put several voices on tracks, trim the pauses, add your music and export one file. <a href="/voice-editor">See the Voice Editor</a></p></div>
    <div><h3>Your script stays yours</h3><p>Private voices work in your browser, so the text and the audio never go to a server.</p></div>
  </div>
</section>

<section class="hx-sec" id="plans">
  <div class="hx-head"><h2>Start free. Pay when you need more.</h2><p>Every plan has all the tools. A paid plan takes away the weekly limit.</p></div>
  ${plans(f, signedIn)}
  <p class="hx-note">For ${f.priceProM} a month, Pro includes ${f.cloudPro} premium characters. ElevenLabs Pro is $99 a month for 600,000 credits, at 1 credit a character on its multilingual models (their pricing page, ${f.checked}). <a href="/elevenlabs-alternative">See the full comparison</a></p>
</section>

<section class="hx-sec alt">
  <div class="hx-head"><h2>Questions people ask first</h2></div>
  <div class="hx-faq">${faq(f).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
</section>

<section class="hx-sec hx-end">
  <h2>Hear your own script in a minute.</h2>
  <p>You get ${f.guestTries} voiceovers a day without an account, and ${f.freeChars} characters a week with a free one.</p>
  <div class="hx-cta"><a class="btn-dark" data-cta href="#/studio">${start}</a></div>
</section>

<nav class="hx-guides" aria-label="Guides"><h2>Guides</h2><ul>${GUIDE_LINKS.map(([s, l]) => `<li><a href="/${s}">${esc(l)}</a></li>`).join("")}</ul></nav>
</div>`;
}
