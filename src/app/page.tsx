"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, BookOpen, CircleAlert, FileUp, Headphones, Play, Search, Trash2, X, WifiOff } from "lucide-react";
import { useBooks, useOnline } from "@/lib/hooks";
import { deleteBook, putBook } from "@/lib/db";
import { NoTextError, parsePdf } from "@/lib/pdf";
import { bookProgress, newBook } from "@/lib/books";
import { estimateSeconds, fmtDuration, greeting } from "@/lib/text";
import type { Book } from "@/lib/types";
import { usePlayer } from "@/components/PlayerProvider";
import { useConverter } from "@/components/ConverterProvider";
import { Cover, EqIcon, IconButton, ProgressBar, Spinner, TabBar, cx } from "@/components/ui";
import { GoalCard } from "@/components/GoalCard";

function timeLeft(book: Book) {
  const total = book.status === "ready" && book.durationSec ? book.durationSec : estimateSeconds(book.chapters, book.options);
  return total * (1 - bookProgress(book));
}

export default function LibraryPage() {
  const books = useBooks();
  const online = useOnline();
  const router = useRouter();
  const player = usePlayer();
  const converter = useConverter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState<{ name: string; page: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [sort, setSort] = useState<"recent" | "title">("recent");
  const [editing, setEditing] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const sorted = useMemo(() => {
    const list = [...(books ?? [])];
    list.sort((a, b) =>
      sort === "title" ? a.title.localeCompare(b.title) : (b.lastOpenedAt ?? b.createdAt) - (a.lastOpenedAt ?? a.createdAt),
    );
    const q = query?.trim().toLowerCase();
    return q ? list.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q)) : list;
  }, [books, sort, query]);

  const current = useMemo(
    () =>
      [...(books ?? [])]
        .filter((b) => b.status !== "draft" || b.readPosition)
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0],
    [books],
  );

  async function onFile(file?: File | null) {
    if (!file) return;
    setError(null);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Please choose a PDF file.");
      return;
    }
    setParsing({ name: file.name, page: 0, total: 0 });
    try {
      const parsed = await parsePdf(file, (page, total) => setParsing({ name: file.name, page, total }));
      const book = newBook(parsed, file.name);
      await putBook(book);
      router.push(`/setup?id=${book.id}`);
    } catch (e) {
      console.error(e);
      setError(
        e instanceof NoTextError
          ? e.message
          : "We couldn't open that PDF. It may be password-protected or damaged.",
      );
      setParsing(null);
    }
  }

  // A PDF shared into the installed app from another app (see public/sw.js).
  const onFileRef = useRef(onFile);
  useEffect(() => {
    onFileRef.current = onFile;
  });
  useEffect(() => {
    if (!window.location.search.includes("shared=1") || !("caches" in window)) return;
    (async () => {
      const cache = await caches.open("cadence-share");
      const res = await cache.match("/shared-pdf");
      await cache.delete("/shared-pdf");
      window.history.replaceState(null, "", "/");
      if (!res) return;
      const name = decodeURIComponent(res.headers.get("X-Filename") ?? "Shared.pdf");
      onFileRef.current(new File([await res.blob()], name, { type: "application/pdf" }));
    })();
  }, []);

  async function remove(book: Book) {
    if (!confirm(`Remove “${book.title}” and its audio from this device?`)) return;
    converter.stop(book.id);
    if (player.bookId === book.id) player.unload();
    await deleteBook(book.id);
  }

  return (
    <main className="pt-safe pb-32">
      <div className="flex flex-col gap-7 px-5 pt-2">
        <header className="flex items-end justify-between gap-3">
          <div>
            {/* Depends on the time of day, so it differs from the copy saved at build time. */}
            <p className="text-[13px] text-ink-2" suppressHydrationWarning>
              {greeting()}
            </p>
            <h1 className="font-serif text-[34px] leading-tight font-semibold tracking-[-0.02em]">Library</h1>
          </div>
          <IconButton icon={query === null ? Search : X} label="Search" onClick={() => setQuery(query === null ? "" : null)} />
        </header>

        {!online && (
          <p className="fade-up -mt-3 flex items-center gap-2 rounded-2xl bg-well px-3.5 py-2.5 text-[13px] leading-snug text-ink-2">
            <WifiOff size={15} className="shrink-0" />
            You’re offline. Your books, notes and recorded audio all still work.
          </p>
        )}

        {query === null && <GoalCard />}

        {query !== null && (
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your books"
            className="fade-up -mt-3 h-12 rounded-2xl border border-line bg-surface px-4 text-[15px] outline-none focus:border-accent"
          />
        )}

        <section
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            onFile(e.dataTransfer.files?.[0]);
          }}
          className={cx(
            "relative flex flex-col gap-[18px] overflow-hidden rounded-[22px] bg-night p-[22px] transition-transform",
            dragOver && "scale-[1.02] ring-2 ring-amber",
          )}
        >
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold tracking-[0.13em] text-amber">NEW AUDIOBOOK</span>
            <h2 className="max-w-[260px] font-serif text-[23px] leading-[1.2] font-medium text-paper">
              Turn any PDF into a book you can hear.
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={!!parsing}
              className="press flex items-center gap-2 rounded-full bg-paper px-[18px] py-3 text-sm font-semibold text-ink"
            >
              {parsing ? <Spinner size={15} /> : <FileUp size={16} />}
              {parsing ? "Reading PDF…" : "Choose PDF"}
            </button>
            <span className="text-xs text-ink-3">or drop it here</span>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {parsing && (
            <div className="fade-up flex flex-col gap-2">
              <ProgressBar value={parsing.total ? parsing.page / parsing.total : 0.05} color="bg-amber" track="bg-white/10" />
              <p className="truncate text-xs text-ink-3">
                {parsing.total ? `Reading page ${parsing.page} of ${parsing.total}` : "Opening"} · {parsing.name}
              </p>
            </div>
          )}
        </section>

        {error && (
          <div className="fade-up -mt-3 flex gap-2.5 rounded-2xl bg-clay-soft p-3.5 text-[13px] leading-snug text-clay">
            <CircleAlert size={17} className="mt-px shrink-0" />
            {error}
          </div>
        )}

        {current && !query && (
          <section className="fade-up flex flex-col gap-3.5">
            <h3 className="text-[13px] font-semibold text-ink-2">Pick up where you left off</h3>
            <div className="flex flex-col gap-[18px] rounded-[22px] border border-line bg-surface p-[18px]">
              <Link href={`/read?id=${current.id}`} className="flex items-center gap-4">
                <Cover title={current.title} author={current.author} color={current.color} w={78} />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <p className="line-clamp-2 font-serif text-[19px] leading-tight font-semibold">{current.title}</p>
                  <p className="line-clamp-2 text-xs leading-snug text-ink-2">
                    Ch. {current.position.chapter + 1} — {current.chapters[current.position.chapter]?.title}
                  </p>
                  <div className="flex items-center gap-2 pt-1.5">
                    <ProgressBar value={bookProgress(current)} color="bg-accent" height={4} />
                    <span className="shrink-0 text-[11px] font-medium text-ink-2">{fmtDuration(timeLeft(current))} left</span>
                  </div>
                </div>
              </Link>
              <div className="flex gap-2.5">
                <Link
                  href={`/read?id=${current.id}`}
                  className="press flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full border border-line bg-paper text-sm font-semibold"
                >
                  <BookOpen size={17} /> Read
                </Link>
                <Link
                  href={current.status === "draft" ? `/setup?id=${current.id}` : `/listen?id=${current.id}`}
                  className="press flex h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-ink text-sm font-semibold text-paper"
                >
                  {player.bookId === current.id && player.playing ? <EqIcon /> : <Headphones size={17} />}
                  {player.bookId === current.id && player.playing ? "Playing" : "Listen"}
                </Link>
              </div>
            </div>
          </section>
        )}

        <section className="flex flex-col">
          <div className="flex items-center justify-between pb-1">
            <h3 className="text-[13px] font-semibold text-ink-2">Your books</h3>
            {!!books?.length && (
              <div className="flex gap-4 text-[13px] font-medium text-accent">
                <button type="button" onClick={() => setSort(sort === "recent" ? "title" : "recent")}>
                  {sort === "recent" ? "Recent" : "A–Z"}
                </button>
                <button type="button" onClick={() => setEditing(!editing)}>
                  {editing ? "Done" : "Edit"}
                </button>
              </div>
            )}
          </div>

          {books && !books.length && (
            <p className="py-6 text-sm leading-relaxed text-ink-2">
              Your library is empty. Choose a PDF above — reports, papers, books — and Cadence will turn it into
              something you can read or hear.
            </p>
          )}
          {books && books.length > 0 && !sorted.length && <p className="py-6 text-sm text-ink-2">No books match “{query}”.</p>}

          {sorted.map((b) => (
            <BookRow key={b.id} book={b} editing={editing} onRemove={() => remove(b)} />
          ))}
        </section>
      </div>
      <TabBar />
    </main>
  );
}

function BookRow({ book, editing, onRemove }: { book: Book; editing: boolean; onRemove: () => void }) {
  const router = useRouter();
  const player = usePlayer();
  const converting = book.status === "converting";
  const audioFrac = book.audioTotal ? book.audioDone / book.audioTotal : 0;
  const progress = converting ? audioFrac : bookProgress(book);
  const isPlaying = player.bookId === book.id && player.playing;

  let meta = `${book.author ? `${book.author} · ` : ""}${fmtDuration(book.durationSec || estimateSeconds(book.chapters, book.options))}`;
  if (book.status === "draft") meta = `${book.stats.pages} pages · not recorded yet`;
  if (converting) meta = `Recording · ${book.audioDone} of ${book.audioTotal} parts`;
  if (book.status === "error") meta = "Recording paused — tap to retry";

  const action = () => {
    if (book.status === "draft") return router.push(`/setup?id=${book.id}`);
    if (converting || book.status === "error") return router.push(`/converting?id=${book.id}`);
    if (isPlaying) return player.pause();
    player.load(book.id, undefined, true);
    router.push(`/listen?id=${book.id}`);
  };

  return (
    <div className="flex items-center gap-3.5 py-3">
      <Link href={`/read?id=${book.id}`} className="flex min-w-0 flex-1 items-center gap-3.5">
        <Cover title={book.title} color={book.color} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate font-serif text-base font-semibold">{book.title}</p>
          <p className={cx("truncate text-xs", converting || book.status === "error" ? "text-clay" : "text-ink-2")}>{meta}</p>
          <div className="flex items-center gap-2 pt-1.5">
            <ProgressBar value={progress} color={converting ? "bg-clay" : "bg-ink"} />
            <span className="w-8 shrink-0 text-right text-[11px] font-medium text-ink-2">
              {progress > 0 ? `${Math.round(progress * 100)}%` : "New"}
            </span>
          </div>
        </div>
      </Link>
      {editing ? (
        <IconButton icon={Trash2} label={`Remove ${book.title}`} onClick={onRemove} size={36} />
      ) : (
        <button
          type="button"
          onClick={action}
          aria-label={book.status === "draft" ? "Set up audio" : isPlaying ? "Pause" : "Play"}
          className="press grid size-9 shrink-0 place-items-center rounded-full border border-line"
        >
          {converting ? (
            <Spinner size={14} className="text-clay" />
          ) : book.status === "error" ? (
            <CircleAlert size={15} className="text-clay" />
          ) : book.status === "draft" ? (
            <AudioLines size={15} />
          ) : isPlaying ? (
            <EqIcon />
          ) : (
            <Play size={14} className="translate-x-px" fill="currentColor" />
          )}
        </button>
      )}
    </div>
  );
}
