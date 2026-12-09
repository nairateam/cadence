"use client";

import Link from "next/link";
import { Bookmark, X } from "lucide-react";
import { useBooks } from "@/lib/hooks";
import { updateBook } from "@/lib/db";
import { Cover, TabBar } from "@/components/ui";

export default function BookmarksPage() {
  const books = useBooks();
  const marks = (books ?? [])
    .flatMap((b) =>
      b.bookmarks.map((m) => ({
        book: b,
        mark: m,
        text: b.chapters[m.chapter]?.paras[m.para]?.text ?? "",
        chapterTitle: b.chapters[m.chapter]?.title ?? "",
      })),
    )
    .sort((a, b) => b.mark.createdAt - a.mark.createdAt);

  return (
    <main className="pt-safe pb-32">
      <div className="flex flex-col gap-7 px-5 pt-2">
        <header>
          <p className="text-[13px] text-ink-2">Passages you saved</p>
          <h1 className="font-serif text-[34px] leading-tight font-semibold tracking-[-0.02em]">Bookmarks</h1>
        </header>

        {books && !marks.length && (
          <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-line px-6 py-12 text-center">
            <Bookmark size={22} className="text-ink-3" />
            <p className="text-sm leading-relaxed text-ink-2">
              Tap the bookmark icon while reading to save a passage. It’ll show up here.
            </p>
          </div>
        )}

        <ul className="flex flex-col gap-3">
          {marks.map(({ book, mark, text, chapterTitle }) => (
            <li key={`${book.id}-${mark.chapter}-${mark.para}`} className="flex gap-3 rounded-[18px] border border-line bg-surface p-4">
              <Link href={`/read?id=${book.id}&c=${mark.chapter}&p=${mark.para}`} className="flex min-w-0 flex-1 gap-3.5">
                <Cover title={book.title} color={book.color} w={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-ink-2">
                    {book.title} · {chapterTitle}
                  </p>
                  <p className="mt-1 line-clamp-3 font-serif text-[15px] leading-snug">{text}</p>
                </div>
              </Link>
              <button
                type="button"
                aria-label="Remove bookmark"
                onClick={() =>
                  updateBook(book.id, (b) => {
                    b.bookmarks = b.bookmarks.filter((m) => !(m.chapter === mark.chapter && m.para === mark.para));
                  })
                }
                className="self-start text-ink-3"
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <TabBar />
    </main>
  );
}
