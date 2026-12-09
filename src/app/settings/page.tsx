"use client";

import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, ExternalLink, Eye, EyeOff, Trash2, X } from "lucide-react";
import { deleteEverything, storageEstimate } from "@/lib/db";
import { removeFromDictionary, saveApiKey, saveEnginePrefs, useApiKey, useDictionary, useEnginePrefs } from "@/lib/prefs";
import { TTS_MOCK, verifyApiKey } from "@/lib/voices";
import { KOKORO_SIZE_MB, checkKokoroDownloaded, deleteKokoroModel, kokoroVariantChanged, loadKokoro, useKokoroModel, useKokoroSpeed } from "@/lib/kokoro";
import { usePlayer } from "@/components/PlayerProvider";
import { ProgressBar, Segmented, Spinner, Switch, TabBar } from "@/components/ui";

export default function SettingsPage() {
  const dict = useDictionary();
  const player = usePlayer();
  const [usage, setUsage] = useState<number | null>(null);

  useEffect(() => {
    storageEstimate().then((e) => setUsage(e?.usage ?? null));
  }, []);

  const entries = Object.entries(dict).sort((a, b) => a[0].localeCompare(b[0]));

  async function wipe() {
    if (!confirm("Delete every book, recording and bookmark on this device? This can’t be undone.")) return;
    player.unload();
    await deleteEverything();
    setUsage(0);
  }

  return (
    <main className="pt-safe pb-32">
      <div className="flex flex-col gap-7 px-5 pt-2">
        <header>
          <p className="text-[13px] text-ink-2">Cadence</p>
          <h1 className="font-serif text-[34px] leading-tight font-semibold tracking-[-0.02em]">Settings</h1>
        </header>

        <KokoroCard />

        <ApiKeyCard />

        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-ink-2">Pronunciation dictionary</h2>
          {entries.length ? (
            <ul className="rounded-[18px] border border-line bg-surface px-4">
              {entries.map(([word, spoken], i) => (
                <li key={word} className={`flex items-center gap-3 py-3 ${i < entries.length - 1 ? "border-b border-line" : ""}`}>
                  <span className="font-serif text-[15px] font-semibold">{word}</span>
                  <span className="flex-1 truncate text-[13px] text-ink-2">→ {spoken === word ? "as written" : spoken}</span>
                  <button type="button" aria-label={`Remove ${word}`} onClick={() => removeFromDictionary(word)} className="text-ink-3">
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] leading-snug text-ink-2">
              Words you review are remembered here and applied to every new PDF.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-ink-2">Storage</h2>
          <div className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-4">
            <div className="flex-1 text-[13px]">
              <p className="font-semibold">Books & audio on this device</p>
              <p className="text-ink-2">{usage === null ? "—" : `${(usage / 1024 / 1024).toFixed(1)} MB used`}</p>
            </div>
            <button
              type="button"
              onClick={wipe}
              className="press flex items-center gap-1.5 rounded-full border border-line px-3.5 py-2 text-[13px] font-semibold text-clay"
            >
              <Trash2 size={14} /> Delete all
            </button>
          </div>
        </section>
      </div>
      <TabBar />
    </main>
  );
}

function ApiKeyCard() {
  const saved = useApiKey();
  const [draft, setDraft] = useState("");
  const [show, setShow] = useState(false);
  const [state, setState] = useState<{ checking?: boolean; error?: string | null; ok?: boolean }>({});

  async function save() {
    const key = draft.trim();
    if (!key) return;
    setState({ checking: true });
    const error = await verifyApiKey(key);
    if (error) return setState({ error });
    saveApiKey(key);
    setDraft("");
    setState({ ok: true });
  }

  const masked = saved ? `${saved.slice(0, 7)}…${saved.slice(-4)}` : "";

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[13px] font-semibold text-ink-2">OpenAI voices (optional, paid)</h2>
      <div className="flex flex-col gap-3.5 rounded-[18px] border border-line bg-surface p-4">
        <div className="flex items-start gap-3">
          {saved || TTS_MOCK ? (
            <CircleCheck size={18} className="mt-px shrink-0 text-success" />
          ) : (
            <CircleAlert size={18} className="mt-px shrink-0 text-clay" />
          )}
          <div className="flex-1 text-[13px] leading-snug">
            <p className="font-semibold">{TTS_MOCK ? "Test mode (no real voices)" : saved ? "OpenAI connected" : "Add your OpenAI key"}</p>
            <p className="mt-0.5 text-ink-2">
              {saved
                ? `Key ${masked} is saved on this device only. Audio is billed to your OpenAI account.`
                : "Narration uses OpenAI voices, about $0.015 per minute of audio. Your key stays on this device."}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-paper px-3 focus-within:border-accent">
            <input
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setState({});
              }}
              onKeyDown={(e) => e.key === "Enter" && save()}
              type={show ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              placeholder={saved ? "Replace key (sk-…)" : "Paste key (sk-…)"}
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-3"
            />
            <button type="button" aria-label={show ? "Hide key" : "Show key"} onClick={() => setShow(!show)} className="text-ink-3">
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </label>
          <button
            type="button"
            onClick={save}
            disabled={!draft.trim() || state.checking}
            className="press flex h-11 min-w-[72px] items-center justify-center rounded-xl bg-ink px-4 text-[13px] font-semibold text-paper disabled:opacity-40"
          >
            {state.checking ? <Spinner size={14} /> : "Save"}
          </button>
        </div>

        {state.error && <p className="text-[13px] leading-snug text-clay">{state.error}</p>}
        {state.ok && <p className="text-[13px] text-success">Key works and is saved.</p>}

        <div className="flex items-center justify-between text-[13px]">
          <a
            href="https://platform.openai.com/api-keys"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 font-semibold text-accent"
          >
            Get a key <ExternalLink size={13} />
          </a>
          {saved && (
            <button
              type="button"
              onClick={() => confirm("Remove your OpenAI key from this device?") && saveApiKey("")}
              className="font-semibold text-clay"
            >
              Remove key
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function KokoroCard() {
  const model = useKokoroModel();
  const prefs = useEnginePrefs();
  const sizeMb = KOKORO_SIZE_MB[prefs.kokoro];
  const speed = useKokoroSpeed();
  useEffect(() => {
    checkKokoroDownloaded();
  }, []);
  const total = model.status === "downloading" ? model.total || sizeMb * 1e6 : 0;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[13px] font-semibold text-ink-2">Free on-device voice</h2>
      <div className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface p-4">
        <div className="flex items-start gap-3">
          {model.status === "ready" ? (
            <CircleCheck size={18} className="mt-px shrink-0 text-success" />
          ) : (
            <CircleAlert size={18} className="mt-px shrink-0 text-ink-3" />
          )}
          <div className="flex-1 text-[13px] leading-snug">
            <p className="font-semibold">
              {model.status === "ready" ? "Voice downloaded" : model.status === "downloading" ? "Downloading voice…" : "Not downloaded yet"}
            </p>
            <p className="mt-0.5 text-ink-2">
              Kokoro runs on this phone: free, private and offline once downloaded (about {sizeMb} MB).
              {model.status === "ready" && model.device === "webgpu" ? " Using the graphics chip for speed." : ""}
            </p>
          </div>
        </div>
        <Segmented
          value={prefs.kokoro}
          onChange={(v) => {
            saveEnginePrefs({ kokoro: v });
            kokoroVariantChanged();
          }}
          options={[
            { value: "fp32", label: `Full · ${KOKORO_SIZE_MB.fp32} MB` },
            { value: "q8", label: `Lite · ${KOKORO_SIZE_MB.q8} MB` },
          ]}
        />
        <p className="-mt-1 text-xs leading-snug text-ink-3">
          Full records about twice as fast (more on phones with WebGPU). Lite saves data but records slowly.
        </p>
        {model.status === "downloading" && <ProgressBar value={model.loaded / total} color="bg-accent" height={4} />}
        {speed !== null && (
          <p className="text-xs leading-snug text-ink-2">
            Measured on this phone:{" "}
            {speed <= 1
              ? "records faster than you listen."
              : `1 minute of audio takes about ${speed < 10 ? speed.toFixed(1) : Math.round(speed)} minutes to record.`}
          </p>
        )}
        {model.status === "error" && <p className="text-[13px] text-clay">{model.message}</p>}
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <div className="flex-1 text-[13px] leading-snug">
            <p className="font-medium">Phone voice fills the gaps</p>
            <p className="text-xs text-ink-2">If you reach a part that isn’t recorded yet, your phone reads it live.</p>
          </div>
          <Switch label="Phone voice fills the gaps" on={prefs.liveFallback} onChange={(v) => saveEnginePrefs({ liveFallback: v })} />
        </div>
        <div className="flex justify-end text-[13px]">
          {model.status === "ready" ? (
            <button
              type="button"
              onClick={() => confirm("Remove the downloaded voice? Books you've already recorded keep their audio.") && deleteKokoroModel()}
              className="font-semibold text-clay"
            >
              Remove voice
            </button>
          ) : model.status !== "downloading" ? (
            <button type="button" onClick={() => loadKokoro().catch(() => undefined)} className="font-semibold text-accent">
              Download now
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
