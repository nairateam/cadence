"use client";

import { useSyncExternalStore } from "react";
import { getEnginePrefs, type KokoroVariant } from "./prefs";

/** Download sizes, for the UI before the download reports its own size. */
export const KOKORO_SIZE_MB: Record<KokoroVariant, number> = { fp32: 326, q8: 92 };
const MODEL_FILE: Record<KokoroVariant, string> = { fp32: "/onnx/model.onnx", q8: "/onnx/model_quantized.onnx" };

export interface KokoroResult {
  blob: Blob;
  duration: number;
  peaks: number[];
}

type ModelState =
  | { status: "unknown" | "missing" }
  | { status: "ready"; device?: "webgpu" | "wasm" }
  | { status: "downloading"; loaded: number; total: number }
  | { status: "error"; message: string };

let worker: Worker | null = null;
let workerVariant: KokoroVariant | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: KokoroResult) => void; reject: (e: Error) => void }>();
const loadWaiters: { resolve: () => void; reject: (e: Error) => void }[] = [];

let model: ModelState = { status: "unknown" };
const listeners = new Set<() => void>();
function setModel(next: ModelState) {
  model = next;
  listeners.forEach((l) => l());
}

const variant = () => getEnginePrefs().kokoro;

function stopWorker(reason: string) {
  const err = new Error(reason);
  pending.forEach((p) => p.reject(err));
  pending.clear();
  loadWaiters.splice(0).forEach((x) => x.reject(err));
  worker?.terminate();
  worker = null;
  workerVariant = null;
}

function getWorker() {
  // Switching between the full and lite model needs a fresh engine.
  if (worker && workerVariant !== variant()) stopWorker("The voice model was changed.");
  if (worker) return worker;
  const w = new Worker("/tts-worker.js", { type: "module" });
  w.onmessage = ({ data }) => {
    if (data.type === "progress") {
      // loading an already-cached model also reports progress; only show it for real downloads
      if (model.status !== "ready") setModel({ status: "downloading", loaded: data.loaded, total: data.total });
    } else if (data.type === "loaded") {
      setModel({ status: "ready", device: data.device });
      loadWaiters.splice(0).forEach((x) => x.resolve());
    } else if (data.type === "load-error") {
      setModel({ status: "error", message: data.message });
      loadWaiters.splice(0).forEach((x) => x.reject(new Error(data.message)));
    } else if (data.type === "result") {
      if (model.status !== "ready") setModel({ status: "ready" });
      pending.get(data.id)?.resolve({ blob: new Blob([data.mp3], { type: "audio/mpeg" }), duration: data.duration, peaks: data.peaks });
      pending.delete(data.id);
    } else if (data.type === "error") {
      pending.get(data.id)?.reject(new Error(data.message));
      pending.delete(data.id);
    }
  };
  w.onerror = (e) => stopWorker(e.message || "The voice engine stopped unexpectedly.");
  worker = w;
  workerVariant = variant();
  return w;
}

/** Downloads (first time) and warms up the voice model. */
export function loadKokoro() {
  if (model.status === "ready" && worker && workerVariant === variant()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    loadWaiters.push({ resolve, reject });
    getWorker().postMessage({ type: "load", variant: variant() });
  });
}

// ---- measured speed on this device: seconds of work per second of audio ----
const SPEED_KEY = "cadence:kokoro-speed";
const speedListeners = new Set<() => void>();
let speedCache: number | null | undefined;
function readSpeed() {
  if (speedCache === undefined) {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SPEED_KEY) : null;
    speedCache = raw ? Number(raw) : null;
  }
  return speedCache;
}
function recordSpeed(workSec: number, audioSec: number) {
  if (audioSec < 2) return;
  const sample = workSec / audioSec;
  const prev = readSpeed();
  speedCache = prev ? prev * 0.7 + sample * 0.3 : sample;
  localStorage.setItem(SPEED_KEY, speedCache.toFixed(2));
  speedListeners.forEach((l) => l());
}
/** e.g. 3 means one minute of audio takes about three minutes to record here. */
export function useKokoroSpeed() {
  return useSyncExternalStore(
    (l) => {
      speedListeners.add(l);
      return () => {
        speedListeners.delete(l);
      };
    },
    readSpeed,
    () => null,
  );
}

export function kokoroSpeak(text: string, voice: string, speed: number, gap: number) {
  return new Promise<KokoroResult>((resolve, reject) => {
    const id = nextId++;
    const started = performance.now();
    // only time requests made once the model is loaded, so download time isn't counted
    const timed = model.status === "ready";
    pending.set(id, {
      resolve: (r) => {
        if (timed) recordSpeed((performance.now() - started) / 1000, r.duration);
        resolve(r);
      },
      reject,
    });
    getWorker().postMessage({ type: "speak", id, text, voice, speed, gap, variant: variant() });
  });
}

/** Whether the selected model is already in the browser's cache (transformers.js keeps it in Cache Storage). */
export async function checkKokoroDownloaded() {
  if (model.status === "downloading") return;
  if (model.status === "ready" && workerVariant === variant()) return;
  try {
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    const file = MODEL_FILE[variant()];
    setModel({ status: keys.some((k) => k.url.includes(file)) ? "ready" : "missing" });
  } catch {
    setModel({ status: "missing" });
  }
}

/** Call after the full/lite preference changes. */
export function kokoroVariantChanged() {
  if (worker) stopWorker("The voice model was changed.");
  setModel({ status: "unknown" });
  checkKokoroDownloaded();
}

export async function deleteKokoroModel() {
  stopWorker("The voice model was removed.");
  await caches.delete("transformers-cache");
  setModel({ status: "missing" });
}

export function useKokoroModel() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => model,
    () => model,
  );
}
