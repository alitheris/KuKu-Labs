// whisper-worker.js — writes down what is said in a short recording: Whisper (OpenAI, MIT) through whisper.cpp. See transcribe.js.
import createWhisper from "/assets/vendor/whisper-1.9.6/whisper-web.mjs";
import { modelFile } from "./model-files.js";

let M = null;

async function load({ file, hosts }) {
  if (M) return {};
  const engine = createWhisper({ print: () => {}, printErr: () => {} });
  engine.catch(() => {});
  const model = await modelFile(file, hosts, (p) => self.postMessage({ type: "progress", ...p }));
  const m = await engine;
  m.FS.writeFile("/model.bin", model, { canOwn: true });
  const path = m.stringToNewUTF8("/model.bin");
  const ok = m._kw_open(path);
  m._free(path);
  m.FS.unlink("/model.bin");
  if (!ok) throw new Error("The transcription model couldn’t start.");
  M = m;
  return {};
}

/** pcm: mono Float32 at 16 kHz. language: an ISO code, or "" to have it recognised. */
function transcribe({ pcm, language = "", beam = 5 }) {
  const samples = M._malloc(pcm.length * 4), lang = M.stringToNewUTF8(language), prompt = M.stringToNewUTF8("");
  try {
    M.HEAPF32.set(pcm, samples >> 2);
    const out = JSON.parse(M.UTF8ToString(M._kw_run(samples, pcm.length, lang, beam, prompt)));
    if (out.error) throw new Error("That recording couldn’t be transcribed.");
    return out;
  } finally { M._free(samples); M._free(lang); M._free(prompt); }
}

const JOBS = { load, transcribe };
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try { self.postMessage({ type: "done", job: data.job, result: await JOBS[data.type](data) }); }
    catch (e) { self.postMessage({ type: "failed", job: data.job, message: String((e && e.message) || e) }); }
  });
};
