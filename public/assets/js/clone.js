// clone.js — Private Voice Cloning. A recording (chosen or made here) becomes a voice on this device: the words in it are worked out by themselves,
// so nobody is asked what is said. The recording is checked as soon as it is there, and cleaning it up first is suggested, never required.
import { overlay } from "./overlay.js";
import { S } from "./state.js";
import { decodeToMono24k, toInt16, wavBlob, SR } from "./audio.js";
import { analyse, candidates, quality } from "./clip.js";
import { saveVoice, voiceKey } from "./voice-store.js";
import { neutts, friendlyNeuttsError, NEUTTS_LANGS } from "./neutts.js";
import { makeVoice, prepareCloning, VoiceError } from "./voice-maker.js";
import { asVoice, speakPiece } from "./neutts-speak.js";
import { goodConnection } from "./preload.js";
import { recorder } from "./recorder.js";
import { api, esc, toast, fmtTime } from "./api.js";
import { track } from "./track.js";
import { ctx } from "./ctx.js";

const MAX_BYTES = 50 * 1024 * 1024, REC_MAX = 45;
const READ = "Good morning. I’m recording a few lines so my computer can learn how I speak. The weather was cold yesterday, but today the sun is out and the streets are full of people. I’ll keep going at my normal pace, just like this.";
const HELLO = {
  en: "Hi, this is my new voice. I can read anything you write, whenever you need it.", "en-GB": "Hi, this is my new voice. I can read anything you write, whenever you need it.",
  fr: "Bonjour, voici ma nouvelle voix. Je peux lire tout ce que vous écrivez.", de: "Hallo, das ist meine neue Stimme. Ich kann alles vorlesen, was Sie schreiben.",
  es: "Hola, esta es mi nueva voz. Puedo leer todo lo que escribas.", pt: "Olá, esta é a minha nova voz. Posso ler tudo o que você escrever.",
  it: "Ciao, questa è la mia nuova voce. Posso leggere tutto quello che scrivi.", ko: "안녕하세요, 이것이 제 새로운 목소리입니다. 쓰신 글을 읽어 드릴게요.",
};
let enhancer = null;

export function mountClone(body, host) {
  if (!neutts.supported()) {
    body.innerHTML = `<div class="card locked"><div style="font-size:24px;font-weight:600;letter-spacing:-.03em">This browser can’t clone voices</div><p>Private Voice Cloning needs a recent version of Chrome, Edge, Firefox or Safari. Update your browser, or use Cloud Voice Cloning, which works everywhere.</p><div style="margin-top:26px"><button class="btn-dark" id="cvCloud">Open Cloud Voice Cloning</button></div></div>`;
    body.querySelector("#cvCloud").addEventListener("click", () => host.openTool("cclone"));
    return { destroy() {} };
  }
  body.innerHTML = `
  <div class="sgrid">
    <div class="sg-main">
      <div class="card cv-card">
        <div class="cv-h"><span class="cv-n">1</span><span>Add a recording</span></div>
        <div id="cvPick">
          <label class="upl cv-upl" id="upl">
            <input type="file" accept="audio/*,video/*" id="file" hidden>
            <span class="up-ico">↑</span>
            <span style="flex:1;min-width:0"><span class="up-t">Upload a recording</span><span class="up-h">Drop a file here, or browse. 10 to 30 seconds of one person talking is plenty.</span></span>
            <span class="up-btn">Browse</span>
          </label>
          <div class="cv-or"><span>or</span></div>
          <button type="button" class="btn-ghost cv-rec" id="rec"><i></i>Record your voice now</button>
        </div>
        <div id="cvRec" hidden>
          <p class="cv-read-h">Read this out loud, at your normal pace:</p>
          <p class="cv-read">${READ}</p>
          <div class="cv-recbar"><span class="cv-live"><i></i><b id="recT">0:00</b></span><button type="button" class="btn-dark" id="recStop">Stop and use it</button><button type="button" class="linkbtn" id="recCancel">Cancel</button></div>
        </div>
        <div id="cvTake" hidden></div>
      </div>
      <div class="card cv-card" id="cvForm">
        <div class="cv-h"><span class="cv-n">2</span><span>Name your voice</span></div>
        <input id="cname" class="inp" placeholder="For example: My narration voice" maxlength="40" autocomplete="off" aria-label="Voice name">
        <label class="consent"><input type="checkbox" id="consent"><span>This is my voice, or I have the speaker’s permission to clone it.</span></label>
        <button class="act" id="go">Create my voice</button>
        <div class="cv-prog" id="prog" role="status" hidden><div class="enh-bar"><span id="progB"></span></div><span id="progT"></span></div>
        <p class="buy-err" id="cvErr" role="alert" hidden></p>
      </div>
      <div class="card cv-card cv-done" id="cvDone" hidden></div>
    </div>
    <div class="sg-side">
      <div class="card cv-tips">
        <div class="lbl" style="font-size:15px">What makes a good clone</div>
        <ul><li><b>One person, no music.</b> Any other sound becomes part of the voice.</li><li><b>Natural speech.</b> The clone copies the pace and mood it hears.</li><li><b>A quiet room.</b> If there’s noise or echo, enhance the recording first.</li></ul>
        <p class="cl-note">Works with ${Object.entries(NEUTTS_LANGS).filter(([k]) => k !== "en-GB").map(([, v]) => v).join(", ").replace(/, ([^,]+)$/, " and $1")}. The language is recognised by itself. For Urdu, Hindi, Arabic and 40 more, use <button type="button" class="linkbtn" data-cv="cloud">Cloud Voice Cloning</button>.</p>
        <p class="cl-note" style="margin:0">Your recording and your voice stay on this device.</p>
      </div>
    </div>
  </div>`;

  const $ = (q) => body.querySelector(q);
  const C = S.clone, go = $("#go");
  let alive = true, rec = null, player = null, enhancing = false;
  $("#cname").value = C.name;
  $("#consent").checked = C.consent;

  const missing = () => (!C.take ? "Add a recording first." : C.take.q.short ? "This recording is too short. Use at least 5 seconds of speech." : !C.name.trim() ? "Give your voice a name." : !C.consent ? "Please confirm you have permission to clone this voice." : "");
  const say = (m) => { const e = $("#cvErr"); e.hidden = !m; e.innerHTML = m || ""; };
  function paintGo() { const off = !!missing() || S.busy || enhancing; go.style.opacity = off ? 0.4 : 1; go.textContent = S.busy ? "Creating your voice…" : "Create my voice"; }
  function progress(text, f) { $("#prog").hidden = !text; if (text) { $("#progT").textContent = text; const b = $("#progB"), w = Math.max(3, Math.round(f * 100)); b.style.transition = f < 0.33 ? "width .4s" : "width 16s cubic-bezier(.1,.6,.3,1)"; b.style.width = (f < 0.33 ? w : Math.min(97, w + 20)) + "%"; } }
  function stopPlayer() { if (player) { player.pause(); player = null; } body.querySelectorAll("[data-cv=play]").forEach((b) => (b.textContent = "▶ Play")); }

  // ------------------------------------------------------------------ the recording
  /** What is in use now: the cleaned-up copy when there is one and it is switched on. */
  const using = (t) => (t.enhanced && t.useEnhanced ? t.enhanced : t.pcm);
  function verdict(q) {
    if (q.short) return ["bad", "Too short", "Use at least 5 seconds of speech."];
    if (q.score === "great") return ["ok", "Clean recording", "This will make a good clone."];
    const why = [q.noisy && "background noise", q.quiet && "a low volume", q.clipped && "distortion"].filter(Boolean).join(" and ") || "some noise";
    return [q.score === "good" ? "mid" : "bad", q.score === "good" ? "Usable recording" : "Noisy recording", `We hear ${why}.`];
  }
  function paintTake() {
    const t = C.take, el = $("#cvTake");
    $("#cvPick").hidden = !!t || !!rec; $("#cvRec").hidden = !rec; el.hidden = !t;
    if (!t) return;
    const [tone, title, note] = verdict(t.useEnhanced && t.enhanced ? t.eq : t.q), clean = t.q.score === "great";
    const suggest = t.q.short ? "" : t.enhanced
      ? `<div class="cv-tip done"><div><b>${t.useEnhanced ? "Using the enhanced recording" : "Using the original recording"}</b><span>Play both and keep the one that sounds more like the speaker.</span></div><button type="button" class="btn-ghost" data-cv="swap">${t.useEnhanced ? "Use the original" : "Use the enhanced one"}</button></div>`
      : `<div class="cv-tip${clean ? "" : " rec"}"><div><b>${clean ? "Want it even cleaner?" : "Enhance it before cloning"}${clean ? "" : `<em>Recommended</em>`}</b><span>${clean ? "The Voice Enhancer can still remove faint noise and echo. It’s free." : "The clone copies everything it hears, noise included. Our free Voice Enhancer removes noise and echo first, for a cleaner clone."}</span></div><button type="button" class="${clean ? "btn-ghost" : "btn-dark"}" data-cv="enhance" ${enhancing ? "disabled" : ""}>${enhancing ? `Enhancing… <span id="enP"></span>` : "Enhance it"}</button></div>`;
    el.innerHTML = `<div class="cv-take"><button type="button" class="pillbtn dark" data-cv="play">▶ Play</button><div class="cv-tname"><b>${esc(t.name)}</b><span>${fmtTime(t.pcm.length / SR)}</span></div><button type="button" class="linkbtn" data-cv="change">Change</button></div>
      <div class="cv-verdict ${tone}"><i></i><b>${title}</b><span>${note}</span></div>${suggest}`;
  }
  async function setFile(file, name) {
    if (!file) return;
    if (file.size > MAX_BYTES) return toast("That file is over 50 MB.");
    if (file.type && !/^(audio|video)\//.test(file.type)) return toast("Please choose an audio or video file.");
    say(""); stopPlayer(); $("#cvDone").hidden = true;
    let pcm;
    try { pcm = await decodeToMono24k(file); } catch (e) { return toast("We couldn’t read that file. Try an MP3, WAV or M4A."); }
    const a = analyse(pcm, SR);
    C.take = { file, name: name || file.name, pcm, a, q: quality(a), enhanced: null, useEnhanced: false };
    if (!alive) return;
    paintTake(); paintGo();
    if (!C.take.q.short && goodConnection()) prepareCloning(); // what cloning needs starts arriving while they type a name
  }
  $("#file").addEventListener("change", (e) => { setFile(e.target.files[0]); e.target.value = ""; });
  const upl = $("#upl");
  ["dragenter", "dragover"].forEach((ev) => upl.addEventListener(ev, (e) => { e.preventDefault(); upl.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => upl.addEventListener(ev, (e) => { e.preventDefault(); upl.classList.remove("drag"); }));
  upl.addEventListener("drop", (e) => setFile(e.dataTransfer.files[0]));

  $("#rec").addEventListener("click", async () => {
    if (rec) return;
    const mine = (rec = recorder(REC_MAX, (s) => { const el = $("#recT"); if (el) el.textContent = `${fmtTime(s)} / ${fmtTime(REC_MAX)}`; }));
    paintTake();
    try {
      const blob = await mine.done;
      const keep = rec === mine; // (null after Cancel)
      if (keep) rec = null;
      if (keep && alive) { if (blob.size) await setFile(blob, "My recording"); paintTake(); }
    } catch (e) { rec = null; if (alive) { paintTake(); toast(e.message); } }
  });
  $("#recStop").addEventListener("click", () => rec && rec.stop());
  $("#recCancel").addEventListener("click", () => { const r = rec; rec = null; if (r) r.stop(); paintTake(); });

  /** Cleans the recording up with the Voice Enhancer (at most a minute of it: a voice is made from a few seconds). */
  async function enhance() {
    const t = C.take;
    if (!t || enhancing) return;
    enhancing = true; stopPlayer(); paintTake(); paintGo();
    try {
      const { EnhanceEngine, decodeToMono48k } = await import("./enhance-engine.js");
      enhancer ||= new EnhanceEngine();
      const show = (p) => { const el = $("#enP"); if (el) el.textContent = `${Math.round(p * 100)}%`; };
      const [{ pcm }] = await Promise.all([decodeToMono48k(t.file), enhancer.load((p) => show(p * 0.2))]);
      const c = candidates(t.a, { count: 1 })[0], from = Math.max(0, Math.floor(((c ? c.from : 0) - 10) * 48000)), part = pcm.slice(from, from + 60 * 48000);
      api.post("/api/enhance/start", { seconds: part.length / 48000 }).catch(() => {}); // (counted for the Account page, like any enhancement)
      const r = await enhancer.run(part, { strength: 0.95, clarity: 0.5, deEss: 0.3, leveler: "light", loudness: -18, hum: "auto", bits: 16 }, (stage, p) => show(stage === "enhance" ? 0.2 + 0.7 * (p || 0) : stage === "polish" ? 0.92 : 0.2));
      t.enhanced = await decodeToMono24k(new Blob([r.wav], { type: "audio/wav" }));
      t.eq = quality(analyse(t.enhanced, SR)); t.useEnhanced = true;
      track("clone_enhanced", {});
    } catch (e) { toast(e.code === "silent" ? "We couldn’t hear any speech in this recording." : "The recording couldn’t be enhanced. You can clone it as it is."); }
    enhancing = false;
    if (alive) { paintTake(); paintGo(); }
  }

  // ------------------------------------------------------------------ making the voice
  async function create() {
    if (S.busy || enhancing) return;
    const why = missing();
    if (why) return toast(why);
    const name = C.name.trim(), id = voiceKey(ctx.user.id, name), t = C.take;
    if (S.cloned.some((v) => v.id === id)) return toast(`You already have a voice called “${name}”. Choose another name.`);
    if (!(await host.ensureAccess())) return; // any signed-in account may clone (speaking with the clone uses the free weekly characters)
    S.busy = true; say(""); stopPlayer(); paintGo(); progress("Getting ready…", 0.03);
    const t0 = performance.now();
    try {
      const v = await makeVoice(using(t), (text, f) => alive && progress(text, f));
      const voice = { id, userId: ctx.user.id, name, engine: "neutts", language: v.lang, transcript: v.transcript, mtv: v.mtv, createdAt: Date.now() };
      await saveVoice(voice);
      S.cloned.unshift(voice);
      S.voice = { kind: "cloned", engine: "neutts", id };
      let hello = null;
      try { // its first words
        const parts = [];
        await speakPiece(HELLO[v.lang] || HELLO.en, { voice: asVoice({ saved: voice }), seed: 7 }, (d) => parts.push(toInt16(d)));
        hello = URL.createObjectURL(wavBlob(parts).blob);
      } catch (e) { /* the voice is saved all the same */ }
      track("voice_cloned", { language: v.lang, ms: Math.round(performance.now() - t0) });
      Object.assign(C, { name: "", consent: false, take: null });
      S.busy = false;
      if (alive) done(voice, hello, v.weak); else toast(`Your voice “${name}” is ready.`);
    } catch (e) {
      S.busy = false;
      if (!alive) return toast(e.message);
      if (e instanceof VoiceError) say(`${esc(e.message)}${e.code === "language" ? ` <button type="button" class="linkbtn" data-cv="cloud">Use Cloud Voice Cloning</button>` : ""}`);
      else say(esc(friendlyNeuttsError(e)));
    }
    if (alive) { progress("", 0); paintGo(); }
  }
  function done(voice, hello, weak) {
    paintTake(); $("#cname").value = ""; $("#consent").checked = false; $("#cvForm").hidden = true;
    const el = $("#cvDone");
    el.hidden = false;
    el.innerHTML = `<div class="cv-ok" aria-hidden="true">✓</div><h2>“${esc(voice.name)}” is ready</h2><p>${weak ? "It works, but the recording made it hard. If it doesn’t sound right, try a clearer one." : "Have a listen, then use it with any text."}</p>
      <div class="cv-acts">${hello ? `<button type="button" class="btn-ghost" data-cv="hello">▶ Hear it</button>` : ""}<button type="button" class="btn-dark" data-cv="use">Use it in Text to Speech</button></div><button type="button" class="linkbtn" data-cv="again">Clone another voice</button>`;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (hello) { player = new Audio(hello); player.play().catch(() => {}); }
  }

  body.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cv]"), a = b && b.dataset.cv;
    if (!a) return;
    if (a === "cloud") return host.openTool("cclone");
    if (a === "use") return host.openTool("tts");
    if (a === "again") { $("#cvDone").hidden = true; $("#cvForm").hidden = false; return paintGo(); }
    if (a === "change") { stopPlayer(); C.take = null; say(""); paintTake(); return paintGo(); }
    if (a === "enhance") return enhance();
    if (a === "swap") { stopPlayer(); C.take.useEnhanced = !C.take.useEnhanced; return paintTake(); }
    if (a === "hello") { if (player) { player.currentTime = 0; player.play().catch(() => {}); } return; }
    if (a === "play") {
      if (player && !player.paused) return stopPlayer();
      stopPlayer();
      const url = URL.createObjectURL(wavBlob([toInt16(using(C.take))]).blob);
      player = new Audio(url);
      player.addEventListener("ended", stopPlayer);
      player.play().catch(() => toast("Couldn’t play that recording."));
      b.textContent = "❚❚ Pause";
    }
  });
  $("#cname").addEventListener("input", (e) => { C.name = e.target.value; paintGo(); });
  $("#consent").addEventListener("change", (e) => { C.consent = e.target.checked; paintGo(); });
  go.addEventListener("click", create);
  paintTake(); paintGo();
  overlay.cancelLoading();
  return { destroy() { alive = false; stopPlayer(); if (rec) { const r = rec; rec = null; r.stop(); } } };
}
