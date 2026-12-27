// Rebuild the list from matching recording/transcript pairs. No model or API needed.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const locales = ["en-us", "en-gb", "fr-fr", "fr-ca", "fr-open", "de-de", "es-es", "es-mx", "pt-br", "it-it", "ko-kr"];
const base = "/assets/voices/studio/";
function catalog(root) {
  const voices = [];
  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name.startsWith(".")) continue;
    const locale = dir.name;
    if (!locales.includes(locale)) throw Error("Unknown voice folder " + locale + ". See ADD-VOICES.md");
    const folder = path.join(root, locale);
    const files = fs.readdirSync(folder, {withFileTypes:true}).filter(f => f.isFile() && !f.name.startsWith(".")).map(f => f.name);
    for (const file of files.filter(f => /\.mp3$/i.test(f))) {
      const stem = file.slice(0, -4);
      if (!files.includes(stem + ".txt")) throw Error("Missing transcript for " + file);
      const audio = fs.readFileSync(path.join(folder, file));
      const transcript = fs.readFileSync(path.join(folder, stem + ".txt"), "utf8").trim();
      if (!audio.length || !transcript) throw Error("Empty recording or transcript for " + file);
      const [name, age, style, gender, category] = stem.split(" - ");
      const lang = locale.slice(0, 2);
      const hash = createHash("sha256").update(locale + "/" + file).update(audio).update(transcript).digest("hex").slice(0, 16);
      const id = "studio-" + hash;
      const preview = fs.existsSync(path.join(root, id + ".mp3")) ? id + ".mp3" : undefined;
      voices.push({ id, name, lang, locale, age, gender:gender?.toLowerCase(),
        about:[style, category].filter(Boolean).join(" · ") || "Studio voice",
        recording:locale + "/" + encodeURIComponent(file), preview });
    }
  }
  voices.sort((a,b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
  return { pack:"studio", base, source:"KUKU Labs studio recordings", count:voices.length, voices };
}
function build() {
  const root = path.join(__dirname, "../public", base);
  const pack = catalog(root);
  fs.writeFileSync(path.join(root, "voices.json"), JSON.stringify(pack, null, 2) + "\n");
  console.log("Studio voices:", pack.count);
}
module.exports = { build, catalog };
if (require.main === module) build();
