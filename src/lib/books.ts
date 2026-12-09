import type { Book, BookOptions } from "./types";
import type { ParsedPdf } from "./pdf";
import { countSpoken, detectTrickyWords } from "./text";
import { getDictionary } from "./prefs";

const COVER_COLORS = ["#2F4A3A", "#B5532E", "#1B1916", "#3B36C4", "#6B4E2E", "#24505E", "#7A2E3A"];

export const DEFAULT_OPTIONS: BookOptions = {
  engine: "kokoro",
  voice: "amara",
  expressiveness: "natural",
  pauses: true,
  footnotes: false,
  captions: true,
};

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function newBook(parsed: ParsedPdf, fileName: string): Book {
  const now = Date.now();
  const reviewWords = detectTrickyWords(parsed.chapters);
  const dict = getDictionary();
  const pronunciations: Record<string, string> = {};
  for (const w of reviewWords) if (dict[w] !== undefined) pronunciations[w] = dict[w];
  return {
    id: crypto.randomUUID(),
    title: parsed.title,
    author: parsed.author,
    fileName,
    color: COVER_COLORS[hash(parsed.title) % COVER_COLORS.length],
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    chapters: parsed.chapters,
    stats: parsed.stats,
    options: { ...DEFAULT_OPTIONS },
    pronunciations,
    reviewWords,
    status: "draft",
    position: { chapter: 0, para: 0, offset: 0 },
    bookmarks: [],
    audioDone: 0,
    audioTotal: countSpoken(parsed.chapters, DEFAULT_OPTIONS),
    durationSec: 0,
  };
}

export function pendingReview(book: Book) {
  return book.reviewWords.filter((w) => book.pronunciations[w] === undefined);
}

/** Fraction of the spoken book that lies before the listening position. */
export function bookProgress(book: Book) {
  const opts = book.options;
  let before = 0;
  let total = 0;
  book.chapters.forEach((c, ci) => {
    c.paras.forEach((p, pi) => {
      if (p.kind === "footnote" && !opts.footnotes) return;
      if (p.kind === "caption" && !opts.captions) return;
      total += p.text.length;
      if (ci < book.position.chapter || (ci === book.position.chapter && pi < book.position.para)) before += p.text.length;
    });
  });
  return total ? before / total : 0;
}
