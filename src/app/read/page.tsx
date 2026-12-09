"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Type,
} from "lucide-react";
import { useBook, useBookId } from "@/lib/hooks";
import { updateBook } from "@/lib/db";
import { READER_FONTS, READER_THEMES, useReaderPrefs, type ReaderFont, type ReaderTheme } from "@/lib/prefs";
import { chapterLabel, CHARS_PER_SEC, fmtClock, fmtDuration, fmtRate, isSpoken, sentenceAt, splitSentences } from "@/lib/text";
import { NARRATORS, engineOf } from "@/lib/voices";
import type { Book, Para } from "@/lib/types";
import { usePlayer, type PlayerState } from "@/components/PlayerProvider";
import { EqIcon, ProgressBar, Sheet, Spinner, Switch, cx } from "@/components/ui";
import { NotFound } from "@/components/NotFound";

export default function ReaderPage() {
  const id = useBookId();
  const book = useBook(id);
  const [prefs] = useReaderPrefs();
  if (book === null) return <NotFound />;
  if (!book) return <div className="min-h-dvh" style={{ background: READER_THEMES[prefs.theme].bg }} />;
  return <Reader book={book} />;
}

interface View {
  chapter: number;
  /** paragraph to bring into view; -1 = top of the chapter */
  scrollTo: number;
  nonce: number;
}

/** Deep link (?c=&p=), else wherever the narrator is, else the saved reading position. */
function initialView(book: Book, player: PlayerState): View {
  const q = new URLSearchParams(window.location.search);
  const last = book.chapters.length - 1;
  if (q.has("c")) return { chapter: Math.min(last, Number(q.get("c")) || 0), scrollTo: Number(q.get("p") ?? 0), nonce: 0 };
  if (player.bookId === book.id) return { chapter: player.chapter, scrollTo: player.para, nonce: 0 };
  const pos = book.readPosition ?? book.position;
  return { chapter: Math.min(last, pos.chapter), scrollTo: pos.para, nonce: 0 };
}

function Reader({ book }: { book: Book }) {
  const router = useRouter();
  const player = usePlayer();
  const [prefs, setPrefs] = useReaderPrefs();
  const theme = READER_THEMES[prefs.theme];
  const [view, setView] = useState(() => initialView(book, player));
  const chapter = view.chapter;
  const [sheet, setSheet] = useState<"settings" | "chapters" | null>(null);
  const [tapped, setTapped] = useState<number | null>(null);
  const [topPara, setTopPara] = useState(0);
  const lastUserScroll = useRef(0);

  const listeningHere = player.bookId === book.id;
  const activePara = listeningHere && player.chapter === chapter ? player.para : null;

  // Follow the narrator into the next chapter.
  const [seenChapter, setSeenChapter] = useState(player.chapter);
  if (seenChapter !== player.chapter) {
    setSeenChapter(player.chapter);
    if (prefs.follow && listeningHere && (player.playing || player.waiting) && player.chapter !== chapter) {
      setView((v) => ({ chapter: player.chapter, scrollTo: player.para, nonce: v.nonce + 1 }));
    }
  }

  useEffect(() => {
    updateBook(book.id, (b) => {
      b.lastOpenedAt = Date.now();
    });
  }, [book.id]);

  useLayoutEffect(() => {
    const el = view.scrollTo > 0 ? document.getElementById(`p-${view.scrollTo}`) : null;
    window.scrollTo({ top: el ? el.getBoundingClientRect().top + window.scrollY - 120 : 0 });
  }, [view]);

  // Keep the paragraph being read comfortably on screen.
  useEffect(() => {
    if (!prefs.follow || activePara === null || !player.playing) return;
    if (Date.now() - lastUserScroll.current < 4000) return;
    const el = document.getElementById(`p-${activePara}`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 90 || r.bottom > window.innerHeight - 190) {
      window.scrollTo({ top: r.top + window.scrollY - window.innerHeight * 0.3, behavior: "smooth" });
    }
  }, [activePara, prefs.follow, player.playing]);

  // Track the paragraph at the top of the screen to save the reading position.
  useEffect(() => {
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      let top = 0;
      for (const el of document.querySelectorAll<HTMLElement>("[data-para]")) {
        if (el.getBoundingClientRect().bottom > 100) {
          top = Number(el.dataset.para);
          break;
        }
      }
      setTopPara(top);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        updateBook(book.id, (b) => {
          b.readPosition = { chapter, para: top };
        });
      }, 800);
    };
    const markUser = () => (lastUserScroll.current = Date.now());
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", markUser, { passive: true });
    window.addEventListener("touchmove", markUser, { passive: true });
    return () => {
      clearTimeout(saveTimer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", markUser);
      window.removeEventListener("touchmove", markUser);
    };
  }, [chapter, book.id]);

  const goChapter = (c: number) => {
    setView((v) => ({ chapter: c, scrollTo: -1, nonce: v.nonce + 1 }));
    setTapped(null);
    setSheet(null);
  };

  const ch = book.chapters[chapter];
  const remainingSec = useMemo(() => {
    let chars = 0;
    ch.paras.forEach((p, i) => {
      if (i >= (activePara ?? topPara)) chars += p.text.length;
    });
    return chars / (listeningHere ? CHARS_PER_SEC : 17);
  }, [ch, activePara, topPara, listeningHere]);

  const bookmarked = book.bookmarks.some((b) => b.chapter === chapter && b.para === topPara);
  const toggleBookmark = () =>
    updateBook(book.id, (b) => {
      const i = b.bookmarks.findIndex((x) => x.chapter === chapter && x.para === topPara);
      if (i >= 0) b.bookmarks.splice(i, 1);
      else b.bookmarks.push({ chapter, para: topPara, createdAt: Date.now() });
    });

  const fraction = player.segDuration ? player.offset / player.segDuration : 0;
  const hasAudio = book.status !== "draft";
  const firstIsTitle = ch.paras[0]?.kind === "title";
  const night = prefs.theme === "night";

  return (
    <main
      className={cx("min-h-dvh transition-colors duration-500", night && "theme-night")}
      style={{ background: theme.bg, color: theme.fg }}
    >
      <header
        className="pt-safe sticky top-0 z-30 flex items-center justify-between px-5 pb-2 backdrop-blur-xl"
        style={{ background: `color-mix(in srgb, ${theme.bg} 85%, transparent)` }}
      >
        <HeaderBtn label="Close" onClick={() => router.push("/")}>
          <ChevronDown size={20} />
        </HeaderBtn>
        <button type="button" onClick={() => setSheet("chapters")} className="flex min-w-0 flex-col items-center px-2">
          <span className="max-w-[200px] truncate text-[13px] font-semibold">{book.title}</span>
          <span className="text-[11px]" style={{ color: theme.faint }}>
            Chapter {chapter + 1} of {book.chapters.length}
          </span>
        </button>
        <div className="flex">
          <HeaderBtn label={bookmarked ? "Remove bookmark" : "Bookmark"} onClick={toggleBookmark}>
            {bookmarked ? <BookmarkCheck size={20} className="text-accent" fill="currentColor" /> : <Bookmark size={20} />}
          </HeaderBtn>
          <HeaderBtn label="Text settings" onClick={() => setSheet("settings")} active={sheet === "settings"}>
            <Type size={20} />
          </HeaderBtn>
        </div>
      </header>

      <article
        key={chapter}
        className="reader-text fade-up flex flex-col px-7 pt-7 pb-56"
        style={{ fontFamily: READER_FONTS[prefs.font].css, fontSize: prefs.size, lineHeight: 1.62, gap: prefs.size * 1.1 }}
      >
        <div className="flex flex-col gap-2.5 pb-2" style={{ fontSize: 16 }}>
          <span className="font-sans text-[11px] font-semibold tracking-[0.18em] text-accent uppercase" style={night ? { color: "var(--color-amber)" } : undefined}>
            {chapterLabel(chapter + 1)}
          </span>
          <h1
            id={firstIsTitle ? "p-0" : undefined}
            data-para={firstIsTitle ? 0 : undefined}
            className={cx("text-[30px] leading-[1.15] font-medium tracking-[-0.02em] transition-colors", activePara === 0 && firstIsTitle && "text-accent")}
          >
            {ch.title}
          </h1>
        </div>
        {ch.paras.map((p, i) =>
          p.kind === "title" && i === 0 ? null : (
            <Paragraph
              key={i}
              index={i}
              para={p}
              book={book}
              theme={theme}
              focus={prefs.focus}
              active={activePara === i}
              past={activePara !== null && i < activePara}
              sentence={activePara === i ? sentenceAt(p.text, fraction) : -1}
              narrator={engineOf(book.options) === "device" ? "Your phone" : NARRATORS[book.options.voice].name}
              playing={player.playing}
              waiting={player.waiting}
              fallback={player.fallback}
              tapped={tapped === i}
              onTap={() => setTapped(tapped === i ? null : i)}
              onPlay={() => {
                setTapped(null);
                lastUserScroll.current = 0;
                player.load(book.id, { chapter, para: i }, true);
              }}
              canPlay={hasAudio && isSpoken(p, book.options)}
            />
          ),
        )}

        <nav className="mt-10 flex flex-col gap-3 font-sans" style={{ fontSize: 14 }}>
          {chapter < book.chapters.length - 1 ? (
            <button
              type="button"
              onClick={() => goChapter(chapter + 1)}
              className="press flex items-center justify-between gap-4 rounded-[20px] border p-5 text-left"
              style={{ borderColor: theme.line }}
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-xs" style={{ color: theme.faint }}>
                  Next · {chapterLabel(chapter + 2)}
                </span>
                <span className="truncate font-serif text-lg font-semibold">{book.chapters[chapter + 1].title}</span>
              </span>
              <ArrowRight size={20} className="shrink-0" />
            </button>
          ) : (
            <p className="py-4 text-center font-serif text-lg" style={{ color: theme.muted }}>
              The end.
            </p>
          )}
          {chapter > 0 && (
            <button type="button" onClick={() => goChapter(chapter - 1)} className="py-2 text-center font-semibold" style={{ color: theme.muted }}>
              Previous chapter
            </button>
          )}
        </nav>
      </article>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[440px]">
        <div
          className="flex justify-between px-7 pt-6 pb-2 text-[11px]"
          style={{ color: theme.faint, background: `linear-gradient(to bottom, transparent, ${theme.bg} 60%)` }}
        >
          <span>{Math.round(((chapter + (topPara + 1) / Math.max(1, ch.paras.length)) / book.chapters.length) * 100)}% of book</span>
          <span>{fmtDuration(remainingSec)} left in chapter</span>
        </div>
        <div className="pb-safe pointer-events-auto px-4" style={{ background: theme.bg }}>
          {hasAudio ? (
            <MiniPlayer book={book} chapter={chapter} startPara={topPara} />
          ) : (
            <Link
              href={`/setup?id=${book.id}`}
              className="press flex items-center gap-3 rounded-[26px] bg-night p-3.5 pl-[18px] text-paper shadow-[0_10px_30px_rgb(27_25_22/0.24)]"
            >
              <AudioLines size={18} className="text-amber" />
              <span className="flex-1 text-[13px] font-semibold">Turn this into audio</span>
              <ArrowRight size={18} />
            </Link>
          )}
        </div>
      </div>

      <Sheet open={sheet === "settings"} onClose={() => setSheet(null)}>
        <ReaderSettings prefs={prefs} setPrefs={setPrefs} />
      </Sheet>
      <Sheet open={sheet === "chapters"} onClose={() => setSheet(null)}>
        <h2 className="pb-3 font-serif text-[22px] font-semibold">Chapters</h2>
        <ol className="flex flex-col pb-4">
          {book.chapters.map((c, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => goChapter(i)}
                className={cx("flex w-full items-center gap-3 border-b border-line py-3 text-left", i === chapter && "text-accent")}
              >
                <span className="w-6 text-xs text-ink-3">{i + 1}</span>
                <span className="flex-1 truncate text-[15px] font-medium">{c.title}</span>
                {listeningHere && player.chapter === i && <EqIcon className="text-accent" />}
              </button>
            </li>
          ))}
        </ol>
      </Sheet>
    </main>
  );
}

function HeaderBtn({ label, onClick, children, active }: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cx("press grid size-9 place-items-center rounded-full", active && "bg-accent-soft text-accent")}
    >
      {children}
    </button>
  );
}

function Paragraph({
  index,
  para,
  theme,
  focus,
  active,
  past,
  sentence,
  narrator,
  playing,
  waiting,
  fallback,
  tapped,
  onTap,
  onPlay,
  canPlay,
}: {
  index: number;
  para: Para;
  book: Book;
  theme: (typeof READER_THEMES)[ReaderTheme];
  focus: boolean;
  active: boolean;
  past: boolean;
  sentence: number;
  narrator: string;
  playing: boolean;
  waiting: boolean;
  fallback: boolean;
  tapped: boolean;
  onTap: () => void;
  onPlay: () => void;
  canPlay: boolean;
}) {
  const color = focus && past ? theme.muted : theme.fg;
  const small = para.kind === "footnote" || para.kind === "caption";
  const heading = para.kind === "h" || para.kind === "title";

  let body: React.ReactNode = para.text;
  if (active && sentence >= 0) {
    const ss = splitSentences(para.text);
    body = ss.map((s, i) => (i === sentence ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>));
  }

  return (
    <div
      id={`p-${index}`}
      data-para={index}
      className={cx("relative scroll-mt-28 transition-[padding] duration-300", active && "border-l-[3px] border-amber pl-4")}
    >
      <p
        onClick={onTap}
        className={cx(
          "cursor-text",
          heading && "pt-2 font-semibold",
          small && "font-sans",
          para.kind === "caption" && "italic",
        )}
        style={{
          color: small ? theme.muted : color,
          fontSize: heading ? "1.08em" : small ? "0.72em" : undefined,
          lineHeight: small ? 1.5 : undefined,
        }}
      >
        {body}
      </p>
      {active && (
        <span className="now-tag mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-highlight/50 px-2.5 py-1 font-sans text-[11px] font-semibold text-[#8A5A00]">
          {waiting ? <Spinner size={11} /> : playing ? <EqIcon /> : <AudioLines size={12} />}
          {waiting
            ? `${narrator} is recording this part…`
            : fallback && playing
              ? `Phone voice · ${narrator} is catching up`
              : playing
                ? `${narrator} is reading`
                : `Paused · ${narrator}`}
        </span>
      )}
      {tapped && canPlay && !active && (
        <button
          type="button"
          onClick={onPlay}
          className="fade-up mt-2.5 flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 font-sans text-xs font-semibold text-paper"
        >
          <Play size={12} fill="currentColor" /> Play from here
        </button>
      )}
    </div>
  );
}

function MiniPlayer({ book, chapter, startPara }: { book: Book; chapter: number; startPara: number }) {
  const player = usePlayer();
  const here = player.bookId === book.id;
  const { total, elapsed } = here ? player.timeline() : { total: 0, elapsed: 0 };
  const narrator = engineOf(book.options) === "device" ? "Phone voice" : NARRATORS[book.options.voice].name;

  const toggle = () => {
    if (here) player.toggle();
    else player.load(book.id, { chapter, para: startPara }, true);
  };

  return (
    <div className="mb-1 flex flex-col gap-3 rounded-[26px] bg-night py-3.5 pr-3.5 pl-[18px] text-paper shadow-[0_10px_30px_rgb(27_25_22/0.24)] [.theme-night_&]:ring-1 [.theme-night_&]:ring-white/10">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold">
            {!here
              ? "Listen from here"
              : player.waiting
                ? "Recording next part…"
                : player.fallback && player.playing
                  ? "Phone voice filling in"
                  : player.playing
                    ? "Listening along"
                    : "Paused"}
          </p>
          <p className="truncate text-[11px] text-ink-3">
            {narrator} · {fmtRate(player.rate)}
            {here ? ` · ${fmtClock(elapsed)} / ${fmtClock(total)}` : ""}
          </p>
        </div>
        <button type="button" aria-label="Back 15 seconds" onClick={() => player.skip(-15)} disabled={!here} className="press grid size-9 place-items-center disabled:opacity-30">
          <RotateCcw size={20} />
        </button>
        <button type="button" aria-label={player.playing ? "Pause" : "Play"} onClick={toggle} className="press grid size-11 place-items-center rounded-full bg-amber text-night">
          {here && player.waiting ? <Spinner size={16} /> : here && player.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} className="translate-x-px" fill="currentColor" />}
        </button>
        <Link href={`/listen?id=${book.id}`} aria-label="Open player" className="press grid size-9 place-items-center">
          <Maximize2 size={20} />
        </Link>
      </div>
      <ProgressBar value={here && total ? elapsed / total : 0} color="bg-amber" track="bg-[#3A352E]" />
    </div>
  );
}

function ReaderSettings({
  prefs,
  setPrefs,
}: {
  prefs: ReturnType<typeof useReaderPrefs>[0];
  setPrefs: ReturnType<typeof useReaderPrefs>[1];
}) {
  const fill = ((prefs.size - 15) / (26 - 15)) * 100;
  return (
    <div className="flex flex-col gap-[22px] pb-4">
      <h2 className="font-serif text-[22px] font-semibold">Reading</h2>
      <div className="flex items-center gap-3.5">
        <span className="font-serif text-sm text-ink-2">A</span>
        <input
          type="range"
          min={15}
          max={26}
          step={1}
          value={prefs.size}
          onChange={(e) => setPrefs({ size: Number(e.target.value) })}
          className="slider"
          style={{ ["--fill" as string]: `${fill}%` }}
          aria-label="Text size"
        />
        <span className="font-serif text-2xl">A</span>
      </div>
      <div className="flex flex-col gap-2.5">
        <h3 className="text-xs font-semibold text-ink-2">Typeface</h3>
        <div className="flex gap-2">
          {(Object.keys(READER_FONTS) as ReaderFont[]).map((f) => {
            const on = prefs.font === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setPrefs({ font: f })}
                className={cx(
                  "press flex h-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[14px]",
                  on ? "bg-accent-soft ring-[1.5px] ring-accent" : "bg-paper ring-1 ring-line",
                )}
              >
                <span className="text-xl" style={{ fontFamily: READER_FONTS[f].css }}>
                  Aa
                </span>
                <span className={cx("text-[10px] font-medium", on ? "text-accent" : "text-ink-2")}>{READER_FONTS[f].label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <h3 className="text-xs font-semibold text-ink-2">Page</h3>
        <div className="flex gap-2">
          {(Object.keys(READER_THEMES) as ReaderTheme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setPrefs({ theme: t })}
              className={cx("press h-11 flex-1 rounded-full text-xs font-semibold", prefs.theme === t ? "ring-2 ring-ink" : "ring-1 ring-ink/15")}
              style={{ background: READER_THEMES[t].bg, color: READER_THEMES[t].fg }}
            >
              {READER_THEMES[t].label}
            </button>
          ))}
        </div>
      </div>
      <div>
        {[
          { k: "follow" as const, label: "Follow the narrator", hint: "Highlight & auto-scroll while listening" },
          { k: "focus" as const, label: "Focus mode", hint: "Fade paragraphs you’ve passed" },
        ].map((t, i) => (
          <div key={t.k} className={cx("flex items-center gap-3 py-2.5", i === 0 && "border-b border-line")}>
            <div className="flex-1">
              <p className="text-sm font-medium">{t.label}</p>
              <p className="text-xs text-ink-2">{t.hint}</p>
            </div>
            <Switch label={t.label} on={prefs[t.k]} onChange={(v) => setPrefs({ [t.k]: v })} />
          </div>
        ))}
      </div>
    </div>
  );
}
