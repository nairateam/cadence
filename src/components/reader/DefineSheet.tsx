"use client";

import { useEffect, useState } from "react";
import { BookmarkCheck, BookmarkPlus, Globe, Volume2, WifiOff } from "lucide-react";
import { lookup, shortDefinition, type Definition } from "@/lib/dictionary";
import { removeWord, saveWord } from "@/lib/annotations";
import { pickDeviceVoice } from "@/lib/deviceVoice";
import type { Book } from "@/lib/types";
import { Spinner } from "@/components/ui";

type State = { status: "loading" } | { status: "done"; def: Definition | null } | { status: "error"; message: string; offline: boolean };

/** What a word means, how it sounds, and a way to keep it. */
export function DefineSheet({
  book,
  word,
  chapter,
  para,
  context,
}: {
  book: Book;
  word: string;
  chapter: number;
  para: number;
  context: string;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const saved = (book.words ?? []).some((w) => w.word.toLowerCase() === word.toLowerCase());

  useEffect(() => {
    let alive = true;
    lookup(word)
      .then((def) => alive && setState({ status: "done", def }))
      .catch((e: Error) => alive && setState({ status: "error", message: e.message, offline: e.name === "OfflineError" || !navigator.onLine }));
    return () => {
      alive = false;
    };
  }, [word]);

  const def = state.status === "done" ? state.def : null;

  function pronounce() {
    if (def?.audio) {
      new Audio(def.audio).play().catch(() => speak());
      return;
    }
    speak();
  }
  function speak() {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(word);
    const v = pickDeviceVoice();
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  return (
    <div className="flex flex-col gap-4 pb-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-serif text-[30px] leading-tight font-semibold">{def?.word ?? word}</h2>
          <p className="text-[13px] text-ink-2">
            {[def?.phonetic, def?.meanings[0]?.partOfSpeech].filter(Boolean).join("  ·  ") || " "}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Pronounce ${word}`}
          onClick={pronounce}
          className="press grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"
        >
          <Volume2 size={19} />
        </button>
      </div>

      {state.status === "loading" && (
        <div className="flex items-center gap-2 py-6 text-sm text-ink-2">
          <Spinner size={14} /> Looking it up…
        </div>
      )}
      {state.status === "error" && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-paper p-4 text-[13px] leading-snug text-ink-2">
          {state.offline && <WifiOff size={16} className="mt-px shrink-0" />}
          <span>{state.message} You can still save the word and look it up later.</span>
        </div>
      )}
      {state.status === "done" && !def && (
        <p className="rounded-2xl bg-paper p-4 text-[13px] text-ink-2">No dictionary entry for “{word}”. Try searching the web.</p>
      )}
      {def && (
        <div className="flex max-h-[42dvh] flex-col gap-4 overflow-y-auto">
          {def.meanings.map((m, mi) => (
            <div key={mi} className="flex flex-col gap-2.5">
              {mi > 0 && <span className="text-xs font-semibold text-ink-3 italic">{m.partOfSpeech}</span>}
              {m.definitions.map((d, di) => (
                <div key={di} className="flex gap-3">
                  <span className="w-3 shrink-0 text-[13px] font-bold text-accent">{di + 1}</span>
                  <div className="flex flex-col gap-1">
                    <p className="text-[15px] leading-snug">{d.definition}</p>
                    {d.example && <p className="font-serif text-sm leading-snug text-ink-2 italic">“{d.example}”</p>}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2.5 pt-1">
        <button
          type="button"
          onClick={() =>
            saved
              ? removeWord(book.id, word)
              : saveWord(book.id, { word: def?.word ?? word, chapter, para, context, definition: shortDefinition(def), createdAt: Date.now() })
          }
          className="press flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-ink text-sm font-semibold text-paper"
        >
          {saved ? <BookmarkCheck size={17} /> : <BookmarkPlus size={17} />}
          {saved ? "Saved to your words" : "Save to vocabulary"}
        </button>
        <a
          href={`https://www.google.com/search?q=${encodeURIComponent(`define ${word}`)}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Search the web"
          className="press grid size-12 place-items-center rounded-full border border-line"
        >
          <Globe size={18} />
        </a>
      </div>
    </div>
  );
}
