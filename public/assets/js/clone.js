// clone.js — the Voice Cloning tool.
import { engine, LANGUAGES } from "./engine.js";
import { overlay } from "./overlay.js";
import { S } from "./state.js";
import { decodeToMono24k, bestWindow } from "./audio.js";
import { saveVoice, voiceKey } from "./voice-store.js";
import { esc, toast } from "./api.js";
import { ctx } from "./ctx.js";

const MAX_BYTES = 50 * 1024 * 1024;

export function mountClone(body, host) {
  body.innerHTML = `
  <div class="clone-note" role="note">Cloning usually takes more time. If you want a quick result, use the built-in voices. <button type="button" class="linkbtn" id="toTts">Open Text to Speech</button></div>
  <div class="sgrid">
    <div class="sg-main">
      <label class="card upl" id="upl">
        <input type="file" accept="audio/*" id="file" hidden>
        <span class="up-ico">↑</span>
        <span style="flex:1;min-width:0"><span id="upTitle" class="up-t">Upload a voice sample</span><span class="up-h">Drop an audio file here, or browse. MP3, WAV or M4A up to 50 MB.</span></span>
        <span class="up-btn">Upload</span>
      </label>
      <div class="card" style="display:flex;flex-direction:column;gap:18px">
        <div><div class="lbl" style="margin-bottom:10px">Voice name</div><input id="cname" class="inp" placeholder="e.g. My narration voice" maxlength="40" autocomplete="off"></div>
        <div><div class="lbl" style="margin-bottom:10px">Language</div><select id="clang" class="inp">${LANGUAGES.map((l) => `<option value="${l.id}">${l.label}</option>`).join("")}</select></div>
        <label class="consent"><input type="checkbox" id="consent">I own this voice or have permission to clone it.</label>
      </div>
    </div>
    <div class="sg-side">
      <div class="card" style="display:flex;flex-direction:column;gap:22px">
        <div class="lbl" style="font-size:15px">Settings</div>
        <div style="font-size:14px;color:#515154;line-height:1.6">For best results, upload 30 seconds to 3 minutes of clean speech with no music or background noise.</div>
        <button class="act" id="go">Clone voice</button>
      </div>
    </div>
  </div>`;
  body.querySelector("#toTts").addEventListener("click", () => host.openTool("tts"));

  const $ = (id) => body.querySelector(id);
  const go = $("#go");
  const C = S.clone;
  $("#cname").value = C.name;
  $("#clang").value = C.language;
  $("#consent").checked = C.consent;

  const missing = () => {
    if (!C.file) return "Upload a voice sample first.";
    if (!C.name.trim()) return "Give your voice a name — it’s how you’ll find it later.";
    if (!C.consent) return "Please confirm you have permission to clone this voice.";
    return "";
  };
  const paint = () => {
    $("#upTitle").textContent = C.file ? C.file.name : "Upload a voice sample";
    go.style.opacity = missing() ? 0.4 : 1;
    go.textContent = S.busy ? "Working…" : "Clone voice";
  };

  function setFile(f) {
    if (!f) return;
    if (f.size > MAX_BYTES) return toast("That file is over 50 MB.");
    if (f.type && !f.type.startsWith("audio/") && !f.type.startsWith("video/")) return toast("Please choose an audio file.");
    C.file = f;
    paint();
  }

  $("#file").addEventListener("change", (e) => {
    setFile(e.target.files[0]);
    e.target.value = "";
  });
  const upl = $("#upl");
  ["dragenter", "dragover"].forEach((ev) =>
    upl.addEventListener(ev, (e) => {
      e.preventDefault();
      upl.classList.add("drag");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    upl.addEventListener(ev, (e) => {
      e.preventDefault();
      upl.classList.remove("drag");
    })
  );
  upl.addEventListener("drop", (e) => setFile(e.dataTransfer.files[0]));
  $("#cname").addEventListener("input", (e) => {
    C.name = e.target.value;
    paint();
  });
  $("#clang").addEventListener("change", (e) => (C.language = e.target.value));
  $("#consent").addEventListener("change", (e) => {
    C.consent = e.target.checked;
    paint();
  });

  async function clone() {
    if (S.busy) return;
    const why = missing();
    if (why) return toast(why);
    const name = C.name.trim();
    const id = voiceKey(ctx.user.id, name);
    if (S.cloned.some((v) => v.id === id)) return toast(`You already have a voice called “${name}”. Choose another name.`);
    if (!engine.ready) return toast("The model is still loading — one moment.");
    if (!(await host.ensureAccess())) return; // any signed-in account may clone (speaking with the clone uses the free weekly characters)

    S.busy = true;
    paint();
    let finished = false;
    try {
      // The voice is made for one language, so the matching model has to be loaded.
      if (C.language !== engine.language) {
        if (!(await host.switchLanguage(C.language))) return;
      }

      overlay.cloning();
      let pcm;
      try {
        pcm = await decodeToMono24k(C.file);
      } catch (e) {
        throw new Error("We couldn’t read that audio file. Try a WAV or MP3.");
      }
      const { pcm: clip } = bestWindow(pcm);
      const embedding = await engine.encodeVoice(clip);

      const voice = { id, userId: ctx.user.id, name, language: engine.language, embedding, createdAt: Date.now() };
      await saveVoice(voice);
      S.cloned.unshift(voice);
      engine.noteCloned(id);

      S.voice = { kind: "cloned", id };
      C.name = "";
      C.file = null;
      C.consent = false;
      finished = true;
      S.busy = false; // must be free before the Studio redraws the TTS screen
      await overlay.cloned(name);
      host.openTool("tts");
    } catch (err) {
      overlay.hide();
      toast(err.message || "Cloning didn’t work. Please try again.");
    } finally {
      S.busy = false;
      if (!finished) paint();
    }
  }
  go.addEventListener("click", clone);

  paint();
  return { destroy() {} };
}
