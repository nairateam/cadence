"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { getBook, getBooks, onBooksChanged } from "./db";
import type { Book, Engine } from "./types";
import { hasDeviceVoice } from "./deviceVoice";
import { useApiKey } from "./prefs";
import { TTS_MOCK } from "./voices";

export function useBooks() {
  const [books, setBooks] = useState<Book[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => getBooks().then((b) => alive && setBooks(b));
    load();
    const off = onBooksChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return books;
}

/** undefined while loading, null when the book doesn't exist. */
export function useBook(id: string | undefined) {
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const load = () => getBook(id).then((b) => alive && setBook(b ?? null));
    load();
    const off = onBooksChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, [id]);
  return id ? book : null;
}

/** The book id from the `?id=` query string. */
export function useBookId() {
  return useSearchParams().get("id") ?? "";
}

/** True when the given engine can narrate on this device. */
export function useVoiceReady(engine: Engine = "openai") {
  const key = useApiKey();
  if (engine === "kokoro") return true;
  if (engine === "device") return hasDeviceVoice();
  return Boolean(key) || TTS_MOCK;
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/** Whether the device reports a network connection. */
export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}
