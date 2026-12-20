"use client";

import { useEffect, useRef, useState } from "react";

import { useT } from "@/components/i18n";
import { CheckMarkIcon } from "@/components/ui-glyphs";
import { ChevronLeftIcon } from "@/components/workspace-icons";
import type { MessageKey } from "@/lib/i18n/messages";
import { FONT_GROUPS, type FontGroup } from "@/lib/workspace/font-catalog";
import { previewFontsHref, setStylesheet } from "@/lib/workspace/web-fonts";

export type FontOption = {
  value: string;
  label: string;
  group: FontGroup;
  /** Its font-family list, when it has no `--wsd-stack-<value>` (a workspace's font file). */
  stack?: string;
};

/** How an option is drawn in its own font. */
function familyOf(o: { value: string; stack?: string }): string {
  return o.stack ?? `var(--wsd-stack-${o.value})`;
}

type Props = {
  options: readonly FontOption[];
  /** The committed font. */
  value: string;
  /** What the picker is for, as its accessible name. */
  label: string;
  /**
   * Text the caller shows in the chosen font (its preview box): fetched in
   * every web font along with the list's own labels, so browsing previews
   * that too without downloading a whole font.
   */
  previewText?: string;
  /** The font being looked at — hover, arrow keys — or null when the picker closes. */
  onPreview: (value: string | null) => void;
  onCommit: (value: string) => void;
};

/** Drawn under each font's name, in that font: kana, kanji and Latin. */
const SAMPLE = "あア亜 Aa";

const GROUP_LABEL: Record<FontGroup, MessageKey> = {
  file: "settings.font.group.file",
  system: "settings.font.group.system",
  japanese: "settings.font.group.japanese",
  latin: "settings.font.group.latin",
  mono: "settings.font.group.mono",
};

/**
 * A list of fonts, each drawn in itself. Browsing it — pointer or arrow keys —
 * reports the font under the cursor (onPreview), so the caller's preview box
 * follows it; Enter or a click keeps it, Escape or a click outside goes back to
 * the committed one. Like the theme picker it replaces a `<select>`, whose
 * options a browser draws in its own font and could not preview anything.
 *
 * Opening it fetches every web font cut down to the characters it shows
 * (previewFontsHref): a few kilobytes each instead of whole Japanese fonts.
 */
export function FontPicker({ options, value, label, previewText = "", onPreview, onCommit }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const cbRef = useRef({ onPreview, onCommit });
  useEffect(() => {
    cbRef.current = { onPreview, onCommit };
  });

  const current = options.find((o) => o.value === value);
  const ordered = FONT_GROUPS.flatMap((g) => options.filter((o) => o.group === g));

  function close(commit: string | null) {
    if (commit !== null) cbRef.current.onCommit(commit);
    cbRef.current.onPreview(null);
    setOpen(false);
  }

  function look(next: string) {
    setHighlight(next);
    cbRef.current.onPreview(next);
  }

  function openPicker() {
    setStylesheet(
      "wsd-webfont-preview",
      previewFontsHref(options.map((o) => o.label).join("") + SAMPLE + previewText),
    );
    setHighlight(value);
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close(null);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(null);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const i = ordered.findIndex((o) => o.value === highlight);
        const step = e.key === "ArrowDown" ? 1 : -1;
        const next = ordered[Math.min(ordered.length - 1, Math.max(0, (i < 0 ? 0 : i) + step))];
        if (next) look(next.value);
      } else if (e.key === "Enter") {
        e.preventDefault();
        close(highlight);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads highlight/ordered for this open session; callbacks go through cbRef
  }, [open, highlight]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-font="${CSS.escape(highlight)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, highlight]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? close(null) : openPicker())}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className="flex w-full touch-manipulation items-center justify-between gap-2 rounded-md border border-line bg-surface py-2 pr-2 pl-3 text-sm text-ink-soft active:bg-fill md:w-48 md:py-1.5 md:hover:bg-fill-soft"
      >
        <span className="truncate" style={{ fontFamily: current ? familyOf(current) : undefined }}>
          {current?.label ?? value}
        </span>
        <ChevronLeftIcon className="h-3.5 w-3.5 shrink-0 -rotate-90 text-ink-quiet" />
      </button>
      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label={label}
          aria-activedescendant={`font-opt-${highlight}`}
          className="wsd-glass wsd-glass-thick wsd-glass-lift absolute right-0 z-20 mt-1 max-h-80 w-full min-w-64 overflow-y-auto overscroll-contain rounded-lg border py-1 md:w-72"
        >
          {FONT_GROUPS.map((group) => {
            const items = options.filter((o) => o.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} role="group" aria-label={t(GROUP_LABEL[group])}>
                <div className="px-3 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                  {t(GROUP_LABEL[group])}
                </div>
                {items.map((o) => (
                  <button
                    key={o.value}
                    id={`font-opt-${o.value}`}
                    data-font={o.value}
                    type="button"
                    role="option"
                    aria-selected={o.value === value}
                    onMouseEnter={() => look(o.value)}
                    onClick={() => close(o.value)}
                    style={{ fontFamily: familyOf(o) }}
                    className={`flex min-h-11 w-full touch-manipulation items-center justify-between gap-3 px-3 py-2 text-left text-sm active:bg-fill md:min-h-0 md:py-1.5 ${
                      o.value === highlight ? "bg-fill-strong text-ink" : "text-ink-soft"
                    }`}
                  >
                    <span className="truncate">{o.label}</span>
                    <span className="flex shrink-0 items-center gap-2 text-ink-faint">
                      {SAMPLE}
                      {o.value === value ? <CheckMarkIcon /> : <span className="w-3.5" aria-hidden />}
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
