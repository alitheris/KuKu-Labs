// home.js — the marketing page. Layout, copy and motion follow the approved
// design; the animation is driven by one requestAnimationFrame loop that only
// touches the parts currently on screen (keeps phones smooth).
import { paintPrices } from "./prices.js";
import { ctx } from "./ctx.js";

const cl = (v) => Math.max(0, Math.min(1, v));
const ez = (v) => {
  v = cl(v);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
};
const typed = (str, st, dur, ms) => str.slice(0, Math.floor(str.length * cl((ms - st) / dur)));
const mk = (i, k) => 18 + Math.min(82, Math.abs(Math.sin(i * 0.5 + k) * 44 + Math.sin(i * 1.3 + k * 2) * 26));

const ALL_TOOLS = [
  { title: "Text to Speech", desc: "Natural, expressive voices from any text.", kind: "wave", tag: "Text to Speech", text: "Turn any script into lifelike narration in seconds.", live: true },
  { title: "Voice Cloning", desc: "A digital voice from a short recording.", kind: "clone", tag: "Voice Cloning", text: "Create a reusable voice from thirty seconds of audio.", live: true },
  { title: "Voice Enhancer", desc: "Studio-grade clean-up for any voice.", kind: "eq", tag: "Voice Enhancer", text: "Remove noise and echo, even out the volume and reach broadcast loudness, right in your browser.", live: true },
  { title: "Thumbnail Generator", desc: "YouTube thumbnails from one idea.", kind: "thumb", tag: "Thumbnail Generator", text: "A shocked gamer holding a golden trophy, bold yellow headline." },
  { title: "Voice Editor", desc: "A multitrack studio for your voices.", kind: "crop", tag: "Voice Editor", text: "Line up several voices, trim the pauses and export as MP3 or WAV.", live: true },
  { title: "Script Writer", desc: "From idea to structured script.", kind: "script", tag: "Script Writer", text: "A sixty-second launch script with a strong opening hook." },
];
// The home page shows what works today. (Thumbnail Generator and Script Writer are planned: they stay in the list above, out of sight.)
const TOOLS = ALL_TOOLS.filter((t) => t.live);

/** The state of one animated visual at time `ms` (0–7000, looping). */
function anim(kind, ms, N) {
  const fo = ms > 6400 ? 1 - (ms - 6400) / 600 : 1;
  const o = { fo, cap: "", hasCap: false, bar: false, crop: false, thumb: false, clone: false, script: false, bars: [], sel: 0 };
  if (kind === "wave") {
    o.hasCap = true;
    o.cap = typed("Hello, welcome to KUKU Labs.", 200, 1500, ms) + (ms < 1700 ? "|" : "");
    o.bar = true;
    o.bars = Array.from({ length: N }, (_, j) => ({ h: mk(j, 1) * ez((ms - 1800 - j * 40) / 320), f: 1, m: 1.5, o: 1, c: "#1d1d1f" }));
  } else if (kind === "eq") {
    o.hasCap = true;
    o.bar = true;
    const p = ez((ms - 2600) / 900);
    o.cap = ms < 2600 || p < 1 ? "Enhancing voice…" : "Enhanced";
    o.bars = Array.from({ length: N }, (_, j) => {
      const noisy = 20 + Math.abs(Math.sin(ms / 55 + j * 2.7) * 55 + Math.sin(ms / 31 + j * 1.9) * 30);
      const calm = 34 + Math.sin(j * 0.45) * 16;
      return { h: Math.min(100, noisy * (1 - p) + calm * p), f: 1, m: 1.5, o: 1, c: p > 0.5 ? "#1d1d1f" : "rgba(0,0,0,.4)" };
    });
  } else if (kind === "crop") {
    o.hasCap = true;
    o.bar = true;
    o.crop = true;
    o.cap = ms > 1500 ? "Trim 0:04 – 0:12" : "Full recording";
    const c = ez((ms - 3600) / 1400), a0 = Math.round(N * 0.28), a1 = Math.round(N * 0.66);
    o.sel = ms < 3600 ? cl((ms - 1500) / 500) : cl(1 - (ms - 3600) / 500);
    o.bars = Array.from({ length: N }, (_, j) => {
      const keep = j >= a0 && j < a1;
      return { h: mk(j, 4) * ez((ms - 200 - j * 30) / 320), f: keep ? 1 : 1 - c, m: keep ? 1.5 : 1.5 * (1 - c), o: keep ? 1 : 1 - c, c: "#1d1d1f" };
    });
  } else if (kind === "thumb") {
    o.thumb = true;
    o.ptxt = typed("A shocked gamer holding a golden trophy", 200, 1500, ms) + (ms < 1700 ? "|" : "");
    const g = ez((ms - 2000) / 2400);
    o.sq = { o: ez((ms - 1700) / 400), b: (1 - g) * 14, sh: 0.15 + 0.85 * g };
  } else if (kind === "clone") {
    o.clone = true;
    o.cm = -4 - (26 * (1 - Math.cos((2 * Math.PI * ms) / 7000))) / 2;
  } else {
    o.script = true;
    const L = ["INT. STUDIO — NIGHT", "A monitor glows. MAYA leans in.", "MAYA: “Say it like you mean it.”"];
    let pos = Math.floor(cl((ms - 300) / 4600) * L.reduce((a, l) => a + l.length, 0));
    o.lines = L.map((line) => {
      if (pos >= line.length) { pos -= line.length; return line; }
      if (pos >= 0) { const t = line.slice(0, pos) + "▍"; pos = -1; return t; }
      return "";
    });
  }
  return o;
}

/** Builds one visual's DOM and returns an update(ms) function. */
function visual(kind, N, big) {
  const d = big
    ? { cap: "font-size:15px;height:22px", barH: 120, r: 3, thumb: 170, ptxt: "font-size:17px;line-height:1.5;min-height:80px", pgap: 24, cl: 110, scr: "font-size:17px;line-height:1.7", scrH: 29, gap: 14 }
    : { cap: "font-size:13px;height:18px", barH: 66, r: 2, thumb: 92, ptxt: "font-size:13px;line-height:1.45;min-height:56px", pgap: 16, cl: 60, scr: "font-size:13px;line-height:1.7", scrH: 22, gap: 10 };
  const root = document.createElement("div");
  root.style.cssText = `display:flex;flex-direction:column;gap:${d.gap}px;width:100%`;
  let h = "";
  if (kind === "wave" || kind === "eq" || kind === "crop") {
    h += `<div data-cap style="${d.cap};color:#515154;white-space:nowrap;overflow:hidden;text-overflow:clip"></div>`;
    h += `<div style="position:relative;width:100%;height:${d.barH}px;display:flex;align-items:center" data-bars>`;
    h += Array.from({ length: N }, () => `<span style="height:0%;border-radius:${d.r}px;min-width:0;flex:1;margin:0 1.5px"></span>`).join("");
    if (kind === "crop") h += `<div data-sel style="position:absolute;left:28%;width:38%;top:${big ? -4 : -3}px;bottom:${big ? -4 : -3}px;border:2px solid #1d1d1f;border-radius:${big ? 12 : 8}px;background:rgba(0,102,255,.10);opacity:0"></div>`;
    h += `</div>`;
  } else if (kind === "thumb") {
    // a 16:9 YouTube-style thumbnail: a subject, a bold headline and a play badge
    const w = Math.round(d.thumb * 1.75), hh = Math.round((w * 9) / 16), k = w / 160;
    h += `<div style="display:flex;align-items:center;gap:${d.pgap}px"><div data-ptxt style="flex:1;${d.ptxt};color:#515154"></div>
      <div data-sq style="width:${w}px;height:${hh}px;flex-shrink:0;border-radius:${big ? 18 : 10}px;position:relative;overflow:hidden;background:linear-gradient(135deg,#eef2ff,#fdf0f5);border:1px solid rgba(0,0,0,.08);opacity:0">
        <div data-sqin style="position:absolute;inset:0">
          <span style="position:absolute;left:${10 * k}px;bottom:${-8 * k}px;width:${58 * k}px;height:${58 * k}px;border-radius:50%;background:#1d1d1f"></span>
          <span style="position:absolute;right:${10 * k}px;top:${12 * k}px;width:${66 * k}px;height:${13 * k}px;border-radius:${4 * k}px;background:#0066FF"></span>
          <span style="position:absolute;right:${10 * k}px;top:${30 * k}px;width:${48 * k}px;height:${13 * k}px;border-radius:${4 * k}px;background:rgba(255,90,140,.85)"></span>
          <span style="position:absolute;right:${8 * k}px;bottom:${7 * k}px;width:${24 * k}px;height:${16 * k}px;border-radius:${4 * k}px;background:#1d1d1f"><span style="position:absolute;left:50%;top:50%;width:${7 * k}px;height:${8 * k}px;transform:translate(-35%,-50%);background:#fff;clip-path:polygon(0 0,100% 50%,0 100%)"></span></span>
        </div></div></div>`;
  } else if (kind === "clone") {
    h += `<div style="width:100%;height:${d.barH}px;display:flex;align-items:center;justify-content:center">
      <span style="width:${d.cl}px;height:${d.cl}px;border-radius:50%;border:2px solid #1d1d1f"></span>
      <span data-c2 style="width:${d.cl}px;height:${d.cl}px;border-radius:50%;border:2px solid #0066FF;margin-left:-4px;background:rgba(0,102,255,.08)"></span></div>`;
  } else {
    h += `<div style="${d.scr};color:#1d1d1f;white-space:nowrap;overflow:hidden">
      <div data-l0 style="color:#86868b;height:${d.scrH}px"></div><div data-l1 style="height:${d.scrH}px"></div><div data-l2 style="height:${d.scrH}px"></div></div>`;
  }
  root.innerHTML = h;
  const q = (s) => root.querySelector(s);
  const bars = root.querySelectorAll("[data-bars] > span");
  const cap = q("[data-cap]"), sel = q("[data-sel]"), ptxt = q("[data-ptxt]"), sq = q("[data-sq]"), sqin = q("[data-sqin]"), c2 = q("[data-c2]");
  const L = [q("[data-l0]"), q("[data-l1]"), q("[data-l2]")];
  let lastCap = null;
  const prev = [];

  function update(ms) {
    const o = anim(kind, ms, N);
    root.style.opacity = o.fo.toFixed(3);
    if (cap && o.cap !== lastCap) { cap.textContent = o.cap; lastCap = o.cap; }
    if (bars.length) {
      for (let i = 0; i < bars.length; i++) {
        const b = o.bars[i], s = bars[i].style, last = prev[i] || (prev[i] = {});
        const h = b.h.toFixed(0) + "%", f = b.f.toFixed(2), m = `0 ${b.m.toFixed(1)}px`, op = b.o.toFixed(2);
        if (last.h !== h) s.height = last.h = h; // (only what changed: every write can make the browser lay the page out again)
        if (last.f !== f) s.flex = last.f = f;
        if (last.m !== m) s.margin = last.m = m;
        if (last.o !== op) s.opacity = last.o = op;
        if (last.c !== b.c) s.background = last.c = b.c;
      }
    }
    if (sel) sel.style.opacity = o.sel.toFixed(3);
    if (ptxt) {
      ptxt.textContent = o.ptxt;
      sq.style.opacity = o.sq.o.toFixed(3);
      sqin.style.filter = `blur(${o.sq.b.toFixed(1)}px)`;
      sqin.style.opacity = o.sq.sh.toFixed(3);
    }
    if (c2) c2.style.marginLeft = o.cm.toFixed(1) + "px";
    if (o.lines) o.lines.forEach((t, i) => (L[i].textContent = t));
  }
  return { el: root, update };
}

const bentoDelay = (i) => (i % 3) * 120;

function html() {
  const signedIn = ctx.isIn();
  const heroBars = Array.from({ length: 70 }, (_, i) => {
    const hgt = Math.min(100, Math.round(18 + Math.abs(Math.sin(i * 0.5 + 1) * 44 + Math.sin(i * 1.3 + 2) * 26)));
    return `<span style="flex:1;height:${hgt}%;border-radius:3px;background:${i < 70 * 0.55 ? "#1d1d1f" : "rgba(0,0,0,.18)"};transform-origin:center;animation:kg .9s cubic-bezier(.16,1,.3,1) ${(i * 0.014).toFixed(3)}s both"></span>`;
  }).join("");
  const mini = TOOLS.map((t, i) => `<div style="padding:9px 10px;border-radius:10px;font-size:14px;background:${i === 0 ? "rgba(0,0,0,.06)" : "transparent"};color:${i === 0 ? "#1d1d1f" : "#6e6e73"};font-weight:${i === 0 ? 600 : 500}">${t.title}</div>`).join("");
  const statement = "One studio for everything you make with your voice."
    .split(" ")
    .map((w) => `<span data-w style="opacity:.18;transition:opacity .35s linear">${w} </span>`)
    .join("");
  const bento = TOOLS.map(
    (t, i) => `<div class="bento" data-r="1" data-d="${bentoDelay(i)}">
      <div style="display:flex;align-items:center;gap:10px;height:24px"><span style="font-size:14px;color:#86868b;font-weight:500">0${i + 1}</span>${t.live ? "" : `<span class="soon">Coming soon</span>`}</div>
      <div style="margin-top:8px;font-size:28px;letter-spacing:-.035em;font-weight:600">${t.title}</div>
      <p style="margin:10px 0 0;color:#515154;font-size:16px;line-height:1.45;max-width:320px">${t.desc}</p>
      <div style="flex:1;min-height:24px"></div>
      <div class="vis" data-vis="${i}"></div>
    </div>`
  ).join("");
  const steps = TOOLS.map(
    (t, i) => `<div style="padding:8px 0"><div data-st="${i}" style="font-size:clamp(24px,3.6vw,44px);letter-spacing:-.04em;font-weight:600;color:#b4b4b9;transition:color .6s cubic-bezier(.16,1,.3,1)">${t.title}</div>
      <div data-sd="${i}" style="max-height:0;opacity:0;overflow:hidden;transition:max-height .7s cubic-bezier(.16,1,.3,1),opacity .6s;color:#515154;font-size:17px;line-height:1.5;max-width:380px;padding-top:6px">${t.desc} ${t.text}</div></div>`
  ).join("");
  const panels = TOOLS.map(
    (t, i) => `<div class="panel" data-pn="${i}" style="position:absolute;inset:0;border-radius:30px;padding:32px;display:flex;flex-direction:column;background:rgba(255,255,255,.86);border:1px solid rgba(255,255,255,.9);box-shadow:0 1px 0 #fff inset,0 40px 90px -30px rgba(40,60,120,.25),0 0 0 .5px rgba(0,0,0,.07);opacity:0;transform:translateY(24px) scale(.98);transition:opacity .7s cubic-bezier(.16,1,.3,1),transform .9s cubic-bezier(.16,1,.3,1);pointer-events:none">
      <div style="font-size:13px;color:#86868b;font-weight:500">${t.tag}${t.live ? "" : ` <span class="soon" style="margin-left:6px">Coming soon</span>`}</div>
      <div style="margin-top:12px;font-size:clamp(18px,2.2vw,28px);line-height:1.35;letter-spacing:-.025em;font-weight:500">${t.text}</div>
      <div style="flex:1"></div>
      <div data-pv="${i}"></div></div>`
  ).join("");

  return `
<section class="hero" style="position:relative;text-align:center;overflow:hidden">
  <div id="blob" class="glow" style="position:absolute;left:50%;top:20px;width:1100px;height:640px;transform:translate(-50%,0);pointer-events:none;background:radial-gradient(closest-side at 28% 55%,rgba(110,150,255,.32),transparent),radial-gradient(closest-side at 70% 40%,rgba(255,170,200,.28),transparent),radial-gradient(closest-side at 52% 75%,rgba(150,225,215,.30),transparent)"></div>
  <div style="position:relative;max-width:900px;margin:0 auto">
    <div style="animation:kin 1.2s cubic-bezier(.16,1,.3,1) both;font-size:15px;font-weight:500;color:#6e6e73"><a href="${signedIn ? "#/buy" : "#/login"}" class="hero-new hero-sale" data-sale-pill hidden></a><a href="${signedIn ? "#/studio" : "/voice-editor"}" class="hero-new" data-sale-hide><b>New</b> The Voice Editor is here →</a></div>
    <h1 class="hero-h" style="animation:kin 1.3s .1s cubic-bezier(.16,1,.3,1) both;margin:14px 0 0;line-height:1;letter-spacing:-.05em;font-weight:600">Unlimited voiceovers.<br>One flat price.</h1>
    <p class="hero-p" style="animation:kin 1.3s .25s cubic-bezier(.16,1,.3,1) both;margin:28px auto 0;max-width:600px;line-height:1.45;color:#515154;font-weight:400">Natural AI voices in five languages, voice cloning, a studio-grade enhancer and a multitrack Voice Editor, in your browser. No credits, no per-character pricing: <span data-price="monthly">$10</span> a month, and 5,000 characters a week are free.</p>
    <div style="animation:kin 1.3s .4s cubic-bezier(.16,1,.3,1) both;margin-top:36px;display:flex;gap:14px;justify-content:center;flex-wrap:wrap">
      <a data-cta data-cta-hero href="#/studio" class="btn-dark" style="padding:14px 26px">${signedIn ? "Open Studio" : "Try it — no sign-up"}</a>
      <a href="/pricing" class="btn-ghost">See pricing</a>
    </div>
    <div class="hero-trust" style="animation:kin 1.3s .5s cubic-bezier(.16,1,.3,1) both"><span>No account or card needed to try</span><span>Cancel any time</span><span>Private voices stay on your device</span></div>
  </div>

  <div class="hero-win" style="position:relative;max-width:1000px;animation:kin 1.6s .55s cubic-bezier(.16,1,.3,1) both">
    <div class="win" style="border-radius:28px;overflow:hidden;text-align:left;background:rgba(255,255,255,.58);border:1px solid rgba(255,255,255,.85);box-shadow:0 1px 0 #fff inset,0 50px 120px -30px rgba(40,60,120,.28),0 0 0 .5px rgba(0,0,0,.08);display:flex;min-height:420px">
      <div class="win-side" style="width:210px;flex-shrink:0;padding:22px 14px;border-right:1px solid rgba(0,0,0,.06);background:rgba(255,255,255,.35)">
        <div style="display:flex;gap:7px;padding:0 8px 22px"><span style="width:11px;height:11px;border-radius:50%;background:#ff5f57"></span><span style="width:11px;height:11px;border-radius:50%;background:#febc2e"></span><span style="width:11px;height:11px;border-radius:50%;background:#28c840"></span></div>
        ${mini}
      </div>
      <div class="win-main" style="flex:1;min-width:0;display:flex;flex-direction:column">
        <div style="font-size:13px;color:#6e6e73">Text to Speech · Voice “Aria”</div>
        <div style="margin-top:10px;font-size:clamp(18px,2.2vw,26px);line-height:1.4;letter-spacing:-.02em;font-weight:500">Welcome back. Your studio is ready — let’s make something worth hearing.</div>
        <div style="flex:1"></div>
        <div class="win-bars" style="height:110px;display:flex;align-items:center;gap:3px;margin:28px 0">${heroBars}</div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
          <div style="display:flex;align-items:center;gap:14px"><span style="width:42px;height:42px;border-radius:50%;background:#1d1d1f;color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px">▶</span><span style="font-size:14px;color:#6e6e73;font-variant-numeric:tabular-nums">0:07 / 0:12</span></div>
          <span style="padding:10px 20px;border-radius:999px;background:#1d1d1f;color:#fff;font-size:14px;font-weight:500;white-space:nowrap">Generate</span>
        </div>
      </div>
    </div>
  </div>
</section>

<section id="statement" class="statement" style="max-width:980px;margin:0 auto;text-align:center">
  <div style="font-size:clamp(28px,4.6vw,56px);line-height:1.15;letter-spacing:-.04em;font-weight:600">${statement}</div>
</section>

<section id="tools" class="tools-sec" style="max-width:1120px;margin:0 auto">
  <div data-r="1" style="text-align:center;margin-bottom:64px"><h2 style="margin:0;font-size:clamp(34px,5vw,60px);letter-spacing:-.045em;font-weight:600;line-height:1.05">Six tools.<br><span style="color:#86868b">One studio.</span></h2></div>
  <div class="bento-grid">${bento}</div>
</section>

<section id="story" style="height:520vh;position:relative;background:#f5f5f7">
  <div class="story-stick" style="position:sticky;top:0;display:flex;align-items:center;justify-content:center;padding:0 24px;overflow:hidden">
    <div class="glow" style="position:absolute;left:60%;top:20%;width:700px;height:500px;background:radial-gradient(closest-side,rgba(120,160,255,.25),transparent);pointer-events:none"></div>
    <div class="story-grid" style="position:relative;max-width:1080px;width:100%">
      <div>
        <div style="font-size:14px;color:#86868b;font-weight:500"><span id="stepNum">1</span> of ${TOOLS.length}</div>
        <div class="story-steps" style="margin-top:22px;display:flex;flex-direction:column;gap:2px">${steps}</div>
      </div>
      <div class="story-panels" style="position:relative">${panels}</div>
    </div>
  </div>
</section>

<section class="value" style="max-width:1080px;margin:0 auto">
  <div data-r="1" style="text-align:center;margin-bottom:48px"><h2 style="margin:0;font-size:clamp(34px,5vw,60px);letter-spacing:-.045em;font-weight:600;line-height:1.05">Pay for the studio.<br><span style="color:#86868b">Not by the character.</span></h2>
    <p style="max-width:620px;margin:18px auto 0;font-size:19px;line-height:1.5;color:#515154">Most voice tools sell credits that run out halfway through the month. KUKU Labs is one flat price, so a retake or a new version never costs extra.</p></div>
  <div class="value-grid" data-r="2">
    <div class="value-col"><div class="value-h">Typical AI voice tools</div><ul><li>Monthly credits or character limits</li><li>Every retake uses up your allowance</li><li>Pay more for longer scripts</li><li>Your text and audio go to their servers</li></ul></div>
    <div class="value-col on glass"><div class="value-h">KUKU Labs Basic <span><span data-price="monthly">$10</span> a month</span></div><ul><li>Unlimited text to speech, 10,000 characters each</li><li>Unlimited voice cloning</li><li>102 voices in five languages</li><li>The Voice Editor, and unlimited enhancing</li><li>MP3 and WAV downloads</li><li>Premium cloud voices: 100,000 characters a month</li><li>Private voices run on your device</li></ul>
      <a data-cta href="${signedIn ? "#/buy" : "#/login"}" class="btn-dark" style="margin-top:22px;padding:13px 24px">${signedIn ? "Get Basic" : "Start free"}</a><a href="/pricing" class="value-more">Compare plans</a></div>
  </div>
</section>

<section class="cta" style="text-align:center;position:relative;overflow:hidden">
  <div class="glow" style="position:absolute;left:50%;top:50%;width:900px;height:420px;transform:translate(-50%,-50%);background:radial-gradient(closest-side at 30% 50%,rgba(110,150,255,.25),transparent),radial-gradient(closest-side at 70% 50%,rgba(255,170,200,.22),transparent);pointer-events:none"></div>
  <div data-r="1" style="position:relative"><h2 style="margin:0;font-size:clamp(38px,6vw,72px);letter-spacing:-.045em;font-weight:600;line-height:1.02">Start creating.<br><span style="color:#86868b"><span data-price="monthly">$10</span> a month.</span></h2>
  <p style="margin:18px 0 0;font-size:18px;color:#6e6e73">Try it now with no account. A free account gives you 5,000 characters a week.</p>
  <a data-cta href="#/studio" class="btn-dark" style="margin-top:32px;padding:15px 30px">${signedIn ? "Open Studio" : "Try it — no sign-up"}</a></div>
</section>`;
}

export function mount(view) {
  view.innerHTML = html();
  const $ = (s) => view.querySelector(s);

  // ---- visuals ----
  const bentoVis = TOOLS.map((t, i) => {
    const v = visual(t.kind, 34, false);
    view.querySelector(`[data-vis="${i}"]`).appendChild(v.el);
    v.update(0);
    return v;
  });
  const panelVis = TOOLS.map((t, i) => {
    const v = visual(t.kind, 48, true);
    view.querySelector(`[data-pv="${i}"]`).appendChild(v.el);
    v.update(0);
    return v;
  });
  const bentoEls = [...view.querySelectorAll(".bento")];
  const stepEls = TOOLS.map((_, i) => [view.querySelector(`[data-st="${i}"]`), view.querySelector(`[data-sd="${i}"]`), view.querySelector(`[data-pn="${i}"]`)]);
  const words = [...view.querySelectorAll("[data-w]")];
  const blob = $("#blob");
  const story = $("#story");
  const statement = $("#statement");
  const stepNum = $("#stepNum");
  const toolsSec = $("#tools");

  $("#exploreTools")?.addEventListener("click", (e) => {
    e.preventDefault();
    window.scrollTo({ top: toolsSec.offsetTop - 40, behavior: "smooth" });
  });

  // ---- scroll-driven bits ----
  let step = -1;
  let stepT0 = 0;
  let tick = 0;

  const prog = (el, a, b) => {
    const r = el.getBoundingClientRect(), vh = innerHeight || 800;
    const den = vh * a - vh * b + r.height;
    return den > 0 ? cl((vh * a - r.top) / den) : 0;
  };

  function onScroll() {

    const wp = prog(statement, 0.85, 0.35) * (words.length + 3);
    words.forEach((w, i) => {
      const o = (0.18 + 0.82 * cl(wp - i)).toFixed(2);
      if (w.dataset.o !== o) { w.style.opacity = o; w.dataset.o = o; }
    });

    const r = story.getBoundingClientRect();
    const den = r.height - innerHeight;
    const q = den > 0 ? Math.max(0, Math.min(0.999, -r.top / den)) : 0;
    const s = Math.max(0, Math.min(TOOLS.length - 1, Math.floor(q * TOOLS.length)));
    if (s !== step) {
      step = s;
      stepT0 = tick;
      stepNum.textContent = s + 1;
      stepEls.forEach(([title, desc, panel], i) => {
        const on = i === s;
        title.style.color = on ? "#1d1d1f" : "#b4b4b9";
        desc.style.maxHeight = on ? "140px" : "0";
        desc.style.opacity = on ? "1" : "0";
        panel.style.opacity = on ? "1" : "0";
        panel.style.transform = `translateY(${on ? 0 : i < s ? -24 : 24}px) scale(${on ? 1 : 0.98})`;
      });
    }
  }

  // ---- visibility tracking so we only animate what's on screen ----
  const visible = new Set();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const io = new IntersectionObserver((es) => {
    es.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
    if (visible.size && !raf && !still) raf = requestAnimationFrame(loop); // something animated came into view: start again
  }, { rootMargin: "80px" });
  bentoEls.forEach((el) => io.observe(el));
  io.observe(story);

  let raf = 0;
  let scrollPending = false;
  const scrollHandler = () => {
    if (scrollPending) return;
    scrollPending = true;
    requestAnimationFrame(() => {
      scrollPending = false;
      onScroll();
    });
  };
  window.addEventListener("scroll", scrollHandler, { passive: true });
  window.addEventListener("resize", scrollHandler);

  let lastFrame = 0;
  function loop(t) {
    if (!visible.size || document.hidden) { raf = 0; return; } // nothing animated on screen: stop (the observer starts it again)
    raf = requestAnimationFrame(loop);
    if (t - lastFrame < 32) return; // about 30 frames a second is plenty for these, and half the work
    lastFrame = t;
    tick = t;
    const ms = (t % 5600) * 1.25;
    for (let i = 0; i < bentoEls.length; i++) if (visible.has(bentoEls[i])) bentoVis[i].update(ms);
    if (visible.has(story) && step >= 0) panelVis[step].update(Math.max(0, ((t - stepT0) % 10000) - 500) * 0.7);
  }
  if (!still) raf = requestAnimationFrame(loop);
  const onVis = () => { if (!document.hidden && visible.size && !raf && !still) raf = requestAnimationFrame(loop); };
  document.addEventListener("visibilitychange", onVis);
  onScroll();
  paintPrices(view);

  return {
    // called when the sign-in answer arrives after the page is already on screen: fix the buttons without redrawing anything
    refresh() {
      paintPrices(view); // the prices (and the sale) arrive with the same answer
      const inn = !!ctx.user;
      view.querySelectorAll("[data-cta]").forEach((a) => { const buy = a.getAttribute("href") === "#/buy" || a.textContent === "Get Basic"; a.setAttribute("href", buy ? (inn ? "#/buy" : "#/login") : "#/studio"); a.textContent = buy ? (inn ? "Get Basic" : "Start free") : inn ? "Open Studio" : "Try it — no sign-up"; });
    },
    destroy() {
      cancelAnimationFrame(raf); raf = -1; // (-1: never restart)
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("scroll", scrollHandler);
      window.removeEventListener("resize", scrollHandler);
    },
  };
}
