import type { Chapter, Para, ParseStats } from "./types";
import { splitSentences, wordCount } from "./text";

interface Item {
  str: string;
  x: number;
  y: number;
  size: number;
  w: number;
}

interface Line {
  text: string;
  x: number;
  y: number;
  size: number;
  width: number;
  page: number;
  /** 0 = bottom of the page, 1 = top */
  rel: number;
  kind: "p" | "h" | "footnote" | "caption" | "drop";
}

interface Block extends Para {
  size: number;
  page: number;
  lastY: number;
  lastWidth: number;
}

export interface ParsedPdf {
  title: string;
  author: string;
  chapters: Chapter[];
  stats: ParseStats;
}

export class NoTextError extends Error {}

const PAGE_NUMBER = /^(page\s*)?([\divxlc]+)(\s*(of|\/)\s*\d+)?$|^[-–—]\s*\d+\s*[-–—]$/i;
const CAPTION = /^(figure|fig\.|table|chart|exhibit|graph|source)\s*[\dIVX.:]/i;
const LIST_START = /^([•▪◦●○■□–—-]|\d{1,2}[.)]|[a-z][.)])\s/;
const ENDS_SENTENCE = /[.!?…:;"”’)\]]$/;

const median = (xs: number[], q = 0.5) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};

function joinText(a: string, b: string) {
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

function linesFromItems(items: Item[], page: number, bottom: number, height: number): Line[] {
  const groups: Item[][] = [];
  let cur: Item[] = [];
  for (const it of items) {
    const last = cur[cur.length - 1];
    const tol = Math.max(1.5, Math.min(it.size || 10, last?.size || 10) * 0.5);
    const newLine = last && (Math.abs(it.y - last.y) > tol || it.x < last.x + last.w - (it.size || 10) * 2);
    if (newLine) {
      groups.push(cur);
      cur = [];
    }
    cur.push(it);
  }
  if (cur.length) groups.push(cur);

  const lines: Line[] = [];
  for (const g of groups) {
    const dom = g.reduce((a, b) => (b.str.trim().length > a.str.trim().length ? b : a));
    let text = "";
    let prev: Item | null = null;
    for (const it of g) {
      const isMarker = it.size < dom.size * 0.8 && /^[\d*†‡,]+$/.test(it.str.trim());
      if (isMarker) continue;
      if (prev) {
        const gap = it.x - (prev.x + prev.w);
        if (gap > dom.size * 0.15 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += " ";
      }
      text += it.str;
      prev = it;
    }
    text = text.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const xs = g.map((i) => i.x);
    const ends = g.map((i) => i.x + i.w);
    lines.push({
      text,
      x: Math.min(...xs),
      y: dom.y,
      size: dom.size,
      width: Math.max(...ends) - Math.min(...xs),
      page,
      rel: height ? (dom.y - bottom) / height : 0.5,
      kind: "p",
    });
  }
  return lines;
}

export async function parsePdf(file: File, onProgress?: (page: number, total: number) => void): Promise<ParsedPdf> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;

  const pages: Line[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const [, y0, , y1] = page.view;
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str) continue;
      const [a, b, c, d, x, y] = it.transform as number[];
      items.push({ str: it.str, x, y, w: it.width, size: Math.hypot(c, d) || Math.hypot(a, b) || it.height });
    }
    pages.push(linesFromItems(items, p, y0, y1 - y0));
    page.cleanup();
    onProgress?.(p, doc.numPages);
  }

  const meta = await doc.getMetadata().catch(() => null);
  const info = (meta?.info ?? {}) as { Title?: string; Author?: string };
  await task.destroy();

  const all = pages.flat();
  const totalChars = all.reduce((n, l) => n + l.text.length, 0);
  if (totalChars < 200) {
    throw new NoTextError(
      "We couldn't find any text in this PDF. It looks like a scanned image — Cadence needs a PDF with selectable text.",
    );
  }

  // Headers, footers and page numbers: short lines near the page edge that repeat across pages.
  let removedLines = 0;
  const norm = (t: string) => t.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const edgeCounts = new Map<string, number>();
  for (const lines of pages) {
    const seen = new Set<string>();
    for (const l of lines) if (l.rel > 0.9 || l.rel < 0.1) seen.add(norm(l.text));
    seen.forEach((k) => edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1));
  }
  const repeatThreshold = Math.max(2, Math.ceil(pages.length * 0.3));
  for (const l of all) {
    const atEdge = l.rel > 0.9 || l.rel < 0.1;
    if (!atEdge) continue;
    if (PAGE_NUMBER.test(l.text) || (pages.length >= 3 && (edgeCounts.get(norm(l.text)) ?? 0) >= repeatThreshold)) {
      l.kind = "drop";
      removedLines++;
    }
  }

  // Body text size = most common size, weighted by characters.
  const sizeWeight = new Map<number, number>();
  for (const l of all) {
    if (l.kind === "drop") continue;
    const s = Math.round(l.size * 2) / 2;
    sizeWeight.set(s, (sizeWeight.get(s) ?? 0) + l.text.length);
  }
  const body = [...sizeWeight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;

  let tableRows = 0;
  for (const l of all) {
    if (l.kind === "drop") continue;
    const tokens = l.text.split(" ");
    const numeric = tokens.filter((t) => /^[\d.,%$€£¥()+\-–]+$/.test(t)).length;
    if (tokens.length >= 3 && numeric / tokens.length >= 0.6 && l.text.length < 200) {
      l.kind = "drop";
      tableRows++;
    } else if (l.size >= body * 1.15 && l.text.length <= 150 && /[A-Za-z]/.test(l.text)) {
      l.kind = "h";
    } else if (CAPTION.test(l.text)) {
      l.kind = "caption";
    } else if (l.size <= body * 0.88 && l.rel < 0.4 && /[A-Za-z]/.test(l.text)) {
      l.kind = "footnote";
    }
  }

  const bodyLines = all.filter((l) => l.kind === "p");
  const gaps: number[] = [];
  for (let i = 1; i < bodyLines.length; i++) {
    const a = bodyLines[i - 1];
    const b = bodyLines[i];
    const d = a.y - b.y;
    if (a.page === b.page && d > 0 && d < body * 2.5) gaps.push(d);
  }
  const lineGap = median(gaps) || body * 1.25;
  const fullWidth = median(bodyLines.map((l) => l.width), 0.75) || 400;

  // Assemble paragraphs.
  const blocks: Block[] = [];
  let breakNext = false;
  for (const lines of pages) {
    const leftMargin = Math.min(...lines.filter((l) => l.kind === "p").map((l) => l.x), Infinity);
    let firstBodyOnPage = true;
    for (const l of lines) {
      if (l.kind === "drop") {
        if (l.rel >= 0.1 && l.rel <= 0.9) breakNext = true;
        continue;
      }
      const cur = blocks[blocks.length - 1];
      const samePage = cur?.page === l.page;
      const gap = samePage ? cur.lastY - l.y : Infinity;
      let target: Block | undefined;

      if (!breakNext && cur) {
        if (l.kind === "h") {
          if (cur.kind === "h" && samePage && Math.abs(cur.size - l.size) < 0.6 && gap > 0 && gap < l.size * 2) target = cur;
        } else if (l.kind === "footnote") {
          if (cur.kind === "footnote" && samePage && !/^(\d+|[*†‡])\s/.test(l.text)) target = cur;
        } else if (l.kind === "caption") {
          target = undefined;
        } else if (cur.kind === "caption" && samePage && l.size < body * 0.97 && Math.abs(cur.size - l.size) < 0.6) {
          target = cur;
        } else if (l.kind === "p") {
          if (samePage && cur.kind === "p") {
            const shortEnd = ENDS_SENTENCE.test(cur.text) && cur.lastWidth < fullWidth * 0.85;
            const indented = l.x - leftMargin > body * 1.2 && ENDS_SENTENCE.test(cur.text);
            if (gap > 0 && gap <= lineGap * 1.45 && !shortEnd && !indented && !LIST_START.test(l.text)) target = cur;
          } else if (!samePage && firstBodyOnPage) {
            // A paragraph that runs over the page break; footnotes may sit in between.
            let k = blocks.length - 1;
            while (k >= 0 && (blocks[k].kind === "footnote" || blocks[k].kind === "caption")) k--;
            const lastP = blocks[k];
            if (lastP?.kind === "p" && lastP.page === l.page - 1 && !ENDS_SENTENCE.test(lastP.text)) target = lastP;
          }
        }
      }

      if (target) {
        target.text = joinText(target.text, l.text);
        target.lastY = l.y;
        target.lastWidth = l.width;
        target.page = l.page;
      } else {
        blocks.push({ kind: l.kind, text: l.text, size: l.size, page: l.page, lastY: l.y, lastWidth: l.width });
      }
      if (l.kind === "p") firstBodyOnPage = false;
      breakNext = false;
    }
  }

  // Chapters: the largest heading size that occurs at least twice.
  const headingSizes = new Map<number, number>();
  for (const b of blocks) if (b.kind === "h") headingSizes.set(Math.round(b.size * 2) / 2, (headingSizes.get(Math.round(b.size * 2) / 2) ?? 0) + 1);
  const sizesDesc = [...headingSizes.entries()].sort((a, b) => b[0] - a[0]);
  const chapterSize = (sizesDesc.find(([, n]) => n >= 2) ?? sizesDesc[0])?.[0];

  let chapters: Chapter[] = [];
  for (const b of blocks) {
    const isChapter = b.kind === "h" && chapterSize !== undefined && Math.abs(Math.round(b.size * 2) / 2 - chapterSize) < 0.6;
    if (isChapter) {
      chapters.push({ title: b.text, paras: [{ kind: "title", text: b.text }] });
      continue;
    }
    if (!chapters.length) chapters.push({ title: "Opening", paras: [] });
    for (const piece of splitLong(b.text)) chapters[chapters.length - 1].paras.push({ kind: b.kind, text: piece });
  }

  // Fold chapters with no body text (title pages, "Part One" dividers) into the next one.
  const merged: Chapter[] = [];
  let carry: Para[] = [];
  chapters.forEach((c, i) => {
    const hasBody = c.paras.some((p) => p.kind === "p");
    if (!hasBody && i < chapters.length - 1) {
      carry.push(...c.paras.map((p) => ({ kind: "h" as const, text: p.text })));
      return;
    }
    if (carry.length) {
      c.paras = [...carry, ...c.paras];
      carry = [];
    }
    merged.push(c);
  });
  chapters = merged.filter((c) => c.paras.length);

  const firstHeading = blocks.filter((b) => b.kind === "h" && b.page <= 2).sort((a, b) => b.size - a.size)[0]?.text;
  const metaTitle = (info.Title ?? "").replace(/^Microsoft (Word|PowerPoint) - /, "").replace(/\.(docx?|pptx?)$/i, "").trim();
  const title =
    (metaTitle && !/^untitled/i.test(metaTitle) ? metaTitle : "") ||
    (firstHeading && firstHeading.length < 90 ? firstHeading : "") ||
    file.name.replace(/\.pdf$/i, "");
  if (chapters.length === 1 && chapters[0].title === "Opening") chapters[0].title = title;

  return {
    title,
    author: (info.Author ?? "").trim(),
    chapters,
    stats: {
      pages: pages.length,
      words: chapters.reduce((n, c) => n + c.paras.reduce((m, p) => m + wordCount(p.text), 0), 0),
      removedLines,
      footnotes: blocks.filter((b) => b.kind === "footnote").length,
      captions: blocks.filter((b) => b.kind === "caption").length,
      tableRows,
    },
  };
}

/** Keep each narrated chunk comfortably under the speech API's input limit. */
function splitLong(text: string, max = 1200): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let buf = "";
  for (const s of splitSentences(text)) {
    if (buf && buf.length + s.text.length > max) {
      out.push(buf.trim());
      buf = "";
    }
    buf += s.text;
    while (buf.length > max * 1.5) {
      const cut = buf.lastIndexOf(" ", max) > 0 ? buf.lastIndexOf(" ", max) : max;
      out.push(buf.slice(0, cut).trim());
      buf = buf.slice(cut);
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
