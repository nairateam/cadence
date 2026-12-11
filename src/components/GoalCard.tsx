"use client";

import { useState } from "react";
import { ChevronRight, Flame } from "lucide-react";
import { GOAL_CHOICES, setGoalMinutes, useGoal } from "@/lib/goal";
import { Sheet, cx } from "./ui";

function SmallRing({ value, size = 64 }: { value: number; size?: number }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--color-amber)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, value))}
        className="transition-[stroke-dashoffset] duration-700"
      />
    </svg>
  );
}

/** Today's reading against your daily goal, with the streak; opens the goal settings. */
export function GoalCard() {
  const goal = useGoal();
  const [open, setOpen] = useState(false);
  const minutes = Math.floor(goal.todaySec / 60);
  const done = goal.todaySec >= goal.minutes * 60;
  const left = Math.max(1, goal.minutes - minutes);
  const metDays = goal.week.filter((d) => d.met).length;
  const max = Math.max(goal.minutes * 60, ...goal.week.map((d) => d.seconds), 1);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press flex w-full items-center gap-4 rounded-[22px] border border-line bg-surface p-[18px] text-left"
      >
        <span className="relative grid shrink-0 place-items-center">
          <SmallRing value={goal.todaySec / (goal.minutes * 60)} />
          <span className="absolute flex flex-col items-center leading-none">
            <span className="text-lg font-bold">{minutes}</span>
            <span className="text-[9px] text-ink-3">of {goal.minutes}</span>
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[15px] font-semibold">
            {done ? "Today’s goal reached" : minutes === 0 ? `Read ${goal.minutes} minutes today` : `${left} minute${left === 1 ? "" : "s"} to today’s goal`}
          </span>
          <span className="flex items-center gap-1.5 text-xs text-ink-2">
            <Flame size={14} className={goal.streak ? "text-amber" : "text-ink-3"} />
            {goal.streak ? `${goal.streak}-day streak` : "Start a streak today"}
            {goal.best > goal.streak ? ` · best ${goal.best}` : ""}
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)}>
        <div className="flex flex-col gap-[18px] pb-4">
          <div>
            <h2 className="font-serif text-[22px] font-semibold">Daily reading goal</h2>
            <p className="mt-1 text-[13px] text-ink-2">Time spent reading or listening counts.</p>
          </div>
          <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Minutes per day">
            {GOAL_CHOICES.map((m) => {
              const on = goal.minutes === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setGoalMinutes(m)}
                  className={cx(
                    "press flex h-[52px] flex-col items-center justify-center rounded-[14px]",
                    on ? "bg-ink text-paper" : "border border-line bg-paper",
                  )}
                >
                  <span className="text-base font-bold">{m}</span>
                  <span className={cx("text-[10px]", on ? "text-ink-3" : "text-ink-3")}>min</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-baseline justify-between">
            <h3 className="text-xs font-semibold text-ink-2">This week</h3>
            <span className="text-xs text-ink-3">
              {goal.streak ? `${goal.streak}-day streak` : "No streak yet"} · best {goal.best}
            </span>
          </div>
          <div className="flex h-[120px] items-end gap-2.5">
            {goal.week.map((d) => (
              <div key={d.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <div
                  className={cx("w-full rounded-md transition-[height] duration-500", d.met ? "bg-amber" : d.today ? "bg-amber/50" : "bg-line")}
                  style={{ height: `${Math.max(d.future ? 0 : 4, (d.seconds / max) * 86)}px` }}
                  title={`${Math.round(d.seconds / 60)} min`}
                />
                <span className={cx("text-[11px]", d.today ? "font-bold text-ink" : "font-medium text-ink-3")}>{d.label}</span>
              </div>
            ))}
          </div>
          <p className="flex items-center gap-2 text-xs text-ink-2">
            <span className="size-2.5 rounded-[3px] bg-amber" /> Goal met · {metDays} of 7 days
          </p>
        </div>
      </Sheet>
    </>
  );
}
