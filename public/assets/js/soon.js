// soon.js — the four tools that aren't live yet. They keep the designed UI,
// shown dimmed and non-interactive, with the action button saying "Coming soon".

const card = (inner, extra = "") => `<div class="card" style="${extra}">${inner}</div>`;
const lbl = (t, extra = "") => `<div class="lbl" style="${extra}">${t}</div>`;
const chips = (list, on, cls = "chipb") => list.map((l) => `<button class="${cls} ${l === on ? "on" : ""}" tabindex="-1">${l}</button>`).join("");
const slider = (name, val, label, min = 0, max = 100) =>
  `<div><div class="rowb"><span>${name}</span><span class="rv">${label}</span></div><input type="range" min="${min}" max="${max}" value="${val}" disabled></div>`;
const upload = (title, hint) =>
  `<div class="card upl"><span class="up-ico">↑</span><span style="flex:1;min-width:0"><span class="up-t">${title}</span><span class="up-h">${hint}</span></span><span class="up-btn">Upload</span></div>`;
const settings = (inner) =>
  `<div class="sg-side"><div class="card" style="display:flex;flex-direction:column;gap:22px"><div class="lbl" style="font-size:15px">Settings</div>${inner}<button class="act" style="opacity:.4" tabindex="-1">Coming soon</button></div></div>`;

const bars = (n, a, b) =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * 30;
    const h = 14 + Math.min(80, Math.abs(Math.sin(i * 0.31) * 40 + Math.sin(i * 0.9 + 1) * 28));
    return `<span style="flex:1;height:${h}%;border-radius:2px;background:${t >= a && t <= b ? "#1d1d1f" : "rgba(0,0,0,.25)"}"></span>`;
  }).join("");

const BODIES = {
  thumb: () => `
    <div class="sg-main">${card(`
      ${lbl("Your idea", "margin-bottom:12px")}
      <textarea class="inp" disabled placeholder="A shocked gamer holding a golden trophy, high contrast, bold colours…" style="min-height:130px"></textarea>
      ${lbl("Headline on the thumbnail", "margin-top:18px")}
      <input class="inp" disabled placeholder="I WON?!" style="margin-top:10px">
      ${lbl("Style", "margin-top:18px")}
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">${chips(["Bold", "Cinematic", "Gaming", "Tech", "Minimal"], "Bold", "chipr")}</div>`)}</div>
    ${settings(`
      <div>${lbl("Shape", "margin-bottom:10px")}<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${chips(["16:9", "9:16", "1:1", "4:3"], "16:9")}</div></div>
      <div><div class="rowb"><span>Variants</span><span class="rv">4</span></div></div>
      ${slider("Contrast", 70, "70%")}`)}`,

  crop: () => `
    <div class="sg-main">
      ${upload("Upload audio to crop", "Upload the audio you want to trim. MP3, WAV or M4A.")}
      ${card(`
        <div style="display:flex;justify-content:space-between;align-items:center">${lbl("Timeline")}<span style="font-size:13px;color:#86868b">sample-recording.wav · 0:30</span></div>
        <div style="position:relative;margin-top:16px;height:130px;border-radius:16px;background:#fbfbfd;border:1px solid rgba(0,0,0,.07);overflow:hidden;padding:0 8px;display:flex;align-items:center;gap:2px">${bars(90, 4, 12)}
          <div style="position:absolute;left:0;top:0;bottom:0;width:13.3%;background:rgba(245,245,247,.72)"></div>
          <div style="position:absolute;right:0;top:0;bottom:0;width:60%;background:rgba(245,245,247,.72)"></div>
          <div style="position:absolute;left:13.3%;width:26.7%;top:0;bottom:0;border:2px solid #1d1d1f;border-radius:10px;background:rgba(0,102,255,.07)"></div></div>
        <div style="margin-top:20px;display:grid;grid-template-columns:1fr 1fr;gap:20px">
          <div><div class="rowb"><span>Start</span><span class="rv">0:04</span></div><input type="range" min="0" max="29" value="4" disabled></div>
          <div><div class="rowb"><span>End</span><span class="rv">0:12</span></div><input type="range" min="1" max="30" value="12" disabled></div></div>`)}
    </div>
    ${settings(`
      <div>${lbl("Selection", "margin-bottom:10px")}<div style="font-size:28px;letter-spacing:-.03em;font-weight:600">0:08</div><div style="font-size:13px;color:#86868b;margin-top:2px">0:04 → 0:12</div></div>
      <div>${lbl("Edges", "margin-bottom:10px")}<div style="display:flex;gap:8px">${chips(["Fade in/out", "Hard cut"], "Fade in/out")}</div></div>
      <div>${lbl("Export", "margin-bottom:10px")}<div style="display:flex;gap:8px">${chips(["MP3", "WAV", "M4A"], "MP3")}</div></div>`)}`,

  enh: () => {
    const rows = [
      ["Remove background noise", "Reduce hiss, hum and room tone.", true],
      ["Normalize volume", "Even out loud and quiet passages.", true],
      ["Enhance clarity", "Lift voice presence and intelligibility.", true],
      ["Reduce echo", "Remove reverb from untreated rooms.", false],
    ];
    return `
    <div class="sg-main">
      ${upload("Upload a recording", "Upload a voice recording to clean up. MP3, WAV or M4A.")}
      ${card(`${lbl("Enhancements")}<div style="margin-top:14px;display:flex;flex-direction:column">${rows
        .map(([l, d, on]) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 0;border-top:1px solid rgba(0,0,0,.06)"><div><div style="font-size:16px;font-weight:500">${l}</div><div style="font-size:13.5px;color:#86868b;margin-top:2px">${d}</div></div><span style="width:48px;height:28px;border-radius:999px;background:${on ? "#1d1d1f" : "#d2d2d7"};position:relative;flex-shrink:0"><span style="position:absolute;top:3px;left:${on ? 23 : 3}px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3)"></span></span></div>`)
        .join("")}</div>`)}
    </div>
    ${settings(`${slider("Strength", 70, "70%")}<div>${lbl("Export", "margin-bottom:10px")}<div style="display:flex;gap:8px">${chips(["MP3", "WAV", "M4A"], "MP3")}</div></div>`)}`;
  },

  script: () => `
    <div class="sg-main">${card(
      `<div>${lbl("Video title", "margin-bottom:10px")}<input class="inp" disabled placeholder="e.g. How solar panels actually work"></div>
       <div>${lbl("Main topic", "margin-bottom:10px")}<input class="inp" disabled placeholder="What is the video about, in one line?"></div>
       <div><div style="display:flex;justify-content:space-between;margin-bottom:10px">${lbl("Research &amp; source material")}<span style="font-size:13px;color:#86868b">0 characters</span></div><textarea class="inp" disabled placeholder="Paste everything you found on this topic — notes, facts, articles, statistics. The writer will build the script from it." style="min-height:220px"></textarea></div>`,
      "display:flex;flex-direction:column;gap:18px"
    )}</div>
    ${settings(`
      <div>${lbl("Format", "margin-bottom:10px")}<div style="display:flex;gap:8px;flex-wrap:wrap">${chips(["YouTube", "Reel", "Ad", "Podcast"], "YouTube", "chipr")}</div></div>
      <div>${lbl("Tone", "margin-bottom:10px")}<div style="display:flex;gap:8px;flex-wrap:wrap">${chips(["Confident", "Friendly", "Formal", "Playful"], "Confident", "chipr")}</div></div>
      <div>${lbl("Length", "margin-bottom:10px")}<div style="display:flex;gap:8px">${chips(["30s", "60s", "3 min"], "60s")}</div></div>`)}`,
};

export function soonBody(id) {
  const make = BODIES[id];
  return `<div class="sgrid is-soon" aria-disabled="true">${make ? make() : ""}</div>`;
}
