"use client";

import { AudioLines, BookA, Copy, Share2, StickyNote, type LucideIcon } from "lucide-react";
import { COLOR_ORDER, HIGHLIGHT_COLORS } from "@/lib/annotations";
import type { HighlightColor } from "@/lib/types";

/** Shown while text is selected: highlight colours and what you can do with the passage. */
export function SelectionBar({
  onColor,
  onNote,
  onDefine,
  onCopy,
  onShare,
  onListen,
}: {
  onColor: (c: HighlightColor) => void;
  onNote: () => void;
  /** only offered when a single word is selected */
  onDefine?: () => void;
  onCopy: () => void;
  onShare: () => void;
  /** only offered when the book has audio */
  onListen?: () => void;
}) {
  const actions: [LucideIcon, string, (() => void) | undefined][] = [
    [StickyNote, "Note", onNote],
    [BookA, "Define", onDefine],
    [Copy, "Copy", onCopy],
    [Share2, "Share", onShare],
    [AudioLines, "Listen", onListen],
  ];
  return (
    <div
      // Keep the text selected: buttons must not take focus or clear the selection on press.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      className="pb-safe fade-up fixed inset-x-0 bottom-0 z-50 mx-auto max-w-[440px] px-3"
    >
      <div className="flex flex-col gap-3 rounded-[22px] bg-night px-3.5 pt-3.5 pb-3 text-paper shadow-[0_12px_30px_rgb(27_25_22/0.28)]">
        <div className="flex items-center gap-2.5">
          <span className="pr-1 text-xs font-semibold text-ink-3">Highlight</span>
          {COLOR_ORDER.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Highlight ${HIGHLIGHT_COLORS[c].label.toLowerCase()}`}
              onClick={onColor.bind(null, c)}
              className="press size-[30px] rounded-full ring-white/0 transition-shadow hover:ring-2"
              style={{ background: HIGHLIGHT_COLORS[c].swatch }}
            />
          ))}
        </div>
        <div className="flex justify-between border-t border-white/10 pt-2">
          {actions.map(([Icon, label, fn]) =>
            fn ? (
              <button
                key={label}
                type="button"
                onClick={fn}
                className="press flex w-[60px] flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-medium text-[#D9D2C5]"
              >
                <Icon size={19} className="text-paper" />
                {label}
              </button>
            ) : null,
          )}
        </div>
      </div>
    </div>
  );
}
