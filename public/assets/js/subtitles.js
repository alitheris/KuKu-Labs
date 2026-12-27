// subtitles.js — an .srt subtitle file from the words and the moment each was said. Pure function.
const two = (n) => String(n).padStart(2, "0");
const stamp = (t) => { const ms = Math.max(0, Math.round(t * 1000)); return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, "0")}`; };

/** words: [{ text, start, end }] in seconds. Lines of up to `max` characters that end at sentence ends and pauses. */
export function toSrt(words, { max = 42 } = {}) {
  const lines = [];
  let cur = null;
  words.forEach((w, i) => {
    if (!w.text) return;
    if (cur && (cur.text.length + 1 + w.text.length > max || w.start - cur.end > 0.6)) { lines.push(cur); cur = null; }
    cur = cur ? { text: `${cur.text} ${w.text}`, start: cur.start, end: w.end } : { text: w.text, start: w.start, end: w.end };
    if (/[.!?…]["'”’)]*$/.test(w.text) || (/[,;:]$/.test(w.text) && cur.text.length > max * 0.6) || i === words.length - 1) { lines.push(cur); cur = null; }
  });
  if (cur) lines.push(cur);
  return lines.map((l, i) => { const next = lines[i + 1]; const end = Math.max(l.end, Math.min(l.start + 0.7, next ? next.start : Infinity)); return `${i + 1}\n${stamp(l.start)} --> ${stamp(next ? Math.min(end, Math.max(l.end, next.start)) : end)}\n${l.text}\n`; }).join("\n");
}
