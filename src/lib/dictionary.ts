"use client";

/** Word lookups via the Free Dictionary API (dictionaryapi.dev), cached on the device for offline use. */

export interface Definition {
  word: string;
  phonetic?: string;
  audio?: string;
  meanings: { partOfSpeech: string; definitions: { definition: string; example?: string }[] }[];
}

const CACHE_KEY = "cadence:definitions";
const CACHE_MAX = 400;

type Cache = Record<string, Definition | null>;

function readCache(): Cache {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function writeCache(word: string, value: Definition | null) {
  const cache = readCache();
  cache[word] = value;
  const keys = Object.keys(cache);
  for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[k];
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
}

export class OfflineError extends Error {
  name = "OfflineError";
}

/** null when the dictionary has no entry for the word. */
export async function lookup(raw: string): Promise<Definition | null> {
  const word = raw.toLowerCase();
  const cache = readCache();
  if (word in cache) return cache[word];

  let res: Response;
  try {
    res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  } catch {
    throw new OfflineError("You're offline, so this word can't be looked up right now.");
  }
  if (res.status === 404) {
    writeCache(word, null);
    return null;
  }
  if (!res.ok) throw new Error("The dictionary isn't responding. Try again in a moment.");

  const entries = (await res.json()) as {
    word: string;
    phonetic?: string;
    phonetics?: { text?: string; audio?: string }[];
    meanings?: { partOfSpeech: string; definitions: { definition: string; example?: string }[] }[];
  }[];
  const first = entries[0];
  const phonetics = entries.flatMap((e) => e.phonetics ?? []);
  const meanings = entries
    .flatMap((e) => e.meanings ?? [])
    .map((m) => ({
      partOfSpeech: m.partOfSpeech,
      definitions: m.definitions.slice(0, 3).map(({ definition, example }) => ({ definition, example })),
    }))
    .slice(0, 4);
  const def: Definition = {
    word: first?.word ?? word,
    phonetic: first?.phonetic ?? phonetics.find((p) => p.text)?.text,
    audio: phonetics.find((p) => p.audio)?.audio || undefined,
    meanings,
  };
  writeCache(word, def);
  return def;
}

/** The first definition, short enough for a vocabulary list. */
export function shortDefinition(def: Definition | null) {
  const m = def?.meanings[0];
  const d = m?.definitions[0]?.definition;
  return d ? `${m.partOfSpeech}: ${d}` : undefined;
}
