"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  Headphones,
  Maximize2,
  NotebookPen,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sun,
  SunMedium,
  Type,
} from "lucide-react";
import { useBook, useBookId } from "@/lib/hooks";
import { updateBook } from "@/lib/db";
import {
  READER_FONTS,
  READER_THEMES,
  useReaderPrefs,
  type PageTransition,
  type ReaderFont,
  type ReaderLayout,
  type ReaderTheme,
} from "@/lib/prefs";
import { playPageTurn } from "@/lib/sound";
import { useReadingTimer } from "@/lib/goal";
import { chapterLabel, CHARS_PER_SEC, fmtClock, fmtDuration, fmtRate, sentenceAt, splitSentences } from "@/lib/text";
import { NARRATORS, engineOf } from "@/lib/voices";
import {
  addHighlight,
  highlightsByPara,
  rangesFromSelection,
  segment,
  sentenceAround,
  shareText,
  singleWord,
  type Deco,
} from "@/lib/annotations";
import type { Book, HighlightColor, Para, TextRange } from "@/lib/types";
import { usePlayer, type PlayerState } from "@/components/PlayerProvider";
import { EqIcon, ProgressBar, Segmented, Sheet, Spinner, Switch, cx } from "@/components/ui";
import { NotFound } from "@/components/NotFound";
import { SelectionBar } from "@/components/reader/SelectionBar";
import { HighlightSheet } from "@/components/reader/HighlightSheet";
import { DefineSheet } from "@/components/reader/DefineSheet";
import { NotebookSheet, type NotebookTab } from "@/components/reader/NotebookSheet";
import { SearchPanel } from "@/components/reader/SearchPanel";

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
  /** paragraph to bring into view; -1 = start of the chapter */
  para: number;
  /** open on the chapter's last page (turning back from the next chapter) */
  atEnd?: boolean;
  /** a passage to flash, e.g. a search result or a note you jumped to */
  flash?: TextRange;
  nonce: number;
}

/** Deep link (?c=&p=), else wherever the narrator is, else the saved reading position. */
function initialView(book: Book, player: PlayerState): View {
  const q = new URLSearchParams(window.location.search);
  const last = book.chapters.length - 1;
  if (q.has("c")) {
    const c = Math.min(last, Number(q.get("c")) || 0);
    const p = Number(q.get("p") ?? 0);
    // &s=&e= flashes the passage you came for (a highlight from the notebook).
    const flash = q.has("s") ? { chapter: c, para: p, start: Number(q.get("s")), end: Number(q.get("e")) } : undefined;
    return { chapter: c, para: p, flash, nonce: 0 };
  }
  if (player.bookId === book.id) return { chapter: player.chapter, para: player.para, nonce: 0 };
  const pos = book.readPosition ?? book.position;
  return { chapter: Math.min(last, pos.chapter), para: pos.para, nonce: 0 };
}

type Panel =
  | { kind: "settings" }
  | { kind: "notebook"; tab: NotebookTab }
  | { kind: "highlight"; id: string; focusNote?: boolean }
  | { kind: "define"; word: string; chapter: number; para: number; context: string }
  | { kind: "search" }
  | null;

/** Horizontal padding of a page; the column gap is twice this so each page is exactly one screen wide. */
const PAGE_PAD = 28;

function Reader({ book }: { book: Book }) {
  const router = useRouter();
  const player = usePlayer();
  const [prefs, setPrefs] = useReaderPrefs();
  const theme = READER_THEMES[prefs.theme];
  const paged = prefs.layout === "pages";
  const [view, setView] = useState(() => initialView(book, player));
  const chapter = view.chapter;
  const [panel, setPanel] = useState<Panel>(null);
  const [chrome, setChrome] = useState(true);
  const [topPara, setTopPara] = useState(0);
  const [sel, setSel] = useState<{ ranges: TextRange[]; text: string } | null>(null);
  const [toast, setToast] = useState<{ msg: string; id: number } | null>(null);
  const lastUserMove = useRef(0);
  const articleRef = useRef<HTMLElement>(null);
  /** holds the snapshot of the page being turned away */
  const overlayRef = useRef<HTMLDivElement>(null);
  /** the next page change skips the strip's slide (opening, re-layout, other turn styles) */
  const instantTurn = useRef(true);

  // Pages
  const viewportRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [fontsTick, setFontsTick] = useState(0);
  const drag = useRef<{ x: number; y: number; id: number; moving: boolean; dx: number } | null>(null);
  const suppressClick = useRef(false);

  const listeningHere = player.bookId === book.id;
  const activePara = listeningHere && player.chapter === chapter ? player.para : null;
  const ch = book.chapters[chapter];
  const lastChapter = book.chapters.length - 1;

  const showToast = useCallback((msg: string) => {
    const id = Date.now();
    setToast({ msg, id });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2200);
  }, []);

  useReadingTimer(listeningHere && player.playing, () => showToast("Today’s reading goal reached. Well done!"));

  const goChapter = useCallback((c: number, opts: { para?: number; atEnd?: boolean; flash?: TextRange } = {}) => {
    setView((v) => ({ chapter: c, para: opts.para ?? -1, atEnd: opts.atEnd, flash: opts.flash, nonce: v.nonce + 1 }));
    setPanel(null);
    setSel(null);
  }, []);

  // Follow the narrator into the next chapter.
  const [seenChapter, setSeenChapter] = useState(player.chapter);
  if (seenChapter !== player.chapter) {
    setSeenChapter(player.chapter);
    if (prefs.follow && listeningHere && (player.playing || player.waiting) && player.chapter !== chapter) {
      setView((v) => ({ chapter: player.chapter, para: player.para, nonce: v.nonce + 1 }));
    }
  }

  useEffect(() => {
    updateBook(book.id, (b) => {
      b.lastOpenedAt = Date.now();
    });
  }, [book.id]);

  // ---------- selection ----------
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const root = articleRef.current;
        setSel(root ? rangesFromSelection(root, chapter) : null);
      }, 120);
    };
    document.addEventListener("selectionchange", onChange);
    return () => {
      clearTimeout(t);
      document.removeEventListener("selectionchange", onChange);
    };
  }, [chapter]);

  const clearSelection = () => {
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };

  // ---------- pages: measure the viewport ----------
  useEffect(() => {
    if (!paged) return;
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [paged]);

  useEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => alive && setFontsTick((t) => t + 1));
    return () => {
      alive = false;
    };
  }, [prefs.font]);

  /** Which page an element starts on (pages mode). */
  const pageOf = useCallback(
    (el: Element | null) => {
      const col = columnsRef.current;
      if (!el || !col || !box.w) return 0;
      const rel = el.getBoundingClientRect().left - col.getBoundingClientRect().left - PAGE_PAD;
      return Math.max(0, Math.floor((rel + 4) / box.w));
    },
    [box.w],
  );

  // Paginate whenever the chapter, the type or the screen changes, then land on the right page.
  const topParaRef = useRef(topPara);
  useEffect(() => {
    topParaRef.current = topPara;
  }, [topPara]);
  const handledNonce = useRef(-1);
  useLayoutEffect(() => {
    if (!paged || !box.w || !columnsRef.current) return;
    const col = columnsRef.current;
    const total = pageOf(col.querySelector("[data-end]")) + 1;
    let target: number;
    if (handledNonce.current !== view.nonce) {
      handledNonce.current = view.nonce;
      const flashEl = view.flash ? col.querySelector(".flash") : null;
      target = view.atEnd
        ? total - 1
        : flashEl
          ? pageOf(flashEl)
          : view.para > 0
            ? pageOf(document.getElementById(`p-${view.para}`))
            : 0;
    } else {
      // Same chapter re-laid out (new size or font): stay with the paragraph you were reading.
      target = pageOf(document.getElementById(`p-${topParaRef.current}`));
    }
    // Measuring layout and syncing state to it is what a layout effect is for.
    setPages(total);
    instantTurn.current = true;
    setPage(Math.min(total - 1, target));
  }, [paged, box.w, box.h, view, prefs.size, prefs.font, fontsTick, pageOf]);

  // Move the strip of columns to the current page.
  useLayoutEffect(() => {
    const col = columnsRef.current;
    if (!paged || !col) return;
    // Slide moves the strip itself; the other styles animate a snapshot of the old page instead.
    col.style.transition = instantTurn.current || prefs.transition !== "slide" ? "none" : "";
    instantTurn.current = false;
    col.style.transform = `translateX(${-page * box.w}px)`;
  }, [page, box.w, paged, prefs.transition]);

  // The first paragraph on the page is your reading position.
  useEffect(() => {
    if (!paged || !columnsRef.current) return;
    let top = 0;
    for (const el of columnsRef.current.querySelectorAll<HTMLElement>("[data-para]")) {
      if (pageOf(el) <= page) top = Number(el.dataset.para);
      else break;
    }
    setTopPara(top);
    const t = setTimeout(() => {
      updateBook(book.id, (b) => {
        b.readPosition = { chapter, para: top };
      });
    }, 600);
    return () => clearTimeout(t);
  }, [paged, page, pages, chapter, book.id, pageOf]);

  /** A copy of the visible page, laid over the real one so it can be animated away. */
  const snapshotPage = useCallback(() => {
    const col = columnsRef.current;
    const layer = overlayRef.current;
    if (!col || !layer) return null;
    const sheet = document.createElement("div");
    sheet.className = "turn-sheet";
    sheet.style.background = theme.bg;
    const copy = col.cloneNode(true) as HTMLElement;
    copy.style.transition = "none";
    // The copy must not answer to the real page's ids and markers.
    for (const el of copy.querySelectorAll("[id],[data-para],[data-ptext],[data-end],[data-hl]")) {
      for (const a of ["id", "data-para", "data-ptext", "data-end", "data-hl"]) el.removeAttribute(a);
    }
    sheet.appendChild(copy);
    layer.appendChild(sheet);
    return sheet;
  }, [theme.bg]);

  const turn = useCallback(
    (dir: 1 | -1) => {
      lastUserMove.current = Date.now();
      const withinChapter = dir > 0 ? page < pages - 1 : page > 0;
      if (!withinChapter && !(dir > 0 ? chapter < lastChapter : chapter > 0)) return;
      const style: PageTransition = prefersReducedMotion() && prefs.transition !== "none" ? "fade" : prefs.transition;
      if (style !== "none" && (style !== "slide" || !withinChapter)) animateTurn(snapshotPage(), style, dir);
      if (prefs.sound) playPageTurn();
      if (withinChapter) setPage(page + dir);
      else if (dir > 0) goChapter(chapter + 1);
      else goChapter(chapter - 1, { atEnd: true });
    },
    [page, pages, chapter, lastChapter, goChapter, prefs.transition, prefs.sound, snapshotPage],
  );

  useEffect(() => {
    if (!paged) return;
    const onKey = (e: KeyboardEvent) => {
      if (panel || (e.target as HTMLElement)?.closest("input,textarea")) return;
      if (["ArrowRight", "PageDown", " "].includes(e.key)) {
        e.preventDefault();
        turn(1);
      } else if (["ArrowLeft", "PageUp"].includes(e.key)) {
        e.preventDefault();
        turn(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paged, panel, turn]);

  // ---------- scroll mode ----------
  useLayoutEffect(() => {
    if (paged) return;
    const el = view.flash
      ? document.querySelector(".flash")
      : view.para > 0
        ? document.getElementById(`p-${view.para}`)
        : null;
    window.scrollTo({ top: el ? el.getBoundingClientRect().top + window.scrollY - (view.flash ? window.innerHeight * 0.35 : 120) : 0 });
  }, [view, paged]);

  useEffect(() => {
    if (paged) return;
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
    const markUser = () => (lastUserMove.current = Date.now());
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", markUser, { passive: true });
    window.addEventListener("touchmove", markUser, { passive: true });
    return () => {
      clearTimeout(saveTimer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", markUser);
      window.removeEventListener("touchmove", markUser);
    };
  }, [paged, chapter, book.id]);

  // ---------- follow the narrator ----------
  const fraction = player.segDuration ? player.offset / player.segDuration : 0;
  const sentenceIdx = activePara !== null ? sentenceAt(ch.paras[activePara]?.text ?? "", fraction) : -1;
  useEffect(() => {
    if (!prefs.follow || activePara === null || !player.playing) return;
    if (Date.now() - lastUserMove.current < 4000) return;
    const el = document.querySelector(".reader-text .now") ?? document.getElementById(`p-${activePara}`);
    if (!el) return;
    if (paged) {
      const p = pageOf(el);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (p !== page) setPage(p);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.top < 90 || r.bottom > window.innerHeight - 190) {
      window.scrollTo({ top: r.top + window.scrollY - window.innerHeight * 0.3, behavior: "smooth" });
    }
  }, [activePara, sentenceIdx, prefs.follow, player.playing, paged, page, pageOf]);

  // ---------- taps and swipes ----------
  const onTap = (e: React.MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (!window.getSelection()?.isCollapsed) return;
    const hl = (e.target as HTMLElement).closest<HTMLElement>("[data-hl]");
    if (hl?.dataset.hl) {
      setPanel({ kind: "highlight", id: hl.dataset.hl });
      return;
    }
    if ((e.target as HTMLElement).closest("button,a")) return;
    if (paged && viewportRef.current) {
      const r = viewportRef.current.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (x < 0.25) return turn(-1);
      if (x > 0.75) return turn(1);
    }
    setChrome((c) => !c);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!paged || e.pointerType === "mouse") return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moving: false, dx: 0 };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const col = columnsRef.current;
    if (!d || !col || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moving) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) || !window.getSelection()?.isCollapsed) return;
      d.moving = true;
      col.style.transition = "none";
    }
    d.dx = dx;
    if (prefs.transition === "slide") col.style.transform = `translateX(${-page * box.w + dx}px)`;
  };
  const onPointerEnd = () => {
    const d = drag.current;
    const col = columnsRef.current;
    drag.current = null;
    if (!d?.moving || !col) return;
    suppressClick.current = true;
    col.style.transition = "";
    if (d.dx < -50) turn(1);
    else if (d.dx > 50) turn(-1);
    col.style.transform = `translateX(${-page * box.w}px)`;
  };

  // ---------- selection actions ----------
  const quoteOf = (text: string) => `“${text}”\n— ${book.title}${book.author ? `, ${book.author}` : ""}`;
  const selWord = sel ? singleWord(sel.text) : null;
  const hasAudio = book.status !== "draft";
  const selectionBar = sel && !panel && (
    <SelectionBar
      onColor={async (c: HighlightColor) => {
        await addHighlight(book.id, sel.ranges, sel.text, c);
        clearSelection();
      }}
      onNote={async () => {
        const h = await addHighlight(book.id, sel.ranges, sel.text, "yellow");
        clearSelection();
        setPanel({ kind: "highlight", id: h.id, focusNote: true });
      }}
      onDefine={
        selWord
          ? () => {
              const r = sel.ranges[0];
              const text = ch.paras[r.para]?.text ?? "";
              setPanel({ kind: "define", word: selWord, chapter: r.chapter, para: r.para, context: sentenceAround(text, r.start) });
              clearSelection();
            }
          : undefined
      }
      onCopy={async () => {
        await navigator.clipboard?.writeText(quoteOf(sel.text));
        clearSelection();
        showToast("Copied");
      }}
      onShare={async () => {
        const r = await shareText(quoteOf(sel.text), book.title);
        clearSelection();
        if (r === "copied") showToast("Copied to share");
      }}
      onListen={
        hasAudio
          ? () => {
              lastUserMove.current = 0;
              player.load(book.id, { chapter, para: sel.ranges[0].para }, true);
              clearSelection();
            }
          : undefined
      }
    />
  );

  // ---------- progress ----------
  const charsBefore = useMemo(() => {
    const out = [0];
    for (const c of book.chapters) out.push(out[out.length - 1] + c.paras.reduce((n, p) => n + p.text.length, 0));
    return out;
  }, [book.chapters]);
  const totalChars = charsBefore[charsBefore.length - 1] || 1;
  const chapterChars = charsBefore[chapter + 1] - charsBefore[chapter];
  const inChapter = paged ? (page + 1) / pages : (topPara + 1) / Math.max(1, ch.paras.length);
  const bookFraction = (charsBefore[chapter] + inChapter * chapterChars) / totalChars;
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
    }).then(() => showToast(bookmarked ? "Bookmark removed" : "Page bookmarked"));

  // ---------- decorations ----------
  const hlByPara = useMemo(() => highlightsByPara(book, chapter), [book, chapter]);
  const decosFor = (i: number, text: string): Deco[] => {
    const list = [...(hlByPara.get(i) ?? [])];
    if (activePara === i && sentenceIdx >= 0) {
      const s = splitSentences(text)[sentenceIdx];
      if (s) list.push({ start: s.start, end: s.end, className: "now" });
    }
    const f = view.flash;
    if (f && f.chapter === chapter && f.para === i) list.push({ start: f.start, end: f.end, className: "flash" });
    return list;
  };

  const firstIsTitle = ch.paras[0]?.kind === "title";
  const night = Boolean(theme.dark);
  const narrator = engineOf(book.options) === "device" ? "Your phone" : NARRATORS[book.options.voice].name;
  const highlight = panel?.kind === "highlight" ? (book.highlights ?? []).find((h) => h.id === panel.id) : undefined;

  const article = (
    <article
      ref={articleRef}
      key={chapter}
      className={cx("reader-text", !paged && "px-7 pt-7 pb-56", !paged && prefs.transition !== "none" && "fade-up")}
      style={{ fontFamily: READER_FONTS[prefs.font].css, fontSize: prefs.size, lineHeight: 1.62 }}
    >
      <header className="pb-2" style={{ fontSize: 16, marginBottom: prefs.size * 1.1, breakAfter: "avoid" }}>
        <span
          className="mb-2.5 block font-sans text-[11px] font-semibold tracking-[0.18em] text-accent uppercase"
          style={night ? { color: "var(--color-amber)" } : undefined}
        >
          {chapterLabel(chapter + 1)}
        </span>
        <h1
          id={firstIsTitle ? "p-0" : undefined}
          data-para={firstIsTitle ? 0 : undefined}
          data-ptext={firstIsTitle ? 0 : undefined}
          className={cx("text-[30px] leading-[1.15] font-medium tracking-[-0.02em] transition-colors", activePara === 0 && firstIsTitle && "text-accent")}
        >
          {firstIsTitle ? <Decorated text={ch.paras[0].text} decos={decosFor(0, ch.paras[0].text)} /> : ch.title}
        </h1>
      </header>
      {ch.paras.map((p, i) =>
        p.kind === "title" && i === 0 ? null : (
          <Paragraph
            key={i}
            index={i}
            para={p}
            theme={theme}
            gap={prefs.size * 1.1}
            focus={prefs.focus}
            active={activePara === i}
            past={activePara !== null && i < activePara}
            decos={decosFor(i, p.text)}
            narrator={narrator}
            playing={player.playing}
            waiting={player.waiting}
            fallback={player.fallback}
          />
        ),
      )}
      <nav className="mt-10 flex flex-col gap-3 font-sans" style={{ fontSize: 14, breakInside: "avoid" }}>
        {chapter < lastChapter ? (
          <button
            type="button"
            onClick={() => {
              if (!paged && prefs.sound) playPageTurn();
              goChapter(chapter + 1);
            }}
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
      </nav>
      <span data-end className="block h-px" />
    </article>
  );

  const headerButtons = (
    <div className="flex">
      <HeaderBtn label={bookmarked ? "Remove bookmark" : "Bookmark this page"} onClick={toggleBookmark}>
        {bookmarked ? <BookmarkCheck size={19} className="text-accent" fill="currentColor" /> : <Bookmark size={19} />}
      </HeaderBtn>
      <HeaderBtn label="Search in book" onClick={() => setPanel({ kind: "search" })}>
        <Search size={19} />
      </HeaderBtn>
      <HeaderBtn label="Notebook" onClick={() => setPanel({ kind: "notebook", tab: "highlights" })}>
        <NotebookPen size={19} />
      </HeaderBtn>
      <HeaderBtn label="Text settings" onClick={() => setPanel({ kind: "settings" })} active={panel?.kind === "settings"}>
        <Type size={19} />
      </HeaderBtn>
    </div>
  );

  const header = (
    <header
      className={cx(
        "pt-safe z-30 flex items-center justify-between gap-1 px-3 pb-1.5 transition-[transform,opacity] duration-300",
        !paged && "sticky top-0 backdrop-blur-xl",
        !paged && !chrome && "-translate-y-full",
      )}
      style={{ background: paged ? theme.bg : `color-mix(in srgb, ${theme.bg} 85%, transparent)` }}
    >
      {paged && !chrome ? (
        // Running head, as in a printed book.
        <p className="w-full py-[9px] text-center text-[11px] tracking-[0.12em] uppercase" style={{ color: theme.faint }}>
          {ch.title}
        </p>
      ) : (
        <>
          <HeaderBtn label="Close" onClick={() => router.push("/")}>
            <ChevronDown size={20} />
          </HeaderBtn>
          <button
            type="button"
            onClick={() => setPanel({ kind: "notebook", tab: "contents" })}
            className="flex min-w-0 flex-1 flex-col items-center px-1"
          >
            <span className="max-w-full truncate text-[13px] font-semibold">{book.title}</span>
            <span className="max-w-full truncate text-[11px]" style={{ color: theme.faint }}>
              Ch. {chapter + 1} · {ch.title}
            </span>
          </button>
          {headerButtons}
        </>
      )}
    </header>
  );

  const sheets = (
    <>
      <Sheet open={panel?.kind === "settings"} onClose={() => setPanel(null)}>
        <ReaderSettings prefs={prefs} setPrefs={setPrefs} />
      </Sheet>
      <Sheet open={panel?.kind === "notebook"} onClose={() => setPanel(null)}>
        {panel?.kind === "notebook" && (
          <NotebookSheet
            book={book}
            chapter={chapter}
            playingChapter={listeningHere ? player.chapter : null}
            initialTab={panel.tab}
            onGo={(c, p, flash) => goChapter(c, { para: p, flash })}
            onOpenHighlight={(id) => setPanel({ kind: "highlight", id })}
            onToast={showToast}
          />
        )}
      </Sheet>
      <Sheet open={panel?.kind === "highlight" && Boolean(highlight)} onClose={() => setPanel(null)}>
        {highlight && panel?.kind === "highlight" && (
          <HighlightSheet
            key={highlight.id}
            book={book}
            highlight={highlight}
            focusNote={panel.focusNote}
            onClose={() => setPanel(null)}
            onToast={showToast}
          />
        )}
      </Sheet>
      <Sheet open={panel?.kind === "define"} onClose={() => setPanel(null)}>
        {panel?.kind === "define" && (
          <DefineSheet key={panel.word} book={book} word={panel.word} chapter={panel.chapter} para={panel.para} context={panel.context} />
        )}
      </Sheet>
      {panel?.kind === "search" && (
        <SearchPanel book={book} onClose={() => setPanel(null)} onGo={(hit) => goChapter(hit.chapter, { para: hit.para, flash: hit })} />
      )}
      <Sheet open={!prefs.layoutChosen && !panel} onClose={() => setPrefs({ layoutChosen: true })}>
        <div className="flex flex-col gap-4 pb-4">
          <div>
            <h2 className="font-serif text-[22px] font-semibold">How do you like to read?</h2>
            <p className="mt-1 text-sm text-ink-2">You can change this any time under Aa.</p>
          </div>
          <ModePicker value={prefs.layout} onChange={(layout) => setPrefs({ layout, layoutChosen: true })} />
        </div>
      </Sheet>
      {selectionBar}
      {prefs.warmth > 0 && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-40 mx-auto max-w-[440px]"
          style={{ backgroundColor: `rgb(255 150 40 / ${(prefs.warmth / 100) * 0.26})`, mixBlendMode: "multiply" }}
        />
      )}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),12px)] z-[60] mx-auto flex max-w-[440px] justify-center px-4">
          <span key={toast.id} className="fade-up rounded-full bg-night px-4 py-2 text-[13px] font-medium text-paper shadow-lg">
            {toast.msg}
          </span>
        </div>
      )}
    </>
  );

  if (paged) {
    const ticks = charsBefore.slice(1, -1).map((c) => c / totalChars);
    return (
      <main className={cx("flex h-dvh flex-col overflow-hidden transition-colors duration-500", night && "theme-night")} style={{ background: theme.bg, color: theme.fg }}>
        {header}
        <div
          ref={viewportRef}
          className="relative min-h-0 flex-1 touch-pan-y overflow-hidden"
          onClick={onTap}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <div
            ref={columnsRef}
            className="paged h-full transition-transform duration-300 ease-out"
            style={{
              width: box.w || "100%",
              columnWidth: box.w ? box.w - PAGE_PAD * 2 : undefined,
              columnGap: PAGE_PAD * 2,
              columnFill: "auto",
              padding: `20px ${PAGE_PAD}px 8px`,
            }}
          >
            {article}
          </div>
          <div ref={overlayRef} aria-hidden className="pointer-events-none absolute inset-0 z-10" />
        </div>
        <footer className="pb-safe flex flex-col gap-2.5 px-7 pt-2.5">
          <div className="relative h-[3px] rounded-full" style={{ background: theme.line }}>
            <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300" style={{ width: `${bookFraction * 100}%`, background: theme.fg }} />
            {ticks.map((t, i) => (
              <span key={i} className="absolute -top-0.5 h-[7px] w-px" style={{ left: `${t * 100}%`, background: theme.faint }} />
            ))}
          </div>
          <div className="flex h-9 items-center justify-between gap-3 text-xs">
            <span className="font-semibold tabular-nums" style={{ color: theme.muted }}>
              Page {page + 1} of {pages}
            </span>
            <span className={cx("truncate transition-opacity", !chrome && "opacity-0")} style={{ color: theme.faint }}>
              {fmtDuration(remainingSec)} left in chapter
            </span>
            <div className={cx("transition-opacity", !chrome && "pointer-events-none opacity-0")}>
              <ListenPill book={book} chapter={chapter} startPara={topPara} hasAudio={hasAudio} />
            </div>
          </div>
        </footer>
        {sheets}
      </main>
    );
  }

  return (
    <main className={cx("min-h-dvh transition-colors duration-500", night && "theme-night")} style={{ background: theme.bg, color: theme.fg }} onClick={onTap}>
      {header}
      {article}
      <div
        className={cx(
          "pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[440px] transition-transform duration-300",
          !chrome && "translate-y-full",
        )}
      >
        <div className="flex justify-between px-7 pt-6 pb-2 text-[11px]" style={{ color: theme.faint, background: `linear-gradient(to bottom, transparent, ${theme.bg} 60%)` }}>
          <span>{Math.round(bookFraction * 100)}% of book</span>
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
      {sheets}
    </main>
  );
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Animates the snapshot of the old page away: curling over like paper, sliding or fading. */
function animateTurn(sheet: HTMLElement | null, style: PageTransition, dir: 1 | -1) {
  if (!sheet) return;
  const ease = "cubic-bezier(0.32, 0.72, 0.24, 1)";
  let anim: Animation;
  if (style === "fade") {
    anim = sheet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: "ease-out", fill: "forwards" });
  } else if (style === "slide") {
    anim = sheet.animate([{ transform: "translateX(0)" }, { transform: `translateX(${dir > 0 ? -100 : 100}%)` }], {
      duration: 320,
      easing: ease,
      fill: "forwards",
    });
  } else {
    // Curl: the page swings away about its spine, its face darkening as it turns.
    sheet.style.transformOrigin = dir > 0 ? "left center" : "right center";
    const shade = document.createElement("div");
    shade.className = dir > 0 ? "turn-shade" : "turn-shade turn-shade-back";
    sheet.appendChild(shade);
    shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: "ease-in", fill: "forwards" });
    anim = sheet.animate(
      [
        { transform: "perspective(1600px) rotateY(0deg)", boxShadow: "0 0 0 rgb(0 0 0 / 0)" },
        {
          transform: `perspective(1600px) rotateY(${dir > 0 ? -95 : 95}deg)`,
          boxShadow: `${dir > 0 ? -28 : 28}px 0 40px rgb(0 0 0 / 0.22)`,
        },
      ],
      { duration: 600, easing: ease, fill: "forwards" },
    );
  }
  anim.finished.then(() => sheet.remove()).catch(() => sheet.remove());
}

function ModePicker({ value, onChange }: { value: ReaderLayout; onChange: (v: ReaderLayout) => void }) {
  const options: { id: ReaderLayout; name: string; sub: string }[] = [
    { id: "scroll", name: "Vertical", sub: "Scroll through each chapter" },
    { id: "pages", name: "Horizontal", sub: "Turn pages like a book" },
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Reading mode">
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={cx(
              "press flex flex-col gap-2.5 rounded-2xl p-3 text-left",
              on ? "bg-accent-soft ring-[1.5px] ring-accent" : "bg-paper ring-1 ring-line",
            )}
          >
            <span className={cx("flex h-16 gap-1.5 rounded-[10px] bg-surface p-2", o.id === "scroll" ? "flex-col" : "flex-row")}>
              {o.id === "scroll"
                ? Array.from({ length: 6 }, (_, i) => <span key={i} className="h-1 shrink-0 rounded-full bg-[#D9D2C5]" />)
                : [0, 1].map((p) => (
                    <span key={p} className={cx("flex flex-1 flex-col gap-1 rounded-[4px] border border-line p-1.5", p === 1 && "bg-paper")}>
                      {Array.from({ length: 4 }, (_, i) => (
                        <span key={i} className="h-[3px] rounded-full bg-[#D9D2C5]" />
                      ))}
                    </span>
                  ))}
            </span>
            <span>
              <span className={cx("block text-sm font-bold", on ? "text-accent" : "text-ink")}>{o.name}</span>
              <span className="block text-[11px] text-ink-2">{o.sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function HeaderBtn({ label, onClick, children, active }: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cx("press grid size-9 shrink-0 place-items-center rounded-full", active && "bg-accent-soft text-accent")}
    >
      {children}
    </button>
  );
}

function Decorated({ text, decos }: { text: string; decos: Deco[] }) {
  if (!decos.length) return <>{text}</>;
  return (
    <>
      {segment(text, decos).map((s, i, all) =>
        s.classNames.length ? (
          <span
            key={s.start}
            // Pieces of one highlight that touch are drawn as one shape (no rounded seam between them).
            className={cx(s.classNames.join(" "), s.hl && all[i - 1]?.hl === s.hl && "join-l", s.hl && all[i + 1]?.hl === s.hl && "join-r")}
            data-hl={s.hl}
          >
            {s.text}
          </span>
        ) : (
          <span key={s.start}>{s.text}</span>
        ),
      )}
    </>
  );
}

function Paragraph({
  index,
  para,
  theme,
  gap,
  focus,
  active,
  past,
  decos,
  narrator,
  playing,
  waiting,
  fallback,
}: {
  index: number;
  para: Para;
  theme: (typeof READER_THEMES)[ReaderTheme];
  gap: number;
  focus: boolean;
  active: boolean;
  past: boolean;
  decos: Deco[];
  narrator: string;
  playing: boolean;
  waiting: boolean;
  fallback: boolean;
}) {
  const color = focus && past ? theme.muted : theme.fg;
  const small = para.kind === "footnote" || para.kind === "caption";
  const heading = para.kind === "h" || para.kind === "title";

  return (
    <div
      id={`p-${index}`}
      data-para={index}
      className={cx("relative scroll-mt-28 transition-[padding] duration-300", active && "border-l-[3px] border-amber pl-4")}
      style={{ marginBottom: gap, breakInside: heading ? "avoid" : undefined, breakAfter: heading ? "avoid" : undefined }}
    >
      <p
        data-ptext={index}
        className={cx(heading && "pt-2 font-semibold", small && "font-sans", para.kind === "caption" && "italic")}
        style={{
          color: small ? theme.muted : color,
          fontSize: heading ? "1.08em" : small ? "0.72em" : undefined,
          lineHeight: small ? 1.5 : undefined,
        }}
      >
        <Decorated text={para.text} decos={decos} />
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
    </div>
  );
}

/** The compact listening control under a page. */
function ListenPill({ book, chapter, startPara, hasAudio }: { book: Book; chapter: number; startPara: number; hasAudio: boolean }) {
  const player = usePlayer();
  const here = player.bookId === book.id;
  if (!hasAudio)
    return (
      <Link href={`/setup?id=${book.id}`} className="press flex items-center gap-1.5 rounded-full bg-night px-3 py-[7px] font-semibold text-paper">
        <Headphones size={13} /> Listen
      </Link>
    );
  const active = here && (player.playing || player.waiting);
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => (here ? player.toggle() : player.load(book.id, { chapter, para: startPara }, true))}
        className="press flex items-center gap-1.5 rounded-full bg-night px-3 py-[7px] font-semibold text-paper"
      >
        {here && player.waiting ? <Spinner size={12} /> : active ? <Pause size={13} fill="currentColor" /> : <Headphones size={13} />}
        {active ? "Pause" : here ? "Resume" : "Listen"}
      </button>
      {here && (
        <Link href={`/listen?id=${book.id}`} aria-label="Open player" className="press grid size-8 place-items-center rounded-full">
          <Maximize2 size={15} />
        </Link>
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
  const paged = prefs.layout === "pages";
  // Scrolling has no pages to turn, so only the chapter change can fade.
  const transitions: { value: PageTransition; label: string }[] = paged
    ? [
        { value: "curl", label: "Curl" },
        { value: "slide", label: "Slide" },
        { value: "fade", label: "Fade" },
        { value: "none", label: "None" },
      ]
    : [
        { value: "fade", label: "Fade" },
        { value: "none", label: "None" },
      ];
  const transition = transitions.some((t) => t.value === prefs.transition) ? prefs.transition : "fade";
  return (
    <div className="flex flex-col gap-[22px] pb-4">
      <h2 className="font-serif text-[22px] font-semibold">Reading</h2>
      <div className="flex flex-col gap-2.5">
        <h3 className="text-xs font-semibold text-ink-2">Mode</h3>
        <ModePicker value={prefs.layout} onChange={(layout) => setPrefs({ layout, layoutChosen: true })} />
      </div>
      <div className="flex flex-col gap-2.5">
        <h3 className="text-xs font-semibold text-ink-2">{paged ? "Page turn" : "Between chapters"}</h3>
        <Segmented value={transition} onChange={(v) => setPrefs({ transition: v })} options={transitions} />
      </div>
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
        <h3 className="text-xs font-semibold text-ink-2">Page colour</h3>
        <div className="grid grid-cols-6 gap-1.5">
          {(Object.keys(READER_THEMES) as ReaderTheme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setPrefs({ theme: t })}
              aria-pressed={prefs.theme === t}
              className={cx("press h-12 rounded-[14px] text-[11px] font-semibold", prefs.theme === t ? "ring-2 ring-ink" : "ring-1 ring-ink/15")}
              style={{ background: READER_THEMES[t].bg, color: READER_THEMES[t].fg }}
            >
              {READER_THEMES[t].label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pt-1">
          <Sun size={16} className="shrink-0 text-ink-3" />
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={prefs.warmth}
            onChange={(e) => setPrefs({ warmth: Number(e.target.value) })}
            className="slider slider-warm"
            style={{ ["--fill" as string]: `${prefs.warmth}%` }}
            aria-label="Warmth"
          />
          <SunMedium size={18} className="shrink-0 text-amber" />
        </div>
        <p className="-mt-1 text-[11px] text-ink-3">Warmth tints any page colour amber, easier on the eyes at night.</p>
      </div>
      <div>
        {[
          { k: "sound" as const, label: "Page-turn sound", hint: "A soft paper rustle as you turn" },
          { k: "follow" as const, label: "Follow the narrator", hint: "Highlight & turn pages while listening" },
          { k: "focus" as const, label: "Focus mode", hint: "Fade paragraphs you’ve passed" },
        ].map((t, i) => (
          <div key={t.k} className={cx("flex items-center gap-3 py-2.5", i < 2 && "border-b border-line")}>
            <div className="flex-1">
              <p className="text-sm font-medium">{t.label}</p>
              <p className="text-xs text-ink-2">{t.hint}</p>
            </div>
            <Switch label={t.label} on={prefs[t.k]} onChange={(v) => setPrefs({ [t.k]: v })} />
          </div>
        ))}
      </div>
      <p className="text-xs leading-snug text-ink-3">
        Tip: press and hold any word or passage to highlight it, add a note, or look up a word.
      </p>
    </div>
  );
}
