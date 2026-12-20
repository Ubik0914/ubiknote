"use client";

import { useEffect, useRef, useState } from "react";

import { ChevronLeftIcon } from "@/components/workspace-icons";
import type { ThemeOption } from "@/lib/workspace/settings-types";
import { CheckMarkIcon } from "@/components/ui-glyphs";

type Props = {
  options: ThemeOption[];
  /** The committed (saved) theme slug. */
  value: string;
  /** Live-apply a candidate theme across the whole app without saving it. */
  onPreview: (slug: string) => void;
  /** Save a candidate theme as the new committed choice. */
  onCommit: (slug: string) => void;
  /** Restore the committed theme — called whenever the picker closes without a commit. */
  onCancel: () => void;
};

/**
 * A listbox that live-previews each theme as you browse it (hover, arrow keys)
 * and only saves the choice when you click/Enter it — closing any other way
 * (Escape, clicking outside) reverts to the last saved theme. Replaces the
 * plain `<select>`, which could only ever show the theme already committed.
 */
export function ThemePicker({ options, value, onPreview, onCommit, onCancel }: Props) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Route the latest callbacks through a ref so the document-level listener
  // effect below doesn't need them in its dependency array (they're new
  // function identities every parent render).
  const cbRef = useRef({ onPreview, onCommit, onCancel });
  useEffect(() => {
    cbRef.current = { onPreview, onCommit, onCancel };
  });

  const currentLabel = options.find((o) => o.value === value)?.label ?? value;

  function openPicker() {
    setHighlight(value);
    setOpen(true);
  }

  function move(dir: 1 | -1) {
    const idx = options.findIndex((o) => o.value === highlight);
    const next = options[Math.min(options.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + dir))];
    if (next) {
      setHighlight(next.value);
      cbRef.current.onPreview(next.value);
    }
  }

  useEffect(() => {
    if (!open) return;

    // pointerdown (not mousedown) so a tap outside the listbox closes it just
    // as reliably as a click on touch devices, which don't dispatch mousedown.
    function onDocPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        cbRef.current.onCancel();
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        cbRef.current.onCancel();
        setOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        move(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        cbRef.current.onCommit(highlight);
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- move()/highlight read via closure only for this effect's own lifetime; cbRef covers callback staleness
  }, [open, highlight]);

  // Keep the highlighted row scrolled into view as arrow keys move it.
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-slug="${CSS.escape(highlight)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, highlight]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          if (open) {
            onCancel();
            setOpen(false);
          } else {
            openPicker();
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        // Fills whatever width the container gives it: a settings row hands it
        // the full width on a phone and shrink-to-fit on a pointer device.
        className="flex w-full touch-manipulation items-center justify-between gap-1 rounded-md border border-line bg-surface py-2 pr-2 pl-3 text-sm text-ink-soft active:bg-fill md:py-1 md:pr-2 md:pl-2 md:text-xs md:hover:bg-fill-soft"
      >
        <span className="max-w-40 truncate">{currentLabel}</span>
        <ChevronLeftIcon className="h-3.5 w-3.5 shrink-0 -rotate-90 text-ink-quiet md:h-3 md:w-3" />
      </button>
      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label="CSS theme"
          aria-activedescendant={`theme-opt-${highlight}`}
          // Matches the trigger's width, which a settings row stretches to the full
          // row on a phone; a fixed width from md up, where the trigger is only
          // as wide as its label.
          className="wsd-glass wsd-glass-thick wsd-glass-lift absolute right-0 z-10 mt-1 max-h-72 w-full min-w-56 overflow-y-auto overscroll-contain rounded-lg border py-1 md:max-h-64 md:w-48 md:min-w-0 md:rounded-md"
        >
          {options.map((o) => (
            <button
              key={o.value}
              id={`theme-opt-${o.value}`}
              data-slug={o.value}
              type="button"
              role="option"
              aria-selected={o.value === value}
              onMouseEnter={() => {
                setHighlight(o.value);
                onPreview(o.value);
              }}
              onClick={() => {
                onCommit(o.value);
                setOpen(false);
              }}
              className={`flex min-h-11 w-full touch-manipulation items-center justify-between gap-2 px-3 py-2.5 text-left text-sm active:bg-fill md:min-h-0 md:px-2.5 md:py-1.5 md:text-xs ${
                o.value === highlight
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                  : "text-ink-soft"
              }`}
            >
              <span className="truncate">{o.label}</span>
              {o.value === value && <CheckMarkIcon className="shrink-0 text-blue-500" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
