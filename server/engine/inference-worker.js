// KUKU Labs build of the VoiceForge inference worker.
// Engine: Kyutai Pocket TTS via ONNX Runtime Web (model export by KevinAHM;
// engine code from hemanth/pocket-voice, MIT). Modified for KUKU Labs to add
// real download progress, persistent model caching, and saved cloned voices.
// Pocket TTS ONNX Web Worker
console.log("Pocket TTS Worker Starting...");

const ORT_VERSION = "1.18.0";
const ORT_CDN_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;

// sentencepiece.js is loaded lazily via ensureSentencepieceLoaded() to reduce
// peak memory during ORT WASM compilation (critical for iOS memory limits).
let sentencepieceLoaded = false;
function ensureSentencepieceLoaded() {
    if (sentencepieceLoaded) return;
    console.log("Loading sentencepiece tokenizer library...");
    importScripts("/assets/vendor/sentencepiece.js?v=2.0.5");
    sentencepieceLoaded = true;
}

self.postMessage({ type: "status", status: "Worker Thread Started", state: "idle" });

// ort is declared by the ONNX Runtime library when loaded via importScripts in loadOrt()

const DEFAULT_LANGUAGE = "english_2026-04";
// ---------------------------------------------------------------------------
// KUKU Labs: Kyutai's Pocket TTS 18.2M "english_18m_refl_2026-10" (reward fine-tuned, English only, CC BY 4.0),
// as converted to ONNX by maxime/pocket-tts-18m-onnx. Pinned to ONE commit, and every file is checked against its SHA-256
// below, so the model can't change under you. Its bundle description is built in (no extra request): it is the bundle.json
// of that commit, trimmed to what the engine uses.
const POCKET18_ID = "english_18m_refl_2026-10";
const POCKET18_REV = "9b874ef8e0be4a95a352a0fe0455e064e75404e0";
const POCKET18_BASE = `https://huggingface.co/maxime/pocket-tts-18m-onnx/resolve/${POCKET18_REV}/${POCKET18_ID}`;
const POCKET18_SHA256 = {
  "bos_before_voice.npy": "d97e3da56daa983e0413ba4ef0658f5a62882b3096ad55e8c84508924c5fc2d4",
  "flow_lm_flow.onnx": "328ad17e38feafd0f4bd23022d4c62d3066e826d1028305a7710a561aa2ff61d",
  "flow_lm_main_int8.onnx": "64a79e04a020b0719eb8e2f21474d1b0ca9d8e94c14f7091bf57b8f787e3040a",
  "mimi_decoder.onnx": "93a0020ea8e55a51921bf3f2c49234b6aace265b13a8123e4af10dd6d1b352da",
  "mimi_encoder.onnx": "d112b95bf28e6c9971fb1bfde5982b4fc11e89594367891ed6d5b736bb298c32",
  "text_conditioner.onnx": "48f1d6edfaebced28b110992625a29209eb96dd303ae70fed0538a50f59e62ec",
  "tokenizer.model": "d461765ae179566678c93091c5fa6f2984c31bbe990bf1aa62d92c64d91bc3f6"
};
const POCKET18_BUNDLE = {"format":"pocket-tts-onnx","version":2,"model":"english_18m_refl_2026-10","sample_rate":24000,"frame_rate":12.5,"frame_size":1920,"dims":{"latent":32,"conditioning":64,"text_embedding":512,"kv_heads":8,"head_dim":64,"layers":8},"flow":{"type":"drifting","decode_steps":1},"temperature":0.3,"noise_clamp":null,"eos":{"threshold":-1.0,"min_frames":6,"frames_after_eos":{"max_short_words":4,"short":5,"long":3}},"max_gen":{"tokens_per_second":3.0,"padding_seconds":2.0},"decoder_steps_per_latent":16,"insert_bos_before_voice":true,"graphs":{"flow_lm_main":{"states":[{"name":"state_offset","output":"out_state_offset","shape":[1],"dtype":"int64"},{"name":"state_cache_0","output":"out_state_cache_0","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_1","output":"out_state_cache_1","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_2","output":"out_state_cache_2","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_3","output":"out_state_cache_3","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_4","output":"out_state_cache_4","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_5","output":"out_state_cache_5","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_6","output":"out_state_cache_6","shape":[2,1,-1,8,64],"dtype":"float32"},{"name":"state_cache_7","output":"out_state_cache_7","shape":[2,1,-1,8,64],"dtype":"float32"}]},"mimi_decoder":{"states":[{"name":"state_step","output":"out_state_step","shape":[1],"dtype":"int64"},{"name":"state_upsample_1","output":"out_state_upsample_1","shape":[1,128,16],"dtype":"float32"},{"name":"state_window_0","output":"out_state_window_0","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_1","output":"out_state_window_1","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_2","output":"out_state_window_2","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_3","output":"out_state_window_3","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_4","output":"out_state_window_4","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_5","output":"out_state_window_5","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_6","output":"out_state_window_6","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_7","output":"out_state_window_7","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_8","output":"out_state_window_8","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_9","output":"out_state_window_9","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_10","output":"out_state_window_10","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_window_11","output":"out_state_window_11","shape":[2,1,50,4,32],"dtype":"float32"},{"name":"state_conv_14","output":"out_state_conv_14","shape":[1,128,2],"dtype":"float32"},{"name":"state_convtr_15","output":"out_state_convtr_15","shape":[1,128,6],"dtype":"float32"},{"name":"state_conv_16","output":"out_state_conv_16","shape":[1,128,2],"dtype":"float32"},{"name":"state_convtr_17","output":"out_state_convtr_17","shape":[1,64,5],"dtype":"float32"},{"name":"state_conv_18","output":"out_state_conv_18","shape":[1,64,2],"dtype":"float32"},{"name":"state_convtr_19","output":"out_state_convtr_19","shape":[1,32,4],"dtype":"float32"},{"name":"state_conv_20","output":"out_state_conv_20","shape":[1,32,2],"dtype":"float32"},{"name":"state_conv_21","output":"out_state_conv_21","shape":[1,32,2],"dtype":"float32"}]}}};
const LANGUAGE_BUNDLES = ["english_2026-04", POCKET18_ID, "german", "italian", "portuguese", "spanish"];
const LEGACY_STEMS = {
    mimi_encoder: "mimi_encoder_int8.onnx",
    text_conditioner: "text_conditioner_int8.onnx",
    flow_lm_main: "flow_lm_main_int8.onnx",
    flow_lm_flow: "flow_lm_flow_int8.onnx",
    mimi_decoder: "mimi_decoder_int8.onnx",
};
// the new model: only the transformer is 8-bit; the rest stay full precision (the decoder especially: 8-bit there can add roughness)
const POCKET18_STEMS = {
    mimi_encoder: "mimi_encoder.onnx",
    text_conditioner: "text_conditioner.onnx",
    flow_lm_main: "flow_lm_main_int8.onnx",
    flow_lm_flow: "flow_lm_flow.onnx",
    mimi_decoder: "mimi_decoder.onnx",
};
const isPocket18 = (language) => language === POCKET18_ID;
const stemsFor = (language) => (isPocket18(language) ? POCKET18_STEMS : LEGACY_STEMS);

/** The new bundle's description, in the shape the rest of this worker already understands. */
function adaptV2Bundle(b) {
    const manifest = (states) => states.map((s) => ({
        input_name: s.name,
        output_name: s.output,
        dtype: s.dtype,
        shape: s.shape.map((d) => (d < 0 ? 0 : d)),
        dynamic_dims: s.shape.map((d, i) => (d < 0 ? i : -1)).filter((i) => i >= 0), // the cache length: the caller allocates it (see buildVoiceConditionedState)
        fill: "zeros",
    }));
    return {
        v2: true,
        sample_rate: b.sample_rate,
        samples_per_frame: b.frame_size,
        frame_rate: b.frame_rate,
        latent_dim: b.dims.latent,
        conditioning_dim: b.dims.conditioning,
        text_embedding_dim: b.dims.text_embedding,
        max_token_per_chunk: 50,
        tokenizer_file: "tokenizer.model",
        bos_before_voice_file: "bos_before_voice.npy",
        insert_bos_before_voice: !!b.insert_bos_before_voice,
        predefined_voices: [],
        pad_with_spaces_for_short_inputs: true,
        flow_drifting: !!(b.flow && b.flow.type === "drifting"),
        eos_threshold: b.eos.threshold,
        eos_min_frames: b.eos.min_frames,
        eos_rules: b.eos.frames_after_eos,
        max_gen: b.max_gen,
        temperature_scale: b.temperature / 0.7, // the Calmness setting is centred on 0.7; this model likes 0.3
        flow_lm_state_manifest: manifest(b.graphs.flow_lm_main.states),
        mimi_state_manifest: manifest(b.graphs.mimi_decoder.states),
    };
}
const DEBUG_LOGS = false;
let CHUNK_GAP_SEC = 0.25;
let genTemperature = 0.7;
const MAX_FRAMES = 500;

function checkIsIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) || 
           (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function checkIsSafari() {
    return /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
}
const LSD_STEPS = 1;
const RESET_FLOW_STATE_EACH_CHUNK = true;
const RESET_MIMI_STATE_EACH_CHUNK = true;

let currentLanguage = DEFAULT_LANGUAGE;
let currentBundleDir = null;
let bundleMetadata = null;
let tokenizerProcessor = null;

let bosBeforeVoice = null;

let mimiEncoderSession = null;
let textConditionerSession = null;
let flowLmMainSession = null;
let flowLmFlowSession = null;
let mimiDecoderSession = null;

let currentSampleRate = 24000;
let currentSamplesPerFrame = 1920;
let currentLatentDim = 32;
let currentConditioningDim = 1024;
let currentTextEmbDim = 1024;
let nanFillRetried = false;
let currentMaxTokenPerChunk = 50;

let predefinedVoiceRecords = {};
let customVoiceEmbedding = null;
let currentVoiceName = null;
let voiceConditioningCache = new Map();

let stTensors = [];
let isGenerating = false;
// KUKU Labs: a token per generation + a busy flag, so cancelling and starting
// again immediately can never leave two loops running or end the wrong one.
let genToken = 0;
let pipelineBusy = false;
async function waitIdle() {
    const until = performance.now() + 30000;
    while (pipelineBusy && performance.now() < until) {
        await new Promise((r) => setTimeout(r, 25));
    }
}
let isReady = false;

const HF_CDN_BASE = "https://huggingface.co/spaces/KevinAHM/pocket-tts-web/resolve/main";

function bundleDir(language) {
    return isPocket18(language) ? POCKET18_BASE : `${HF_CDN_BASE}/onnx/${language}`;
}

async function sha256Hex(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function bundlePath(language, filename) {
    return `${bundleDir(language)}/${filename}`;
}

// ---------------------------------------------------------------------------
// KUKU Labs additions: real download progress + persistent model cache.
//
// Every model file is fetched here (instead of inside ONNX Runtime) so we can
// report true byte-level progress to the loading screen, and keep the files in
// the browser's Cache Storage so later visits skip the download entirely.
// ---------------------------------------------------------------------------
const CACHE_NAME = "kuku-engine-v1";
let lastPct = 0;
let lastPostAt = 0;

function postPct(pct, force) {
    pct = Math.max(lastPct, Math.min(1, pct));
    const now = performance.now();
    if (!force && now - lastPostAt < 60 && pct < 1) return;
    lastPct = pct;
    lastPostAt = now;
    postMessage({ type: "load_progress", pct });
}

async function openModelCache() {
    try {
        return await caches.open(CACHE_NAME);
    } catch (e) {
        return null;
    }
}

// Downloads [{name, optional}] for a language bundle in parallel and resolves
// to { name: Uint8Array | null }. Progress covers the 0%–85% range; the
// remainder is reserved for compiling the models.
async function downloadAll(language, files) {
    const cache = await openModelCache();
    const entries = await Promise.all(
        files.map(async (f) => {
            const url = bundlePath(language, f.name);
            let res = null;
            let fromCache = false;
            if (cache) {
                try {
                    res = await cache.match(url);
                    fromCache = !!res;
                } catch (e) {}
            }
            if (!res) {
                try {
                    res = await fetch(url);
                } catch (e) {
                    if (f.optional) return { ...f, url, res: null };
                    throw new Error(`Couldn't download ${f.name}: ${e.message}`);
                }
            }
            if (!res.ok) {
                if (f.optional) return { ...f, url, res: null };
                throw new Error(`Couldn't download ${f.name} (HTTP ${res.status})`);
            }
            return { ...f, url, res, fromCache };
        })
    );

    const total = entries.reduce((a, e) => a + (e.res ? Number(e.res.headers.get("content-length")) || 0 : 0), 0);
    let loaded = 0;
    const out = {};

    await Promise.all(
        entries.map(async (e) => {
            if (!e.res) {
                out[e.name] = null;
                return;
            }
            const toCache = cache && !e.fromCache ? e.res.clone() : null;
            const putting = toCache ? cache.put(e.url, toCache).catch(() => {}) : null;

            const reader = e.res.body.getReader();
            const parts = [];
            let got = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                parts.push(value);
                got += value.length;
                loaded += value.length;
                postPct(0.85 * (total ? Math.min(1, loaded / total) : 1 - Math.exp(-loaded / 6e7)));
            }
            const buf = new Uint8Array(got);
            let o = 0;
            for (const p of parts) {
                buf.set(p, o);
                o += p.length;
            }
            out[e.name] = buf;
            if (putting) await putting;
            const want = isPocket18(language) ? POCKET18_SHA256[e.name] : null;
            if (want && (await sha256Hex(buf)) !== want) { // not the file we pinned: never use it, never keep it
                if (cache) { try { await cache.delete(e.url); } catch (x) {} }
                throw new Error(`The model file ${e.name} didn't match its checksum, so it was not used.`);
            }
        })
    );
    postPct(0.85, true);
    return out;
}

// Fetch a single file (used lazily for the voice encoder), cache-backed.
async function downloadOne(language, name) {
    const got = await downloadAll(language, [{ name }]);
    return got[name];
}

function debugLog(...args) {
    if (DEBUG_LOGS) {
        console.log(...args);
    }
}

function makeFilledArray(shape, dtype, fill) {
    const size = shape.reduce((a, b) => a * b, 1);
    let data;

    if (dtype === "int64") {
        data = new BigInt64Array(size);
    } else if (dtype === "bool") {
        data = new Uint8Array(size);
    } else {
        data = new Float32Array(size);
        if (fill === "nan") {
            data.fill(NaN);
        } else if (fill === "ones") {
            data.fill(1);
        }
    }

    return data;
}

function createTensor(dtype, data, dims) {
    return new ort.Tensor(dtype, data, dims);
}

function initStateFromManifest(manifest, capacity = 0) {
    const state = {};
    for (const entry of manifest) {
        // the new model's cache is a FIXED buffer that the model writes into at state_offset: its length is chosen here, zero-filled
        const shape = capacity && entry.dynamic_dims ? entry.shape.map((d, i) => (entry.dynamic_dims.includes(i) ? capacity : d)) : entry.shape;
        state[entry.input_name] = createTensor(entry.dtype, makeFilledArray(shape, entry.dtype, entry.fill), shape);
    }
    return state;
}

// Room in the new model's cache, for ONE piece of text: its words, and the speech frames made from it (on top of the voice prompt).
const CACHE_TEXT_ROOM = 96;
const CACHE_FRAME_ROOM = 432;
/** Will `add` more positions fit in the cache? (Past the end the model would write garbage, so stop with a clear message instead.) */
function assertRoom(state, add) {
    if (!bundleMetadata.v2 || !state.state_offset || !state.state_cache_0) return;
    const length = state.state_cache_0.dims[2], offset = Number(state.state_offset.data[0]);
    if (offset + add > length) throw new Error("This piece of text is too long for the voice model. Try shorter sentences.");
}
/** An error as words: the model's runtime sometimes throws only a number (a pointer to its own error). */
function describeError(e) {
    if (typeof e === "number") return `The voice model stopped with an internal error (code ${e}). Try again; if it keeps happening, reload the page or use a different recording.`;
    return e && e.message ? e.message : String(e);
}

function cloneState(state) {
    return { ...state };
}

function updateStateFromManifestOutputs(state, result, manifest) {
    for (const entry of manifest) {
        state[entry.input_name] = result[entry.output_name];
    }
}

function groupVoiceRecordByModule(record) {
    const grouped = {};
    for (const [key, value] of Object.entries(record)) {
        const slash = key.indexOf("/");
        if (slash === -1) continue;
        const moduleName = key.slice(0, slash);
        const tensorKey = key.slice(slash + 1);
        if (!grouped[moduleName]) {
            grouped[moduleName] = {};
        }
        grouped[moduleName][tensorKey] = value;
    }
    return grouped;
}

function adaptTypedArray(source, entry) {
    const targetShape = entry.shape;
    const targetSize = targetShape.reduce((a, b) => a * b, 1);
    const target = makeFilledArray(targetShape, entry.dtype, entry.fill);

    if (source.shape.length === targetShape.length) {
        const exactShape = source.shape.every((dim, idx) => dim === targetShape[idx]);
        if (exactShape) {
            if (entry.dtype === "int64") {
                return new BigInt64Array(source.data);
            }
            if (entry.dtype === "bool") {
                return new Uint8Array(source.data);
            }
            return new Float32Array(source.data);
        }
    }

    if (source.data.length === targetSize) {
        if (entry.dtype === "int64") {
            return new BigInt64Array(source.data);
        }
        if (entry.dtype === "bool") {
            return new Uint8Array(source.data);
        }
        return new Float32Array(source.data);
    }

    if (source.shape.length !== targetShape.length) {
        return target;
    }

    const strides = [];
    let stride = 1;
    for (let i = source.shape.length - 1; i >= 0; i--) {
        strides[i] = stride;
        stride *= source.shape[i];
    }

    const indices = new Array(source.shape.length).fill(0);
    const maxIndices = source.shape.map((dim, idx) => Math.min(dim, targetShape[idx]));

    function targetIndex(coords) {
        let idx = 0;
        let tStride = 1;
        for (let i = targetShape.length - 1; i >= 0; i--) {
            idx += coords[i] * tStride;
            tStride *= targetShape[i];
        }
        return idx;
    }

    let done = false;
    while (!done) {
        let sourceIdx = 0;
        for (let i = 0; i < indices.length; i++) {
            sourceIdx += indices[i] * strides[i];
        }
        target[targetIndex(indices)] = source.data[sourceIdx];

        for (let dim = indices.length - 1; dim >= 0; dim--) {
            indices[dim] += 1;
            if (indices[dim] < maxIndices[dim]) {
                break;
            }
            indices[dim] = 0;
            if (dim === 0) {
                done = true;
            }
        }
    }

    return target;
}

function deriveStep(moduleState) {
    if (moduleState.step) {
        return { data: BigInt64Array.from([BigInt(moduleState.step.data[0])]), shape: [1], dtype: "int64" };
    }
    if (moduleState.offset && !moduleState.end_offset) {
        return { data: BigInt64Array.from([BigInt(moduleState.offset.data[0])]), shape: [1], dtype: "int64" };
    }
    if (moduleState.current_end) {
        return { data: BigInt64Array.from([BigInt(moduleState.current_end.shape[0])]), shape: [1], dtype: "int64" };
    }
    return { data: BigInt64Array.from([0n]), shape: [1], dtype: "int64" };
}

function stateFromVoiceRecord(record) {
    const grouped = groupVoiceRecordByModule(record);
    const state = initStateFromManifest(bundleMetadata.flow_lm_state_manifest);

    for (const entry of bundleMetadata.flow_lm_state_manifest) {
        const moduleState = grouped[entry.module] || {};
        let source = moduleState[entry.key];
        if (!source && entry.key === "step") {
            source = deriveStep(moduleState);
        }
        if (!source) {
            continue;
        }

        const data = adaptTypedArray(source, entry);
        state[entry.input_name] = createTensor(entry.dtype, data, entry.shape);
    }

    return state;
}

function prepareVoiceEmbeddingData(voiceEmb) {
    let data = voiceEmb.data;
    let dims = voiceEmb.shape.slice();

    if (bundleMetadata.insert_bos_before_voice && bosBeforeVoice) {
        const bosData = bosBeforeVoice.data;
        const combined = new Float32Array(bosData.length + data.length);
        combined.set(bosData, 0);
        combined.set(data, bosData.length);
        data = combined;
        dims = [1, dims[1] + bosBeforeVoice.shape[1], dims[2]];
    }

    return createTensor("float32", data, dims);
}

async function buildVoiceConditionedState(voiceEmb) {
    const voiceTensor = prepareVoiceEmbeddingData(voiceEmb);
    // room for: the voice prompt (BOS + the voice), the words of one piece of text, and the speech frames made from them
    const capacity = bundleMetadata.v2 ? voiceTensor.dims[1] + CACHE_TEXT_ROOM + CACHE_FRAME_ROOM + 8 : 0;
    const flowLmState = initStateFromManifest(bundleMetadata.flow_lm_state_manifest, capacity);
    const emptySeq = createTensor("float32", new Float32Array(0), [1, 0, currentLatentDim]);

    const result = await flowLmMainSession.run({
        sequence: emptySeq,
        text_embeddings: voiceTensor,
        ...flowLmState,
    });

    updateStateFromManifestOutputs(flowLmState, result, bundleMetadata.flow_lm_state_manifest);
    return flowLmState;
}

async function ensurePredefinedVoiceCached(voiceName, options = {}) {
    const { force = false, statusText = "Preparing voice..." } = options;
    if (!predefinedVoiceRecords[voiceName]) {
        throw new Error(`Unknown built-in voice: ${voiceName}`);
    }

    if (!force && voiceConditioningCache.has(voiceName)) {
        return voiceConditioningCache.get(voiceName);
    }

    postMessage({ type: "status", status: statusText, state: "loading" });
    const conditioned = stateFromVoiceRecord(predefinedVoiceRecords[voiceName]);
    voiceConditioningCache.set(voiceName, conditioned);
    return conditioned;
}

async function ensureCustomVoiceCached(options = {}) {
    const { force = false, statusText = "Preparing custom voice..." } = options;
    if (!customVoiceEmbedding) {
        throw new Error("No custom voice loaded.");
    }

    if (!force && voiceConditioningCache.has("custom")) {
        return voiceConditioningCache.get("custom");
    }

    postMessage({ type: "status", status: statusText, state: "loading" });
    const conditioned = await buildVoiceConditionedState(customVoiceEmbedding);
    voiceConditioningCache.set("custom", conditioned);
    return conditioned;
}

function parseNpyFloat32(buffer) {
    const view = new DataView(buffer);
    const magic = new Uint8Array(buffer, 0, 6);
    const expected = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59];
    for (let i = 0; i < expected.length; i++) {
        if (magic[i] !== expected[i]) {
            throw new Error("Invalid NPY file");
        }
    }

    const major = view.getUint8(6);
    const headerLen = major === 1 ? view.getUint16(8, true) : view.getUint32(8, true);
    const headerOffset = major === 1 ? 10 : 12;
    const headerText = new TextDecoder().decode(new Uint8Array(buffer, headerOffset, headerLen));
    const shapeMatch = headerText.match(/\(\s*([0-9,\s]+)\)/);
    if (!shapeMatch) {
        throw new Error("Could not parse NPY shape");
    }
    const shape = shapeMatch[1]
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => Number.parseInt(part, 10));
    const dataOffset = headerOffset + headerLen;
    const data = new Float32Array(buffer, dataOffset);
    return { data: new Float32Array(data), shape };
}

function parseVoiceStatesBin(buffer) {
    const view = new DataView(buffer);
    let offset = 0;
    const magic = new TextDecoder().decode(new Uint8Array(buffer, offset, 5));
    offset += 5;
    if (magic !== "PTVB1") {
        throw new Error("Invalid voices.bin header");
    }

    const voices = {};
    const voiceCount = view.getUint32(offset, true);
    offset += 4;

    for (let voiceIndex = 0; voiceIndex < voiceCount; voiceIndex++) {
        const nameLen = view.getUint16(offset, true);
        offset += 2;
        const name = new TextDecoder().decode(new Uint8Array(buffer, offset, nameLen));
        offset += nameLen;

        const tensorCount = view.getUint16(offset, true);
        offset += 2;
        const tensors = {};

        for (let tensorIndex = 0; tensorIndex < tensorCount; tensorIndex++) {
            const keyLen = view.getUint16(offset, true);
            offset += 2;
            const key = new TextDecoder().decode(new Uint8Array(buffer, offset, keyLen));
            offset += keyLen;

            const dtypeCode = view.getUint8(offset);
            offset += 1;
            const rank = view.getUint8(offset);
            offset += 1;

            const shape = [];
            for (let dimIndex = 0; dimIndex < rank; dimIndex++) {
                shape.push(view.getUint32(offset, true));
                offset += 4;
            }

            const byteLength = view.getUint32(offset, true);
            offset += 4;

            let data;
            if (dtypeCode === 0) {
                data = new Float32Array(buffer.slice(offset, offset + byteLength));
            } else if (dtypeCode === 1) {
                data = new BigInt64Array(buffer.slice(offset, offset + byteLength));
            } else if (dtypeCode === 2) {
                data = new Uint8Array(buffer.slice(offset, offset + byteLength));
            } else {
                throw new Error(`Unsupported voices.bin dtype code: ${dtypeCode}`);
            }
            offset += byteLength;

            tensors[key] = {
                data,
                shape,
                dtype: dtypeCode === 0 ? "float32" : dtypeCode === 1 ? "int64" : "bool",
            };
        }

        voices[name] = tensors;
    }

    return voices;
}

async function ensureEncoderSessionLoaded() {
    if (mimiEncoderSession) {
        return;
    }
    const MODEL_STEMS = stemsFor(currentLanguage);
    postMessage({ type: "status", status: "Loading voice encoder...", state: "loading" });
    const sessionOptions = {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
    };
    if (checkIsIOS() || checkIsSafari()) {
        console.log("iOS or Safari detected: disabling CPU Memory Arena, Memory Pattern, and Graph Optimizations for voice encoder.");
        sessionOptions.enableCpuMemArena = false;
        sessionOptions.enableMemPattern = false;
        sessionOptions.graphOptimizationLevel = "disabled";
    }
    lastPct = 0;
    const encoderBytes = await downloadOne(currentLanguage, MODEL_STEMS.mimi_encoder);
    mimiEncoderSession = await ort.InferenceSession.create(encoderBytes, sessionOptions);
    postMessage({ type: "status", status: "Voice encoder ready", state: "idle" });
}

async function encodeVoiceAudio(audioData) {
    await ensureEncoderSessionLoaded();
    if (bundleMetadata.v2) {
        // the new encoder wants a whole number of blocks of 1920 samples (80 ms): trim the end, or pad a very short clip up to one block
        const block = bundleMetadata.samples_per_frame, n = Math.max(block, Math.floor(audioData.length / block) * block);
        if (n !== audioData.length) { const whole = new Float32Array(n); whole.set(audioData.subarray(0, Math.min(audioData.length, n))); audioData = whole; }
    }
    const input = createTensor("float32", audioData, [1, 1, audioData.length]);
    const outputs = await mimiEncoderSession.run({ audio: input });
    const embeddings = outputs[mimiEncoderSession.outputNames[0]];

    let dims = embeddings.dims.slice();
    let data = new Float32Array(embeddings.data);
    while (dims.length > 3) {
        if (dims[0] !== 1) break;
        dims = dims.slice(1);
    }
    if (dims.length < 3) {
        dims = [1, dims[0], dims[1]];
    }

    return { data, shape: dims };
}

function prepareTextPrompt(text) {
    let prompt = text.trim();
    if (!prompt) {
        return { text: "", framesAfterEos: 1 };
    }

    prompt = prompt.replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ");
    if (bundleMetadata.remove_semicolons) {
        prompt = prompt.replace(/;/g, ",");
    }

    const wordCount = prompt.split(/\s+/).filter(Boolean).length;
    let framesAfterEos = wordCount <= 4 ? 3 : 1;
    if (bundleMetadata.eos_rules) framesAfterEos = wordCount <= bundleMetadata.eos_rules.max_short_words ? bundleMetadata.eos_rules.short : bundleMetadata.eos_rules.long;
    if (bundleMetadata.model_recommended_frames_after_eos != null) {
        framesAfterEos = Number(bundleMetadata.model_recommended_frames_after_eos);
    }

    if (prompt && !/[A-ZÀ-Þ]/.test(prompt[0])) {
        prompt = prompt[0].toUpperCase() + prompt.slice(1);
    }
    if (prompt && /[0-9A-Za-zÀ-ÿ]/.test(prompt[prompt.length - 1])) {
        prompt += ".";
    }
    if (bundleMetadata.pad_with_spaces_for_short_inputs && wordCount < 5) {
        prompt = "        " + prompt;
    }

    return { text: prompt, framesAfterEos };
}

const SENTENCE_SPLIT_RE = /[^.!?]+[.!?]+|[^.!?]+$/g;

function splitTextIntoSentences(text) {
    const matches = text.match(SENTENCE_SPLIT_RE);
    if (!matches) return [];
    return matches.map((sentence) => sentence.trim()).filter(Boolean);
}

function splitTokenIdsIntoChunks(tokenIds, maxTokens) {
    const chunks = [];
    for (let i = 0; i < tokenIds.length; i += maxTokens) {
        const chunkText = tokenizerProcessor.decodeIds(tokenIds.slice(i, i + maxTokens)).trim();
        if (chunkText) {
            chunks.push(chunkText);
        }
    }
    return chunks;
}

function splitIntoBestSentences(text) {
    const prepared = prepareTextPrompt(text);
    if (!prepared.text) {
        return { chunks: [], framesAfterEos: prepared.framesAfterEos };
    }

    const sentences = splitTextIntoSentences(prepared.text);
    if (!sentences.length) {
        return { chunks: [prepared.text], framesAfterEos: prepared.framesAfterEos };
    }

    const chunks = [];
    let currentChunk = "";

    for (const sentenceText of sentences) {
        const sentenceTokenIds = tokenizerProcessor.encodeIds(sentenceText);
        const sentenceTokens = sentenceTokenIds.length;

        if (sentenceTokens > currentMaxTokenPerChunk) {
            if (currentChunk) {
                chunks.push(currentChunk.trim());
                currentChunk = "";
            }
            const splitChunks = splitTokenIdsIntoChunks(sentenceTokenIds, currentMaxTokenPerChunk);
            for (const splitChunk of splitChunks) {
                if (splitChunk) {
                    chunks.push(splitChunk.trim());
                }
            }
            continue;
        }

        if (!currentChunk) {
            currentChunk = sentenceText;
            continue;
        }

        const combined = `${currentChunk} ${sentenceText}`;
        const combinedTokens = tokenizerProcessor.encodeIds(combined).length;
        if (combinedTokens > currentMaxTokenPerChunk) {
            chunks.push(currentChunk.trim());
            currentChunk = sentenceText;
        } else {
            currentChunk = combined;
        }
    }

    if (currentChunk) {
        chunks.push(currentChunk.trim());
    }

    return { chunks, framesAfterEos: prepared.framesAfterEos };
}

function precomputeFlowBuffers() {
    stTensors = [];
    const dt = 1.0 / LSD_STEPS;
    for (let step = 0; step < LSD_STEPS; step++) {
        const s = step / LSD_STEPS;
        const t = s + dt;
        stTensors.push({
            s: createTensor("float32", new Float32Array([s]), [1, 1]),
            t: createTensor("float32", new Float32Array([t]), [1, 1]),
        });
    }
}

async function loadOrt() {
    if (typeof ort !== "undefined" && ort) {
        return;
    }

    const isIOSOrSafari = checkIsIOS() || checkIsSafari();

    postMessage({ type: "status", status: "Loading ONNX Runtime...", state: "loading" });

    // Use ort.min.js (540KB, WASM-only backend) instead of ort.all.min.js (1.1MB, all backends)
    // to halve the JS parse memory overhead before WASM compilation.
    const ortScript = isIOSOrSafari ? "ort.min.js" : "ort.all.min.js";
    const ortUrl = `${ORT_CDN_BASE}${ortScript}`;

    // Direct importScripts avoids the fetch→text→Blob→blobURL pipeline
    // which held 3 copies of the script in memory simultaneously.
    try {
        importScripts(ortUrl);
    } catch (e) {
        // Fallback: try fetch+blob approach if direct importScripts fails (e.g. CORS)
        console.warn("Direct importScripts failed, trying fetch fallback:", e.message);
        const response = await fetch(ortUrl);
        if (!response.ok) throw new Error(`Failed to load ONNX Runtime from CDN (${response.status})`);
        const scriptText = await response.text();
        const blob = new Blob([scriptText], { type: "application/javascript" });
        const blobUrl = URL.createObjectURL(blob);
        try {
            importScripts(blobUrl);
        } finally {
            URL.revokeObjectURL(blobUrl);
        }
    }

    ort.env.wasm.wasmPaths = ORT_CDN_BASE;
    // Disable ORT internal logging to reduce memory allocations
    ort.env.logLevel = "error";

    if (isIOSOrSafari) {
        console.log("iOS/Safari: SIMD off, 1 thread, minimal memory footprint.");
        ort.env.wasm.simd = false;
        ort.env.wasm.numThreads = 1;
        // Disable proxy worker — we're already in a worker, spawning another doubles overhead
        ort.env.wasm.proxy = false;
    } else {
        ort.env.wasm.simd = true;
        // ONE thread, always. More than one needs ONNX Runtime's helper workers, and with this runtime setup they fail to
        // start ("Uncaught [object ErrorEvent]", reproduced with the real ONNX Runtime 1.18.0 whether it is loaded from a CDN or
        // from this site), which stops the model from loading. Do not raise this without testing the real engine.
        ort.env.wasm.numThreads = 1;
    }
    precomputeFlowBuffers();
}

async function releaseSession(session) {
    if (!session) {
        return;
    }
    if (typeof session.release === "function") {
        await session.release();
    }
}

async function loadBundle(language, { initialLoad = false } = {}) {
    if (!LANGUAGE_BUNDLES.includes(language)) {
        throw new Error(`Unsupported language bundle: ${language}`);
    }

    await loadOrt();

    postMessage({ type: "status", status: `Loading ${language} bundle...`, state: "loading" });
    currentLanguage = language;
    currentBundleDir = bundleDir(language);

    const MODEL_STEMS = stemsFor(language);
    if (isPocket18(language)) {
        bundleMetadata = adaptV2Bundle(POCKET18_BUNDLE);
    } else {
        const metadataResponse = await fetch(bundlePath(language, "bundle.json"));
        if (!metadataResponse.ok) {
            throw new Error(`Failed to load bundle metadata for ${language}`);
        }
        bundleMetadata = await metadataResponse.json();
    }
    nanFillRetried = false;

    currentSampleRate = Number(bundleMetadata.sample_rate);
    currentSamplesPerFrame = Number(bundleMetadata.samples_per_frame);
    currentLatentDim = Number(bundleMetadata.latent_dim);
    currentConditioningDim = Number(bundleMetadata.conditioning_dim);
    currentTextEmbDim = Number(bundleMetadata.text_embedding_dim || bundleMetadata.conditioning_dim); // the size of a word's embedding (the same number as the line above for the older models)
    currentMaxTokenPerChunk = Number(bundleMetadata.max_token_per_chunk || 50);
    isReady = false;

    await Promise.all([
        releaseSession(mimiEncoderSession),
        releaseSession(textConditionerSession),
        releaseSession(flowLmMainSession),
        releaseSession(flowLmFlowSession),
        releaseSession(mimiDecoderSession),
    ]);
    mimiEncoderSession = null;
    textConditionerSession = null;
    flowLmMainSession = null;
    flowLmFlowSession = null;
    mimiDecoderSession = null;

    const sessionOptions = {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
    };

    if (checkIsIOS() || checkIsSafari()) {
        console.log("iOS or Safari detected: disabling CPU Memory Arena, Memory Pattern, and Graph Optimizations to save memory.");
        sessionOptions.enableCpuMemArena = false;
        sessionOptions.enableMemPattern = false;
        sessionOptions.graphOptimizationLevel = "disabled";
    }

    lastPct = 0;
    postPct(0.01, true);
    const dl = await downloadAll(language, [
        { name: MODEL_STEMS.text_conditioner },
        { name: MODEL_STEMS.flow_lm_main },
        { name: MODEL_STEMS.flow_lm_flow },
        { name: MODEL_STEMS.mimi_decoder },
        { name: bundleMetadata.tokenizer_file },
        ...(bundleMetadata.bos_before_voice_file ? [{ name: bundleMetadata.bos_before_voice_file, optional: true }] : []),
        // the new model downloads its voice encoder with the rest (so everything is in the browser at once); the older ones fetch it only when cloning
        ...(isPocket18(language) ? [{ name: MODEL_STEMS.mimi_encoder }] : [{ name: "voices.bin", optional: true }]),
    ]);
    let stagePct = 0.85;
    const stage = (session) => {
        stagePct += 0.03;
        postPct(stagePct, true);
        return session;
    };

    let textCondRes, flowMainRes, flowFlowRes, decoderRes;
    if (checkIsIOS() || checkIsSafari()) {
        try {
            postMessage({ type: "status", status: "Loading model 1/4...", state: "loading" });
            textCondRes = stage(await ort.InferenceSession.create(dl[MODEL_STEMS.text_conditioner], sessionOptions));
        } catch (e) {
            throw new Error(`Failed to load model 1/4 (text_conditioner): ${e.message}`);
        }
        await new Promise(resolve => setTimeout(resolve, 500));

        try {
            postMessage({ type: "status", status: "Loading model 2/4...", state: "loading" });
            flowMainRes = stage(await ort.InferenceSession.create(dl[MODEL_STEMS.flow_lm_main], sessionOptions));
        } catch (e) {
            throw new Error(`Failed to load model 2/4 (flow_lm_main): ${e.message}`);
        }
        await new Promise(resolve => setTimeout(resolve, 500));

        try {
            postMessage({ type: "status", status: "Loading model 3/4...", state: "loading" });
            flowFlowRes = stage(await ort.InferenceSession.create(dl[MODEL_STEMS.flow_lm_flow], sessionOptions));
        } catch (e) {
            throw new Error(`Failed to load model 3/4 (flow_lm_flow): ${e.message}`);
        }
        await new Promise(resolve => setTimeout(resolve, 500));

        try {
            postMessage({ type: "status", status: "Loading model 4/4...", state: "loading" });
            decoderRes = stage(await ort.InferenceSession.create(dl[MODEL_STEMS.mimi_decoder], sessionOptions));
        } catch (e) {
            throw new Error(`Failed to load model 4/4 (mimi_decoder): ${e.message}`);
        }
    } else {
        try {
            const results = await Promise.all([
                ort.InferenceSession.create(dl[MODEL_STEMS.text_conditioner], sessionOptions).then(stage),
                ort.InferenceSession.create(dl[MODEL_STEMS.flow_lm_main], sessionOptions).then(stage),
                ort.InferenceSession.create(dl[MODEL_STEMS.flow_lm_flow], sessionOptions).then(stage),
                ort.InferenceSession.create(dl[MODEL_STEMS.mimi_decoder], sessionOptions).then(stage),
            ]);
            textCondRes = results[0];
            flowMainRes = results[1];
            flowFlowRes = results[2];
            decoderRes = results[3];
        } catch (e) {
            throw new Error(`Failed parallel load of models: ${e.message}`);
        }
    }

    textConditionerSession = textCondRes;
    flowLmMainSession = flowMainRes;
    flowLmFlowSession = flowFlowRes;
    mimiDecoderSession = decoderRes;

    const tokenizerBuffer = dl[bundleMetadata.tokenizer_file].buffer;
    ensureSentencepieceLoaded();
    tokenizerProcessor = new self.SentencePieceProcessor();
    await tokenizerProcessor.loadFromArrayBuffer(tokenizerBuffer);

    bosBeforeVoice = null;
    if (bundleMetadata.bos_before_voice_file) {
        const bosBytes = dl[bundleMetadata.bos_before_voice_file];
        if (bosBytes) {
            bosBeforeVoice = parseNpyFloat32(bosBytes.buffer);
            if (bundleMetadata.v2 && bosBeforeVoice.shape.length !== 3) bosBeforeVoice = { data: bosBeforeVoice.data, shape: [1, bosBeforeVoice.data.length / currentTextEmbDim, currentTextEmbDim] };
        }
    }

    predefinedVoiceRecords = {};
    if (dl["voices.bin"]) {
        predefinedVoiceRecords = parseVoiceStatesBin(dl["voices.bin"].buffer);
    }

    voiceConditioningCache = new Map();
    let defaultVoice = bundleMetadata.predefined_voices?.includes("alba") ? "alba" : null;
    if (!defaultVoice) {
        defaultVoice = Object.keys(predefinedVoiceRecords)[0] || null;
    }
    currentVoiceName = defaultVoice;

    if (defaultVoice) {
        await ensurePredefinedVoiceCached(defaultVoice, {
            force: true,
            statusText: `Preparing voice (${defaultVoice})...`,
        });
    }

    if (customVoiceEmbedding) {
        voiceConditioningCache.delete("custom");
    }

    isReady = true;
    postPct(1, true);

    postMessage({
        type: "voices_loaded",
        voices: bundleMetadata.predefined_voices || Object.keys(predefinedVoiceRecords),
        defaultVoice,
        language,
    });
    postMessage({
        type: "bundle_loaded",
        language,
        sampleRate: currentSampleRate,
        initialLoad,
    });
    postMessage({ type: "status", status: "Ready", state: "idle" });
    postMessage({ type: "model_status", status: "ready", text: `Ready (${language})` });
    if (initialLoad) {
        postMessage({ type: "loaded" });
    }
}

self.onmessage = async (e) => {
    const { type, data } = e.data;

    try {
        if (type === "load") {
            await loadBundle((data && data.language) || DEFAULT_LANGUAGE, { initialLoad: true });
            return;
        }

        if (type === "set_language") {
            if (isGenerating) {
                postMessage({ type: "error", error: "Cannot switch language while generation is running." });
                return;
            }
            await loadBundle(data.language, { initialLoad: false });
            return;
        }

        if (type === "stop") {
            isGenerating = false;
            genToken++;
            postMessage({ type: "status", status: "Stopped", state: "idle" });
            return;
        }

        if (type === "set_params") {
            if (data.temperature != null) genTemperature = Math.min(1, Math.max(0.1, Number(data.temperature)));
            if (data.gap != null) CHUNK_GAP_SEC = Math.min(2, Math.max(0.05, Number(data.gap)));
            return;
        }

        if (!isReady) {
            postMessage({ type: "error", error: "Models are not loaded yet." });
            return;
        }

        if (type === "encode_voice") {
            if (isGenerating) {
                postMessage({ type: "error", error: "Cannot encode a voice while generation is running." });
                return;
            }
            await waitIdle();
            customVoiceEmbedding = await encodeVoiceAudio(data.audio);
            currentVoiceName = "custom";
            await ensureCustomVoiceCached({ force: true, statusText: "Preparing custom voice..." });
            postMessage({
                type: "voice_encoded",
                voiceName: "custom",
                embedding: { data: customVoiceEmbedding.data.slice(), shape: customVoiceEmbedding.shape.slice() },
            });
            postMessage({ type: "status", status: "Ready", state: "idle" });
            return;
        }

        if (type === "set_custom_embedding") {
            if (isGenerating) {
                postMessage({ type: "error", error: "Cannot switch voice while generation is running." });
                return;
            }
            await waitIdle();
            customVoiceEmbedding = { data: new Float32Array(data.data), shape: data.shape.slice() };
            currentVoiceName = "custom";
            await ensureCustomVoiceCached({ force: true, statusText: "Preparing custom voice..." });
            postMessage({ type: "voice_set", voiceName: "custom" });
            postMessage({ type: "status", status: "Ready", state: "idle" });
            return;
        }

        if (type === "set_voice") {
            if (isGenerating) {
                postMessage({ type: "error", error: "Cannot switch voice while generation is running." });
                return;
            }
            if (data.voiceName === "custom") {
                await ensureCustomVoiceCached({ statusText: "Preparing custom voice..." });
                currentVoiceName = "custom";
            } else {
                await ensurePredefinedVoiceCached(data.voiceName, {
                    statusText: `Preparing voice (${data.voiceName})...`,
                });
                currentVoiceName = data.voiceName;
            }
            postMessage({ type: "voice_set", voiceName: currentVoiceName });
            postMessage({ type: "status", status: "Ready", state: "idle" });
            return;
        }

        if (type === "generate") {
            if (isGenerating) {
                return;
            }
            await startGeneration(data.text, data.voice || currentVoiceName);
        }
    } catch (err) {
        console.error("Worker error:", err);
        postMessage({ type: "error", error: describeError(err) });
    }
};

async function startGeneration(text, voiceName) {
    await waitIdle();
    pipelineBusy = true;
    const myToken = ++genToken;
    const alive = () => isGenerating && myToken === genToken;
    isGenerating = true;
    postMessage({ type: "status", status: "Generating...", state: "running" });
    postMessage({ type: "generation_started", data: { time: performance.now() } });

    try {
        const { chunks, framesAfterEos } = splitIntoBestSentences(text);
        if (!chunks.length) {
            throw new Error("No text to generate");
        }

        if (voiceName === "custom") {
            await ensureCustomVoiceCached({ statusText: "Preparing custom voice..." });
        } else {
            await ensurePredefinedVoiceCached(voiceName, {
                statusText: `Preparing voice (${voiceName})...`,
            });
        }
        currentVoiceName = voiceName;

        try {
            await runGenerationPipeline(voiceName, chunks, framesAfterEos, alive);
        } catch (err) {
            if (!(err && err.message === "NAN_AUDIO") || nanFillRetried) throw err;
            nanFillRetried = true;
            for (const entry of bundleMetadata.mimi_state_manifest) if (/^state_window/.test(entry.input_name)) entry.fill = "nan";
            await runGenerationPipeline(voiceName, chunks, framesAfterEos, alive);
        }
    } catch (err) {
        console.error("Generation error:", err);
        postMessage({ type: "error", error: describeError(err) });
    } finally {
        if (myToken === genToken) {
            if (isGenerating) {
                postMessage({ type: "stream_ended" });
                postMessage({ type: "status", status: "Finished", state: "idle" });
            }
            isGenerating = false;
        }
        pipelineBusy = false;
    }
}

async function runGenerationPipeline(voiceName, chunks, framesAfterEos, alive) {
    let mimiState = initStateFromManifest(bundleMetadata.mimi_state_manifest);
    const emptySeq = createTensor("float32", new Float32Array(0), [1, 0, currentLatentDim]);
    const emptyTextEmb = createTensor("float32", new Float32Array(0), [1, 0, currentTextEmbDim]);
    const eosThreshold = bundleMetadata.eos_threshold != null ? bundleMetadata.eos_threshold : -4.0;
    const eosMinFrames = bundleMetadata.eos_min_frames || 0;
    const baseFlowState = voiceConditioningCache.get(voiceName);
    if (!baseFlowState) {
        throw new Error(`Voice conditioning cache missing for '${voiceName}'.`);
    }
    let flowLmState = cloneState(baseFlowState);

    const firstChunkFrames = 3;
    const normalChunkFrames = 12;
    const allGeneratedLatents = [];
    let isFirstAudioChunk = true;
    let totalFlowLmTime = 0;
    let totalDecodeTime = 0;
    const generationStart = performance.now();

    for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
        if (!alive()) break;

        if (RESET_FLOW_STATE_EACH_CHUNK && chunkIdx > 0) {
            flowLmState = cloneState(baseFlowState);
        }
        if (RESET_MIMI_STATE_EACH_CHUNK && chunkIdx > 0) {
            mimiState = initStateFromManifest(bundleMetadata.mimi_state_manifest);
        }

        const chunkText = chunks[chunkIdx];
        let isFirstAudioChunkOfTextChunk = true;
        const tokenIds = tokenizerProcessor.encodeIds(chunkText);
        const textInput = createTensor(
            "int64",
            BigInt64Array.from(tokenIds.map((token) => BigInt(token))),
            [1, tokenIds.length]
        );

        let textEmb = (await textConditionerSession.run({ token_ids: textInput }))[textConditionerSession.outputNames[0]];
        if (textEmb.dims.length === 2) {
            textEmb = createTensor("float32", new Float32Array(textEmb.data), [1, textEmb.dims[0], textEmb.dims[1]]);
        }

        assertRoom(flowLmState, textEmb.dims[1]);
        const condResult = await flowLmMainSession.run({
            sequence: emptySeq,
            text_embeddings: textEmb,
            ...flowLmState,
        });
        updateStateFromManifestOutputs(flowLmState, condResult, bundleMetadata.flow_lm_state_manifest);

        const chunkLatents = [];
        let chunkDecodedFrames = 0;
        let currentLatent = createTensor("float32", new Float32Array(currentLatentDim).fill(NaN), [1, 1, currentLatentDim]);
        let eosStep = null;
        let chunkEnded = false;
        let chunkGenTimeMs = 0;

        // the new model says how long a chunk may be: tokens / 3 per second, plus 2 seconds, at 12.5 frames a second
        const maxSteps = bundleMetadata.max_gen ? Math.min(MAX_FRAMES, CACHE_FRAME_ROOM, Math.ceil((tokenIds.length / bundleMetadata.max_gen.tokens_per_second + bundleMetadata.max_gen.padding_seconds) * bundleMetadata.frame_rate)) : MAX_FRAMES;
        for (let step = 0; step < maxSteps; step++) {
            if (!alive()) break;
            if (step > 0 && step % 4 === 0) {
                await new Promise((resolve) => setTimeout(resolve, 0));
            }

            const stepStart = performance.now();
            assertRoom(flowLmState, 1);
            const arResult = await flowLmMainSession.run({
                sequence: currentLatent,
                text_embeddings: emptyTextEmb,
                ...flowLmState,
            });
            const stepElapsed = performance.now() - stepStart;
            chunkGenTimeMs += stepElapsed;
            totalFlowLmTime += stepElapsed;

            const conditioning = arResult.conditioning;
            const eosLogit = arResult.eos_logit.data[0];
            const isEos = step >= eosMinFrames && eosLogit > eosThreshold;
            if (isEos && eosStep == null) {
                eosStep = step;
            }
            const shouldStop = eosStep != null && step >= eosStep + framesAfterEos;

            const temperature = genTemperature * (bundleMetadata.temperature_scale || 1);
            const std = Math.sqrt(temperature);
            const latentData = new Float32Array(currentLatentDim);
            for (let i = 0; i < currentLatentDim; i++) {
                let u = 0;
                let v = 0;
                while (u === 0) u = Math.random();
                while (v === 0) v = Math.random();
                latentData[i] = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v) * std;
            }

            const dt = 1.0 / LSD_STEPS;
            if (bundleMetadata.flow_drifting) {
                // the new model's sampling head: ONE step that returns the latent itself (the older ones return a direction to move in)
                const flowResult = await flowLmFlowSession.run({
                    c: conditioning,
                    x: createTensor("float32", latentData, [1, currentLatentDim]),
                });
                latentData.set(flowResult[flowLmFlowSession.outputNames[0]].data);
            }
            for (let lsdIndex = 0; !bundleMetadata.flow_drifting && lsdIndex < LSD_STEPS; lsdIndex++) {
                const flowResult = await flowLmFlowSession.run({
                    c: conditioning,
                    s: stTensors[lsdIndex].s,
                    t: stTensors[lsdIndex].t,
                    x: createTensor("float32", latentData, [1, currentLatentDim]),
                });
                const flowDir = flowResult.flow_dir.data;
                for (let i = 0; i < currentLatentDim; i++) {
                    latentData[i] += flowDir[i] * dt;
                }
            }

            chunkLatents.push(new Float32Array(latentData));
            allGeneratedLatents.push(new Float32Array(latentData));
            currentLatent = createTensor("float32", latentData, [1, 1, currentLatentDim]);
            updateStateFromManifestOutputs(flowLmState, arResult, bundleMetadata.flow_lm_state_manifest);

            const pending = chunkLatents.length - chunkDecodedFrames;
            let decodeSize = 0;
            if (shouldStop) {
                decodeSize = pending;
            } else if (isFirstAudioChunk && pending >= firstChunkFrames) {
                decodeSize = firstChunkFrames;
            } else if (pending >= normalChunkFrames) {
                decodeSize = normalChunkFrames;
            }

            if (decodeSize > 0) {
                const decodeLatents = new Float32Array(decodeSize * currentLatentDim);
                for (let frame = 0; frame < decodeSize; frame++) {
                    decodeLatents.set(chunkLatents[chunkDecodedFrames + frame], frame * currentLatentDim);
                }

                const decoderStart = performance.now();
                const decodeResult = await mimiDecoderSession.run({
                    latent: createTensor("float32", decodeLatents, [1, decodeSize, currentLatentDim]),
                    ...mimiState,
                });
                const decoderElapsed = performance.now() - decoderStart;
                chunkGenTimeMs += decoderElapsed;
                totalDecodeTime += decoderElapsed;

                for (const entry of bundleMetadata.mimi_state_manifest) {
                    mimiState[entry.input_name] = decodeResult[entry.output_name];
                }

                chunkDecodedFrames += decodeSize;
                const audioFloat32 = new Float32Array(decodeResult[mimiDecoderSession.outputNames[0]].data);
                if (isFirstAudioChunk && bundleMetadata.v2 && audioFloat32.some((x) => x !== x)) throw new Error("NAN_AUDIO"); // nothing has been sent yet: safe to start again
                const isLastChunk = shouldStop && chunkIdx === chunks.length - 1;

                postMessage({
                    type: "audio_chunk",
                    data: audioFloat32,
                    metrics: {
                        bbTime: 0,
                        decTime: 0,
                        chunkDuration: audioFloat32.length / currentSampleRate,
                        genTimeSec: chunkGenTimeMs / 1000,
                        isFirst: isFirstAudioChunk,
                        isLast: isLastChunk,
                        chunkStart: isFirstAudioChunkOfTextChunk,
                    },
                }, [audioFloat32.buffer]);

                isFirstAudioChunk = false;
                isFirstAudioChunkOfTextChunk = false;
                chunkGenTimeMs = 0;
            }

            if (shouldStop) {
                chunkEnded = true;
                break;
            }
        }

        // the chunk reached its length limit without the model saying it was done: still play the frames that were made (they used to be dropped)
        if (!chunkEnded && alive()) {
            const pending = chunkLatents.length - chunkDecodedFrames;
            if (pending > 0) {
                const decodeLatents = new Float32Array(pending * currentLatentDim);
                for (let frame = 0; frame < pending; frame++) {
                    decodeLatents.set(chunkLatents[chunkDecodedFrames + frame], frame * currentLatentDim);
                }
                const decodeResult = await mimiDecoderSession.run({
                    latent: createTensor("float32", decodeLatents, [1, pending, currentLatentDim]),
                    ...mimiState,
                });
                for (const entry of bundleMetadata.mimi_state_manifest) {
                    mimiState[entry.input_name] = decodeResult[entry.output_name];
                }
                chunkDecodedFrames += pending;
                const audioFloat32 = new Float32Array(decodeResult[mimiDecoderSession.outputNames[0]].data);
                if (isFirstAudioChunk && bundleMetadata.v2 && audioFloat32.some((x) => x !== x)) throw new Error("NAN_AUDIO");
                postMessage({
                    type: "audio_chunk",
                    data: audioFloat32,
                    metrics: {
                        bbTime: 0,
                        decTime: 0,
                        chunkDuration: audioFloat32.length / currentSampleRate,
                        genTimeSec: 0,
                        isFirst: isFirstAudioChunk,
                        isLast: chunkIdx === chunks.length - 1,
                        chunkStart: isFirstAudioChunkOfTextChunk,
                    },
                }, [audioFloat32.buffer]);
                isFirstAudioChunk = false;
                isFirstAudioChunkOfTextChunk = false;
            }
            chunkEnded = true;
        }

        if (chunkEnded && alive() && chunkIdx < chunks.length - 1) {
            const gapSamples = Math.max(1, Math.floor(CHUNK_GAP_SEC * currentSampleRate));
            const silence = new Float32Array(gapSamples);
            postMessage({
                type: "audio_chunk",
                data: silence,
                metrics: {
                    bbTime: 0,
                    decTime: 0,
                    chunkDuration: gapSamples / currentSampleRate,
                    isFirst: false,
                    isLast: false,
                    isSilence: true,
                },
            }, [silence.buffer]);
        }
    }

    const totalTime = (performance.now() - generationStart) / 1000;
    const audioSeconds = allGeneratedLatents.length * currentSamplesPerFrame / currentSampleRate;
    const genTime = (totalFlowLmTime + totalDecodeTime) / 1000;
    const rtfx = genTime > 0 ? audioSeconds / genTime : 0;

    debugLog(`Generation complete for ${voiceName} in ${totalTime.toFixed(2)}s (RTFx ${rtfx.toFixed(2)}x)`);
    postMessage({
        type: "status",
        status: `Finished (RTFx: ${rtfx.toFixed(2)}x)`,
        state: "idle",
        metrics: { rtfx, genTime, totalTime, audioDuration: audioSeconds },
    });
}
