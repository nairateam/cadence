"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createStore } from "./prefs";

/** Daily reading goal: minutes per day, a log of seconds read per day, streaks. */

export const GOAL_CHOICES = [10, 15, 20, 30, 45, 60];

interface GoalState {
  minutes: number;
  /** local date (YYYY-MM-DD) → seconds spent reading or listening */
  log: Record<string, number>;
  /** the last day the "goal reached" moment was shown */
  celebrated: string;
}

const store = createStore<GoalState>("cadence:goal", { minutes: 20, log: {}, celebrated: "" });

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

export function setGoalMinutes(minutes: number) {
  store.set({ ...store.get(), minutes });
}

/** Adds reading time to today. Returns true the first time today's goal is reached. */
export function addReadingTime(seconds: number) {
  const s = store.get();
  const today = dayKey();
  const before = s.log[today] ?? 0;
  const after = before + seconds;
  const log = { ...s.log, [today]: after };
  // Keep about a year of history.
  const keys = Object.keys(log).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete log[k];
  const reached = before < s.minutes * 60 && after >= s.minutes * 60 && s.celebrated !== today;
  store.set({ ...s, log, celebrated: reached ? today : s.celebrated });
  return reached;
}

export function summarize(s: GoalState) {
  const goal = s.minutes * 60;
  const met = (k: string) => (s.log[k] ?? 0) >= goal;
  const today = new Date();
  const todaySec = s.log[dayKey(today)] ?? 0;

  // The streak counts today once it's met; until then it runs to yesterday.
  let streak = 0;
  for (let d = met(dayKey(today)) ? today : addDays(today, -1); met(dayKey(d)); d = addDays(d, -1)) streak++;

  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of Object.keys(s.log).sort()) {
    const d = new Date(`${k}T12:00:00`);
    if (!met(k)) {
      run = 0;
      prev = d;
      continue;
    }
    run = prev && Math.round((d.getTime() - prev.getTime()) / 86_400_000) === 1 && run > 0 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }

  // Monday-first week containing today.
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    const k = dayKey(d);
    return {
      key: k,
      label: d.toLocaleDateString(undefined, { weekday: "narrow" }),
      seconds: s.log[k] ?? 0,
      met: met(k),
      today: k === dayKey(today),
      future: d > today,
    };
  });

  return { minutes: s.minutes, todaySec, streak, best: Math.max(best, streak), week };
}

export function useGoal() {
  const s = useSyncExternalStore(store.subscribe, store.get, () => store.fallback);
  return summarize(s);
}

/**
 * Counts reading time while `active()` says you're reading: the page is visible and you've
 * touched, scrolled or turned within the last 90 seconds (or narration is playing).
 */
export function useReadingTimer(isPlaying: boolean, onGoalReached: () => void) {
  const lastActivity = useRef(0);
  const playing = useRef(isPlaying);
  const onGoal = useRef(onGoalReached);
  useEffect(() => {
    playing.current = isPlaying;
    onGoal.current = onGoalReached;
  });

  useEffect(() => {
    const mark = () => (lastActivity.current = Date.now());
    mark();
    const events = ["pointerdown", "keydown", "wheel", "touchmove", "scroll"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true });
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const reading = Date.now() - lastActivity.current < 90_000;
      if (!reading && !playing.current) return;
      if (addReadingTime(5)) onGoal.current();
    }, 5000);
    return () => {
      clearInterval(tick);
      for (const e of events) window.removeEventListener(e, mark);
    };
  }, []);
}
