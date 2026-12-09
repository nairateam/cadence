"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { getAudio, getBook, getSegMetas, onBooksChanged, segKey, updateBook } from "@/lib/db";
import { CHARS_PER_SEC, splitSentences, spokenIndexes } from "@/lib/text";
import { hasDeviceVoice, pickDeviceVoice } from "@/lib/deviceVoice";
import { getEnginePrefs, getSavedRate, saveRate } from "@/lib/prefs";
import { NARRATORS } from "@/lib/voices";
import type { Book, SegMeta } from "@/lib/types";
import { useConverter } from "./ConverterProvider";

export type SleepMode = "off" | 15 | 30 | 45 | 60 | "chapter";
const SLEEP_ORDER: SleepMode[] = ["off", 15, 30, 45, 60, "chapter"];

export interface PlayerState {
  bookId?: string;
  book?: Book;
  chapter: number;
  para: number;
  offset: number;
  segDuration: number;
  playing: boolean;
  /** the current paragraph hasn't been recorded yet; playback resumes when it is */
  waiting: boolean;
  /** a recorded book reaching an unrecorded part, read live by the phone voice meanwhile */
  fallback: boolean;
  ended: boolean;
  rate: number;
  sleep: SleepMode;
  sleepEndsAt?: number;
  metas: Record<string, SegMeta>;
}

interface TimelineItem {
  para: number;
  start: number;
  duration: number;
  known: boolean;
}

export interface PlayerApi {
  load(bookId: string, at?: { chapter: number; para: number; offset?: number }, autoplay?: boolean): Promise<void>;
  play(): void;
  pause(): void;
  toggle(): void;
  skip(seconds: number): void;
  seekChapter(seconds: number): void;
  nextChapter(): void;
  prevChapter(): void;
  setRate(rate: number): void;
  cycleSleep(): void;
  unload(): void;
  timeline(chapter?: number): { items: TimelineItem[]; total: number; elapsed: number };
}

interface ConverterHooks {
  start(bookId: string): void;
  prioritize(bookId: string, chapter: number, para: number): void;
}

const initial: PlayerState = {
  chapter: 0,
  para: 0,
  offset: 0,
  segDuration: 0,
  playing: false,
  waiting: false,
  fallback: false,
  ended: false,
  rate: 1,
  sleep: "off",
  metas: {},
};

function firstSpokenFrom(book: Book, chapter: number, para: number): { chapter: number; para: number } | null {
  for (let c = chapter; c < book.chapters.length; c++) {
    const idx = spokenIndexes(book.chapters[c], book.options).find((i) => c > chapter || i >= para);
    if (idx !== undefined) return { chapter: c, para: idx };
  }
  return null;
}

/** All playback logic lives here, outside React; the provider only mirrors its state. */
function createEngine(publish: (s: PlayerState) => void) {
  let converter: ConverterHooks | null = null;
  let st: PlayerState = { ...initial };
  let audio: HTMLAudioElement | null = null;
  let loadedKey: string | null = null;
  let objectUrl: string | null = null;
  let token = 0;
  let lastSave = 0;

  const emit = () => publish({ ...st });

  const savePosition = (force = false) => {
    if (!st.bookId) return;
    const now = Date.now();
    if (!force && now - lastSave < 5000) return;
    lastSave = now;
    const pos = { chapter: st.chapter, para: st.para, offset: isLive() || st.fallback ? st.offset : (audio?.currentTime ?? st.offset) };
    updateBook(st.bookId, (b) => {
      b.position = pos;
      b.lastOpenedAt = now;
    });
  };

  const updateMediaSession = () => {
    if (!st.book || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: st.book.chapters[st.chapter]?.title ?? st.book.title,
      artist: st.book.author || `Read by ${NARRATORS[st.book.options.voice].name}`,
      album: st.book.title,
    });
  };

  /** Books using the phone's own voice are spoken live with speechSynthesis instead of played from audio files. */
  const isLive = () => st.book?.options.engine === "device";

  const stopLive = () => {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  };

  // Offsets for live speech are in "seconds at 1x", estimated from characters, like the timeline.
  const speakLive = (chapter: number, para: number, offset: number, autoplay: boolean) => {
    const book = st.book;
    if (!book) return;
    const my = ++token;
    stopLive();
    const text = book.chapters[chapter].paras[para].text;
    const chapterChanged = chapter !== st.chapter;
    st = { ...st, chapter, para, offset, waiting: false, ended: false, playing: autoplay, segDuration: text.length / CHARS_PER_SEC };
    emit();
    if (chapterChanged) updateMediaSession();
    if (!autoplay) return;

    const sentences = splitSentences(text);
    let i = Math.max(0, sentences.findIndex((s) => s.end / CHARS_PER_SEC > offset));
    const voice = pickDeviceVoice();
    const next = () => {
      if (my !== token) return;
      if (i >= sentences.length) return advance();
      const sentence = sentences[i++];
      const u = new SpeechSynthesisUtterance(sentence.text);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.rate = st.rate;
      st.offset = sentence.start / CHARS_PER_SEC;
      emit();
      u.onboundary = (e) => {
        if (my !== token) return;
        st.offset = (sentence.start + e.charIndex) / CHARS_PER_SEC;
        emit();
      };
      u.onend = next;
      u.onerror = (e) => {
        if (my !== token || e.error === "interrupted" || e.error === "canceled") return;
        st.playing = false;
        emit();
      };
      speechSynthesis.speak(u);
    };
    next();
  };

  const timeline = (chapter = st.chapter) => {
    const items: TimelineItem[] = [];
    let total = 0;
    let elapsed = 0;
    const book = st.book;
    if (!book || !book.chapters[chapter]) return { items, total, elapsed };
    for (const p of spokenIndexes(book.chapters[chapter], book.options)) {
      const meta = st.metas[segKey(book.id, chapter, p)];
      const duration = meta?.duration ?? book.chapters[chapter].paras[p].text.length / CHARS_PER_SEC;
      if (chapter === st.chapter && p === st.para) elapsed = total + Math.min(st.offset, duration);
      items.push({ para: p, start: total, duration, known: Boolean(meta) });
      total += duration;
    }
    if (chapter === st.chapter && st.ended) elapsed = total;
    return { items, total, elapsed };
  };

  const openSeg = async (chapter: number, para: number, offset: number, autoplay: boolean) => {
    if (isLive()) return speakLive(chapter, para, offset, autoplay);
    const a = audio;
    const bookId = st.bookId;
    if (!bookId || !a) return;
    const my = ++token;
    stopLive();
    st.fallback = false;
    const key = segKey(bookId, chapter, para);
    const chapterChanged = chapter !== st.chapter;
    st = { ...st, chapter, para, offset, waiting: false, ended: false, segDuration: st.metas[key]?.duration ?? 0 };
    emit();
    if (chapterChanged) updateMediaSession();

    const blob = await getAudio(key);
    if (my !== token) return;
    if (!blob) {
      a.pause();
      a.removeAttribute("src");
      loadedKey = null;
      if (autoplay && getEnginePrefs().liveFallback && hasDeviceVoice()) {
        // Keep the story going in the phone's voice while the recording catches up just ahead.
        converter?.prioritize(bookId, chapter, para + 1);
        if (st.book && st.book.status !== "draft") converter?.start(bookId);
        st.fallback = true;
        return speakLive(chapter, para, offset, true);
      }
      st.waiting = autoplay;
      st.playing = false;
      converter?.prioritize(bookId, chapter, para);
      if (st.book && st.book.status !== "draft") converter?.start(bookId);
      emit();
      return;
    }
    const url = URL.createObjectURL(blob);
    a.src = url;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = url;
    loadedKey = key;
    a.defaultPlaybackRate = st.rate;
    a.playbackRate = st.rate;
    if (offset > 0) {
      await new Promise((r) => a.addEventListener("loadedmetadata", r, { once: true }));
      if (my !== token) return;
      a.currentTime = Math.max(0, Math.min(offset, (a.duration || offset) - 0.1));
    }
    if (autoplay) await a.play().catch(() => undefined);
    updateMediaSession();
  };

  const advance = () => {
    const book = st.book;
    if (!book) return;
    const next = firstSpokenFrom(book, st.chapter, st.para + 1);
    if (!next) {
      st.playing = false;
      st.ended = true;
      emit();
      savePosition(true);
      return;
    }
    if (st.sleep === "chapter" && next.chapter !== st.chapter) {
      st.sleep = "off";
      st.playing = false;
      openSeg(next.chapter, next.para, 0, false).then(() => savePosition(true));
      return;
    }
    openSeg(next.chapter, next.para, 0, true);
  };

  const api: PlayerApi = {
    async load(bookId, at, autoplay = false) {
      if (st.bookId === bookId && !at) {
        if (autoplay) api.play();
        return;
      }
      const book = await getBook(bookId);
      if (!book) return;
      if (st.bookId !== bookId) {
        token++;
        stopLive();
        audio?.pause();
        const metas = Object.fromEntries((await getSegMetas(bookId)).map((m) => [m.key, m]));
        st = { ...st, bookId, metas, sleep: "off", sleepEndsAt: undefined };
      }
      st.book = book;
      const want = at ?? book.position;
      const pos = firstSpokenFrom(book, want.chapter, want.para) ?? firstSpokenFrom(book, 0, 0);
      if (!pos) return;
      const offset = pos.chapter === want.chapter && pos.para === want.para ? (want.offset ?? 0) : 0;
      st.chapter = -1; // forces a media session refresh
      await openSeg(pos.chapter, pos.para, offset, autoplay);
      updateBook(bookId, (b) => {
        b.lastOpenedAt = Date.now();
      });
    },
    play() {
      if (!st.bookId || !audio) return;
      if (isLive() && !st.ended) return speakLive(st.chapter, st.para, st.offset, true);
      if (st.ended) {
        const start = st.book && firstSpokenFrom(st.book, 0, 0);
        if (start) openSeg(start.chapter, start.para, 0, true);
        return;
      }
      if (loadedKey === segKey(st.bookId, st.chapter, st.para)) audio.play().catch(() => undefined);
      else openSeg(st.chapter, st.para, st.offset, true);
    },
    pause() {
      if (isLive() || st.fallback) {
        token++;
        stopLive();
        st.playing = false;
      }
      audio?.pause();
      st.waiting = false;
      emit();
      savePosition(true);
    },
    toggle() {
      if (st.playing || st.waiting) api.pause();
      else api.play();
    },
    seekChapter(t) {
      const { items, total } = timeline();
      if (!items.length || !st.bookId) return;
      const target = Math.max(0, Math.min(t, total - 0.25));
      const item = items.find((i) => target < i.start + i.duration) ?? items[items.length - 1];
      const resume = st.playing || st.waiting;
      const offset = item.known || isLive() ? target - item.start : 0;
      if (item.para === st.para && loadedKey === segKey(st.bookId, st.chapter, st.para) && audio) {
        audio.currentTime = offset;
        st.offset = offset;
        emit();
        return;
      }
      openSeg(st.chapter, item.para, offset, resume);
    },
    skip(seconds) {
      const { total, elapsed } = timeline();
      const t = elapsed + seconds;
      if (t >= total) api.nextChapter();
      else api.seekChapter(Math.max(0, t));
    },
    nextChapter() {
      if (!st.book) return;
      const next = firstSpokenFrom(st.book, st.chapter + 1, 0);
      if (next) openSeg(next.chapter, next.para, 0, st.playing || st.waiting);
    },
    prevChapter() {
      const book = st.book;
      if (!book) return;
      const resume = st.playing || st.waiting;
      if (timeline().elapsed > 5 || st.chapter === 0) {
        const start = firstSpokenFrom(book, st.chapter, 0);
        if (start) openSeg(start.chapter, start.para, 0, resume);
        return;
      }
      for (let c = st.chapter - 1; c >= 0; c--) {
        const idx = spokenIndexes(book.chapters[c], book.options)[0];
        if (idx !== undefined) return void openSeg(c, idx, 0, resume);
      }
    },
    setRate(rate) {
      st.rate = rate;
      if ((isLive() || st.fallback) && st.playing) speakLive(st.chapter, st.para, st.offset, true);
      if (audio) {
        audio.playbackRate = rate;
        audio.defaultPlaybackRate = rate;
      }
      saveRate(rate);
      emit();
    },
    cycleSleep() {
      const next = SLEEP_ORDER[(SLEEP_ORDER.indexOf(st.sleep) + 1) % SLEEP_ORDER.length];
      st.sleep = next;
      st.sleepEndsAt = typeof next === "number" ? Date.now() + next * 60_000 : undefined;
      emit();
    },
    unload() {
      stopLive();
      audio?.pause();
      audio?.removeAttribute("src");
      loadedKey = null;
      token++;
      st = { ...initial, rate: st.rate };
      emit();
    },
    timeline,
  };

  return {
    api,
    setConverter(c: ConverterHooks) {
      converter = c;
    },
    attach(a: HTMLAudioElement) {
      audio = a;
      st.rate = getSavedRate();
      emit();
      const onTime = () => {
        st.offset = a.currentTime;
        if (st.playing) savePosition();
        emit();
      };
      const onPlay = () => {
        st.playing = true;
        st.waiting = false;
        emit();
      };
      const onPause = () => {
        if (a.ended) return; // advance() decides what happens next
        st.playing = false;
        emit();
      };
      const onMeta = () => {
        st.segDuration = a.duration;
        emit();
      };
      a.addEventListener("timeupdate", onTime);
      a.addEventListener("play", onPlay);
      a.addEventListener("pause", onPause);
      a.addEventListener("ended", advance);
      a.addEventListener("loadedmetadata", onMeta);
      return () => {
        a.pause();
        a.removeEventListener("timeupdate", onTime);
        a.removeEventListener("play", onPlay);
        a.removeEventListener("pause", onPause);
        a.removeEventListener("ended", advance);
        a.removeEventListener("loadedmetadata", onMeta);
      };
    },
    onSegment(meta: SegMeta) {
      if (meta.bookId !== st.bookId) return;
      st.metas = { ...st.metas, [meta.key]: meta };
      if (st.waiting && meta.key === segKey(st.bookId, st.chapter, st.para)) openSeg(st.chapter, st.para, 0, true);
      else emit();
    },
    async refreshBook() {
      const id = st.bookId;
      if (!id) return;
      const b = await getBook(id);
      if (b && st.bookId === id) {
        st.book = b;
        emit();
      }
    },
    flush() {
      if (st.playing || st.waiting) savePosition(true);
    },
    checkSleep() {
      if (st.sleepEndsAt && Date.now() >= st.sleepEndsAt) {
        st.sleep = "off";
        st.sleepEndsAt = undefined;
        api.pause();
      }
    },
  };
}

const Ctx = createContext<(PlayerState & PlayerApi) | null>(null);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const converter = useConverter();
  const [snap, setSnap] = useState<PlayerState>(initial);
  const [engine] = useState(() => createEngine(setSnap));

  useEffect(() => engine.setConverter(converter), [engine, converter]);

  useEffect(() => {
    const a = new Audio();
    a.preload = "auto";
    return engine.attach(a);
  }, [engine]);

  useEffect(() => converter.onSegment(engine.onSegment), [converter, engine]);
  useEffect(() => onBooksChanged(engine.refreshBook), [engine]);

  // Save the listening position when the tab is hidden or closed.
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && engine.flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", engine.flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", engine.flush);
    };
  }, [engine]);

  useEffect(() => {
    const t = setInterval(engine.checkSleep, 1000);
    return () => clearInterval(t);
  }, [engine]);

  // Lock screen and headphone controls.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const { api } = engine;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => api.play()],
      ["pause", () => api.pause()],
      ["seekbackward", () => api.skip(-15)],
      ["seekforward", () => api.skip(15)],
      ["previoustrack", () => api.prevChapter()],
      ["nexttrack", () => api.nextChapter()],
    ];
    for (const [action, fn] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // action not supported by this browser
      }
    }
  }, [engine]);

  return <Ctx.Provider value={{ ...snap, ...engine.api }}>{children}</Ctx.Provider>;
}

export function usePlayer() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePlayer must be used inside PlayerProvider");
  return ctx;
}
