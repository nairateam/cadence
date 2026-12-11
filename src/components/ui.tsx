"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LibraryBig, NotebookPen, Settings2, type LucideIcon } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function IconButton({
  icon: Icon,
  label,
  onClick,
  href,
  tone = "light",
  active,
  size = 40,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  href?: string;
  tone?: "light" | "dark" | "ghost";
  active?: boolean;
  size?: number;
}) {
  const cls = cx(
    "press grid shrink-0 place-items-center rounded-full",
    tone === "light" && "border border-line bg-surface text-ink",
    tone === "dark" && "bg-white/[0.06] text-paper",
    tone === "ghost" && "text-current",
    active && tone !== "dark" && "border-transparent bg-accent-soft text-accent",
  );
  const style = { width: size, height: size };
  const inner = <Icon size={18} strokeWidth={1.9} />;
  if (href)
    return (
      <Link href={href} aria-label={label} className={cls} style={style}>
        {inner}
      </Link>
    );
  return (
    <button type="button" aria-label={label} onClick={onClick} className={cls} style={style}>
      {inner}
    </button>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cx("relative h-[26px] w-11 shrink-0 rounded-full transition-colors duration-200", on ? "bg-ink" : "bg-[#DCD5C8]")}
    >
      <span
        className={cx(
          "absolute top-[3px] left-[3px] size-5 rounded-full bg-white shadow-sm transition-transform duration-200",
          on && "translate-x-[18px]",
        )}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-2xl bg-well p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "h-[38px] flex-1 rounded-xl text-[13px] transition-all duration-200",
            o.value === value ? "bg-surface font-semibold text-ink shadow-[0_1px_4px_rgb(27_25_22/0.1)]" : "font-medium text-ink-2",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Cover({ title, author, color, w = 52, className }: { title: string; author?: string; color: string; w?: number; className?: string }) {
  const h = Math.round(w * 1.38);
  const big = w >= 70;
  return (
    <div
      className={cx("flex shrink-0 flex-col justify-between overflow-hidden rounded-md", big && "shadow-[0_6px_14px_rgb(27_25_22/0.16)]", className)}
      style={{ width: w, height: h, background: color, padding: big ? 10 : 7 }}
    >
      <span className={cx("line-clamp-4 font-serif leading-[1.1] font-semibold text-paper", big ? "text-[12px]" : "text-[9px]")}>
        {title}
      </span>
      {big && author ? <span className="truncate text-[7px] tracking-[0.1em] text-white/70 uppercase">{author}</span> : null}
    </div>
  );
}

export function ProgressBar({ value, color = "bg-ink", track = "bg-line", height = 3 }: { value: number; color?: string; track?: string; height?: number }) {
  return (
    <div className={cx("w-full overflow-hidden rounded-full", track)} style={{ height }}>
      <div className={cx("h-full rounded-full transition-[width] duration-500", color)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function Sheet({ open, onClose, children, dark }: { open: boolean; onClose: () => void; children: React.ReactNode; dark?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 mx-auto flex max-w-[440px] flex-col justify-end">
      <button type="button" aria-label="Close" className="scrim absolute inset-0 bg-ink/35" onClick={onClose} />
      <div
        role="dialog"
        className={cx(
          "sheet pb-safe relative max-h-[85dvh] overflow-y-auto rounded-t-[28px] px-5 pt-2.5 shadow-[0_-8px_30px_rgb(27_25_22/0.15)]",
          dark ? "bg-night-2 text-paper" : "bg-surface text-ink",
        )}
      >
        <div className="mx-auto mb-4 h-[5px] w-9 rounded-full bg-current opacity-15" />
        {children}
      </div>
    </div>
  );
}

const TABS = [
  { href: "/", label: "Library", icon: LibraryBig },
  { href: "/notebook", label: "Notebook", icon: NotebookPen },
  { href: "/settings", label: "Settings", icon: Settings2 },
];

export function TabBar() {
  const path = usePathname();
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[440px] px-4">
      <div className="flex h-[60px] rounded-full border border-line bg-surface/85 p-1.5 shadow-[0_8px_24px_rgb(27_25_22/0.08)] backdrop-blur-xl">
        {TABS.map(({ href, label, icon: Icon }) => {
          const on = path === href;
          return (
            <Link
              key={href}
              href={href}
              className={cx(
                "press flex flex-1 flex-col items-center justify-center gap-[3px] rounded-full text-[10px]",
                on ? "bg-accent-soft font-semibold text-accent" : "font-medium text-ink-3",
              )}
            >
              <Icon size={21} strokeWidth={on ? 2.2 : 1.8} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function Ring({ value, size = 200, children }: { value: number; size?: number; children?: React.ReactNode }) {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(1, value)))}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <div className="relative flex flex-col items-center gap-0.5">{children}</div>
    </div>
  );
}

/** Seekable waveform. `bars` are 0..1 heights. */
export function Waveform({
  bars,
  progress,
  onSeek,
  active = "var(--color-amber)",
  inactive = "rgb(255 255 255 / 0.18)",
  height = 44,
}: {
  bars: number[];
  progress: number;
  onSeek?: (fraction: number) => void;
  active?: string;
  inactive?: string;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const frac = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  const shown = drag ?? progress;
  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      tabIndex={0}
      className="flex touch-none items-center justify-between select-none"
      style={{ height }}
      onPointerDown={(e) => {
        if (!onSeek) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(frac(e));
      }}
      onPointerMove={(e) => drag !== null && setDrag(frac(e))}
      onPointerUp={(e) => {
        if (drag === null) return;
        onSeek?.(frac(e));
        setDrag(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") onSeek?.(Math.min(1, progress + 0.02));
        if (e.key === "ArrowLeft") onSeek?.(Math.max(0, progress - 0.02));
      }}
    >
      {bars.map((b, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full transition-colors duration-150"
          style={{ height: Math.max(4, b * height), background: (i + 0.5) / bars.length <= shown ? active : inactive }}
        />
      ))}
    </div>
  );
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cx("inline-block animate-spin rounded-full border-2 border-current border-t-transparent", className)}
      style={{ width: size, height: size }}
    />
  );
}

export function EqIcon({ className }: { className?: string }) {
  return (
    <span className={cx("eq inline-flex h-3 items-center gap-[2px]", className)}>
      <span className="h-3 w-[2px] rounded-full bg-current" />
      <span className="h-3 w-[2px] rounded-full bg-current" />
      <span className="h-3 w-[2px] rounded-full bg-current" />
    </span>
  );
}
