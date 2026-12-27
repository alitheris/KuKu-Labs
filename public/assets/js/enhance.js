// enhance.js — the Voice Enhancer.
//
// Studio-grade speech clean-up that runs entirely on the person's own device: neural noise + room removal
// (DeepFilterNet3 on ONNX Runtime), then hum removal, de-essing, clarity EQ, volume levelling and true
// broadcast loudness normalisation. It is free and unlimited: the server only counts each run (for the Account page) and refuses a recording longer than the limit.
import { ctx } from "./ctx.js";
import { api, esc, toast, fmtTime } from "./api.js";
import { EnhanceEngine, decodeToMono48k, probeDuration, ReadError, PRESETS } from "./enhance-engine.js";
import { createEq, barCountFor } from "./eq.js";
import { readWav, mp3FromChannels, saveBlob } from "./encode.js";



// What survives switching to another Studio tool and back.
const E = {
  engine: new EnhanceEngine(),
  preset: "podcast",
  opts: { ...PRESETS.podcast, bits: "16" },
  file: null, fileSeconds: null, fileError: "",
  phase: "idle", // idle | running | done
  label: "", pct: 0, started: 0, enhanceStart: 0,
  result: null, // { url, origUrl, stats, before, after, name, bytes }
  view: null, // the mounted screen, if any
  cancelled: false,
};

const PLAY = '<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="2.5" y="1.5" width="3.2" height="11" rx="1" fill="currentColor"/><rect x="8.3" y="1.5" width="3.2" height="11" rx="1" fill="currentColor"/></svg>';
const fmtMB = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.round(b / 1024) + " KB");
const lufs = (v) => (isFinite(v) ? v.toFixed(1) : "—");

// A free result that hasn't been downloaded is lost when the page closes: warn before that.
let unloadGuard = false;
function guardUnload() {
  if (unloadGuard) return;
  unloadGuard = true;
  window.addEventListener("beforeunload", (e) => {
    if (E.result && !E.result.downloaded) { e.preventDefault(); e.returnValue = ""; }
  });
}

function heightsFrom(peaks, n) {
  const src = Array.from(peaks), max = Math.max(...src, 1e-6);
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i / n) * src.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * src.length));
    let m = 0;
    for (let k = a; k < b; k++) m = Math.max(m, src[k]);
    return 14 + 86 * Math.pow(m / max, 0.7);
  });
}

export function mount(body, host) {
  body.innerHTML = `
  <div class="sgrid">
    <div class="sg-main">
      <div class="card">
        <div class="lbl" style="margin-bottom:12px">Your audio</div>
        <div id="enDz" class="enh-dz" role="button" tabindex="0" aria-label="Choose an audio file">
          <input id="enFile" type="file" accept="audio/*,video/*,.wav,.mp3,.m4a,.aac,.ogg,.flac,.mp4,.mov,.webm" hidden>
          <div id="enDzIn"></div>
        </div>
        <div id="enFileErr" class="enh-err" hidden></div>
        <div id="enQuota" class="enh-quota"></div>
      </div>
      <div id="enStage"></div>
    </div>
    <div class="sg-side">
      <div class="card" style="display:flex;flex-direction:column;gap:22px">
        <div class="lbl" style="font-size:15px">Enhance</div>
        <div><div class="lbl" style="margin-bottom:10px">Preset</div><select id="enPreset" class="inp">${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join("")}<option value="custom">Custom</option></select></div>
        <div><div class="rowb"><span>Noise &amp; echo removal</span><span id="enStrV" class="rv"></span></div><input type="range" id="enStr" min="0" max="100" step="5"></div>
        <div><div class="rowb"><span>Clarity (studio tone)</span><span id="enClaV" class="rv"></span></div><input type="range" id="enCla" min="0" max="100" step="5"></div>
        <div><div class="rowb"><span>Soften harsh “s” sounds</span><span id="enDesV" class="rv"></span></div><input type="range" id="enDes" min="0" max="100" step="5"></div>
        <div><div class="lbl" style="margin-bottom:10px">Even out the volume</div><select id="enLev" class="inp"><option value="off">Off</option><option value="light">Light</option><option value="medium">Medium</option><option value="strong">Strong</option></select></div>
        <div><div class="lbl" style="margin-bottom:10px">Loudness</div><select id="enLoud" class="inp"><option value="-16">Podcast · −16 LUFS (recommended)</option><option value="-14">YouTube / Spotify · −14 LUFS</option><option value="-19">Quiet · −19 LUFS</option><option value="-23">Broadcast · −23 LUFS</option><option value="off">Leave as it is</option></select></div>
        <div><div class="lbl" style="margin-bottom:10px">Remove mains hum</div><select id="enHum" class="inp"><option value="auto">Automatic</option><option value="on">Always</option><option value="off">Off</option></select></div>
        <div><div class="lbl" style="margin-bottom:10px">Save as</div><select id="enBits" class="inp"><option value="16">WAV · 16-bit</option><option value="24">WAV · 24-bit (studio)</option></select></div>
        <button class="act" id="enGo">Enhance audio</button>
      </div>
    </div>
  </div>`;

  const $ = (s) => body.querySelector(s);
  const dz = $("#enDz"), input = $("#enFile"), go = $("#enGo");
  let eq = null, playing = null, raf = 0, destroyed = false;

  // ------------------------------------------------------------------ settings
  const sync = () => {
    const o = E.opts;
    $("#enPreset").value = E.preset;
    $("#enStr").value = o.strength; $("#enCla").value = o.clarity; $("#enDes").value = o.deEss;
    $("#enLev").value = o.leveler; $("#enLoud").value = o.loudness; $("#enHum").value = o.hum; $("#enBits").value = o.bits;
    $("#enStrV").textContent = o.strength + "%"; $("#enClaV").textContent = o.clarity + "%"; $("#enDesV").textContent = o.deEss + "%";
  };
  const read = () => {
    E.opts = { strength: +$("#enStr").value, clarity: +$("#enCla").value, deEss: +$("#enDes").value, leveler: $("#enLev").value, loudness: $("#enLoud").value, hum: $("#enHum").value, bits: $("#enBits").value };
    E.preset = "custom";
    sync();
  };
  $("#enPreset").addEventListener("change", (e) => {
    const p = PRESETS[e.target.value];
    if (p) { E.preset = e.target.value; E.opts = { ...p, bits: E.opts.bits }; }
    sync();
  });
  for (const id of ["#enStr", "#enCla", "#enDes", "#enLev", "#enLoud", "#enHum"]) $(id).addEventListener("input", read);
  $("#enBits").addEventListener("change", () => { E.opts.bits = $("#enBits").value; });

  // ------------------------------------------------------------------ file
  function paintFile() {
    const f = E.file;
    $("#enDzIn").innerHTML = f
      ? `<div class="enh-file"><span class="enh-ico">♪</span><div style="min-width:0;flex:1"><div class="enh-fname">${esc(f.name)}</div><div class="enh-fmeta">${E.fileSeconds ? fmtTime(E.fileSeconds) + " · " : ""}${fmtMB(f.size)}</div></div><span class="pillbtn" style="pointer-events:none">Change</span></div>`
      : `<div class="enh-drop"><div class="enh-ico big">♪</div><div style="font-size:17px;font-weight:600;letter-spacing:-.02em">Drop your recording here</div><div class="enh-fmeta" style="margin-top:6px">or click to choose a file · WAV, MP3, M4A, FLAC, OGG, or a video with sound</div><div class="enh-fmeta" style="margin-top:4px">It never leaves your device.</div></div>`;
    const err = $("#enFileErr");
    err.hidden = !E.fileError;
    err.textContent = E.fileError;
  }
  // without an account the server isn't asked: nothing is counted, and the limit is the one for guests
  const quota = () => ctx.enhance || (ctx.user ? null : { maxSeconds: ((ctx.config && ctx.config.guest) || {}).enhanceMaxSeconds || 300, guest: true });
  const tooLong = (secs, q) => `This recording is ${fmtTime(secs)} long. ${q.guest ? `Without an account the limit is ${Math.round(q.maxSeconds / 60)} minutes. Create a free account for recordings up to 30 minutes.` : `The Voice Enhancer handles recordings up to ${Math.round(q.maxSeconds / 60)} minutes.`}`;
  function paintQuota() {
    const q = quota(), el = $("#enQuota");
    if (!q) { el.innerHTML = ""; return; }
    const mins = Math.round(q.maxSeconds / 60);
    el.innerHTML = `<span class="tag on">Free · unlimited</span>
      <span>Enhance as many recordings as you like, up to ${mins} minutes each.${q.guest ? ` <a href="#/login" id="enLogin">Free account: up to 30 minutes</a>` : ""}</span>`;
    const li = el.querySelector("#enLogin");
    if (li) li.addEventListener("click", () => { try { sessionStorage.setItem("kuku_after_login", "#/studio?tool=enh"); } catch (e) { /* private mode */ } });
  }
  async function choose(file) {
    if (!file || E.phase === "running") return;
    E.file = file; E.fileSeconds = null; E.fileError = "";
    paintFile();
    const secs = await probeDuration(file);
    if (E.file !== file) return;
    E.fileSeconds = secs;
    const q = quota();
    if (secs && q && secs > q.maxSeconds + 2) E.fileError = tooLong(secs, q);
    paintFile(); paintGo();
  }
  dz.addEventListener("click", () => { if (E.phase !== "running") input.click(); });
  dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  input.addEventListener("change", () => { if (input.files[0]) choose(input.files[0]); input.value = ""; });
  for (const ev of ["dragenter", "dragover"]) dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("over"); });
  for (const ev of ["dragleave", "drop"]) dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("over"); });
  dz.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) choose(f); });

  function paintGo() {
    const out = false; // free and unlimited
    const ok = E.file && !E.fileError && E.phase !== "running" && !out;
    go.style.opacity = ok ? 1 : 0.4;
    go.disabled = !ok;
    go.textContent = E.phase === "running" ? "Working…" : out ? "No enhancements left this month" : "Enhance audio";
  }

  // ------------------------------------------------------------------ the run
  async function start() {
    if (E.phase === "running" || !E.file || E.fileError) return;
    const tick = () => E.view && E.view.tick(); // always talks to the screen that is showing NOW (it may have been re-opened)
    stopPlayback();
    guardUnload();
    E.phase = "running"; E.cancelled = false; E.result = null; E.started = Date.now(); E.pct = 0; E.label = "Reading your audio…";
    paintAll();
    let usageId = null;
    try {
      const { pcm, seconds } = await decodeToMono48k(E.file);
      if (E.cancelled) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
      if (ctx.user) {
        const started = await api.post("/api/enhance/start", { seconds }); // may refuse: too long, or the allowance is used up
        usageId = started.id;
        ctx.enhance = started.enhance;
      } else if (seconds > quota().maxSeconds + 2) throw new ReadError(tooLong(seconds, quota())); // (a file that didn't say how long it is)
      E.label = E.engine.ready ? "Preparing…" : "Downloading the enhancer (first time only)…"; E.pct = 0.02; paintAll();
      await E.engine.load((p) => { E.pct = 0.02 + p * 0.1; E.label = "Downloading the enhancer (first time only)… " + Math.round(p * 100) + "%"; tick(); });
      if (E.cancelled) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
      E.enhanceStart = 0;
      const o = E.opts;
      const options = { strength: o.strength / 100, clarity: o.clarity / 100, deEss: o.deEss / 100, leveler: o.leveler, loudness: o.loudness === "off" ? null : Number(o.loudness), hum: o.hum, bits: Number(o.bits) };
      const r = await E.engine.run(pcm, options, (stage, p) => {
        if (stage === "analyze") { E.label = "Listening to your recording…"; E.pct = 0.12; }
        else if (stage === "enhance") { if (!E.enhanceStart) E.enhanceStart = Date.now(); E.label = "Removing noise and echo…"; E.pct = 0.12 + p * 0.72; }
        else if (stage === "polish") { E.label = "Polishing: tone, volume and loudness…"; E.pct = 0.84 + p * 0.13; }
        else { E.label = "Saving…"; E.pct = 0.98; }
        tick();
      });
      const wav = new Blob([r.wav], { type: "audio/wav" });
      E.result = { blob: wav, url: URL.createObjectURL(wav), origUrl: URL.createObjectURL(E.file), stats: r.stats, before: r.before, after: r.after, name: E.file.name.replace(/\.[^.]+$/, ""), bytes: wav.size, downloaded: false, seconds: r.stats.durationSec, version: "after" };
      E.phase = "done"; E.pct = 1;
      if (ctx.user) await ctx.refresh();
    } catch (e) {
      E.phase = "idle";
      if (usageId) { try { const c = await api.post("/api/enhance/cancel", { id: usageId }); ctx.enhance = c.enhance; } catch (_) { /* the count is fixed on the next refresh */ } }
      if (e.data && e.data.enhance) ctx.enhance = e.data.enhance;
      const msg = e.code === "cancelled" ? "" : e.code === "silent" ? "We couldn't hear any speech in this recording. Try a different file." : e instanceof ReadError || e.status ? e.message : "Something went wrong while enhancing this audio. Your allowance wasn't used — please try again.";
      if (msg) { E.fileError = e.status === 403 || e.status === 429 || e instanceof ReadError || e.code === "silent" ? msg : ""; if (!E.fileError) toast(msg); }
      if (e.code === "cancelled") toast("Stopped. Your allowance wasn't used.");
    }
    if (E.view) E.view.repaint();
  }
  go.addEventListener("click", start);

  // ------------------------------------------------------------------ progress + result
  function paintProgress() {
    const st = $("#enStage");
    let el = st.querySelector(".enh-prog");
    if (!el) {
      st.innerHTML = `<div class="card enh-prog"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div class="lbl" id="enPL"></div><button class="pillbtn" id="enCancel">Cancel</button></div><div class="enh-bar"><span id="enPB"></span></div><div class="enh-fmeta" id="enPM"></div></div>`;
      st.querySelector("#enCancel").addEventListener("click", () => { E.cancelled = true; E.engine.cancel(); st.querySelector("#enPL").textContent = "Stopping…"; });
      el = st.querySelector(".enh-prog");
      el.scrollIntoView({ behavior: "smooth", block: "start" }); // clear of the fixed top bar (see .enh-prog scroll-margin)
    }
    el.querySelector("#enPL").textContent = E.label;
    el.querySelector("#enPB").style.width = Math.max(2, Math.round(E.pct * 100)) + "%";
    let more = Math.round(E.pct * 100) + "%";
    if (E.enhanceStart && E.pct > 0.2 && E.pct < 0.84) {
      const frac = (E.pct - 0.12) / 0.72, el0 = (Date.now() - E.enhanceStart) / 1000;
      if (frac > 0.03) more += ` · about ${fmtTime((el0 / frac) * (1 - frac) + 4)} left`;
    }
    el.querySelector("#enPM").textContent = more + " · running on your device";
  }

  function stopPlayback() {
    if (playing) { playing.a.pause(); playing.b.pause(); playing = null; }
    cancelAnimationFrame(raf);
  }

  function paintResult() {
    const r = E.result, st = $("#enStage");
    const s = r.stats, i = s.input, o = s.output;
    const chips = [
      `<span class="enh-stat"><b>Loudness</b> ${lufs(i.lufs)} → ${lufs(o.lufs)} LUFS</span>`,
      `<span class="enh-stat"><b>Peak</b> ${lufs(i.truePeakDb)} → ${lufs(o.truePeakDb)} dBTP</span>`,
    ];
    if (s.hum && s.hum.hz) chips.push(`<span class="enh-stat"><b>Hum</b> ${s.hum.hz} Hz removed</span>`);
    if (s.leveler && s.leveler.moved > 1) chips.push(`<span class="enh-stat"><b>Volume</b> evened out</span>`);
    st.innerHTML = `
    <div class="card res" id="enRes">
      <div class="res-head"><span class="lbl">Enhanced audio <span class="res-voice">· ${esc(r.name)}</span></span><span class="res-acts"><span class="dl-wrap"><button class="pillbtn" data-a="dl" aria-haspopup="menu" aria-expanded="false">Download</button><span class="dl-menu glass" role="menu" hidden><button role="menuitem" data-a="dl-mp3"><b>MP3</b><i>Smaller file · plays everywhere</i></button><button role="menuitem" data-a="dl-wav"><b>WAV</b><i>Full quality · for editing</i></button></span></span><button class="pillbtn" data-a="again">Enhance another</button></span></div>
      <div class="enh-ab" role="tablist"><button data-v="before" class="${r.version === "before" ? "on" : ""}" role="tab">Original</button><button data-v="after" class="${r.version === "after" ? "on" : ""}" role="tab">Enhanced</button></div>
      <div class="res-row"><button class="play" aria-label="Play">${PLAY}</button><div class="eq"></div><span class="res-time">${fmtTime(0)} / ${fmtTime(r.seconds)}</span></div>
      <div class="enh-stats">${chips.join("")}</div>
      <p class="acct-note" style="margin-top:14px"><b>Download it</b> — it isn’t stored anywhere, so it will be gone when you leave this page.</p>
    </div>`;
    const el = st.querySelector("#enRes"), eqEl = el.querySelector(".eq"), play = el.querySelector(".play"), timeEl = el.querySelector(".res-time");
    const n = barCountFor(eqEl);
    eq = createEq(eqEl, heightsFrom(r.version === "before" ? r.before : r.after, n));
    const a = new Audio(r.origUrl), b = new Audio(r.url);
    a.preload = b.preload = "auto";
    playing = { a, b };
    const cur = () => (r.version === "before" ? a : b);
    const other = () => (r.version === "before" ? b : a);
    const frame = () => {
      const c = cur(), total = r.seconds || c.duration || 0;
      eq.set(total ? c.currentTime / total : 0);
      timeEl.textContent = `${fmtTime(c.currentTime)} / ${fmtTime(total)}`;
      if (!c.paused) raf = requestAnimationFrame(frame);
    };
    const setIcon = () => { const on = !cur().paused; play.innerHTML = on ? PAUSE : PLAY; play.setAttribute("aria-label", on ? "Pause" : "Play"); };
    for (const x of [a, b]) {
      x.addEventListener("play", () => { setIcon(); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); });
      x.addEventListener("pause", setIcon);
      x.addEventListener("ended", () => { x.currentTime = 0; setIcon(); frame(); });
    }
    play.addEventListener("click", () => { const c = cur(); c.paused ? c.play() : c.pause(); });
    eqEl.addEventListener("click", (e) => { const rc = eqEl.getBoundingClientRect(), t = ((e.clientX - rc.left) / rc.width) * (r.seconds || 0); cur().currentTime = t; frame(); });
    el.querySelector(".enh-ab").addEventListener("click", (e) => {
      const v = e.target.dataset && e.target.dataset.v;
      if (!v || v === r.version) return;
      const c = cur(), wasPlaying = !c.paused, t = c.currentTime;
      c.pause();
      r.version = v;
      cur().currentTime = t; // the version we just switched to carries on from the same moment
      el.querySelectorAll(".enh-ab button").forEach((x) => x.classList.toggle("on", x.dataset.v === v));
      eq = createEq(eqEl, heightsFrom(v === "before" ? r.before : r.after, n));
      if (wasPlaying) cur().play();
      frame();
    });
    el.scrollIntoView({ behavior: "smooth", block: "start" }); // the Download button must not sit under the fixed top bar
    el.addEventListener("click", (e) => {
      const btn = e.target.closest && e.target.closest("[data-a]"), act = btn && btn.dataset.a;
      const dl = el.querySelector('[data-a="dl"]'), menu = el.querySelector(".dl-menu");
      if (act === "dl") { // choose MP3 or WAV
        const open = menu.hidden; menu.hidden = !open; dl.setAttribute("aria-expanded", String(open));
        if (open) { const close = (ev) => { if (!ev.target.closest || !ev.target.closest(".dl-wrap")) { menu.hidden = true; dl.setAttribute("aria-expanded", "false"); document.removeEventListener("click", close, true); } }; setTimeout(() => document.addEventListener("click", close, true)); }
      } else if (act === "dl-wav" || act === "dl-mp3") {
        menu.hidden = true; dl.setAttribute("aria-expanded", "false");
        (async () => {
          const wav = r.blob;
          if (act === "dl-wav") { saveBlob(wav, `${r.name}-enhanced.wav`); r.downloaded = true; return; }
          if (dl.disabled) return;
          dl.disabled = true;
          try {
            if (!r.mp3) { const pcm = readWav(await wav.arrayBuffer()); if (!pcm) throw new Error(); r.mp3 = await mp3FromChannels(pcm.channels, pcm.sampleRate, 192, (p) => { dl.textContent = `MP3 ${Math.round(p * 100)}%`; }); }
            saveBlob(r.mp3, `${r.name}-enhanced.mp3`); r.downloaded = true;
          } catch (err) { toast("The MP3 couldn’t be made. Try WAV."); }
          finally { dl.disabled = false; dl.textContent = "Download"; }
        })();
      } else if (act === "again") {
        stopPlayback();
        E.result = null; E.phase = "idle"; E.file = null; E.fileSeconds = null; E.fileError = "";
        paintAll();
      }
    });
  }

  function paintAll() {
    if (destroyed) return;
    paintFile(); paintQuota(); paintGo();
    const busy = E.phase === "running";
    dz.classList.toggle("busy", busy);
    $("#enPreset").disabled = busy;
    if (E.phase === "running") paintProgress();
    else if (E.phase === "done" && E.result) { if (!body.querySelector("#enRes")) paintResult(); }
    else $("#enStage").innerHTML = "";
  }

  sync();
  paintAll();
  E.view = { repaint: paintAll, tick: () => { if (!destroyed && E.phase === "running") paintProgress(); } };
  return { destroy() { destroyed = true; if (E.view && E.view.repaint === paintAll) E.view = null; stopPlayback(); } };
}
