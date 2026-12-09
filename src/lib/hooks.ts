"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getBook, getBooks, onBooksChanged } from "./db";
import type { Book } from "./types";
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

/** True when narration can be recorded (an OpenAI key is saved on this device). */
export function useVoiceReady() {
  return Boolean(useApiKey()) || TTS_MOCK;
}
