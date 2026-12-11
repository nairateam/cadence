"use client";

import { useSyncExternalStore } from "react";

export type ReaderFont = "literata" | "newsreader" | "atkinson";
export type ReaderTheme = "paper" | "cream" | "sepia" | "grey" | "dusk" | "night";

export type ReaderLayout = "pages" | "scroll";
export type PageTransition = "curl" | "slide" | "fade" | "none";

export interface ReaderPrefs {
  /** turn pages like a book, or scroll one long column */
  layout: ReaderLayout;
  /** set once you've picked a mode, so the first-run question isn't asked again */
  layoutChosen: boolean;
  /** how a page (or, scrolling, a chapter) changes */
  transition: PageTransition;
  /** a soft paper sound on each page turn */
  sound: boolean;
  /** 0–100: an amber tint over any page colour, like a night light */
  warmth: number;
  size: number;
  font: ReaderFont;
  theme: ReaderTheme;
  follow: boolean;
  focus: boolean;
}

export const DEFAULT_PREFS: ReaderPrefs = {
  layout: "pages",
  layoutChosen: false,
  transition: "curl",
  sound: true,
  warmth: 0,
  size: 19, font: "literata", theme: "paper", follow: true, focus: true };

export const READER_THEMES: Record<
  ReaderTheme,
  { label: string; bg: string; fg: string; muted: string; faint: string; line: string; dark?: boolean }
> = {
  paper: { label: "Paper", bg: "#F8F5EE", fg: "#1B1916", muted: "#8A8378", faint: "#A39B8F", line: "#E4DDD0" },
  cream: { label: "Cream", bg: "#F5EAD3", fg: "#2E2418", muted: "#8A7657", faint: "#A28E6E", line: "#E3D3B3" },
  sepia: { label: "Sepia", bg: "#EADCBF", fg: "#3D3122", muted: "#857358", faint: "#9C8B70", line: "#D8C6A2" },
  grey: { label: "Grey", bg: "#E2E0DB", fg: "#1B1916", muted: "#77736C", faint: "#8F8A82", line: "#CFCBC3" },
  dusk: { label: "Dusk", bg: "#2A211A", fg: "#EBDDC5", muted: "#A08E74", faint: "#7E6E58", line: "#3E3227", dark: true },
  night: { label: "Night", bg: "#14120F", fg: "#E8E1D4", muted: "#8A8378", faint: "#6E675D", line: "#2C2823", dark: true },
};

export const READER_FONTS: Record<ReaderFont, { label: string; css: string }> = {
  literata: { label: "Literata", css: "var(--font-literata)" },
  newsreader: { label: "Newsreader", css: "var(--font-newsreader)" },
  atkinson: { label: "Atkinson", css: "var(--font-atkinson)" },
};

export function createStore<T>(key: string, fallback: T) {
  const listeners = new Set<() => void>();
  let cache: T | undefined;
  const read = (): T => {
    if (cache !== undefined) return cache;
    if (typeof window === "undefined") return fallback;
    try {
      const raw = localStorage.getItem(key);
      cache = raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
    } catch {
      cache = fallback;
    }
    return cache as T;
  };
  return {
    get: read,
    set(next: T) {
      cache = next;
      localStorage.setItem(key, JSON.stringify(next));
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    fallback,
  };
}

const prefsStore = createStore<ReaderPrefs>("cadence:reader", DEFAULT_PREFS);
const dictStore = createStore<Record<string, string>>("cadence:dictionary", {});
const rateStore = createStore<{ rate: number }>("cadence:rate", { rate: 1 });
const keyStore = createStore<{ key: string }>("cadence:openai", { key: "" });
const deviceVoiceStore = createStore<{ uri: string }>("cadence:device-voice", { uri: "" });

export function useReaderPrefs() {
  const prefs = useSyncExternalStore(prefsStore.subscribe, prefsStore.get, () => prefsStore.fallback);
  const update = (patch: Partial<ReaderPrefs>) => prefsStore.set({ ...prefsStore.get(), ...patch });
  return [prefs, update] as const;
}

export function useDictionary() {
  return useSyncExternalStore(dictStore.subscribe, dictStore.get, () => dictStore.fallback);
}

export const getDictionary = () => dictStore.get();

export function saveToDictionary(entries: Record<string, string>) {
  dictStore.set({ ...dictStore.get(), ...entries });
}

export function removeFromDictionary(word: string) {
  const next = { ...dictStore.get() };
  delete next[word];
  dictStore.set(next);
}

export const getSavedRate = () => rateStore.get().rate;
export const saveRate = (rate: number) => rateStore.set({ rate });

/** The user's OpenAI key. It never leaves this device except in requests to OpenAI. */
export const getApiKey = () => keyStore.get().key;
export const saveApiKey = (key: string) => keyStore.set({ key: key.trim() });
export function useApiKey() {
  return useSyncExternalStore(keyStore.subscribe, () => keyStore.get().key, () => "");
}

export const getDeviceVoiceUri = () => deviceVoiceStore.get().uri;
export const saveDeviceVoiceUri = (uri: string) => deviceVoiceStore.set({ uri });
export function useDeviceVoiceUri() {
  return useSyncExternalStore(deviceVoiceStore.subscribe, () => deviceVoiceStore.get().uri, () => "");
}

export type KokoroVariant = "fp32" | "q8";
const engineStore = createStore<{ kokoro: KokoroVariant; liveFallback: boolean }>("cadence:engine", {
  kokoro: "fp32",
  liveFallback: true,
});
export const getEnginePrefs = () => engineStore.get();
export const saveEnginePrefs = (patch: Partial<{ kokoro: KokoroVariant; liveFallback: boolean }>) =>
  engineStore.set({ ...engineStore.get(), ...patch });
export function useEnginePrefs() {
  return useSyncExternalStore(engineStore.subscribe, engineStore.get, () => engineStore.fallback);
}
