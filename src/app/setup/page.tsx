"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Info, KeyRound, Pause, Play, X } from "lucide-react";
import { useBook, useVoiceReady, useBookId } from "@/lib/hooks";
import { clearAudio, getSample, putSample, updateBook } from "@/lib/db";
import { pendingReview } from "@/lib/books";
import { countSpoken, estimateCost, estimateSeconds, fmtDuration, splitSentences } from "@/lib/text";
import { NARRATORS, VOICE_IDS, requestSpeech } from "@/lib/voices";
import type { Book, BookOptions, VoiceId } from "@/lib/types";
import { useConverter } from "@/components/ConverterProvider";
import { usePlayer } from "@/components/PlayerProvider";
import { IconButton, Segmented, Spinner, Switch, cx } from "@/components/ui";
import { NotFound } from "@/components/NotFound";

function sampleText(paras: { kind: string; text: string }[]) {
  const p = paras.find((x) => x.kind === "p" && x.text.length > 80)?.text ?? paras[0]?.text ?? "";
  let out = "";
  for (const s of splitSentences(p)) {
    if (out && out.length + s.text.length > 260) break;
    out += s.text;
  }
  return out.trim().slice(0, 400);
}

export default function SetupPage() {
  const id = useBookId();
  const book = useBook(id);
  if (book === null) return <NotFound />;
  if (!book) return null;
  return <Setup book={book} />;
}

function Setup({ book }: { book: Book }) {
  const configured = useVoiceReady();
  const converter = useConverter();
  const player = usePlayer();
  const router = useRouter();
  const [opts, setOpts] = useState<BookOptions>(book.options);
  const [sample, setSample] = useState<{ voice: VoiceId; state: "loading" | "playing" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  const text = useMemo(() => sampleText(book.chapters.flatMap((c) => c.paras)), [book.chapters]);

  const pending = pendingReview(book);
  const seconds = estimateSeconds(book.chapters, opts);
  const parts = countSpoken(book.chapters, opts);
  const readyMinutes = Math.max(1, Math.round((parts / 3) * 5 / 60));
  const recorded = book.status !== "draft";
  const dirty = JSON.stringify(opts) !== JSON.stringify(book.options);
  const set = (patch: Partial<BookOptions>) => setOpts({ ...opts, ...patch });

  async function playSample(voice: VoiceId) {
    setError(null);
    if (sample?.voice === voice) {
      audio.current?.pause();
      setSample(null);
      return;
    }
    audio.current?.pause();
    setSample({ voice, state: "loading" });
    try {
      const o = { ...opts, voice };
      const key = `${voice}:${o.expressiveness}:${o.pauses}:${text}`;
      let blob = await getSample(key);
      if (!blob) {
        blob = await requestSpeech(text, o);
        await putSample(key, blob);
      }
      const a = new Audio(URL.createObjectURL(blob));
      audio.current = a;
      a.onended = () => setSample((s) => (s?.voice === voice ? null : s));
      setSample({ voice, state: "playing" });
      await a.play();
    } catch (e) {
      setSample(null);
      setError(e instanceof Error ? e.message : "Couldn't play the sample.");
    }
  }

  async function create() {
    if (recorded && !confirm("Re-record the whole book with these settings? The current audio will be replaced.")) return;
    audio.current?.pause();
    converter.stop(book.id);
    if (player.bookId === book.id) player.unload();
    if (recorded) await clearAudio(book.id);
    await updateBook(book.id, (b) => {
      b.options = opts;
      b.status = "converting";
      b.audioDone = 0;
      b.durationSec = 0;
      b.audioTotal = countSpoken(b.chapters, opts);
      b.errorMessage = undefined;
    });
    converter.start(book.id);
    router.push(`/converting?id=${book.id}`);
  }

  const checks: { ok: boolean | "info"; text: string; link?: { href: string; label: string } }[] = [
    { ok: true, text: `${book.chapters.length} ${book.chapters.length === 1 ? "chapter" : "chapters"} & headings detected` },
    book.stats.removedLines
      ? { ok: true, text: "Headers, footers & page numbers removed" }
      : { ok: true, text: "Clean text — nothing to strip out" },
  ];
  if (book.stats.tableRows) checks.push({ ok: "info", text: `${book.stats.tableRows} table rows skipped — numbers read poorly aloud` });
  if (pending.length)
    checks.push({
      ok: false,
      text: `${pending.length} ${pending.length === 1 ? "word needs" : "words need"} a pronunciation check`,
      link: { href: `/review?id=${book.id}`, label: "Review" },
    });
  else
    checks.push({
      ok: true,
      text: book.reviewWords.length ? "Pronunciations checked" : "No tricky words found",
      link: book.reviewWords.length ? { href: `/review?id=${book.id}`, label: "Edit" } : undefined,
    });

  return (
    <main className="pt-safe pb-10">
      <div className="flex flex-col gap-[26px] px-5 pt-1">
        <div className="flex items-center justify-between">
          <IconButton icon={ChevronLeft} label="Back" href="/" />
          <span className="text-[13px] font-medium text-ink-2">{recorded ? "Voice & delivery" : "New audiobook"}</span>
          <IconButton icon={X} label="Close" href={`/read?id=${book.id}`} />
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-[34px] leading-[1.1] font-semibold tracking-[-0.02em]">Give it a voice</h1>
          <p className="text-sm leading-[1.45] text-ink-2">
            We read your PDF like a person would — pausing at commas, slowing for headings, skipping page numbers.
          </p>
        </div>

        <section className="rounded-[18px] border border-line bg-surface">
          <div className="flex items-center gap-3 p-4">
            <div className="grid h-12 w-10 shrink-0 place-items-center rounded-md bg-clay-soft text-[10px] font-bold text-clay">PDF</div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold">{book.fileName}</p>
              <p className="text-xs text-ink-2">
                {book.stats.pages} pages · {book.stats.words.toLocaleString()} words · ~{fmtDuration(seconds)}
              </p>
            </div>
          </div>
          <div className="h-px bg-line" />
          <ul className="flex flex-col gap-2.5 p-4">
            {checks.map((c) => (
              <li key={c.text} className="flex items-center gap-2.5 text-[13px]">
                {c.ok === true ? (
                  <CircleCheck size={16} className="shrink-0 text-success" />
                ) : c.ok === "info" ? (
                  <Info size={16} className="shrink-0 text-ink-3" />
                ) : (
                  <CircleAlert size={16} className="shrink-0 text-clay" />
                )}
                <span className="flex-1">{c.text}</span>
                {c.link && (
                  <Link href={c.link.href} className="font-semibold text-accent">
                    {c.link.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>

        {!configured && (
          <Link
            href="/settings"
            className="press flex gap-3 rounded-[18px] border border-amber/60 bg-highlight/40 p-4 text-[13px] leading-snug"
          >
            <KeyRound size={18} className="mt-px shrink-0 text-[#8A5A00]" />
            <p className="flex-1">
              <b className="font-semibold">Add your OpenAI key to hear voices.</b> Paste it once in Settings — it stays on
              this device. You can still read this book now.
            </p>
            <ChevronRight size={18} className="mt-px shrink-0 text-[#8A5A00]" />
          </Link>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-ink-2">Narrator</h2>
          {VOICE_IDS.map((v) => {
            const n = NARRATORS[v];
            const on = opts.voice === v;
            const s = sample?.voice === v ? sample.state : null;
            return (
              <div
                key={v}
                role="radio"
                aria-checked={on}
                tabIndex={0}
                onClick={() => set({ voice: v })}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && set({ voice: v })}
                className={cx(
                  "press flex cursor-pointer items-center gap-3.5 rounded-[18px] p-3.5",
                  on ? "bg-surface ring-[1.5px] ring-accent" : "ring-1 ring-line",
                )}
              >
                <button
                  type="button"
                  aria-label={`Play ${n.name} sample`}
                  disabled={!configured || !text}
                  onClick={(e) => {
                    e.stopPropagation();
                    set({ voice: v });
                    playSample(v);
                  }}
                  className={cx(
                    "press grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-40",
                    on ? "bg-accent text-white" : "border border-line bg-paper",
                  )}
                >
                  {s === "loading" ? <Spinner size={15} /> : s === "playing" ? <Pause size={16} fill="currentColor" /> : <Play size={15} className="translate-x-px" fill="currentColor" />}
                </button>
                <div className="flex-1">
                  <p className="text-[15px] font-semibold">{n.name}</p>
                  <p className="text-xs text-ink-2">{n.desc}</p>
                </div>
                <VoiceBars playing={s === "playing"} on={on} seed={v.length * 7} />
              </div>
            );
          })}
          {error && <p className="text-[13px] text-clay">{error}</p>}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-ink-2">Delivery</h2>
          <Segmented
            value={opts.expressiveness}
            onChange={(v) => set({ expressiveness: v })}
            options={[
              { value: "calm", label: "Calm" },
              { value: "natural", label: "Natural" },
              { value: "expressive", label: "Expressive" },
            ]}
          />
          <div className="rounded-[18px] border border-line bg-surface px-4 py-1">
            {[
              { k: "pauses" as const, label: "Natural breaths & pauses", hint: "Adds the rhythm of real speech" },
              {
                k: "footnotes" as const,
                label: "Read footnotes",
                hint: book.stats.footnotes ? `${book.stats.footnotes} found · off keeps the story flowing` : "None found in this PDF",
              },
              { k: "captions" as const, label: "Read figure & table captions", hint: book.stats.captions ? `${book.stats.captions} found` : "None found in this PDF" },
            ].map((t, i) => (
              <div key={t.k} className={cx("flex items-center gap-3 py-[13px]", i < 2 && "border-b border-line")}>
                <div className="flex-1">
                  <p className="text-sm font-medium">{t.label}</p>
                  <p className="text-xs text-ink-2">{t.hint}</p>
                </div>
                <Switch label={t.label} on={opts[t.k]} onChange={(v) => set({ [t.k]: v })} />
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-3">
          {recorded && !dirty ? (
            <Link
              href={`/${book.status === "ready" ? "listen" : "converting"}?id=${book.id}`}
              className="press flex h-14 items-center justify-center gap-2.5 rounded-full bg-ink text-[15px] font-semibold text-paper"
            >
              <AudioLines size={18} /> {book.status === "ready" ? "Listen now" : "See recording progress"}
            </Link>
          ) : (
            <button
              type="button"
              onClick={create}
              disabled={!configured}
              className="press flex h-14 items-center justify-center gap-2.5 rounded-full bg-ink text-[15px] font-semibold text-paper disabled:opacity-40"
            >
              <AudioLines size={18} />
              {recorded ? "Re-record audiobook" : "Create audiobook"}
              <span className="text-[13px] font-normal text-ink-3">· ready in ~{readyMinutes} min</span>
            </button>
          )}
          <p className="text-center text-xs text-ink-3">
            About {fmtDuration(seconds)} of audio · roughly ${estimateCost(seconds).toFixed(2)} on your OpenAI account
          </p>
          <Link href={`/read?id=${book.id}`} className="py-1 text-center text-sm font-semibold text-accent">
            Just read it for now
          </Link>
        </div>
      </div>
    </main>
  );
}

function VoiceBars({ playing, on, seed }: { playing: boolean; on: boolean; seed: number }) {
  const bars = Array.from({ length: 16 }, (_, i) => 0.25 + Math.abs(Math.sin((i + 1) * (seed + 3) * 0.7)) * 0.75);
  return (
    <div className={cx("flex h-[30px] items-center gap-[2.5px]", playing && "eq")}>
      {bars.map((b, i) => (
        <span
          key={i}
          className="w-[2.5px] rounded-full"
          style={{
            height: b * 28,
            background: on ? (i < 7 ? "var(--color-accent)" : "#B9B5EE") : "var(--color-ink-3)",
            animationDelay: playing ? `${-i * 110}ms` : undefined,
          }}
        />
      ))}
    </div>
  );
}
