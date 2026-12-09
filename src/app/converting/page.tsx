"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AudioLines, Bell, BellRing, Check, ChevronLeft, CircleAlert, Headphones, RotateCw } from "lucide-react";
import { useBook, useBookId } from "@/lib/hooks";
import { getSegMetas, segKey } from "@/lib/db";
import { fmtClock, fmtDuration, spokenIndexes } from "@/lib/text";
import { NARRATORS } from "@/lib/voices";
import { useKokoroModel } from "@/lib/kokoro";
import type { SegMeta } from "@/lib/types";
import { useConverter } from "@/components/ConverterProvider";
import { IconButton, Ring, cx } from "@/components/ui";
import { NotFound } from "@/components/NotFound";

export default function ConvertingPage() {
  const id = useBookId();
  const book = useBook(id);
  const converter = useConverter();
  const [metas, setMetas] = useState<Record<string, SegMeta>>({});
  const [notify, setNotify] = useState(false);
  const model = useKokoroModel();

  useEffect(() => {
    getSegMetas(id).then((list) => setMetas(Object.fromEntries(list.map((m) => [m.key, m]))));
    return converter.onSegment((m) => m.bookId === id && setMetas((prev) => ({ ...prev, [m.key]: m })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, converter.onSegment]);

  const status = book?.status;
  const progress = converter.progress(id);
  useEffect(() => {
    if (status === "converting" && !progress) converter.start(id);
  }, [status, progress, converter, id]);

  if (book === null) return <NotFound />;
  if (!book) return null;

  const done = progress?.done ?? book.audioDone;
  const total = progress?.total ?? book.audioTotal;
  const frac = total ? done / total : 0;
  const ready = book.status === "ready";
  const failed = book.status === "error" || Boolean(progress?.error);
  const secondsLeft = progress?.secondsLeft ?? ((total - done) * 5) / 3;
  const narrator = NARRATORS[book.options.voice].name;
  const downloading = model.status === "downloading" && !ready && !failed ? model : null;

  const chapters = book.chapters.map((c, ci) => {
    const idx = spokenIndexes(c, book.options);
    const got = idx.filter((p) => metas[segKey(book.id, ci, p)]);
    const seconds = got.reduce((n, p) => n + metas[segKey(book.id, ci, p)].duration, 0);
    const state: "done" | "now" | "queued" =
      got.length === idx.length ? "done" : got.length || progress?.current?.chapter === ci ? "now" : "queued";
    return { title: c.title, state, seconds, got: got.length, total: idx.length };
  });

  async function toggleNotify() {
    if (typeof Notification === "undefined") return;
    const perm = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    const on = perm === "granted" && !notify;
    setNotify(on);
    converter.setNotify(id, on);
  }

  return (
    <main className="pt-safe pb-10">
      <div className="flex flex-col gap-7 px-5 pt-1">
        <div className="flex items-center justify-between gap-3">
          <IconButton icon={ChevronLeft} label="Back to library" href="/" />
          <span className="truncate text-[13px] font-medium text-ink-2">{book.fileName}</span>
          {ready || failed ? (
            <span className="size-10" />
          ) : (
            <IconButton icon={notify ? BellRing : Bell} label="Notify me when it's ready" onClick={toggleNotify} active={notify} />
          )}
        </div>

        <div className="flex flex-col items-center gap-5 pt-2">
          <Ring value={frac}>
            <span className="font-serif text-5xl font-medium tracking-[-0.03em]">{Math.round(frac * 100)}%</span>
            <span className="text-[13px] text-ink-2">
              {ready
                ? fmtDuration(book.durationSec)
                : failed
                  ? "paused"
                  : downloading
                    ? `voice ${Math.round(downloading.loaded / 1e6)} / ${Math.round((downloading.total || 92e6) / 1e6)} MB`
                    : progress?.secondsLeft !== undefined || book.options.engine === "openai"
                      ? `about ${fmtDuration(secondsLeft)} left`
                      : "starting…"}
            </span>
          </Ring>
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="font-serif text-[28px] font-semibold tracking-[-0.02em]">
              {ready ? "Your audiobook is ready" : failed ? "Recording paused" : downloading ? `Getting ${narrator}’s voice` : `${narrator} is recording`}
            </h1>
            <p className="max-w-[300px] text-sm leading-[1.45] text-ink-2">
              {ready
                ? `${fmtDuration(book.durationSec)} of audio, read by ${narrator}.`
                : failed
                  ? `${progress?.error ?? book.errorMessage ?? "Something went wrong."} Your progress is saved.`
                  : "You can start listening now. New chapters appear as soon as they’re ready."}
            </p>
          </div>
          {failed && (
            <button
              type="button"
              onClick={() => converter.start(id)}
              className="press flex items-center gap-2 rounded-full border border-line bg-surface px-5 py-3 text-sm font-semibold"
            >
              <RotateCw size={16} /> Try again
            </button>
          )}
        </div>

        <ul className="rounded-[18px] border border-line bg-surface px-4 py-1">
          {chapters.map((c, i) => (
            <li key={i} className={cx("flex items-center gap-3 py-[13px]", i < chapters.length - 1 && "border-b border-line")}>
              <span
                className={cx(
                  "grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                  c.state === "done" && "bg-success-soft text-success",
                  c.state === "now" && "bg-accent-soft text-accent",
                  c.state === "queued" && "border border-line text-ink-3",
                )}
              >
                {c.state === "done" ? <Check size={14} /> : c.state === "now" ? <AudioLines size={14} /> : i + 1}
              </span>
              <span className={cx("min-w-0 flex-1 truncate text-sm font-medium", c.state === "queued" && "text-ink-3")}>
                {c.state === "queued" ? c.title : `${i + 1}. ${c.title}`}
              </span>
              <span className={cx("shrink-0 text-xs", c.state === "now" ? "font-semibold text-accent" : "text-ink-2")}>
                {c.state === "done" ? fmtClock(c.seconds) : c.state === "now" ? (failed ? `${c.got}/${c.total}` : "Recording…") : "Queued"}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-3">
          <Link
            href={`/listen?id=${book.id}`}
            aria-disabled={!done}
            className={cx(
              "press flex h-14 items-center justify-center gap-2.5 rounded-full bg-ink text-[15px] font-semibold text-paper",
              !done && "pointer-events-none opacity-40",
            )}
          >
            <Headphones size={18} /> {ready ? "Start listening" : "Start listening now"}
          </Link>
          <Link href={`/read?id=${book.id}`} className="py-1 text-center text-sm font-semibold text-accent">
            {ready ? "Read along" : "Read while you wait"}
          </Link>
          {failed && (
            <p className="flex items-start gap-2 text-xs leading-snug text-ink-3">
              <CircleAlert size={14} className="mt-px shrink-0" />
              <span>
                Check your key in{" "}
                <Link href="/settings" className="font-semibold text-accent">
                  Settings
                </Link>{" "}
                and your OpenAI credit, then try again. Parts already recorded are kept.
              </span>
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
