"use client";

import { updateBook } from "./db";
import { splitSentences } from "./text";
import type { Book, Highlight, HighlightColor, SavedWord, TextRange } from "./types";

export const HIGHLIGHT_COLORS: Record<HighlightColor, { label: string; swatch: string; bar: string }> = {
  yellow: { label: "Yellow", swatch: "#F6DFA0", bar: "#E9C25A" },
  green: { label: "Green", swatch: "#BFE3C8", bar: "#7FC497" },
  blue: { label: "Blue", swatch: "#C9D7F8", bar: "#8FA8EE" },
  pink: { label: "Pink", swatch: "#F6C9D6", bar: "#E592AC" },
};
export const COLOR_ORDER = Object.keys(HIGHLIGHT_COLORS) as HighlightColor[];

// ---------- reading a selection ----------

/** Characters of `holder`'s text that come before (node, offset), clamped to the holder. */
function offsetIn(holder: Element, node: Node, offset: number) {
  if (!holder.contains(node)) {
    // Boundary outside the text (e.g. in a label next to it): before or after everything.
    return holder.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING ? (holder.textContent ?? "").length : 0;
  }
  const r = document.createRange();
  r.setStart(holder, 0);
  r.setEnd(node, offset);
  return r.toString().length;
}

/**
 * The paragraphs a selection covers, as character ranges. Each paragraph's text sits in an element
 * marked `data-ptext="<para index>"` whose text content is exactly the paragraph's text.
 */
export function rangesFromSelection(root: HTMLElement, chapter: number): { ranges: TextRange[]; text: string } | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  const holders = [...root.querySelectorAll<HTMLElement>("[data-ptext]")].filter((h) => range.intersectsNode(h));
  const ranges: TextRange[] = [];
  for (const h of holders) {
    const text = h.textContent ?? "";
    let start = h.contains(range.startContainer) ? offsetIn(h, range.startContainer, range.startOffset) : 0;
    let end = h.contains(range.endContainer) ? offsetIn(h, range.endContainer, range.endOffset) : text.length;
    // Don't keep stray spaces at the edges.
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (end > start) ranges.push({ chapter, para: Number(h.dataset.ptext), start, end });
  }
  if (!ranges.length) return null;
  const text = sel.toString().replace(/\s+/g, " ").trim();
  return { ranges, text };
}

/** A single word (letters, apostrophes, hyphens), suitable for the dictionary. */
export function singleWord(text: string) {
  const w = text.trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  return /^[\p{L}][\p{L}'’-]*$/u.test(w) && w.length <= 40 ? w : null;
}

export function sentenceAround(text: string, index: number) {
  return splitSentences(text).find((s) => index >= s.start && index < s.end)?.text.trim() ?? text;
}

// ---------- drawing ----------

export interface Deco {
  start: number;
  end: number;
  className: string;
  /** set on the span, e.g. the highlight id for taps */
  hl?: string;
}

export interface Segment {
  text: string;
  start: number;
  classNames: string[];
  hl?: string;
}

/** Cuts text at every decoration edge so each piece knows which decorations cover it. */
export function segment(text: string, decos: Deco[]): Segment[] {
  if (!decos.length) return [{ text, start: 0, classNames: [] }];
  const cuts = new Set([0, text.length]);
  for (const d of decos) {
    cuts.add(Math.max(0, Math.min(text.length, d.start)));
    cuts.add(Math.max(0, Math.min(text.length, d.end)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (a === b) continue;
    const on = decos.filter((d) => d.start <= a && d.end >= b);
    out.push({
      text: text.slice(a, b),
      start: a,
      classNames: on.map((d) => d.className),
      hl: on.find((d) => d.hl)?.hl,
    });
  }
  return out;
}

/** Highlights for one chapter, by paragraph. */
export function highlightsByPara(book: Book, chapter: number) {
  const map = new Map<number, Deco[]>();
  for (const h of book.highlights ?? []) {
    h.ranges.forEach((r, i) => {
      if (r.chapter !== chapter) return;
      const last = i === h.ranges.length - 1;
      const list = map.get(r.para) ?? [];
      list.push({ start: r.start, end: r.end, className: `hl hl-${h.color}`, hl: h.id });
      // A marker after the highlight when it carries a note (drawn with CSS, so it isn't part of the text).
      if (last && h.note) list.push({ start: r.end - 1, end: r.end, className: "hl-note-end", hl: h.id });
      map.set(r.para, list);
    });
  }
  return map;
}

// ---------- saving ----------

export async function addHighlight(bookId: string, ranges: TextRange[], text: string, color: HighlightColor) {
  const h: Highlight = { id: crypto.randomUUID(), ranges, text, color, createdAt: Date.now() };
  await updateBook(bookId, (b) => {
    b.highlights = [...(b.highlights ?? []), h];
  });
  return h;
}

export async function editHighlight(bookId: string, id: string, patch: Partial<Pick<Highlight, "color" | "note">>) {
  await updateBook(bookId, (b) => {
    b.highlights = (b.highlights ?? []).map((h) => (h.id === id ? { ...h, ...patch, updatedAt: Date.now() } : h));
  });
}

export async function removeHighlight(bookId: string, id: string) {
  await updateBook(bookId, (b) => {
    b.highlights = (b.highlights ?? []).filter((h) => h.id !== id);
  });
}

export async function saveWord(bookId: string, word: SavedWord) {
  await updateBook(bookId, (b) => {
    const rest = (b.words ?? []).filter((w) => w.word.toLowerCase() !== word.word.toLowerCase());
    b.words = [...rest, word];
  });
}

export async function removeWord(bookId: string, word: string) {
  await updateBook(bookId, (b) => {
    b.words = (b.words ?? []).filter((w) => w.word.toLowerCase() !== word.toLowerCase());
  });
}

/** Highlights sorted in reading order. */
export function inReadingOrder(highlights: Highlight[]) {
  const key = (h: Highlight) => h.ranges[0].chapter * 1e9 + h.ranges[0].para * 1e5 + h.ranges[0].start;
  return [...highlights].sort((a, b) => key(a) - key(b));
}

/** The book's highlights, notes, bookmarks and words as Markdown, for sharing or pasting elsewhere. */
export function notebookMarkdown(book: Book) {
  const lines = [`# ${book.title}`, book.author ? `_${book.author}_` : "", ""];
  let lastChapter = -1;
  for (const h of inReadingOrder(book.highlights ?? [])) {
    const c = h.ranges[0].chapter;
    if (c !== lastChapter) {
      lines.push(`## ${book.chapters[c]?.title ?? `Chapter ${c + 1}`}`, "");
      lastChapter = c;
    }
    lines.push(`> ${h.text}`);
    if (h.note) lines.push("", `**Note:** ${h.note}`);
    lines.push("");
  }
  const words = book.words ?? [];
  if (words.length) {
    lines.push("## Words", "");
    for (const w of words) lines.push(`- **${w.word}**${w.definition ? ` — ${w.definition}` : ""}`);
    lines.push("");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export async function shareText(text: string, title?: string) {
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({ text, title });
      return "shared" as const;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled" as const;
    }
  }
  await navigator.clipboard?.writeText(text);
  return "copied" as const;
}

export function relativeDate(ts: number) {
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "Last week";
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
