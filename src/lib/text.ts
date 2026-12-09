import type { BookOptions, Chapter, Para } from "./types";

export interface Sentence {
  text: string;
  start: number;
  end: number;
}

const sentenceCache = new Map<string, Sentence[]>();

export function splitSentences(text: string): Sentence[] {
  const cached = sentenceCache.get(text);
  if (cached) return cached;
  const out: Sentence[] = [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new Intl.Segmenter("en", { granularity: "sentence" });
    for (const s of seg.segment(text)) {
      if (s.segment.trim()) out.push({ text: s.segment, start: s.index, end: s.index + s.segment.length });
    }
  } else {
    const re = /[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  if (!out.length) out.push({ text, start: 0, end: text.length });
  if (sentenceCache.size > 2000) sentenceCache.clear();
  sentenceCache.set(text, out);
  return out;
}

/** Which sentence is being spoken, assuming speech time is proportional to characters. */
export function sentenceAt(text: string, fraction: number) {
  const sentences = splitSentences(text);
  const target = Math.max(0, Math.min(1, fraction)) * text.length;
  const idx = sentences.findIndex((s) => target < s.end);
  return idx === -1 ? sentences.length - 1 : idx;
}

export function isSpoken(para: Para, opts: BookOptions) {
  if (para.kind === "footnote") return opts.footnotes;
  if (para.kind === "caption") return opts.captions;
  return true;
}

export function spokenIndexes(chapter: Chapter, opts: BookOptions) {
  const out: number[] = [];
  chapter.paras.forEach((p, i) => isSpoken(p, opts) && out.push(i));
  return out;
}

export function countSpoken(chapters: Chapter[], opts: BookOptions) {
  return chapters.reduce((n, c) => n + spokenIndexes(c, opts).length, 0);
}

export function wordCount(text: string) {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}

/** ~15 characters of text per second of narration at 1x. */
export const CHARS_PER_SEC = 15;

export function estimateSeconds(chapters: Chapter[], opts: BookOptions) {
  let chars = 0;
  for (const c of chapters) for (const p of c.paras) if (isSpoken(p, opts)) chars += p.text.length;
  return chars / CHARS_PER_SEC;
}

/** gpt-4o-mini-tts is roughly $0.015 per minute of generated audio. */
export function estimateCost(seconds: number) {
  return (seconds / 60) * 0.015;
}

// ---------- pronunciation ----------

const ROMAN = /^[IVXLCDM]+$/;
const EASY_CAPS = new Set(["OK", "TV", "US", "UK", "USA", "AM", "PM", "AI", "PDF", "CEO", "FAQ", "ID", "DIY", "VIP", "UN", "EU", "BBC", "NASA", "FBI", "CIA", "GDP"]);
const ALNUM_EASY = /^\d+(st|nd|rd|th|s|k|m|km|kg|g|mm|cm|ml|mb|gb|tb|x|am|pm|bn|b|h|min|hrs?)$/i;

function classify(word: string): "acronym" | "mixed" | "alnum" | null {
  if (/^[A-Z]{2,6}s?$/.test(word) && !ROMAN.test(word) && !EASY_CAPS.has(word.replace(/s$/, ""))) return "acronym";
  if (/^[a-z]+[A-Z][A-Za-z]*$/.test(word) || /^[A-Z][a-z]+[A-Z][A-Za-z]*$/.test(word)) {
    if (/^Mc[A-Z]/.test(word) || /^Mac[A-Z]/.test(word)) return null;
    return "mixed";
  }
  if (/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9]+$/.test(word) && !ALNUM_EASY.test(word)) return "alnum";
  return null;
}

export function detectTrickyWords(chapters: Chapter[], limit = 10) {
  const freq = new Map<string, number>();
  for (const c of chapters) {
    for (const p of c.paras) {
      const letters = p.text.replace(/[^A-Za-z]/g, "");
      const upperRatio = letters ? letters.replace(/[^A-Z]/g, "").length / letters.length : 0;
      if (upperRatio > 0.5) continue; // shouty headings are not acronyms
      for (const w of p.text.match(/[A-Za-z0-9]+/g) ?? []) {
        if (classify(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
      }
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w);
}

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const ORDINAL_Q = ["first", "second", "third", "fourth"];

export interface PronOption {
  label: string;
  spoken: string;
}

export function pronunciationOptions(word: string): PronOption[] {
  const plural = /^[A-Z]{2,}s$/.test(word);
  const spelled = (plural ? word.slice(0, -1) : word)
    .split("")
    .map((ch) => (/\d/.test(ch) ? DIGITS[Number(ch)] : ch.toUpperCase()));
  const q = word.match(/^Q([1-4])$/i);
  if (q) {
    const n = Number(q[1]);
    return [
      { label: `Q ${DIGITS[n]}`, spoken: `Q ${DIGITS[n]}` },
      { label: `${ORDINAL_Q[n - 1][0].toUpperCase()}${ORDINAL_Q[n - 1].slice(1)} quarter`, spoken: `${ORDINAL_Q[n - 1]} quarter` },
    ];
  }
  const kind = classify(word);
  const spelledOut = spelled.join("-") + (plural ? "s" : "");
  if (kind === "alnum") {
    return [
      { label: word, spoken: word },
      { label: spelled.join(" "), spoken: spelled.join(" ") },
    ];
  }
  return [
    { label: `Say “${word}”`, spoken: word },
    { label: spelledOut, spoken: spelledOut },
  ];
}

export function contextFor(chapters: Chapter[], word: string) {
  const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(word)}(?![A-Za-z0-9])`);
  for (let ci = 0; ci < chapters.length; ci++) {
    for (const p of chapters[ci].paras) {
      const m = re.exec(p.text);
      if (!m) continue;
      const s = splitSentences(p.text).find((x) => m.index >= x.start && m.index < x.end);
      let snippet = (s?.text ?? p.text).trim();
      if (snippet.length > 140) {
        const at = snippet.indexOf(word);
        const from = Math.max(0, at - 60);
        snippet = (from > 0 ? "…" : "") + snippet.slice(from, from + 130).trim() + "…";
      }
      return { chapter: ci, chapterTitle: chapters[ci].title, snippet };
    }
  }
  return null;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function applyPronunciations(text: string, map: Record<string, string>) {
  let out = text;
  for (const [word, spoken] of Object.entries(map)) {
    if (!spoken || spoken === word) continue;
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(word)}(?![A-Za-z0-9])`, "g"), spoken);
  }
  return out;
}

// ---------- formatting ----------

const NUM_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

export function chapterLabel(n: number) {
  return `Chapter ${n <= 20 ? NUM_WORDS[n] : n}`;
}

export function fmtDuration(sec: number) {
  const m = Math.max(1, Math.round(sec / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function fmtRate(rate: number) {
  return `${rate % 1 === 0 ? rate.toFixed(1) : String(Number(rate.toFixed(2)))}×`;
}
