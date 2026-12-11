"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Share2, Trash2 } from "lucide-react";
import { COLOR_ORDER, HIGHLIGHT_COLORS, editHighlight, removeHighlight, shareText } from "@/lib/annotations";
import type { Book, Highlight } from "@/lib/types";
import { cx } from "@/components/ui";

/** Edit one highlight: its colour and note; copy, share or delete it. */
export function HighlightSheet({
  book,
  highlight,
  focusNote,
  onClose,
  onToast,
}: {
  book: Book;
  highlight: Highlight;
  focusNote?: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [note, setNote] = useState(highlight.note ?? "");
  const saved = useRef(highlight.note ?? "");
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const chapter = book.chapters[highlight.ranges[0].chapter];
  const quote = `“${highlight.text}”\n— ${book.title}${book.author ? `, ${book.author}` : ""}`;

  useEffect(() => {
    if (focusNote) noteRef.current?.focus();
  }, [focusNote]);

  // Save the note as you type (debounced) and when the sheet closes.
  useEffect(() => {
    if (note === saved.current) return;
    const t = setTimeout(() => {
      saved.current = note;
      editHighlight(book.id, highlight.id, { note: note.trim() || undefined });
    }, 500);
    return () => clearTimeout(t);
  }, [note, book.id, highlight.id]);
  useEffect(
    () => () => {
      if (noteRef.current && noteRef.current.value !== saved.current) {
        editHighlight(book.id, highlight.id, { note: noteRef.current.value.trim() || undefined });
      }
    },
    [book.id, highlight.id],
  );

  return (
    <div className="flex flex-col gap-5 pb-4">
      <div className="flex flex-col gap-2 border-l-[3px] pl-4" style={{ borderColor: HIGHLIGHT_COLORS[highlight.color].bar }}>
        <span className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{chapter?.title}</span>
        <p className="line-clamp-6 font-serif text-[17px] leading-relaxed">“{highlight.text}”</p>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-xs font-semibold text-ink-2">Colour</span>
        {COLOR_ORDER.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={HIGHLIGHT_COLORS[c].label}
            aria-pressed={c === highlight.color}
            onClick={() => editHighlight(book.id, highlight.id, { color: c })}
            className={cx("press grid size-8 place-items-center rounded-full", c === highlight.color && "ring-2 ring-ink ring-offset-2")}
            style={{ background: HIGHLIGHT_COLORS[c].swatch }}
          >
            {c === highlight.color && <Check size={14} className="text-ink" />}
          </button>
        ))}
      </div>

      <label className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-ink-2">Your note</span>
        <textarea
          ref={noteRef}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={4}
          placeholder="What does this make you think of?"
          className="resize-none rounded-2xl border border-line bg-paper p-3.5 text-[15px] leading-relaxed outline-none focus:border-accent"
        />
      </label>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard?.writeText(quote);
            onToast("Quote copied");
          }}
          className="press flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line text-sm font-semibold"
        >
          <Copy size={16} /> Copy
        </button>
        <button
          type="button"
          onClick={async () => {
            const r = await shareText(highlight.note ? `${quote}\n\n${highlight.note}` : quote, book.title);
            if (r === "copied") onToast("Copied to share");
          }}
          className="press flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line text-sm font-semibold"
        >
          <Share2 size={16} /> Share
        </button>
        <button
          type="button"
          aria-label="Delete highlight"
          onClick={async () => {
            await removeHighlight(book.id, highlight.id);
            onToast("Highlight removed");
            onClose();
          }}
          className="press grid size-11 place-items-center rounded-full border border-line text-clay"
        >
          <Trash2 size={17} />
        </button>
      </div>
    </div>
  );
}
