"use client";

import { useState } from "react";
import { Bookmark, BookA, Highlighter, Share, StickyNote, X } from "lucide-react";
import {
  COLOR_ORDER,
  HIGHLIGHT_COLORS,
  inReadingOrder,
  notebookMarkdown,
  relativeDate,
  removeWord,
  shareText,
} from "@/lib/annotations";
import { updateBook } from "@/lib/db";
import type { Book, HighlightColor, TextRange } from "@/lib/types";
import { EqIcon, cx } from "@/components/ui";

export type NotebookTab = "contents" | "highlights" | "bookmarks" | "words";

const TABS: { id: NotebookTab; label: string }[] = [
  { id: "contents", label: "Contents" },
  { id: "highlights", label: "Highlights" },
  { id: "bookmarks", label: "Bookmarks" },
  { id: "words", label: "Words" },
];

/** Everything you've kept from one book, and the way around it. */
export function NotebookSheet({
  book,
  chapter,
  playingChapter,
  initialTab = "contents",
  onGo,
  onOpenHighlight,
  onToast,
}: {
  book: Book;
  chapter: number;
  playingChapter: number | null;
  initialTab?: NotebookTab;
  onGo: (chapter: number, para: number, flash?: TextRange) => void;
  onOpenHighlight: (id: string) => void;
  onToast: (msg: string) => void;
}) {
  const [tab, setTab] = useState<NotebookTab>(initialTab);
  const [filter, setFilter] = useState<HighlightColor | null>(null);
  const highlights = inReadingOrder(book.highlights ?? []).filter((h) => !filter || h.color === filter);
  const bookmarks = [...book.bookmarks].sort((a, b) => a.chapter - b.chapter || a.para - b.para);
  const words = [...(book.words ?? [])].sort((a, b) => b.createdAt - a.createdAt);
  const hasNotes = (book.highlights?.length ?? 0) + words.length > 0;

  return (
    <div className="flex flex-col gap-4 pb-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="truncate font-serif text-[22px] font-semibold">{book.title}</h2>
        {hasNotes && (
          <button
            type="button"
            onClick={async () => {
              const r = await shareText(notebookMarkdown(book), `Notes on ${book.title}`);
              if (r === "copied") onToast("Notes copied as text");
            }}
            className="press flex shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent"
          >
            <Share size={14} /> Export
          </button>
        )}
      </div>

      <div className="flex rounded-2xl bg-well p-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cx(
              "h-[34px] flex-1 rounded-xl text-[12px] transition-all",
              tab === t.id ? "bg-surface font-semibold text-ink shadow-[0_1px_4px_rgb(27_25_22/0.1)]" : "font-medium text-ink-2",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "contents" && (
        <ol className="flex flex-col">
          {book.chapters.map((c, i) => {
            const marks = (book.highlights ?? []).filter((h) => h.ranges[0].chapter === i).length;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => onGo(i, -1)}
                  className={cx("flex w-full items-center gap-3 border-b border-line py-3 text-left", i === chapter && "text-accent")}
                >
                  <span className="w-6 text-xs text-ink-3">{i + 1}</span>
                  <span className="flex-1 truncate text-[15px] font-medium">{c.title}</span>
                  {marks > 0 && (
                    <span className="flex items-center gap-1 text-[11px] text-ink-3">
                      <Highlighter size={12} /> {marks}
                    </span>
                  )}
                  {playingChapter === i && <EqIcon className="text-accent" />}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {tab === "highlights" && (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilter(null)}
              className={cx("rounded-full px-3 py-1 text-xs font-semibold", !filter ? "bg-ink text-paper" : "text-ink-2")}
            >
              All
            </button>
            {COLOR_ORDER.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Only ${HIGHLIGHT_COLORS[c].label.toLowerCase()}`}
                aria-pressed={filter === c}
                onClick={() => setFilter(filter === c ? null : c)}
                className={cx("size-6 rounded-full", filter === c && "ring-2 ring-ink ring-offset-2")}
                style={{ background: HIGHLIGHT_COLORS[c].swatch }}
              />
            ))}
          </div>
          {!highlights.length ? (
            <Empty icon={Highlighter} text="Select any passage while reading and pick a colour to highlight it." />
          ) : (
            <ul className="flex flex-col">
              {highlights.map((h) => (
                <li key={h.id} className="border-b border-line">
                  <button
                    type="button"
                    onClick={() => onGo(h.ranges[0].chapter, h.ranges[0].para, h.ranges[0])}
                    className="flex w-full flex-col gap-2 border-l-[3px] py-3.5 pl-3.5 text-left"
                    style={{ borderColor: HIGHLIGHT_COLORS[h.color].bar }}
                  >
                    <span className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                      Ch. {h.ranges[0].chapter + 1} · {book.chapters[h.ranges[0].chapter]?.title}
                    </span>
                    <span className="line-clamp-4 font-serif text-[16px] leading-normal">“{h.text}”</span>
                    {h.note && (
                      <span className="flex gap-2 rounded-xl bg-paper px-2.5 py-2 text-[13px] leading-snug text-ink-2">
                        <StickyNote size={13} className="mt-0.5 shrink-0" />
                        {h.note}
                      </span>
                    )}
                  </button>
                  <div className="flex items-center justify-between pb-3 pl-3.5 text-[11px] text-ink-3">
                    <span>{relativeDate(h.createdAt)}</span>
                    <button type="button" onClick={() => onOpenHighlight(h.id)} className="font-semibold text-accent">
                      {h.note ? "Edit note" : "Add note"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {tab === "bookmarks" &&
        (!bookmarks.length ? (
          <Empty icon={Bookmark} text="Tap the bookmark at the top of a page to keep your place." />
        ) : (
          <ul className="flex flex-col">
            {bookmarks.map((m) => (
              <li key={`${m.chapter}-${m.para}`} className="flex items-start gap-3 border-b border-line py-3.5">
                <button type="button" onClick={() => onGo(m.chapter, m.para)} className="flex min-w-0 flex-1 flex-col gap-1 text-left">
                  <span className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                    Ch. {m.chapter + 1} · {book.chapters[m.chapter]?.title}
                  </span>
                  <span className="line-clamp-2 font-serif text-[15px] leading-snug">{book.chapters[m.chapter]?.paras[m.para]?.text}</span>
                </button>
                <button
                  type="button"
                  aria-label="Remove bookmark"
                  onClick={() =>
                    updateBook(book.id, (b) => {
                      b.bookmarks = b.bookmarks.filter((x) => !(x.chapter === m.chapter && x.para === m.para));
                    })
                  }
                  className="text-ink-3"
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        ))}

      {tab === "words" &&
        (!words.length ? (
          <Empty icon={BookA} text="Select a word while reading and tap Define. Save it to build your vocabulary." />
        ) : (
          <ul className="flex flex-col">
            {words.map((w) => (
              <li key={w.word} className="flex items-start gap-3 border-b border-line py-3.5">
                <button type="button" onClick={() => onGo(w.chapter, w.para)} className="flex min-w-0 flex-1 flex-col gap-1 text-left">
                  <span className="font-serif text-[18px] font-semibold">{w.word}</span>
                  {w.definition && <span className="text-[13px] leading-snug text-ink-2">{w.definition}</span>}
                  <span className="line-clamp-2 font-serif text-[13px] leading-snug text-ink-3 italic">“{w.context}”</span>
                </button>
                <button type="button" aria-label={`Remove ${w.word}`} onClick={() => removeWord(book.id, w.word)} className="text-ink-3">
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function Empty({ icon: Icon, text }: { icon: typeof Bookmark; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed border-line px-6 py-10 text-center">
      <Icon size={22} className="text-ink-3" />
      <p className="text-sm leading-relaxed text-ink-2">{text}</p>
    </div>
  );
}
