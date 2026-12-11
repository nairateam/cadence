"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { Book, TextRange } from "@/lib/types";

const MAX_RESULTS = 200;

interface Hit extends TextRange {
  before: string;
  match: string;
  after: string;
}

function findAll(book: Book, query: string): Hit[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: Hit[] = [];
  book.chapters.forEach((c, ci) => {
    c.paras.forEach((p, pi) => {
      const lower = p.text.toLowerCase();
      let at = lower.indexOf(q);
      while (at !== -1 && hits.length < MAX_RESULTS) {
        const from = Math.max(0, at - 50);
        const to = Math.min(p.text.length, at + q.length + 60);
        hits.push({
          chapter: ci,
          para: pi,
          start: at,
          end: at + q.length,
          before: (from > 0 ? "…" : "") + p.text.slice(from, at),
          match: p.text.slice(at, at + q.length),
          after: p.text.slice(at + q.length, to) + (to < p.text.length ? "…" : ""),
        });
        at = lower.indexOf(q, at + q.length);
      }
    });
  });
  return hits;
}

/** Find words or phrases anywhere in the book and jump to them. */
export function SearchPanel({ book, onGo, onClose }: { book: Book; onGo: (hit: TextRange) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const hits = useMemo(() => findAll(book, deferred), [book, deferred]);
  const chapters = new Set(hits.map((h) => h.chapter)).size;
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="pt-safe fade-up fixed inset-0 z-50 mx-auto flex max-w-[440px] flex-col bg-surface text-ink">
      <div className="flex items-center gap-3 px-4 pt-1 pb-3">
        <label className="flex h-11 flex-1 items-center gap-2 rounded-[14px] border-[1.5px] border-accent bg-paper px-3.5">
          <Search size={17} className="text-ink-2" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search this book"
            enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          />
        </label>
        <button type="button" onClick={onClose} className="text-sm font-semibold text-accent">
          Cancel
        </button>
      </div>
      <p className="px-5 pb-2 text-xs font-semibold text-ink-3">
        {deferred.trim().length < 2
          ? "Type at least two letters"
          : hits.length
            ? `${hits.length >= MAX_RESULTS ? `${MAX_RESULTS}+` : hits.length} ${hits.length === 1 ? "result" : "results"} in ${chapters} ${chapters === 1 ? "chapter" : "chapters"}`
            : "No matches"}
      </p>
      <ul className="flex-1 overflow-y-auto px-5 pb-10">
        {hits.map((h, i) => (
          <li key={i} className="border-b border-line">
            <button type="button" onClick={() => onGo(h)} className="flex w-full flex-col gap-1.5 py-3.5 text-left">
              <span className="text-[11px] font-semibold text-ink-3">
                Ch. {h.chapter + 1} · {book.chapters[h.chapter].title}
              </span>
              <span className="font-serif text-[15px] leading-snug text-ink-2">
                {h.before}
                <mark className="rounded-[3px] bg-highlight px-0.5 font-semibold text-ink">{h.match}</mark>
                {h.after}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
