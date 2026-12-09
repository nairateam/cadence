"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BookA, Check, ChevronLeft, Pencil, Volume2 } from "lucide-react";
import { useBook, useVoiceReady, useBookId } from "@/lib/hooks";
import { getSample, putSample, updateBook } from "@/lib/db";
import { applyPronunciations, contextFor, pronunciationOptions } from "@/lib/text";
import { engineOf, synthesize } from "@/lib/voices";
import { pickDeviceVoice } from "@/lib/deviceVoice";
import { saveToDictionary } from "@/lib/prefs";
import type { Book } from "@/lib/types";
import { IconButton, Spinner, Switch, cx } from "@/components/ui";
import { NotFound } from "@/components/NotFound";

export default function ReviewPage() {
  const id = useBookId();
  const book = useBook(id);
  if (book === null) return <NotFound />;
  if (!book) return null;
  return <Review book={book} />;
}

function Review({ book }: { book: Book }) {
  const engine = engineOf(book.options);
  const configured = useVoiceReady(engine);
  const router = useRouter();
  const [choices, setChoices] = useState<Record<string, string>>(() => ({ ...book.pronunciations }));
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [remember, setRemember] = useState(true);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  const words = book.reviewWords;
  const reviewed = words.filter((w) => choices[w] !== undefined).length;

  async function hear(word: string, spoken: string, snippet: string) {
    if (!configured) return;
    const key = `${word}:${spoken}`;
    setError(null);
    setLoadingKey(key);
    if (engine === "device") {
      const u = new SpeechSynthesisUtterance(applyPronunciations(snippet.replace(/…/g, "").replace(/[“”]/g, ""), { [word]: spoken }));
      const v = pickDeviceVoice();
      if (v) {
        u.voice = v;
        u.lang = v.lang;
      }
      u.onend = u.onerror = () => setLoadingKey(null);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
      return;
    }
    try {
      const text = applyPronunciations(snippet.replace(/…/g, "").replace(/[“”]/g, ""), { [word]: spoken });
      const cacheKey = `pron:${engine}:${book.options.voice}:${text}`;
      let blob = await getSample(cacheKey);
      if (!blob) {
        blob = (await synthesize(text, book.options)).blob;
        await putSample(cacheKey, blob);
      }
      audio.current?.pause();
      audio.current = new Audio(URL.createObjectURL(blob));
      await audio.current.play();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't play that.");
    } finally {
      setLoadingKey(null);
    }
  }

  async function save() {
    const picked = Object.fromEntries(words.filter((w) => choices[w] !== undefined).map((w) => [w, choices[w]]));
    await updateBook(book.id, (b) => {
      b.pronunciations = { ...b.pronunciations, ...picked };
    });
    if (remember) saveToDictionary(picked);
    router.push(`/setup?id=${book.id}`);
  }

  return (
    <main className="pt-safe pb-10">
      <div className="flex flex-col gap-6 px-5 pt-1">
        <div className="flex items-center justify-between">
          <IconButton icon={ChevronLeft} label="Back" href={`/setup?id=${book.id}`} />
          <span className="text-[13px] font-medium text-ink-2">
            {reviewed} of {words.length} reviewed
          </span>
          <Link href={`/setup?id=${book.id}`} className="text-sm font-semibold text-accent">
            Skip
          </Link>
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-[34px] leading-[1.1] font-semibold tracking-[-0.02em]">How should these sound?</h1>
          <p className="text-sm leading-[1.45] text-ink-2">
            Names, acronyms and jargon trip up most voices. Tap an option to hear it in context, then keep the one that
            sounds right.
          </p>
        </div>

        {!words.length && <p className="text-sm text-ink-2">We didn’t find any tricky words in this PDF.</p>}

        {words.map((w) => {
          const ctx = contextFor(book.chapters, w);
          const options = pronunciationOptions(w);
          const chosen = choices[w];
          const isCustom = chosen !== undefined && !options.some((o) => o.spoken === chosen);
          const active = chosen === undefined;
          return (
            <section
              key={w}
              className={cx("flex flex-col gap-3.5 rounded-[18px] bg-surface p-4", active ? "ring-[1.5px] ring-accent" : "ring-1 ring-line")}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-serif text-[22px] font-semibold">{w}</p>
                  {ctx && (
                    <p className="mt-1 text-xs leading-[1.4] text-ink-2">
                      “{ctx.snippet}” · {ctx.chapterTitle}
                    </p>
                  )}
                </div>
                {!active && (
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-success-soft text-success">
                    <Check size={14} />
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {options.map((o) => {
                  const on = chosen === o.spoken;
                  return (
                    <button
                      key={o.label}
                      type="button"
                      onClick={() => {
                        setChoices({ ...choices, [w]: o.spoken });
                        if (ctx) hear(w, o.spoken, ctx.snippet);
                      }}
                      className={cx(
                        "press flex items-center gap-1.5 rounded-full px-3 py-[9px] text-[13px] font-semibold",
                        on ? "bg-ink text-paper" : "border border-line bg-paper",
                      )}
                    >
                      {loadingKey === `${w}:${o.spoken}` ? <Spinner size={13} /> : <Volume2 size={14} className={on ? "" : "text-ink-2"} />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
              <label
                className={cx(
                  "flex items-center gap-2 rounded-xl border bg-paper px-3 py-2.5",
                  isCustom ? "border-ink" : "border-line",
                )}
              >
                <Pencil size={14} className="shrink-0 text-ink-3" />
                <input
                  value={custom[w] ?? (isCustom ? chosen : "")}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCustom({ ...custom, [w]: v });
                    const next = { ...choices };
                    if (v.trim()) next[w] = v.trim();
                    else delete next[w];
                    setChoices(next);
                  }}
                  placeholder="Or type how it sounds…"
                  className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-3"
                />
                {isCustom && ctx && (
                  <button type="button" aria-label="Hear it" onClick={() => hear(w, chosen, ctx.snippet)} className="text-ink-2">
                    {loadingKey === `${w}:${chosen}` ? <Spinner size={13} /> : <Volume2 size={15} />}
                  </button>
                )}
              </label>
            </section>
          );
        })}

        {error && <p className="text-[13px] text-clay">{error}</p>}
        {book.status !== "draft" && (
          <p className="text-xs leading-snug text-ink-3">
            Changes apply to new recordings. Re-record from Voice & delivery to update audio you already have.
          </p>
        )}

        <div className="flex items-center gap-3 px-1">
          <BookA size={18} className="shrink-0 text-ink-2" />
          <p className="flex-1 text-[13px] leading-[1.4] text-ink-2">Save to my pronunciation dictionary for future PDFs</p>
          <Switch label="Save to dictionary" on={remember} onChange={setRemember} />
        </div>

        <button
          type="button"
          onClick={save}
          className="press h-14 rounded-full bg-ink text-[15px] font-semibold text-paper"
        >
          Save & continue
        </button>
      </div>
    </main>
  );
}
