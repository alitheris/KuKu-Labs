// server/utils/csp.js
// One definition of the Content-Security-Policy, used in two places:
//   - the pages (strict: no eval of any kind), via helmet in app.js
//   - the voice-engine worker (the same, plus 'unsafe-eval'), via routes/engine.js
//
// Why the worker needs 'unsafe-eval': the tokenizer library it uses
// (sentencepiece.js, built with Emscripten "embind") creates its helper functions
// with `new Function(...)`. A worker's policy comes from ITS OWN response headers,
// so allowing that here does not loosen the pages people type into. The worker
// only ever runs our own code plus ONNX Runtime and the tokenizer.
const { configuredUrl } = require("./config");

function directives({ workerEval = false } = {}) {
  return {
    defaultSrc: ["'self'"],
    // 'wasm-unsafe-eval' lets ONNX Runtime compile WebAssembly (no string eval).
    scriptSrc: ["'self'", "'wasm-unsafe-eval'", ...(workerEval ? ["'unsafe-eval'"] : []), "https://cdn.jsdelivr.net"],
    scriptSrcAttr: ["'none'"],
    workerSrc: ["'self'", "blob:"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
    imgSrc: ["'self'", "data:", "blob:"],
    mediaSrc: ["'self'", "blob:"],
    // ONNX Runtime comes from jsDelivr; model files from Hugging Face, which
    // redirects large files to *.hf.co hosts.
    connectSrc: ["'self'", "https://cdn.jsdelivr.net", "https://huggingface.co", "https://*.huggingface.co", "https://*.hf.co"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    upgradeInsecureRequests: configuredUrl().startsWith("https://") ? [] : null,
  };
}

/** Turns the directives object into a header value. */
function toHeader(d) {
  const kebab = (k) => k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => [kebab(k), ...v].join(" "))
    .join("; ");
}

module.exports = { directives, toHeader };
