// tools/neutts-web/stock-voices.mjs — packs the voices that come with NeuTTS for the website: public/assets/voices/neutts/.
//   node tools/neutts-web/stock-voices.mjs <folder with Neuphonic's source> <folder with the models>
// Chinese and Japanese are left out (our build of the engine doesn't speak them). Who recorded them, and under which licence: VOICES.md in the
// engine's source, and /credits on the website.
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."), [src, models] = process.argv.slice(2);
const { packVoice, engines, mp3, understood, SAYS } = await import(pathToFileURL(path.join(ROOT, "scripts", "build-private-voices.mjs")));
const { analyse, level } = await import(pathToFileURL(path.join(ROOT, "public", "assets", "js", "clip.js")));
const { Mp3Encoder } = await import(pathToFileURL(path.join(ROOT, "public", "assets", "vendor", "lamejs-1.2.7", "lamejs.min.js")));
const dir = path.join(src, "neutts", "voices"), all = JSON.parse(fs.readFileSync(path.join(dir, "voices.json"), "utf8")), out = path.join(ROOT, "public", "assets", "voices", "neutts");
const gender = Object.fromEntries([...fs.readFileSync(path.join(dir, "VOICES.md"), "utf8").matchAll(/^\| `(\w+)` \| \w+ \| (female|male) \|/gm)].map((m) => [m[1], m[2]]));
const LOCALE = { en: "en-open", de: "de-de", es: "es-419", fr: "fr-fr", it: "it-it", pt: "pt-br", ko: "ko-kr" }, SPOKEN = { en: "English", de: "German", es: "Spanish", fr: "French", it: "Italian", pt: "Portuguese", ko: "Korean" };
fs.mkdirSync(out, { recursive: true });
const E = await engines(path.resolve(models)), voices = [];
for (const [key, v] of Object.entries(all)) {
  if (!LOCALE[v.language]) continue;
  const id = `ntts-${key}`, mtv = fs.readFileSync(path.join(dir, key + ".mtv")), say = SAYS[v.language];
  let best = null;
  for (const seed of [7, 21, 42]) { const pcm = E.speak(mtv, v.transcript, v.language, say, seed), x = new Float32Array(Math.floor(pcm.length / 1.5)); for (let i = 0; i < x.length; i++) { const p = i * 1.5, k = Math.floor(p); x[i] = pcm[k] + (pcm[Math.min(pcm.length - 1, k + 1)] - pcm[k]) * (p - k); } const ok = understood(say, E.hear(x, v.language).text); if (!best || ok > best.ok) best = { pcm, ok }; if (ok > 0.95) break; }
  fs.writeFileSync(path.join(out, id + ".kvoice"), packVoice({ transcript: v.transcript, lang: v.language, mtv }));
  fs.writeFileSync(path.join(out, id + ".mp3"), mp3(Mp3Encoder, level(best.pcm, analyse(best.pcm, 24000).level)));
  voices.push({ id, name: key[0].toUpperCase() + key.slice(1), lang: v.language, locale: LOCALE[v.language], gender: gender[key], about: `A natural ${SPOKEN[v.language]} voice for narration and everyday reading.` });
  console.log(id, gender[key], `${Math.round(best.ok * 100)}% understood`, `${(best.pcm.length / 24000).toFixed(1)}s`);
}
fs.writeFileSync(path.join(out, "voices.json"), JSON.stringify({ pack: "neutts", base: "/assets/voices/neutts/", source: "Neuphonic (NeuTTS), from FLEURS (Google) and Mozilla Common Voice", rights: "CC BY 4.0 (FLEURS) and CC0 1.0 (Common Voice)", count: voices.length, voices }) + "\n");
