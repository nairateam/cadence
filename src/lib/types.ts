export type VoiceId = "amara" | "theo" | "june";
export type Expressiveness = "calm" | "natural" | "expressive";
/** kokoro = free on-device AI voice · device = the phone's built-in voice, spoken live · openai = paid API */
export type Engine = "kokoro" | "device" | "openai";

/** title = the chapter heading itself, spoken first and shown as the big chapter title. */
export type ParaKind = "title" | "h" | "p" | "caption" | "footnote";

export interface Para {
  kind: ParaKind;
  text: string;
}

export interface Chapter {
  title: string;
  paras: Para[];
}

export interface BookOptions {
  /** missing on books created before engines existed; treated as kokoro */
  engine?: Engine;
  voice: VoiceId;
  expressiveness: Expressiveness;
  pauses: boolean;
  footnotes: boolean;
  captions: boolean;
}

export interface ParseStats {
  pages: number;
  words: number;
  removedLines: number;
  footnotes: number;
  captions: number;
  tableRows: number;
}

export interface Position {
  chapter: number;
  para: number;
  offset: number;
}

export interface Bookmark {
  chapter: number;
  para: number;
  createdAt: number;
}

export type BookStatus = "draft" | "converting" | "ready" | "error";

export interface Book {
  id: string;
  title: string;
  author: string;
  fileName: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number;
  chapters: Chapter[];
  stats: ParseStats;
  options: BookOptions;
  /** word -> how it should be spoken. A key being present means the word was reviewed. */
  pronunciations: Record<string, string>;
  reviewWords: string[];
  status: BookStatus;
  errorMessage?: string;
  /** listening position */
  position: Position;
  /** reading position, when different from listening */
  readPosition?: { chapter: number; para: number };
  bookmarks: Bookmark[];
  audioDone: number;
  audioTotal: number;
  durationSec: number;
}

export interface SegMeta {
  key: string;
  bookId: string;
  chapter: number;
  para: number;
  duration: number;
  /** loudness, 4 values per second, 0-100 */
  peaks: number[];
}
