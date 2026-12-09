"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getBook, getBooks, getSegMetas, putSegment, segKey, updateBook } from "@/lib/db";
import { applyPronunciations, spokenIndexes } from "@/lib/text";
import { engineOf, synthesize, TtsError } from "@/lib/voices";
import { getDictionary } from "@/lib/prefs";
import type { Book, SegMeta } from "@/lib/types";

/** Parallel requests per engine: the API handles several at once; on-device work is one at a time. */
const CONCURRENCY = { openai: 3, kokoro: 1, device: 0 } as const;
const MAX_ATTEMPTS = 5;

interface Task {
  chapter: number;
  para: number;
  key: string;
}

interface Job {
  bookId: string;
  queue: Task[];
  inflight: Set<string>;
  done: number;
  total: number;
  hint?: { chapter: number; para: number };
  stopped: boolean;
  error?: string;
  /** recent completion timestamps, for the time-left estimate */
  stamps: number[];
  notify: boolean;
}

export interface JobProgress {
  done: number;
  total: number;
  running: boolean;
  error?: string;
  current?: { chapter: number; para: number };
  secondsLeft?: number;
}

interface ConverterApi {
  start(bookId: string): Promise<void>;
  stop(bookId: string): void;
  progress(bookId: string): JobProgress | undefined;
  prioritize(bookId: string, chapter: number, para: number): void;
  setNotify(bookId: string, on: boolean): void;
  onSegment(fn: (meta: SegMeta) => void): () => void;
}

const Ctx = createContext<ConverterApi | null>(null);

let audioCtx: AudioContext | null = null;

async function analyze(blob: Blob): Promise<{ duration: number; peaks: number[] }> {
  try {
    audioCtx ??= new AudioContext();
    const buf = await audioCtx.decodeAudioData(await blob.arrayBuffer());
    const data = buf.getChannelData(0);
    const step = Math.max(1, Math.floor(buf.sampleRate / 4));
    const peaks: number[] = [];
    for (let i = 0; i < data.length; i += step) {
      let max = 0;
      for (let j = i; j < Math.min(i + step, data.length); j += 16) max = Math.max(max, Math.abs(data[j]));
      peaks.push(Math.round(Math.min(1, max) * 100));
    }
    return { duration: buf.duration, peaks };
  } catch {
    const url = URL.createObjectURL(blob);
    const duration = await new Promise<number>((resolve) => {
      const a = new Audio();
      a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => resolve(0);
      a.src = url;
    });
    URL.revokeObjectURL(url);
    return { duration, peaks: [] };
  }
}

const order = (c: number, p: number) => c * 1_000_000 + p;

export function ConverterProvider({ children }: { children: React.ReactNode }) {
  const jobs = useRef(new Map<string, Job>());
  const segListeners = useRef(new Set<(m: SegMeta) => void>());
  const starting = useRef(new Set<string>());
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const pick = (job: Job): Task | undefined => {
    let idx = -1;
    if (job.hint) {
      const h = order(job.hint.chapter, job.hint.para);
      idx = job.queue.findIndex((t) => order(t.chapter, t.para) >= h);
    }
    if (idx === -1) idx = 0;
    return job.queue.splice(idx, 1)[0];
  };

  const convertOne = useCallback(
    async (job: Job, book: Book, task: Task) => {
      const para = book.chapters[task.chapter].paras[task.para];
      const input = applyPronunciations(para.text, { ...getDictionary(), ...book.pronunciations });
      let attempt = 0;
      for (;;) {
        try {
          const speech = await synthesize(input, book.options, para.kind);
          const blob = speech.blob;
          const { duration, peaks } =
            speech.duration !== undefined ? { duration: speech.duration, peaks: speech.peaks ?? [] } : await analyze(blob);
          const meta: SegMeta = { key: task.key, bookId: book.id, chapter: task.chapter, para: task.para, duration, peaks };
          if (job.stopped) return;
          await putSegment(meta, blob);
          job.done++;
          job.stamps.push(Date.now());
          if (job.stamps.length > 12) job.stamps.shift();
          await updateBook(book.id, (b) => {
            b.audioDone = job.done;
            b.durationSec += duration;
          });
          segListeners.current.forEach((fn) => fn(meta));
          bump();
          return;
        } catch (e) {
          attempt++;
          const fatal = e instanceof TtsError ? e.fatal : false;
          if (fatal || attempt >= MAX_ATTEMPTS) throw e;
          await new Promise((r) => setTimeout(r, 1500 * 2 ** (attempt - 1)));
          if (job.stopped) return;
        }
      }
    },
    [bump],
  );

  const start = useCallback(
    async (bookId: string) => {
      const existing = jobs.current.get(bookId);
      if (existing && !existing.stopped && !existing.error) return;
      if (starting.current.has(bookId)) return;
      starting.current.add(bookId);
      let book: Book | undefined;
      let have: Set<string>;
      try {
        book = await getBook(bookId);
        if (!book || engineOf(book.options) === "device") return;
        have = new Set((await getSegMetas(bookId)).map((m) => m.key));
      } finally {
        starting.current.delete(bookId);
      }
      const all: Task[] = [];
      book.chapters.forEach((c, ci) => {
        for (const pi of spokenIndexes(c, book.options)) all.push({ chapter: ci, para: pi, key: segKey(bookId, ci, pi) });
      });
      const job: Job = {
        bookId,
        queue: all.filter((t) => !have.has(t.key)),
        inflight: new Set(),
        done: all.length - all.filter((t) => !have.has(t.key)).length,
        total: all.length,
        hint: existing?.hint,
        stopped: false,
        stamps: [],
        notify: existing?.notify ?? false,
      };
      jobs.current.set(bookId, job);
      await updateBook(bookId, (b) => {
        b.status = job.queue.length ? "converting" : "ready";
        b.errorMessage = undefined;
        b.audioTotal = job.total;
        b.audioDone = job.done;
      });
      bump();
      if (!job.queue.length) return;

      const worker = async () => {
        while (!job.stopped && !job.error) {
          const task = pick(job);
          if (!task) return;
          job.inflight.add(task.key);
          bump();
          try {
            await convertOne(job, book, task);
          } catch (e) {
            job.error = e instanceof Error ? e.message : "Something went wrong while recording.";
            job.queue.unshift(task);
          } finally {
            job.inflight.delete(task.key);
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY[engineOf(book.options)] }, worker));

      if (job.stopped) return;
      if (job.error) {
        await updateBook(bookId, (b) => {
          b.status = "error";
          b.errorMessage = job.error;
        });
      } else if (job.done >= job.total) {
        await updateBook(bookId, (b) => {
          b.status = "ready";
        });
        if (job.notify && typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification("Your audiobook is ready", { body: book.title, icon: "/icon.svg" });
        }
      }
      bump();
    },
    [bump, convertOne],
  );

  const api = useMemo<ConverterApi>(
    () => ({
      start,
      stop(bookId) {
        const job = jobs.current.get(bookId);
        if (job) job.stopped = true;
        jobs.current.delete(bookId);
        bump();
      },
      progress(bookId) {
        const job = jobs.current.get(bookId);
        if (!job) return undefined;
        const running = !job.stopped && !job.error && job.done < job.total;
        let secondsLeft: number | undefined;
        if (job.stamps.length >= 3) {
          const per = (job.stamps[job.stamps.length - 1] - job.stamps[0]) / (job.stamps.length - 1) / 1000;
          secondsLeft = per * (job.total - job.done);
        }
        const firstInflight = [...job.inflight][0];
        const [, c, p] = firstInflight?.split(":") ?? [];
        return {
          done: job.done,
          total: job.total,
          running,
          error: job.error,
          current: firstInflight ? { chapter: Number(c), para: Number(p) } : undefined,
          secondsLeft,
        };
      },
      prioritize(bookId, chapter, para) {
        const job = jobs.current.get(bookId);
        if (job) job.hint = { chapter, para };
      },
      setNotify(bookId, on) {
        const job = jobs.current.get(bookId);
        if (job) job.notify = on;
        bump();
      },
      onSegment(fn) {
        segListeners.current.add(fn);
        return () => {
          segListeners.current.delete(fn);
        };
      },
    }),
    // a fresh object on every bump so consumers re-render with new progress
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [start, bump, version],
  );

  // Pick up recordings that were interrupted by a reload.
  useEffect(() => {
    getBooks().then((books) => books.filter((b) => b.status === "converting").forEach((b) => start(b.id)));
  }, [start]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useConverter() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useConverter must be used inside ConverterProvider");
  return ctx;
}
