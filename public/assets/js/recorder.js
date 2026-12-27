// recorder.js — a recording from the microphone (Private and Cloud Voice Cloning). What happens to it is up to the page that asked.

/** Records from the microphone until stop() (or maxSeconds). Resolves to a Blob. */
export function recorder(maxSeconds, onTick) {
  let rec, stream, timer, started;
  const done = new Promise(async (resolve, reject) => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false } });
      const chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
      rec.onstop = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); resolve(new Blob(chunks, { type: rec.mimeType || "audio/webm" })); };
      rec.start(); started = Date.now();
      timer = setInterval(() => { const s = (Date.now() - started) / 1000; onTick && onTick(s); if (s >= maxSeconds) rec.state === "recording" && rec.stop(); }, 200);
    } catch (e) { reject(new Error(e && e.name === "NotAllowedError" ? "The microphone wasn’t allowed. Allow it in your browser, or choose a file." : "The microphone couldn’t be started. Choose a file instead.")); }
  });
  return { done, stop: () => rec && rec.state === "recording" && rec.stop() };
}
