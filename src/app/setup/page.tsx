"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Download, Info, KeyRound, Pause, Play, X } from "lucide-react";
import { useBook, useVoiceReady, useBookId } from "@/lib/hooks";
import { clearAudio, getSample, putSample, updateBook } from "@/lib/db";
import { pendingReview } from "@/lib/books";
import { countSpoken, estimateCost, estimateSeconds, fmtDuration, splitSentences } from "@/lib/text";
import { ENGINES, NARRATORS, VOICE_IDS, engineOf, synthesize } from "@/lib/voices";
import { KOKORO_SIZE_MB, checkKokoroDownloaded, loadKokoro, useKokoroModel } from "@/lib/kokoro";
import { hasDeviceVoice, pickDeviceVoice, useEnglishVoices } from "@/lib/deviceVoice";
import { saveDeviceVoiceUri, useDeviceVoiceUri, useEnginePrefs } from "@/lib/prefs";
import type { Book, BookOptions, Engine, VoiceId } from "@/lib/types";
import { useConverter } from "@/components/ConverterProvider";
import { usePlayer } from "@/components/PlayerProvider";
import { IconButton, ProgressBar, Segmented, Spinner, Switch, cx } from "@/components/ui";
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
  const converter = useConverter();
  const player = usePlayer();
  const router = useRouter();
  const [opts, setOpts] = useState<BookOptions>(() => ({ ...book.options, engine: engineOf(book.options) }));
  const engine = engineOf(opts);
  const configured = useVoiceReady(engine);
  const model = useKokoroModel();
  const deviceVoices = useEnglishVoices();
  const deviceVoiceUri = useDeviceVoiceUri();
  const [sample, setSample] = useState<{ voice: VoiceId | "device"; state: "loading" | "playing" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    checkKokoroDownloaded();
    return () => {
      audio.current?.pause();
      if (hasDeviceVoice()) speechSynthesis.cancel();
    };
  }, []);

  const text = useMemo(() => sampleText(book.chapters.flatMap((c) => c.paras)), [book.chapters]);

  const pending = pendingReview(book);
  const seconds = estimateSeconds(book.chapters, opts);
  const parts = countSpoken(book.chapters, opts);
  const readyMinutes = Math.max(1, Math.round(((parts / 3) * 5) / 60));
  const recorded = book.status !== "draft";
  const dirty = JSON.stringify(opts) !== JSON.stringify({ ...book.options, engine: engineOf(book.options) });

  function stopSample() {
    audio.current?.pause();
    if (hasDeviceVoice()) speechSynthesis.cancel();
    setSample(null);
  }

  const set = (patch: Partial<BookOptions>) => {
    stopSample();
    setOpts({ ...opts, ...patch });
  };

  async function playSample(voice: VoiceId) {
    setError(null);
    if (sample?.voice === voice) return stopSample();
    stopSample();
    setSample({ voice, state: "loading" });
    try {
      const o = { ...opts, voice };
      const key = `${engine}:${voice}:${o.expressiveness}:${o.pauses}:${text}`;
      let blob = await getSample(key);
      if (!blob) {
        blob = (await synthesize(text, o)).blob;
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

  function playDeviceSample() {
    if (sample?.voice === "device") return stopSample();
    stopSample();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickDeviceVoice();
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    u.onend = () => setSample(null);
    u.onerror = () => setSample(null);
    setSample({ voice: "device", state: "playing" });
    speechSynthesis.speak(u);
  }

  async function create() {
    const live = engine === "device";
    const question = live
      ? "Switch to your phone's voice? Audio recorded so far will be removed."
      : "Re-record the whole book with these settings? The current audio will be replaced.";
    if (recorded && !confirm(question)) return;
    stopSample();
    converter.stop(book.id);
    if (player.bookId === book.id) player.unload();
    if (recorded) await clearAudio(book.id);
    await updateBook(book.id, (b) => {
      b.options = opts;
      b.status = live ? "ready" : "converting";
      b.audioDone = 0;
      b.durationSec = 0;
      b.audioTotal = live ? 0 : countSpoken(b.chapters, opts);
      b.errorMessage = undefined;
    });
    if (live) return router.push(`/listen?id=${book.id}`);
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

  const toggles = [
    ...(engine === "device" ? [] : [{ k: "pauses" as const, label: "Natural breaths & pauses", hint: "Adds the rhythm of real speech" }]),
    {
      k: "footnotes" as const,
      label: "Read footnotes",
      hint: book.stats.footnotes ? `${book.stats.footnotes} found · off keeps the story flowing` : "None found in this PDF",
    },
    { k: "captions" as const, label: "Read figure & table captions", hint: book.stats.captions ? `${book.stats.captions} found` : "None found in this PDF" },
  ];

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

        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-ink-2">Voice engine</h2>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Voice engine">
            {(Object.keys(ENGINES) as Engine[]).map((e) => {
              const on = engine === e;
              return (
                <button
                  key={e}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set({ engine: e })}
                  className={cx(
                    "press flex flex-col items-start gap-1.5 rounded-2xl p-3 text-left",
                    on ? "bg-surface ring-[1.5px] ring-accent" : "ring-1 ring-line",
                  )}
                >
                  <span
                    className={cx(
                      "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                      e === "kokoro" ? "bg-success-soft text-success" : e === "device" ? "bg-accent-soft text-accent" : "bg-well text-ink-2",
                    )}
                  >
                    {ENGINES[e].badge}
                  </span>
                  <span className="text-[13px] leading-tight font-semibold">{ENGINES[e].label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs leading-snug text-ink-2">{ENGINES[engine].hint}</p>

          {engine === "kokoro" && <ModelStatus model={model} />}

          {engine === "openai" && !configured && (
            <Link
              href="/settings"
              className="press flex gap-3 rounded-[18px] border border-amber/60 bg-highlight/40 p-4 text-[13px] leading-snug"
            >
              <KeyRound size={18} className="mt-px shrink-0 text-[#8A5A00]" />
              <p className="flex-1">
                <b className="font-semibold">Add your OpenAI key first.</b> Paste it once in Settings — it stays on this device.
              </p>
              <ChevronRight size={18} className="mt-px shrink-0 text-[#8A5A00]" />
            </Link>
          )}
        </section>

        {engine === "device" ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-[13px] font-semibold text-ink-2">Phone voice</h2>
            {deviceVoices.length ? (
              <div className="flex items-center gap-3 rounded-[18px] bg-surface p-3.5 ring-1 ring-line">
                <button
                  type="button"
                  aria-label="Play sample"
                  onClick={playDeviceSample}
                  disabled={!text}
                  className="press grid size-11 shrink-0 place-items-center rounded-full bg-accent text-white disabled:opacity-40"
                >
                  {sample?.voice === "device" ? (
                    <Pause size={16} fill="currentColor" />
                  ) : (
                    <Play size={15} className="translate-x-px" fill="currentColor" />
                  )}
                </button>
                <select
                  value={deviceVoiceUri || pickDeviceVoice()?.voiceURI || ""}
                  onChange={(e) => {
                    stopSample();
                    saveDeviceVoiceUri(e.target.value);
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 py-2.5 text-[13px] outline-none"
                  aria-label="Phone voice"
                >
                  {deviceVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-[13px] text-ink-2">
                No English voices found. On Android, install one under Settings → Accessibility → Text-to-speech.
              </p>
            )}
            <p className="text-xs leading-snug text-ink-3">
              Tip: Android’s “Speech Services by Google” has higher-quality voices — choose one in your phone’s
              text-to-speech settings.
            </p>
          </section>
        ) : (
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
                      setOpts({ ...opts, voice: v });
                      playSample(v);
                    }}
                    className={cx(
                      "press grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-40",
                      on ? "bg-accent text-white" : "border border-line bg-paper",
                    )}
                  >
                    {s === "loading" ? (
                      <Spinner size={15} />
                    ) : s === "playing" ? (
                      <Pause size={16} fill="currentColor" />
                    ) : (
                      <Play size={15} className="translate-x-px" fill="currentColor" />
                    )}
                  </button>
                  <div className="flex-1">
                    <p className="text-[15px] font-semibold">{n.name}</p>
                    <p className="text-xs text-ink-2">{n.desc}</p>
                  </div>
                  <VoiceBars playing={s === "playing"} on={on} seed={v.length * 7} />
                </div>
              );
            })}
            {engine === "kokoro" && sample?.state === "loading" && model.status !== "ready" && (
              <p className="text-xs text-ink-2">The first sample downloads the voice, so it takes a little longer.</p>
            )}
          </section>
        )}
        {error && <p className="-mt-3 text-[13px] text-clay">{error}</p>}

        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-ink-2">Delivery</h2>
          {engine !== "device" && (
            <>
              <Segmented
                value={opts.expressiveness}
                onChange={(v) => set({ expressiveness: v })}
                options={[
                  { value: "calm", label: "Calm" },
                  { value: "natural", label: "Natural" },
                  { value: "expressive", label: "Expressive" },
                ]}
              />
              {engine === "kokoro" && <p className="-mt-1 text-xs text-ink-3">On-device voices change pace rather than emotion.</p>}
            </>
          )}
          <div className="rounded-[18px] border border-line bg-surface px-4 py-1">
            {toggles.map((t, i) => (
              <div key={t.k} className={cx("flex items-center gap-3 py-[13px]", i < toggles.length - 1 && "border-b border-line")}>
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
              {engine === "device" ? <Play size={17} fill="currentColor" /> : <AudioLines size={18} />}
              {engine === "device" ? "Start listening" : recorded ? "Re-record audiobook" : "Create audiobook"}
              {engine === "openai" && <span className="text-[13px] font-normal text-ink-3">· ready in ~{readyMinutes} min</span>}
              {engine === "kokoro" && <span className="text-[13px] font-normal text-ink-3">· free</span>}
            </button>
          )}
          <p className="text-center text-xs leading-snug text-ink-3">
            {engine === "openai"
              ? `About ${fmtDuration(seconds)} of audio · roughly $${estimateCost(seconds).toFixed(2)} on your OpenAI account`
              : engine === "kokoro"
                ? `About ${fmtDuration(seconds)} of audio, recorded on this phone. Long books take hours — keep Cadence open, ideally while charging. Until it catches up, your phone’s voice fills in.`
                : "Speaks live as you listen. Nothing is downloaded or saved."}
          </p>
          <Link href={`/read?id=${book.id}`} className="py-1 text-center text-sm font-semibold text-accent">
            Just read it for now
          </Link>
        </div>
      </div>
    </main>
  );
}

function ModelStatus({ model }: { model: ReturnType<typeof useKokoroModel> }) {
  const { kokoro } = useEnginePrefs();
  const sizeMb = KOKORO_SIZE_MB[kokoro];
  if (model.status === "ready")
    return (
      <p className="flex items-center gap-2 text-[13px] text-success">
        <CircleCheck size={16} /> Voice downloaded · works offline{model.device === "webgpu" ? " · using graphics chip" : ""}
      </p>
    );
  if (model.status === "downloading") {
    const total = model.total || sizeMb * 1e6;
    return (
      <div className="flex flex-col gap-2 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
        <div className="flex justify-between text-[13px]">
          <span className="font-medium">Downloading voice…</span>
          <span className="text-ink-2 tabular-nums">
            {Math.round(model.loaded / 1e6)} / {Math.round(total / 1e6)} MB
          </span>
        </div>
        <ProgressBar value={model.loaded / total} color="bg-accent" height={4} />
      </div>
    );
  }
  if (model.status === "error")
    return (
      <div className="flex items-start gap-2 text-[13px] text-clay">
        <CircleAlert size={16} className="mt-px shrink-0" />
        <span className="flex-1">Couldn’t download the voice: {model.message}</span>
        <button type="button" onClick={() => loadKokoro().catch(() => undefined)} className="font-semibold text-accent">
          Retry
        </button>
      </div>
    );
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface p-3.5 ring-1 ring-line">
      <Download size={18} className="shrink-0 text-ink-2" />
      <p className="flex-1 text-[13px] leading-snug">
        One-time download, about {sizeMb} MB. Use Wi-Fi if you can.{" "}
        <Link href="/settings" className="font-semibold text-accent">
          {kokoro === "fp32" ? "Smaller option" : "Faster option"}
        </Link>
      </p>
      <button
        type="button"
        onClick={() => loadKokoro().catch(() => undefined)}
        className="press rounded-full bg-ink px-3.5 py-2 text-xs font-semibold text-paper"
      >
        Download
      </button>
    </div>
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
