// On-device narration with Kokoro-82M. Runs off the main thread so reading stays smooth.
// Messages in:  { type: "load", variant } | { type: "speak", id, text, voice, speed, gap, variant }
// Messages out: { type: "progress", loaded, total } | { type: "loaded", device } | { type: "load-error", message }
//               { type: "result", id, mp3, duration, peaks } | { type: "error", id, message }
import { KokoroTTS, env } from "/kokoro/kokoro.web.js";
import { Mp3Encoder } from "/kokoro/lamejs.js";

env.wasmPaths = "/kokoro/";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const MAX_CHUNK = 240; // characters; keeps each pass inside Kokoro's 510-token window
let modelPromise = null;
let device = "wasm";

const progress_callback = (p) => {
  if (p.status === "progress" && p.file && p.file.endsWith(".onnx")) {
    postMessage({ type: "progress", loaded: p.loaded, total: p.total });
  }
};

async function hasWebGPU() {
  try {
    return Boolean(await navigator.gpu?.requestAdapter());
  } catch {
    return false;
  }
}

/**
 * "fp32" is the full model (~330 MB): fastest, and runs on the graphics chip where WebGPU exists.
 * "q8" is the lite model (~92 MB): smaller download, processor only, slower.
 */
function load(variant = "fp32") {
  if (!modelPromise) {
    modelPromise = (async () => {
      if (variant === "fp32" && (await hasWebGPU())) {
        try {
          const tts = await KokoroTTS.from_pretrained(MODEL, { dtype: "fp32", device: "webgpu", progress_callback });
          device = "webgpu";
          return tts;
        } catch {
          // fall back to the processor with the same (already downloaded) model
        }
      }
      device = "wasm";
      return KokoroTTS.from_pretrained(MODEL, { dtype: variant, device: "wasm", progress_callback });
    })().catch((e) => {
      modelPromise = null;
      throw e;
    });
  }
  return modelPromise;
}

/** Sentences, merged up to MAX_CHUNK; overlong sentences are cut at commas, then spaces. */
function chunks(text) {
  const sentences = [];
  const seg = new Intl.Segmenter("en", { granularity: "sentence" });
  for (const s of seg.segment(text)) if (s.segment.trim()) sentences.push(s.segment.trim());
  const pieces = [];
  for (const s of sentences) {
    if (s.length <= MAX_CHUNK) {
      pieces.push(s);
      continue;
    }
    let rest = s;
    while (rest.length > MAX_CHUNK) {
      let cut = rest.lastIndexOf(", ", MAX_CHUNK);
      if (cut < MAX_CHUNK / 3) cut = rest.lastIndexOf(" ", MAX_CHUNK);
      if (cut < 1) cut = MAX_CHUNK;
      pieces.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) pieces.push(rest);
  }
  return pieces;
}

function encodeMp3(pcm, sampleRate) {
  const encoder = new Mp3Encoder(1, sampleRate, 48);
  const out = [];
  const block = 1152;
  const samples = new Int16Array(block);
  for (let i = 0; i < pcm.length; i += block) {
    const n = Math.min(block, pcm.length - i);
    for (let j = 0; j < n; j++) {
      const v = Math.max(-1, Math.min(1, pcm[i + j]));
      samples[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = encoder.encodeBuffer(n === block ? samples : samples.subarray(0, n));
    if (buf.length) out.push(new Uint8Array(buf));
  }
  const end = encoder.flush();
  if (end.length) out.push(new Uint8Array(end));
  const bytes = new Uint8Array(out.reduce((n, b) => n + b.length, 0));
  let o = 0;
  for (const b of out) {
    bytes.set(b, o);
    o += b.length;
  }
  return bytes.buffer;
}

function peaksOf(pcm, sampleRate) {
  const step = Math.max(1, Math.floor(sampleRate / 4));
  const peaks = [];
  for (let i = 0; i < pcm.length; i += step) {
    let max = 0;
    for (let j = i; j < Math.min(i + step, pcm.length); j += 8) max = Math.max(max, Math.abs(pcm[j]));
    peaks.push(Math.round(Math.min(1, max) * 100));
  }
  return peaks;
}

// The model can only run one generation at a time, so requests (book recording, voice samples,
// pronunciation previews) are queued and handled in order.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(() => handle(data));
};

async function handle(data) {
  if (data.type === "load") {
    try {
      await load(data.variant);
      postMessage({ type: "loaded", device });
    } catch (e) {
      postMessage({ type: "load-error", message: String(e?.message ?? e) });
    }
    return;
  }
  if (data.type !== "speak") return;
  const { id, text, voice, speed, gap, variant } = data;
  try {
    const tts = await load(variant);
    const parts = [];
    let sampleRate = 24000;
    for (const piece of chunks(text)) {
      const audio = await tts.generate(piece, { voice, speed });
      sampleRate = audio.sampling_rate;
      parts.push(audio.audio);
      parts.push(new Float32Array(Math.round(sampleRate * gap)));
    }
    const pcm = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      pcm.set(p, o);
      o += p.length;
    }
    const mp3 = encodeMp3(pcm, sampleRate);
    postMessage({ type: "result", id, mp3, duration: pcm.length / sampleRate, peaks: peaksOf(pcm, sampleRate) }, [mp3]);
  } catch (e) {
    postMessage({ type: "error", id, message: String(e?.message ?? e) });
  }
}
