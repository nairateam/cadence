"use client";

import Link from "next/link";
import { useState } from "react";
import { BookA, Bookmark, Highlighter, StickyNote, X } from "lucide-react";
import { useBooks } from "@/lib/hooks";
import { updateBook } from "@/lib/db";
import { HIGHLIGHT_COLORS, inReadingOrder, relativeDate, removeWord } from "@/lib/annotations";
import { Cover, Segmented, TabBar } from "@/components/ui";

type Tab = "highlights" | "bookmarks" | "words";

/** Everything you've kept, across every book. */
export default function NotebookPage() {
  const books = useBooks();
  const [tab, setTab] = useState<Tab>("highlights");
  const list = books ?? [];

  const highlights = list
    .flatMap((b) => inReadingOrder(b.highlights ?? []).map((h) => ({ book: b, h })))
    .sort((a, b) => (b.h.updatedAt ?? b.h.createdAt) - (a.h.updatedAt ?? a.h.createdAt));
  const marks = list
    .flatMap((b) => b.bookmarks.map((m) => ({ book: b, m })))
    .sort((a, b) => b.m.createdAt - a.m.createdAt);
  const words = list
    .flatMap((b) => (b.words ?? []).map((w) => ({ book: b, w })))
    .sort((a, b) => b.w.createdAt - a.w.createdAt);

  return (
    <main className="pt-safe pb-32">
      <div className="flex flex-col gap-6 px-5 pt-2">
        <header>
          <p className="text-[13px] text-ink-2">What you’ve kept from your reading</p>
          <h1 className="font-serif text-[34px] leading-tight font-semibold tracking-[-0.02em]">Notebook</h1>
        </header>

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "highlights", label: `Highlights${highlights.length ? ` · ${highlights.length}` : ""}` },
            { value: "bookmarks", label: `Bookmarks${marks.length ? ` · ${marks.length}` : ""}` },
            { value: "words", label: `Words${words.length ? ` · ${words.length}` : ""}` },
          ]}
        />

        {tab === "highlights" &&
          (highlights.length ? (
            <ul className="flex flex-col gap-3">
              {highlights.map(({ book, h }) => {
                const r = h.ranges[0];
                return (
                  <li key={h.id}>
                    <Link
                      href={`/read?id=${book.id}&c=${r.chapter}&p=${r.para}&s=${r.start}&e=${r.end}`}
                      className="flex flex-col gap-2.5 rounded-[18px] border border-line bg-surface p-4"
                    >
                      <span className="flex items-center gap-2 text-xs text-ink-2">
                        <Cover title={book.title} color={book.color} w={22} />
                        <span className="truncate">
                          {book.title} · Ch. {r.chapter + 1}
                        </span>
                      </span>
                      <span className="border-l-[3px] pl-3 font-serif text-[16px] leading-normal" style={{ borderColor: HIGHLIGHT_COLORS[h.color].bar }}>
                        <span className="line-clamp-4">“{h.text}”</span>
                      </span>
                      {h.note && (
                        <span className="flex gap-2 rounded-xl bg-paper px-2.5 py-2 text-[13px] leading-snug text-ink-2">
                          <StickyNote size={13} className="mt-0.5 shrink-0" />
                          {h.note}
                        </span>
                      )}
                      <span className="text-[11px] text-ink-3">{relativeDate(h.updatedAt ?? h.createdAt)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty icon={Highlighter} text="Press and hold a passage while reading, then pick a colour. Your highlights and notes collect here." />
          ))}

        {tab === "bookmarks" &&
          (marks.length ? (
            <ul className="flex flex-col gap-3">
              {marks.map(({ book, m }) => (
                <li key={`${book.id}-${m.chapter}-${m.para}`} className="flex gap-3 rounded-[18px] border border-line bg-surface p-4">
                  <Link href={`/read?id=${book.id}&c=${m.chapter}&p=${m.para}`} className="flex min-w-0 flex-1 gap-3.5">
                    <Cover title={book.title} color={book.color} w={40} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs text-ink-2">
                        {book.title} · {book.chapters[m.chapter]?.title}
                      </p>
                      <p className="mt-1 line-clamp-3 font-serif text-[15px] leading-snug">{book.chapters[m.chapter]?.paras[m.para]?.text}</p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    aria-label="Remove bookmark"
                    onClick={() =>
                      updateBook(book.id, (b) => {
                        b.bookmarks = b.bookmarks.filter((x) => !(x.chapter === m.chapter && x.para === m.para));
                      })
                    }
                    className="self-start text-ink-3"
                  >
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={Bookmark} text="Tap the bookmark at the top of a page to keep your place. Bookmarks show up here." />
          ))}

        {tab === "words" &&
          (words.length ? (
            <ul className="flex flex-col gap-3">
              {words.map(({ book, w }) => (
                <li key={`${book.id}-${w.word}`} className="flex gap-3 rounded-[18px] border border-line bg-surface p-4">
                  <Link href={`/read?id=${book.id}&c=${w.chapter}&p=${w.para}`} className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-serif text-[19px] font-semibold">{w.word}</span>
                    {w.definition && <span className="text-[13px] leading-snug text-ink-2">{w.definition}</span>}
                    <span className="line-clamp-2 font-serif text-[13px] leading-snug text-ink-3 italic">“{w.context}”</span>
                    <span className="pt-1 text-[11px] text-ink-3">{book.title}</span>
                  </Link>
                  <button type="button" aria-label={`Remove ${w.word}`} onClick={() => removeWord(book.id, w.word)} className="self-start text-ink-3">
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={BookA} text="Select a word while reading and tap Define. Save it, and it joins your vocabulary here." />
          ))}
      </div>
      <TabBar />
    </main>
  );
}

function Empty({ icon: Icon, text }: { icon: typeof Bookmark; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-line px-6 py-12 text-center">
      <Icon size={22} className="text-ink-3" />
      <p className="text-sm leading-relaxed text-ink-2">{text}</p>
    </div>
  );
}
