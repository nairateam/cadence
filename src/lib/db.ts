import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Book, SegMeta } from "./types";

interface CadenceDB extends DBSchema {
  books: { key: string; value: Book };
  segmeta: { key: string; value: SegMeta; indexes: { bookId: string } };
  audio: { key: string; value: { key: string; bookId: string; blob: Blob }; indexes: { bookId: string } };
  samples: { key: string; value: { key: string; blob: Blob } };
}

let dbPromise: Promise<IDBPDatabase<CadenceDB>> | null = null;

export function db() {
  if (!dbPromise) {
    dbPromise = openDB<CadenceDB>("cadence", 1, {
      upgrade(d) {
        d.createObjectStore("books", { keyPath: "id" });
        d.createObjectStore("segmeta", { keyPath: "key" }).createIndex("bookId", "bookId");
        d.createObjectStore("audio", { keyPath: "key" }).createIndex("bookId", "bookId");
        d.createObjectStore("samples", { keyPath: "key" });
      },
    });
  }
  return dbPromise;
}

export const segKey = (bookId: string, chapter: number, para: number) => `${bookId}:${chapter}:${para}`;

const listeners = new Set<() => void>();
export function onBooksChanged(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function emitBooks() {
  listeners.forEach((fn) => fn());
}

export async function getBooks() {
  return (await db()).getAll("books");
}

export async function getBook(id: string) {
  return (await db()).get("books", id);
}

export async function putBook(book: Book) {
  book.updatedAt = Date.now();
  await (await db()).put("books", book);
  emitBooks();
}

export async function updateBook(id: string, fn: (b: Book) => void) {
  const d = await db();
  const tx = d.transaction("books", "readwrite");
  const book = await tx.store.get(id);
  if (!book) {
    await tx.done;
    return undefined;
  }
  fn(book);
  book.updatedAt = Date.now();
  await tx.store.put(book);
  await tx.done;
  emitBooks();
  return book;
}

export async function clearAudio(bookId: string) {
  const d = await db();
  const tx = d.transaction(["segmeta", "audio"], "readwrite");
  const metaKeys = await tx.objectStore("segmeta").index("bookId").getAllKeys(bookId);
  const audioKeys = await tx.objectStore("audio").index("bookId").getAllKeys(bookId);
  await Promise.all([
    ...metaKeys.map((k) => tx.objectStore("segmeta").delete(k)),
    ...audioKeys.map((k) => tx.objectStore("audio").delete(k)),
  ]);
  await tx.done;
}

export async function deleteBook(id: string) {
  await clearAudio(id);
  await (await db()).delete("books", id);
  emitBooks();
}

export async function deleteEverything() {
  const d = await db();
  await Promise.all([d.clear("books"), d.clear("segmeta"), d.clear("audio"), d.clear("samples")]);
  emitBooks();
}

export async function getSegMetas(bookId: string) {
  return (await db()).getAllFromIndex("segmeta", "bookId", bookId);
}

export async function putSegment(meta: SegMeta, blob: Blob) {
  const d = await db();
  const tx = d.transaction(["segmeta", "audio"], "readwrite");
  await Promise.all([
    tx.objectStore("audio").put({ key: meta.key, bookId: meta.bookId, blob }),
    tx.objectStore("segmeta").put(meta),
  ]);
  await tx.done;
}

export async function getAudio(key: string) {
  return (await (await db()).get("audio", key))?.blob;
}

export async function getSample(key: string) {
  return (await (await db()).get("samples", key))?.blob;
}

export async function putSample(key: string, blob: Blob) {
  await (await db()).put("samples", { key, blob });
}

export async function storageEstimate() {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  return navigator.storage.estimate();
}
