# Cadence

Turn any PDF into a natural-sounding audiobook — then read it, listen to it, or both at once.

- **Import** a PDF. Cadence pulls out the text, drops running headers, footers and page numbers, finds chapters, and flags footnotes, captions and table rows.
- **Give it a voice.** Choose an engine — a free AI voice that runs on the phone, the phone's own voice, or OpenAI — then a narrator (Amara, Theo or June), a delivery style and whether to read footnotes or captions. Hear a sample of *your* book before recording.
- **Check pronunciation.** Acronyms, mixed-case names and codes like `SaaS` or `Q3` are flagged so you can choose how they're said. Choices are saved to a personal dictionary.
- **Listen while it records.** Chapters are recorded in the background (three at a time) and play as soon as they're ready.
- **Read your way.** Horizontal mode turns pages (swipe or tap the edges) with a curl, slide or fade and an optional paper sound; vertical mode scrolls each chapter. Tap the middle for a distraction-free page with a running head. Six page colours including warm Cream and Dusk, a warmth slider, three reading fonts, adjustable size and a focus mode.
- **Daily reading goal.** Pick 10–60 minutes a day; reading and listening time counts. The Library shows today's progress and your streak, with a week chart.
- **Mark it up.** Press and hold any passage to highlight it in four colours, add a note, copy or share it as a quote, or have the narrator read from there.
- **Look words up.** Select a word and tap Define for its meaning, pronunciation and examples (Free Dictionary API, cached for offline). Save words to build a vocabulary list.
- **Notebook.** Each book has contents, highlights (filter by colour), bookmarks and words, with export to Markdown; the Notebook tab gathers them across all books.
- **Search** the whole book and jump to any match.
- **Read along.** While listening, the sentence being spoken is highlighted and pages turn with the narrator.
- **Player.** Waveform scrubbing, ±15 s, chapter skip, 0.8–2× speed, a sleep timer and lock-screen / headphone controls.

Everything (books, audio, bookmarks, your OpenAI key) is stored on your device. The app is plain static files with no server of its own.

## Voice engines

| Engine | Cost | How it works |
| --- | --- | --- |
| **On-device AI** (default) | Free | [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) runs in the browser. The model downloads once (Full ≈ 326 MB, Lite ≈ 92 MB) and is cached for offline use. Uses the graphics chip via WebGPU when available, otherwise the processor. |
| **Phone voice** | Free | The phone's built-in text-to-speech, spoken live. Instant, nothing to download, less natural, nothing saved. |
| **OpenAI** | ~$0.015/min | `gpt-4o-mini-tts`, the most expressive. Paste a key in **Settings**; the phone calls OpenAI directly. |

On-device recording is slower than real time on most phones, so a long book records over hours. While it catches up, the phone's voice reads any part that isn't recorded yet (toggle in Settings), and the AI voice takes over as soon as it can.

## Install on Android

1. Open the deployed site in **Chrome** on your phone.
2. Tap **⋮ → Install app** (or the *Install* banner). Cadence gets its own icon and opens full screen.
3. Optional: in **Settings**, download the free voice now (on Wi-Fi), or paste an OpenAI key.
4. Import a PDF from the Library — or share one into Cadence from Files, WhatsApp, Gmail or Drive.

Once installed (and opened online once after each update), the app works fully offline: the library, reading, page turns, highlights, notes, search, the notebook, importing new PDFs, recorded audio, and recording with the free on-device voice once its model is downloaded. Only a few things need a connection: looking up a word for the first time (words you have looked up stay available), the first download of the on-device voice, and OpenAI narration. On a weak signal the app shows its saved copy after 1.5 s rather than waiting. Audio keeps playing with the screen off, with controls on the lock screen.

## Deploy to Vercel

1. Push this repo to GitHub.
2. On [vercel.com/new](https://vercel.com/new), import the repo. Vercel detects Next.js; keep the defaults and click **Deploy**. No environment variables are needed.
3. Open the `https://….vercel.app` URL on your phone and install it as above.

## Develop

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # static site in out/
```

Set `NEXT_PUBLIC_TTS_MOCK=1` in `.env.local` to narrate with a generated tone instead of calling OpenAI, for testing the player without spending credit.

Each paragraph is recorded once and saved; replaying is free. With OpenAI, a 300-page book (~9 hours) costs about $8.

`vercel.json` sends `Cross-Origin-Opener-Policy`/`Cross-Origin-Embedder-Policy` headers so the on-device voice can use several processor threads. Other hosts need the same headers for full speed.

## Limits

- Scanned PDFs (images of pages) have no text layer and are rejected; run them through OCR first.
- Chapter detection relies on heading font sizes. PDFs whose headings are the same size as body text come through as one long chapter.
- Personal names aren't detected automatically for pronunciation review.

## Code map

| Path | |
| --- | --- |
| `src/lib/pdf.ts` | PDF → chapters/paragraphs (pdf.js) |
| `src/lib/text.ts` | Sentences, pronunciation detection, estimates, formatting |
| `src/lib/voices.ts` | Engines, narrators, narration instructions, the OpenAI request |
| `public/tts-worker.js`, `src/lib/kokoro.ts` | On-device Kokoro voice in a Web Worker (MP3-encoded with lamejs) |
| `src/lib/deviceVoice.ts` | The phone's built-in voices (speechSynthesis) |
| `public/sw.js` | Service worker: offline app shell and the Android share target |
| `src/components/ConverterProvider.tsx` | Background recording queue with retries |
| `src/components/PlayerProvider.tsx` | Playback engine: paragraph-by-paragraph audio, seeking, sleep timer, media session |
| `src/app/{setup,review,converting,read,listen}` | Screens for one book, addressed as `?id=` |
| `src/components/reader/*`, `src/lib/annotations.ts`, `src/lib/dictionary.ts` | Selection menu, highlights and notes, dictionary, notebook, search |
| `scripts/` | Copies pdf.js, Kokoro, ONNX Runtime and lamejs into `public/`; fixes static-export prefetch files |
