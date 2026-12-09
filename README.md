# Cadence

Turn any PDF into a natural-sounding audiobook — then read it, listen to it, or both at once.

- **Import** a PDF. Cadence pulls out the text, drops running headers, footers and page numbers, finds chapters, and flags footnotes, captions and table rows.
- **Give it a voice.** Pick a narrator (Amara, Theo or June), a delivery style and whether to read footnotes or captions. Hear a sample of *your* book before recording.
- **Check pronunciation.** Acronyms, mixed-case names and codes like `SaaS` or `Q3` are flagged so you can choose how they're said. Choices are saved to a personal dictionary.
- **Listen while it records.** Chapters are recorded in the background (three at a time) and play as soon as they're ready.
- **Read along.** The reader highlights the sentence being spoken and scrolls with the narrator. It has four page colours, three reading fonts, adjustable size and a focus mode.
- **Player.** Waveform scrubbing, ±15 s, chapter skip, 0.8–2× speed, a sleep timer and lock-screen / headphone controls.

Everything (books, audio, bookmarks, your OpenAI key) is stored on your device. The app is plain static files with no server of its own: the phone talks to OpenAI directly using the key you paste into **Settings**.

## Install on Android

1. Open the deployed site in **Chrome** on your phone.
2. Tap **⋮ → Install app** (or the *Install* banner). Cadence gets its own icon and opens full screen.
3. Open **Settings** in the app, paste your OpenAI key ([get one here](https://platform.openai.com/api-keys)), tap **Save**.
4. Import a PDF from the Library — or share one into Cadence from Files, WhatsApp, Gmail or Drive.

Once installed, the app opens offline and recorded books play without a connection. Audio keeps playing with the screen off, with controls on the lock screen.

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

Cost: `gpt-4o-mini-tts` is roughly $0.015 per minute of audio, so a 300-page book (~9 hours) is about $8. The setup screen shows an estimate for each PDF. Each paragraph is recorded once and saved; replaying is free.

## Limits

- Scanned PDFs (images of pages) have no text layer and are rejected; run them through OCR first.
- Chapter detection relies on heading font sizes. PDFs whose headings are the same size as body text come through as one long chapter.
- Personal names aren't detected automatically for pronunciation review.

## Code map

| Path | |
| --- | --- |
| `src/lib/pdf.ts` | PDF → chapters/paragraphs (pdf.js) |
| `src/lib/text.ts` | Sentences, pronunciation detection, estimates, formatting |
| `src/lib/voices.ts` | Narrators, narration instructions, and the OpenAI speech request |
| `public/sw.js` | Service worker: offline app shell and the Android share target |
| `src/components/ConverterProvider.tsx` | Background recording queue with retries |
| `src/components/PlayerProvider.tsx` | Playback engine: paragraph-by-paragraph audio, seeking, sleep timer, media session |
| `src/app/{setup,review,converting,read,listen}` | Screens for one book, addressed as `?id=` |
| `scripts/` | Copies the pdf.js worker; fixes up static-export prefetch files |
