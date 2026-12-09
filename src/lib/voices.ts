import { getApiKey } from "./prefs";
import { kokoroSpeak } from "./kokoro";
import type { BookOptions, Engine, Expressiveness, ParaKind, VoiceId } from "./types";

export const NARRATORS: Record<VoiceId, { name: string; voice: string; kokoro: string; desc: string; persona: string }> = {
  amara: {
    name: "Amara",
    voice: "marin",
    kokoro: "af_heart",
    desc: "Warm · unhurried · storyteller",
    persona: "You are Amara, a warm, unhurried audiobook narrator with a gentle, intimate storytelling voice.",
  },
  theo: {
    name: "Theo",
    voice: "cedar",
    kokoro: "bm_george",
    desc: "Clear · British · documentary",
    persona:
      "You are Theo, a clear and composed documentary narrator with a neutral British (Received Pronunciation) accent.",
  },
  june: {
    name: "June",
    voice: "coral",
    kokoro: "af_bella",
    desc: "Bright · conversational",
    persona: "You are June, a bright, friendly narrator who reads as if talking to a good friend across the table.",
  },
};

export const VOICE_IDS = Object.keys(NARRATORS) as VoiceId[];

export const engineOf = (opts: Pick<BookOptions, "engine">): Engine => opts.engine ?? "kokoro";

export const ENGINES: Record<Engine, { label: string; badge: string; hint: string }> = {
  kokoro: {
    label: "On-device AI",
    badge: "Free",
    hint: "Natural AI voices that run on your phone. Free and private: the voice downloads once, then records on the device.",
  },
  device: {
    label: "Phone voice",
    badge: "Instant",
    hint: "Your phone's built-in voice. Starts straight away with nothing to download, but sounds less natural and isn't saved for offline.",
  },
  openai: {
    label: "OpenAI",
    badge: "Paid",
    hint: "The most expressive voices. Needs an OpenAI key in Settings; about $0.015 per minute of audio.",
  },
};

/** Kokoro has no style prompt, so delivery maps to pace and to the pause between sentences. */
const KOKORO_SPEED: Record<Expressiveness, number> = { calm: 0.92, natural: 1, expressive: 1.06 };

const MODEL = "gpt-4o-mini-tts";

/** Build-time switch for testing without an OpenAI account: narration becomes a generated tone. */
export const TTS_MOCK = process.env.NEXT_PUBLIC_TTS_MOCK === "1";

const DELIVERY: Record<Expressiveness, string> = {
  calm: "Keep the delivery calm, even and soothing; restrained emotion, gentle emphasis.",
  natural: "Use natural, varied intonation, the way a skilled person reads aloud, with emphasis that follows the meaning.",
  expressive:
    "Be expressive and engaged: let emotion, emphasis and pace follow the meaning of the text, with lively intonation.",
};

export function buildInstructions(opts: Pick<BookOptions, "voice" | "expressiveness" | "pauses">, kind: ParaKind = "p") {
  const parts = [
    NARRATORS[opts.voice].persona,
    "You are narrating an audiobook made from a document.",
    DELIVERY[opts.expressiveness],
    opts.pauses
      ? "Breathe naturally between phrases. Take short pauses at commas and full stops, and a slightly longer pause when the topic shifts."
      : "Keep a steady, efficient pace with minimal pauses.",
    "Read the text exactly as written, never adding or skipping words. Say numbers, dates, currencies and abbreviations the way a careful human narrator would.",
  ];
  if (kind === "title") parts.push("This is a chapter title: read it slowly and clearly as a title, then pause.");
  if (kind === "h") parts.push("This is a section heading: read it as a heading, slightly slower, then pause.");
  if (kind === "caption") parts.push("This is a figure or table caption: read it in a slightly lower, matter-of-fact tone.");
  if (kind === "footnote") parts.push("This is a footnote: read it a little quieter and quicker, as an aside.");
  return parts.join(" ");
}

export class TtsError extends Error {
  constructor(
    message: string,
    public status: number,
    public fatal: boolean,
  ) {
    super(message);
  }
}

function friendlyError(status: number, code: string | undefined, message: string | undefined) {
  if (status === 401) return "Your OpenAI key was rejected. Check it in Settings.";
  if (code === "insufficient_quota")
    return "Your OpenAI account is out of credit. Add credit at platform.openai.com → Settings → Billing.";
  if (status === 429) return "OpenAI is busy right now (rate limit).";
  return message || `OpenAI returned an error (${status}).`;
}

export async function requestSpeech(
  input: string,
  opts: Pick<BookOptions, "voice" | "expressiveness" | "pauses">,
  kind: ParaKind = "p",
  signal?: AbortSignal,
) {
  if (TTS_MOCK) return mockSpeech(input);
  const key = getApiKey();
  if (!key) throw new TtsError("Add your OpenAI key in Settings to record audio.", 0, true);

  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        voice: NARRATORS[opts.voice].voice,
        input,
        instructions: buildInstructions(opts, kind),
        response_format: "mp3",
      }),
      signal,
    });
  } catch {
    throw new TtsError("No internet connection.", 0, false);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const code: string | undefined = body?.error?.code;
    const retryable = (res.status === 429 && code !== "insufficient_quota") || res.status >= 500;
    throw new TtsError(friendlyError(res.status, code, body?.error?.message), res.status, !retryable);
  }
  return res.blob();
}

export interface Speech {
  blob: Blob;
  /** known up front for on-device audio; decoded from the blob otherwise */
  duration?: number;
  peaks?: number[];
}

/** Records one paragraph with the book's engine. */
export async function synthesize(
  input: string,
  opts: Pick<BookOptions, "engine" | "voice" | "expressiveness" | "pauses">,
  kind: ParaKind = "p",
): Promise<Speech> {
  const engine = engineOf(opts);
  if (engine === "openai" || (TTS_MOCK && engine === "kokoro")) return { blob: await requestSpeech(input, opts, kind) };
  if (engine === "device") throw new TtsError("The phone voice speaks live; there is nothing to record.", 0, true);
  const gap = kind === "title" || kind === "h" ? 0.7 : opts.pauses ? 0.32 : 0.12;
  try {
    return await kokoroSpeak(input, NARRATORS[opts.voice].kokoro, KOKORO_SPEED[opts.expressiveness], gap);
  } catch (e) {
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    throw new TtsError(
      offline
        ? "You're offline and the voice hasn't finished downloading. Connect to the internet and try again."
        : `The on-device voice failed: ${e instanceof Error ? e.message : String(e)}`,
      0,
      true,
    );
  }
}

/** Checks a key without spending anything. Returns an error message, or null if it works. */
export async function verifyApiKey(key: string): Promise<string | null> {
  try {
    const res = await fetch("https://api.openai.com/v1/models/" + MODEL, { headers: { Authorization: `Bearer ${key.trim()}` } });
    if (res.ok) return null;
    const body = await res.json().catch(() => null);
    return friendlyError(res.status, body?.error?.code, body?.error?.message);
  } catch {
    return "Couldn't reach OpenAI. Check your internet connection.";
  }
}

/** A quiet, speech-paced tone as WAV, roughly as long as the text would take to read. */
function mockSpeech(text: string) {
  const rate = 16000;
  const n = Math.floor(rate * Math.min(30, Math.max(1, text.length / 15)));
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, t: string) => [...t].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  str(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const envelope = 0.5 + 0.5 * Math.sin(t * Math.PI * 2.6) * Math.sin(t * 0.9 + 1);
    view.setInt16(44 + i * 2, Math.round(Math.sin(t * Math.PI * 2 * 196) * envelope * 0.08 * 32767), true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}
