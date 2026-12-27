// scripts/build-private-voices.mjs — turns a folder of recordings into voices for the private Text to Speech (NeuTTS).
//
//   node scripts/build-private-voices.mjs --in <folder> --out <folder> --pack <name> --source "<where they come from>" --rights "<what allows you to use them>"
//
// Every recording is prepared ONCE, here: the best few seconds are found, the words are worked out (or taken from your transcripts), and the
// voice is made. On the website, choosing a voice then only fetches one small file (about 150 KB): nobody waits, and nothing about how it was
// made is shown. The same engine and the same rules as in the browser are used (public/assets/js/clip.js and /assets/vendor).
//
//   --in         a folder with audio files (any format ffmpeg reads; folders inside it are read too)
//                Transcripts, all optional: a .txt with the same name beside each file, or one metadata.csv / .tsv / .json / .jsonl in the folder
//                with a file column (file, filename, audio, path) and any of: text (or transcript), name, lang (or language), about, gender, age
//   --out        where the voices go: <id>.kvoice, <id>.mp3 (the sample people hear) and voices.json. Upload this folder as it is.
//   --pack       a short name for this set (letters, digits, dashes)
//   --source     shown on the credits page, for example "Recorded by our own voice actors"
//   --rights     the permission or licence, for example "Signed release, 2027" or "CC0-1.0". Voices belong to people: don't add one without it.
//   --base       the address the folder will be served from (default: /assets/voices/<pack>/)
//   --jobs       how many to make at once (default: a third of the computer's threads)
//   --limit      only the first so many (to try it out)
//   --anonymous  leave out clips in which the speaker introduces themself
//
// It can be stopped and started again: finished voices are kept. Needs ffmpeg, and downloads the models the first time (about 190 MB).
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { fork, spawnSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, ".."), PUB = path.join(ROOT, "public", "assets");
const mod = (p) => import(pathToFileURL(path.join(PUB, p)));
const AUDIO = /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|webm|mp4)$/i;
const LANGS = { en: "en", "en-GB": "en", fr: "fr", de: "de", es: "es", pt: "pt", it: "it", ko: "ko" }; // the engine's languages → the website's
const LOCALES = ["en-us", "en-gb", "fr-fr", "de-de", "es-es", "es-mx", "pt-br", "it-it", "ko-kr"]; // shown only when your metadata says so: an accent is never guessed
/** What people may write in the language column ("en", "en-US", "en_gb", "fr") as the engine's language, or "" when it isn't given or isn't spoken here. */
const engineLang = (l) => { const x = String(l || "").toLowerCase().replace("_", "-"); return x === "en-gb" ? "en-GB" : LANGS[x.split("-")[0]] ? x.split("-")[0] : ""; };
export const SAYS = {
  en: "Hello, and thanks for listening. This is how I sound when I read your words out loud.",
  "en-GB": "Hello, and thanks for listening. This is how I sound when I read your words out loud.",
  fr: "Bonjour, et merci de votre écoute. Voici comment je lis vos textes à voix haute.",
  de: "Hallo, und danke fürs Zuhören. So klinge ich, wenn ich Ihre Texte vorlese.",
  es: "Hola, y gracias por escuchar. Así sueno cuando leo tus textos en voz alta.",
  pt: "Olá, e obrigado por ouvir. É assim que eu soo quando leio os seus textos em voz alta.",
  it: "Ciao, e grazie per l’ascolto. Ecco come suono quando leggo i tuoi testi ad alta voce.",
  ko: "안녕하세요, 들어 주셔서 감사합니다. 제가 글을 읽으면 이런 목소리로 들립니다.",
};
const args = (() => { const a = { _: [] }, v = process.argv.slice(2); for (let i = 0; i < v.length; i++) { if (!v[i].startsWith("--")) a._.push(v[i]); else if (v[i + 1] === undefined || v[i + 1].startsWith("--")) a[v[i].slice(2)] = true; else a[v[i].slice(2)] = v[++i]; } return a; })();

// ------------------------------------------------------------------ one file per voice: what the engine needs, in a single download
/** [length of the header, 4 bytes little-endian][header: JSON { transcript, lang }][the engine's own voice file] */
export function packVoice({ transcript, lang, mtv }) {
  const head = Buffer.from(JSON.stringify({ transcript, lang }), "utf8"), n = Buffer.alloc(4);
  n.writeUInt32LE(head.length);
  return Buffer.concat([n, head, Buffer.from(mtv)]);
}

// ------------------------------------------------------------------ the worker: one voice at a time
const words = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
/** 0..1: how much of `want` was understood as `got`. */
export function understood(want, got) {
  const a = words(want), b = words(got);
  if (/[\uac00-\ud7af]/.test(want)) { a.splice(0, a.length, ...a.join("")); b.splice(0, b.length, ...b.join("")); } // Korean spacing varies: compare syllables
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return Math.max(0, 1 - row[b.length] / Math.max(1, a.length));
}
const ffmpeg = (a, input) => { const r = spawnSync("ffmpeg", ["-v", "error", "-nostdin", ...a], { input, maxBuffer: 1 << 29 }); if (r.status !== 0) throw new Error("ffmpeg: " + String(r.stderr || r.error).trim().slice(0, 200)); return r.stdout; };
const decode = (file, rate) => { const b = ffmpeg(["-t", "180", "-i", file, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"]); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))); };
const resample = (pcm, from, to) => { const b = ffmpeg0(["-f", "f32le", "-ar", String(from), "-ac", "1", "-i", "pipe:0", "-ar", String(to), "-f", "f32le", "-"], Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))); };
const ffmpeg0 = (a, input) => { const r = spawnSync("ffmpeg", ["-v", "error", ...a], { input, maxBuffer: 1 << 29 }); if (r.status !== 0) throw new Error("ffmpeg: " + String(r.stderr || r.error).trim().slice(0, 200)); return r.stdout; };

/** A small MP3 (24 kHz, 48 kbit/s), made with the encoder the website uses, so it doesn't matter how ffmpeg was built. */
export function mp3(Mp3Encoder, pcm) {
  const enc = new Mp3Encoder(1, 24000, 48), i16 = Int16Array.from(pcm, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767)))), parts = [];
  for (let i = 0; i < i16.length; i += 1152) { const b = enc.encodeBuffer(i16.subarray(i, i + 1152)); if (b.length) parts.push(Buffer.from(b)); }
  parts.push(Buffer.from(enc.flush()));
  return Buffer.concat(parts);
}

export async function engines(models) {
  const { NEUTTS_VERSION, NEUTTS_FILES } = await mod("js/neutts.js"), { WHISPER_VERSION, WHISPER_FILE, toWords } = await mod("js/transcribe.js");
  const read = (f) => fs.readFileSync(path.join(models, f.name));
  let chunks = [];
  const N = await (await mod(`vendor/neutts-${NEUTTS_VERSION}/neutts-web.mjs`)).default({ print() {}, printErr() {}, onAudio(p, n) { chunks.push(N.HEAPF32.slice(p >> 2, (p >> 2) + n)); return true; }, onWord() {} });
  const W = await (await mod(`vendor/whisper-${WHISPER_VERSION}/whisper-web.mjs`)).default({ print() {}, printErr() {} });
  const str = (M, list, fn) => { const p = list.map((s) => M.stringToNewUTF8(String(s))); try { return fn(...p); } finally { p.forEach((q) => M._free(q)); } };
  const must = (s) => { if (s) throw new Error(N.UTF8ToString(N._kn_error()) || `engine status ${s}`); };
  N.FS.writeFile("/b", read(NEUTTS_FILES.backbone)); N.FS.writeFile("/d", read(NEUTTS_FILES.decoder)); N.FS.writeFile("/e", read(NEUTTS_FILES.encoder));
  must(str(N, ["/b", "/d", "/data"], (b, d, x) => N._kn_open(b, d, x))); N.FS.unlink("/b"); N.FS.unlink("/d");
  W.FS.writeFile("/m", read(WHISPER_FILE)); if (!str(W, ["/m"], (p) => W._kw_open(p))) throw new Error("the transcriber didn’t start"); W.FS.unlink("/m");
  return {
    clone(pcm, transcript, lang) {
      const p = N._malloc(pcm.length * 4), w = N._malloc(4);
      try { N.HEAPF32.set(pcm, p >> 2); must(str(N, ["/e", transcript, lang, "/o"], (e, t, l, o) => N._kn_clone(e, p, pcm.length, 24000, t, l, o, w))); const mtv = Buffer.from(N.FS.readFile("/o")); N.FS.unlink("/o"); return { mtv, warnings: N.HEAPU32[w >> 2] }; }
      finally { N._free(p); N._free(w); }
    },
    speak(mtv, transcript, lang, text, seed) {
      N.FS.writeFile("/v", mtv);
      const h = str(N, ["/v", transcript, lang], (p, t, l) => N._kn_voice(p, t, l)); N.FS.unlink("/v");
      if (h < 0) must(-1 - h);
      const cut = N._malloc(4); chunks = [];
      try { must(str(N, [text, lang], (t, l) => N._kn_speak(h, t, l, seed, cut))); } finally { N._free(cut); N._kn_voice_close(h); }
      const out = new Float32Array(chunks.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
    },
    hear(pcm16, lang = "") {
      const p = W._malloc(pcm16.length * 4);
      try { W.HEAPF32.set(pcm16, p >> 2); const r = JSON.parse(str(W, [lang, ""], (l, e) => W.UTF8ToString(W._kw_run(p, pcm16.length, l, 5, e)))); const ws = toWords(r.tokens || []); return { language: r.language, text: ws.map((w) => w.text).join(" "), confidence: ws.length ? ws.reduce((a, w) => a + w.p, 0) / ws.length : 0 }; }
      finally { W._free(p); }
    },
  };
}

const INTRODUCES = /\b(my name|name is|call me|i[’']?m|i am|this is|je m[’']appelle|ich hei(ß|ss)e|me llamo|mi chiamo|meu nome)\b/i;
async function worker() {
  const { analyse, quality, candidates, cut, level } = await mod("js/clip.js"), { WARN } = await mod("js/neutts.js");
  const { Mp3Encoder } = await mod("vendor/lamejs-1.2.7/lamejs.min.js");
  const E = await engines(process.env.KV_MODELS), out = process.env.KV_OUT, anonymous = process.env.KV_ANON === "1";
  function make(item) {
    const pcm = decode(item.path, 24000), a = analyse(pcm, 24000), q = quality(a);
    if (q.short) return { rejected: `only ${a.seconds.toFixed(1)} seconds of speech` };
    const told = engineLang(item.lang);
    let last = "nothing in it could be used";
    for (const c of candidates(a, { count: 3 })) {
      const clip = level(cut(pcm, 24000, c), a.level), whole = clip.length > pcm.length * 0.9 && item.text; // your transcript is used when it covers exactly this clip
      const heard = E.hear(resample(clip, 24000, 16000), told ? LANGS[told] : "");
      const lang = told || Object.keys(LANGS).find((k) => k === heard.language);
      if (!lang) return { rejected: `spoken language ${heard.language || "unknown"} (this engine speaks ${Object.keys(LANGS).join(", ")})` };
      const transcript = (whole && understood(item.text, heard.text) > 0.6 ? item.text : heard.text).trim();
      if (words(transcript).length < (lang === "ko" ? 3 : 5) || heard.confidence < 0.55) { last = "the words couldn’t be made out"; continue; }
      if (anonymous && INTRODUCES.test(transcript)) { last = "the speaker introduces themself"; continue; }
      const v = E.clone(clip, transcript, lang);
      if (v.warnings & (WARN.TRANSCRIPT | WARN.TIMING)) { last = "the words and the recording don’t match"; continue; }
      for (const seed of [7, 21]) { // a sample that can't be understood means the voice isn't good enough
        const say = SAYS[lang], pcmS = E.speak(v.mtv, transcript, lang, say, seed), ok = understood(say, E.hear(resample(pcmS, 24000, 16000), LANGS[lang]).text);
        if (ok < 0.8) { last = `its sample wasn’t clear (${Math.round(ok * 100)}% understood)`; continue; }
        fs.writeFileSync(path.join(out, item.id + ".kvoice"), packVoice({ transcript, lang, mtv: v.mtv }));
        fs.writeFileSync(path.join(out, item.id + ".mp3"), mp3(Mp3Encoder, level(pcmS, analyse(pcmS, 24000).level)));
        return { ok: true, lang, snr: Math.round(a.snr), warnings: v.warnings, understood: +ok.toFixed(2), clip: [+c.from.toFixed(2), +c.to.toFixed(2)], seconds: +(pcmS.length / 24000).toFixed(1) };
      }
    }
    return { rejected: last };
  }
  process.on("message", (item) => {
    let r;
    // a decision about the voice is kept; a problem with the tools isn't, so the next run tries that recording again
    try { r = make(item); fs.writeFileSync(path.join(out, ".work", item.id + ".json"), JSON.stringify(r)); } catch (e) { r = { rejected: "couldn’t be processed: " + String((e && e.message) || e).split(/\r?\n/)[0].slice(0, 200) }; }
    process.send({ id: item.id, ...r });
  });
  process.send({ ready: true });
}

// ------------------------------------------------------------------ the input folder
function table(file) {
  const t = fs.readFileSync(file, "utf8").replace(/^\ufeff/, "");
  if (/\.jsonl$/i.test(file)) return t.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
  if (/\.json$/i.test(file)) { const d = JSON.parse(t); return Array.isArray(d) ? d : Array.isArray(d.voices) ? d.voices : Object.entries(d).map(([f, v]) => (typeof v === "string" ? { file: f, text: v } : { file: f, ...v })); }
  const sep = /\.tsv$/i.test(file) ? "\t" : ",", rows = [[]];
  let cell = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && !cell) q = true; else if (c === sep) { rows[rows.length - 1].push(cell); cell = ""; } else if (c === "\n") { rows[rows.length - 1].push(cell.replace(/\r$/, "")); cell = ""; rows.push([]); } else cell += c; }
  if (cell || rows[rows.length - 1].length) rows[rows.length - 1].push(cell);
  const head = (rows.shift() || []).map((h) => h.trim().toLowerCase());
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
}
const pick = (o, ...keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== "") return String(o[k]); return ""; };
export function readInput(dir) {
  const files = [], tables = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!e.name.startsWith(".") && e.name !== "__MACOSX") walk(p); } else if (AUDIO.test(e.name) && !e.name.startsWith("._")) files.push(p); else if (/^(metadata|voices|transcripts?|manifest|items)\.(csv|tsv|json|jsonl)$/i.test(e.name)) tables.push(p); } })(dir);
  const by = new Map();
  for (const t of tables) for (const r of table(t)) { const f = pick(r, "file", "filename", "file_name", "audio", "path"); if (f) { by.set(path.basename(f).toLowerCase(), r); by.set(path.basename(f).replace(/\.[^.]+$/, "").toLowerCase(), r); } }
  return files.sort().map((p) => {
    const name = path.basename(p), stem = name.replace(/\.[^.]+$/, ""), r = by.get(name.toLowerCase()) || by.get(stem.toLowerCase()) || {}, side = path.join(path.dirname(p), stem + ".txt");
    const id = /^[A-Za-z0-9_-]{8,32}$/.test(pick(r, "id")) ? pick(r, "id") : "nv-" + crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 12);
    return { id, path: p, name: pick(r, "name", "voice", "title") || stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40), text: pick(r, "text", "transcript", "sentence", "transcription") || (fs.existsSync(side) ? fs.readFileSync(side, "utf8").trim() : ""), lang: pick(r, "lang", "language", "locale"), about: pick(r, "about", "description"), gender: pick(r, "gender", "sex").toLowerCase(), age: pick(r, "age") };
  }).filter((v, i, all) => all.findIndex((x) => x.id === v.id) === i); // the same recording twice is one voice
}

async function fetchModels(dir) {
  const { NEUTTS_FILES, NEUTTS_HOSTS } = await mod("js/neutts.js"), { WHISPER_FILE, WHISPER_HOSTS } = await mod("js/transcribe.js");
  fs.mkdirSync(dir, { recursive: true });
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  for (const [f, hosts] of [...Object.values(NEUTTS_FILES).map((f) => [f, NEUTTS_HOSTS]), [WHISPER_FILE, WHISPER_HOSTS]]) {
    const p = path.join(dir, f.name);
    if (fs.existsSync(p) && sha(fs.readFileSync(p)) === f.sha256) continue;
    let done = false;
    for (const h of hosts) { try { console.log(`downloading ${f.name}…`); const r = await fetch(h + f.name); if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (sha(b) !== f.sha256) throw new Error("not the published file"); fs.writeFileSync(p, b); done = true; break; } catch (e) { console.log(`  ${e.message}`); } }
    if (!done) throw new Error(`${f.name} couldn’t be downloaded`);
  }
}

async function main() {
  for (const k of ["in", "out", "pack", "source", "rights"]) if (!args[k] || args[k] === true) { console.error(`--${k} is needed. See the top of this file.`); process.exit(2); }
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(args.pack)) { console.error("--pack: small letters, digits and dashes"); process.exit(2); }
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) { console.error("ffmpeg is needed: https://ffmpeg.org/download.html"); process.exit(2); }
  const out = path.resolve(args.out), work = path.join(out, ".work"), models = path.resolve(args.models || path.join(os.homedir(), ".cache", "kuku-models"));
  fs.mkdirSync(work, { recursive: true });
  let items = readInput(path.resolve(args.in));
  if (args.limit) items = items.slice(0, +args.limit);
  if (!items.length) { console.error("No audio files in that folder."); process.exit(2); }
  await fetchModels(models);
  const results = new Map(), todo = [];
  for (const it of items) { const p = path.join(work, it.id + ".json"); if (fs.existsSync(p)) results.set(it.id, JSON.parse(fs.readFileSync(p, "utf8"))); else todo.push(it); }
  const jobs = Math.max(1, Math.min(todo.length || 1, +args.jobs || Math.floor(os.cpus().length / 3)));
  console.log(`${items.length} recordings, ${todo.length} to do, ${jobs} at once`);
  const t0 = Date.now(); let n = 0;
  await Promise.all(Array.from({ length: todo.length ? jobs : 0 }, () => new Promise((resolve) => {
    let current = null;
    const start = () => {
      const c = fork(fileURLToPath(import.meta.url), ["--worker"], { env: { ...process.env, KV_MODELS: models, KV_OUT: out, KV_ANON: args.anonymous ? "1" : "" } });
      const next = () => { current = todo.shift(); if (!current) { c.removeAllListeners("exit"); c.kill(); return resolve(); } c.send(current); };
      c.on("message", (m) => { if (m.id) { results.set(m.id, m); n++; if (n % 10 === 0 || m.rejected) console.log(`${n} done, ${todo.length} left, about ${Math.round(((Date.now() - t0) / n / 60000) * todo.length)} min${m.rejected ? ` · left out ${m.id}: ${m.rejected}` : ""}`); } next(); });
      c.on("exit", () => { if (current) { results.set(current.id, { rejected: "the engine stopped" }); fs.writeFileSync(path.join(work, current.id + ".json"), JSON.stringify(results.get(current.id))); } start(); }); // one bad file never ends the run
    };
    start();
  })));
  const voices = items.filter((it) => results.get(it.id) && results.get(it.id).ok).map((it) => {
    const r = results.get(it.id), lang = LANGS[r.lang], said = it.lang.toLowerCase().replace("_", "-"), locale = LOCALES.includes(said) ? said : `${lang}-open`;
    return { id: it.id, name: it.name, lang, locale, ...(/^(female|male)$/.test(it.gender) ? { gender: it.gender } : {}), ...(it.age ? { age: it.age } : {}), about: it.about || "" };
  });
  fs.writeFileSync(path.join(out, "voices.json"), JSON.stringify({ pack: args.pack, base: args.base || `/assets/voices/${args.pack}/`, source: args.source, rights: args.rights, count: voices.length, voices }) + "\n");
  const bad = items.filter((it) => !results.get(it.id) || !results.get(it.id).ok);
  fs.writeFileSync(path.join(work, "left-out.csv"), "file,reason\n" + bad.map((it) => `"${path.relative(path.resolve(args.in), it.path).replace(/"/g, '""')}","${((results.get(it.id) || {}).rejected || "not done").replace(/"/g, '""')}"`).join("\n") + "\n");
  console.log(`${voices.length} voices ready in ${out}; ${bad.length} left out (reasons: .work/left-out.csv); ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}

if (args.worker) worker().catch((e) => { console.error(e); process.exit(1); });
else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message || e); process.exit(1); });
