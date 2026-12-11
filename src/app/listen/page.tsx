"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  BookA,
  ChevronDown,
  Ellipsis,
  Gauge,
  LibraryBig,
  List,
  MicVocal,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from "lucide-react";
import { useBook, useBookId } from "@/lib/hooks";
import { segKey } from "@/lib/db";
import { fmtClock, fmtDuration, fmtRate, sentenceAt, spokenIndexes, splitSentences } from "@/lib/text";
import { ENGINES, NARRATORS, engineOf } from "@/lib/voices";
import type { Book } from "@/lib/types";
import { usePlayer, type PlayerState } from "@/components/PlayerProvider";
import { useReadingTimer } from "@/lib/goal";
import { Cover, EqIcon, IconButton, Sheet, Spinner, Waveform, cx } from "@/components/ui";
import { NotFound } from "@/components/NotFound";

const RATES = [0.8, 1, 1.15, 1.25, 1.5, 1.75, 2];
const BARS = 46;

function transcript(book: Book, player: PlayerState) {
  const ch = book.chapters[player.chapter];
  const para = ch?.paras[player.para];
  if (!para) return null;
  const ss = splitSentences(para.text);
  const fraction = player.segDuration ? player.offset / player.segDuration : 0;
  const si = player.ended ? ss.length - 1 : sentenceAt(para.text, fraction);
  const spoken = spokenIndexes(ch, book.options);
  const pos = spoken.indexOf(player.para);
  const prevPara = pos > 0 ? ch.paras[spoken[pos - 1]] : undefined;
  const nextPara = pos >= 0 && pos < spoken.length - 1 ? ch.paras[spoken[pos + 1]] : undefined;
  const prev = si > 0 ? ss[si - 1].text : prevPara ? splitSentences(prevPara.text).at(-1)?.text : undefined;
  const next = ss[si + 1]?.text ?? (nextPara ? splitSentences(nextPara.text)[0]?.text : undefined);
  return { key: `${player.chapter}-${player.para}-${si}`, prev, current: ss[si].text, next };
}

export default function ListenPage() {
  const id = useBookId();
  const book = useBook(id);
  const router = useRouter();
  const player = usePlayer();
  // Listening counts towards the daily reading goal.
  useReadingTimer(player.playing, () => undefined);
  const [sheet, setSheet] = useState<"chapters" | "voice" | "more" | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!book) return;
    if (book.status === "draft") router.replace(`/setup?id=${book.id}`);
    else if (player.bookId !== book.id) player.load(book.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.id, book?.status, player.bookId]);

  // Keep the sleep countdown current.
  useEffect(() => {
    if (!player.sleepEndsAt) return;
    const update = () => setNow(Date.now());
    const first = setTimeout(update, 0);
    const t = setInterval(update, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [player.sleepEndsAt]);

  const here = book && player.bookId === book.id;
  const metaCount = Object.keys(player.metas).length;
  const bars = useMemo(() => {
    if (!here) return Array(BARS).fill(0.15);
    const { items, total } = player.timeline();
    if (!total) return Array(BARS).fill(0.15);
    const out = Array(BARS).fill(0);
    for (const it of items) {
      const peaks = player.metas[segKey(id, player.chapter, it.para)]?.peaks;
      const n = Math.max(1, Math.round(it.duration * 4));
      for (let j = 0; j < n; j++) {
        const t = it.start + (j / n) * it.duration;
        const b = Math.min(BARS - 1, Math.floor((t / total) * BARS));
        // live/unrecorded parts get a gentle pseudo-waveform so the scrubber still reads as speech
        const v = peaks?.length ? peaks[Math.floor((j / n) * peaks.length)] / 100 : 0.35 + 0.3 * Math.abs(Math.sin(b * 1.7 + j));
        out[b] = Math.max(out[b], v);
      }
    }
    const max = Math.max(...out, 0.01);
    return out.map((v) => Math.max(0.1, v / max));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here, id, player.chapter, metaCount]);

  if (book === null) return <NotFound />;
  if (!book || !here) {
    return (
      <main className="grid min-h-dvh place-items-center bg-night text-ink-3">
        <Spinner size={22} />
      </main>
    );
  }

  const engine = engineOf(book.options);
  const narrator = engine === "device" ? { name: "Phone", desc: ENGINES.device.hint } : NARRATORS[book.options.voice];
  const ch = book.chapters[player.chapter];
  const t = transcript(book, player);
  const { total, elapsed } = player.timeline();
  const sleepLabel =
    player.sleep === "off"
      ? "Sleep"
      : player.sleep === "chapter"
        ? "End of ch."
        : `${Math.max(1, Math.ceil(((player.sleepEndsAt ?? 0) - now) / 60_000))} min`;

  return (
    <main className="flex min-h-dvh flex-col bg-night text-paper">
      <div className="pt-safe flex flex-1 flex-col gap-7 px-5 pb-7">
        <div className="flex items-center justify-between">
          <IconButton icon={ChevronDown} label="Minimize" tone="dark" onClick={() => router.push(`/read?id=${book.id}`)} />
          <div className="flex rounded-full bg-white/[0.08] p-[3px] text-xs font-semibold">
            <Link href={`/read?id=${book.id}`} className="rounded-full px-4 py-[7px] text-ink-3 transition-colors hover:text-paper">
              Read
            </Link>
            <span className="rounded-full bg-paper px-4 py-[7px] text-night">Listen</span>
          </div>
          <IconButton icon={Ellipsis} label="More" tone="dark" onClick={() => setSheet("more")} />
        </div>

        <Link href={`/read?id=${book.id}`} className="flex items-center gap-3.5">
          <Cover title={book.title} color={book.color} w={54} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-serif text-lg font-semibold">{book.title}</p>
            <p className="truncate text-xs text-ink-3">
              Ch. {player.chapter + 1} · {ch?.title}
            </p>
          </div>
        </Link>

        <section className="flex min-h-[260px] flex-1 flex-col justify-center gap-[18px] py-2 font-serif" aria-live="polite">
          {t && (
            <>
              <p key={`p-${t.key}`} className="fade-up line-clamp-2 text-lg leading-[1.35] text-paper/30">
                {t.prev ?? " "}
              </p>
              <p key={`c-${t.key}`} className="fade-up text-[28px] leading-[1.25] font-medium tracking-[-0.015em]">
                {t.current}
              </p>
              <p key={`n-${t.key}`} className="fade-up line-clamp-2 text-lg leading-[1.35] text-paper/50">
                {t.next ?? " "}
              </p>
            </>
          )}
          {player.ended && <p className="font-sans text-sm text-amber">You’ve reached the end of the book.</p>}
        </section>

        <div className="flex flex-col gap-2.5">
          <Waveform bars={bars} progress={total ? elapsed / total : 0} onSeek={(f) => player.seekChapter(f * total)} />
          <div className="flex justify-between text-xs font-medium text-ink-3 tabular-nums">
            <span>{fmtClock(elapsed)}</span>
            <span>
              {player.waiting ? (
                <span className="inline-flex items-center gap-1.5 text-amber">
                  <Spinner size={10} /> recording next part
                </span>
              ) : player.fallback && player.playing ? (
                <span className="text-amber">phone voice · {narrator.name} catching up</span>
              ) : (
                `−${fmtClock(total - elapsed)}`
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between px-2">
          <Ctl label="Previous chapter" onClick={player.prevChapter}>
            <SkipBack size={22} />
          </Ctl>
          <Ctl label="Back 15 seconds" onClick={() => player.skip(-15)}>
            <RotateCcw size={24} />
          </Ctl>
          <button
            type="button"
            aria-label={player.playing ? "Pause" : "Play"}
            onClick={player.toggle}
            className="press grid size-[76px] place-items-center rounded-full bg-amber text-night"
          >
            {player.waiting ? (
              <Spinner size={26} />
            ) : player.playing ? (
              <Pause size={30} fill="currentColor" />
            ) : (
              <Play size={30} className="translate-x-0.5" fill="currentColor" />
            )}
          </button>
          <Ctl label="Forward 15 seconds" onClick={() => player.skip(15)}>
            <RotateCw size={24} />
          </Ctl>
          <Ctl label="Next chapter" onClick={player.nextChapter}>
            <SkipForward size={22} />
          </Ctl>
        </div>

        <div className="flex gap-2">
          <Opt icon={<Gauge size={17} />} label={fmtRate(player.rate)} onClick={() => player.setRate(RATES[(RATES.indexOf(player.rate) + 1) % RATES.length] ?? 1)} />
          <Opt icon={<MicVocal size={17} />} label={narrator.name} onClick={() => setSheet("voice")} />
          <Opt icon={<Moon size={17} />} label={sleepLabel} onClick={player.cycleSleep} active={player.sleep !== "off"} />
          <Opt icon={<List size={17} />} label="Chapters" onClick={() => setSheet("chapters")} />
        </div>
      </div>

      <Sheet open={sheet === "chapters"} onClose={() => setSheet(null)} dark>
        <h2 className="pb-3 font-serif text-[22px] font-semibold">Chapters</h2>
        <ol className="flex flex-col pb-4">
          {book.chapters.map((c, i) => {
            const dur = spokenIndexes(c, book.options).reduce((n, p) => n + (player.metas[segKey(book.id, i, p)]?.duration ?? 0), 0);
            const first = spokenIndexes(c, book.options)[0];
            return (
              <li key={i}>
                <button
                  type="button"
                  disabled={first === undefined}
                  onClick={() => {
                    setSheet(null);
                    player.load(book.id, { chapter: i, para: first ?? 0 }, true);
                  }}
                  className={cx("flex w-full items-center gap-3 border-b border-white/10 py-3 text-left disabled:opacity-40", i === player.chapter && "text-amber")}
                >
                  <span className="w-6 text-xs text-ink-3">{i + 1}</span>
                  <span className="flex-1 truncate text-[15px] font-medium">{c.title}</span>
                  {i === player.chapter && player.playing ? <EqIcon /> : <span className="text-xs text-ink-3">{dur ? fmtClock(dur) : ""}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </Sheet>

      <Sheet open={sheet === "voice"} onClose={() => setSheet(null)} dark>
        <div className="flex flex-col gap-4 pb-4">
          <div>
            <h2 className="font-serif text-[22px] font-semibold">{narrator.name}</h2>
            <p className="text-sm text-ink-3">{narrator.desc}</p>
          </div>
          <p className="text-sm leading-relaxed text-paper/70">
            {engine === "device"
              ? "This book is read live by your phone's built-in voice. Pick a different voice, or switch to the free on-device AI voice for a more natural read."
              : `Recorded by ${narrator.name} (${ENGINES[engine].label}) with a ${book.options.expressiveness} delivery${book.options.pauses ? " and natural pauses" : ""}. ${fmtDuration(book.durationSec)} recorded so far.`}
          </p>
          <Link
            href={`/setup?id=${book.id}`}
            className="press flex h-12 items-center justify-center gap-2 rounded-full bg-paper text-sm font-semibold text-night"
          >
            <SlidersHorizontal size={16} /> Change voice or delivery
          </Link>
        </div>
      </Sheet>

      <Sheet open={sheet === "more"} onClose={() => setSheet(null)} dark>
        <div className="flex flex-col pb-4">
          {[
            { href: `/setup?id=${book.id}`, icon: <SlidersHorizontal size={18} />, label: "Voice & delivery" },
            { href: `/review?id=${book.id}`, icon: <BookA size={18} />, label: "Pronunciations" },
            { href: "/", icon: <LibraryBig size={18} />, label: "Back to library" },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="flex items-center gap-3 border-b border-white/10 py-4 text-[15px] font-medium">
              {l.icon} {l.label}
            </Link>
          ))}
        </div>
      </Sheet>
    </main>
  );
}

function Ctl({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="press grid size-12 place-items-center rounded-full text-paper">
      {children}
    </button>
  );
}

function Opt({ icon, label, onClick, active }: { icon: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "press flex h-[58px] flex-1 flex-col items-center justify-center gap-[5px] rounded-2xl border text-[11px] font-medium",
        active ? "border-amber/40 bg-amber/10 text-amber" : "border-white/[0.08] bg-white/[0.05] text-[#C9C2B6]",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
