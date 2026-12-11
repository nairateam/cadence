"use client";

/** A soft paper page-turn, synthesised so there's no audio file to download. */

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function context() {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
  if (!noise) {
    const len = Math.floor(ctx.sampleRate * 0.45);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    // Brown-ish noise: softer than white noise, closer to paper.
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.06 * (Math.random() * 2 - 1)) / 1.06;
      data[i] = last * 3.2;
    }
  }
  return ctx;
}

export function playPageTurn() {
  const ac = context();
  if (!ac || !noise) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.25;

  // The sweep of the page: a band of noise that slides down in pitch.
  const band = ac.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 0.8;
  band.frequency.setValueAtTime(3200, t);
  band.frequency.exponentialRampToValueAtTime(700, t + 0.32);

  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.22, t + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.06, t + 0.18);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);

  src.connect(band).connect(gain).connect(ac.destination);
  src.start(t);
  src.stop(t + 0.42);
}
