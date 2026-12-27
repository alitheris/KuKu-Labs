// neutts-worker.js — NeuTTS Mini 1, off the page's own thread. Speaks and clones; see neutts.js for the page's side.
// Jobs run one after another in the order they arrive. Audio is posted back while it is still being made.
import createNeuTTS from "/assets/vendor/neutts-2.0.1/neutts-web.mjs";
import { modelFile } from "./model-files.js";

let M = null; // the engine
let hosts = [];
let files = null; // { backbone, decoder, encoder }
let speaking = 0; // the id audio belongs to
let stopBefore = 0; // speech with a smaller id is no longer wanted
const voices = new Map(); // id -> handle
const MAX_VOICES = 12; // opened voices kept at once (each takes a few MB)

const post = (m, t) => self.postMessage(m, t || []);
const withStrings = (list, fn) => {
  const ptrs = list.map((s) => M.stringToNewUTF8(String(s)));
  try { return fn(...ptrs); } finally { ptrs.forEach((p) => M._free(p)); }
};
const lastError = () => M.UTF8ToString(M._kn_error());
/** What went wrong, with the engine's own words, and its status (1 invalid argument, 4 invalid voice, 5 language, 6 memory). */
const failed = (status) => Object.assign(new Error(lastError() || "The voice engine hit a problem."), { status });

async function load(m) {
  hosts = m.hosts; files = m.files;
  const got = { backbone: 0, decoder: 0 }, total = files.backbone.size + files.decoder.size;
  let cached = true;
  const note = (k) => (p) => { got[k] = p.loaded; if (!p.cached) cached = false; post({ type: "progress", loaded: got.backbone + got.decoder, total, cached }); };
  const engine = createNeuTTS({ // compiled while the model downloads
    print: () => {}, printErr: () => {},
    onAudio(ptr, n) {
      if (speaking < stopBefore) return false;
      const pcm = M.HEAPF32.slice(ptr >> 2, (ptr >> 2) + n);
      post({ type: "audio", id: speaking, pcm }, [pcm.buffer]);
      return true;
    },
    onWord(index, text, start, end) { post({ type: "word", id: speaking, text, start, end }); },
  });
  engine.catch(() => {}); // (reported below, if the downloads work)
  const [backbone, decoder] = await Promise.all([modelFile(files.backbone, hosts, note("backbone")), modelFile(files.decoder, hosts, note("decoder"))]);
  M = await engine;
  M.FS.writeFile("/backbone.gguf", backbone, { canOwn: true });
  M.FS.writeFile("/decoder.gguf", decoder, { canOwn: true });
  const s = withStrings(["/backbone.gguf", "/decoder.gguf", "/data"], (b, d, dir) => M._kn_open(b, d, dir));
  M.FS.unlink("/backbone.gguf"); M.FS.unlink("/decoder.gguf"); // the engine has its own copy now
  if (s) throw failed(s);
  return {};
}

function openVoice({ voice }) {
  if (voices.has(voice.id)) return {};
  if (voices.size >= MAX_VOICES) { const [id, handle] = voices.entries().next().value; M._kn_voice_close(handle); voices.delete(id); }
  M.FS.writeFile("/voice.mtv", new Uint8Array(voice.mtv));
  const handle = withStrings(["/voice.mtv", voice.transcript, voice.lang], (p, t, l) => M._kn_voice(p, t, l));
  M.FS.unlink("/voice.mtv");
  if (handle < 0) throw failed(-1 - handle);
  voices.set(voice.id, handle);
  return {};
}

function speak({ id, voiceId, text, lang, seed }) {
  if (id < stopBefore) return { cancelled: true };
  const handle = voices.get(voiceId);
  if (handle === undefined) throw new Error("That voice isn’t loaded.");
  voices.delete(voiceId); voices.set(voiceId, handle); // most recently used goes last
  speaking = id;
  const cut = M._malloc(4);
  try {
    const s = withStrings([text, lang], (t, l) => M._kn_speak(handle, t, l, seed >>> 0, cut));
    if (s) throw failed(s);
    return { cancelled: id < stopBefore, cut: !!M.HEAPU32[cut >> 2] };
  } finally { M._free(cut); }
}

let encoderP = null; // the voice encoder's download, shared by the prefetch and the job that needs it
function encoderFile() {
  if (!encoderP) { const p = modelFile(files.encoder, hosts, (x) => post({ type: "progress", what: "encoder", ...x })); encoderP = p; p.catch(() => { if (encoderP === p) encoderP = null; }); }
  return encoderP;
}
async function clone({ pcm, rate, transcript, lang }) {
  const encoder = await encoderFile();
  encoderP = null; // (the engine takes the bytes over; they stay in the browser's storage for next time)
  M.FS.writeFile("/encoder.gguf", encoder, { canOwn: true });
  const samples = M._malloc(pcm.length * 4), warn = M._malloc(4);
  try {
    M.HEAPF32.set(pcm, samples >> 2);
    const s = withStrings(["/encoder.gguf", transcript, lang, "/new.mtv"], (e, t, l, o) => M._kn_clone(e, samples, pcm.length, rate, t, l, o, warn));
    if (s) throw failed(s);
    const mtv = M.FS.readFile("/new.mtv").slice().buffer;
    M.FS.unlink("/new.mtv");
    return { mtv, warnings: M.HEAPU32[warn >> 2], transfer: [mtv] };
  } finally { M._free(samples); M._free(warn); M.FS.unlink("/encoder.gguf"); }
}

const JOBS = { load, voice: openVoice, speak, clone };
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.type === "stop") { stopBefore = data.before; return; }
  if (data.type === "prefetch") { hosts = data.hosts; files = data.files; encoderFile().catch(() => {}); return; } // beside the queue: speech never waits for it
  queue = queue.then(async () => {
    try {
      const { transfer, ...result } = await JOBS[data.type](data);
      post({ type: "done", job: data.job, ...result }, transfer);
    } catch (e) {
      post({ type: "failed", job: data.job, message: String((e && e.message) || e), status: (e && e.status) || 0 });
    }
    await new Promise((r) => setTimeout(r)); // lets a "stop" that is waiting be heard before the next job
  });
};
