"use client";

import { useEffect, useRef, useState } from "react";

import { NOTE_COLORS, noteColorClass, type NoteColor } from "@/lib/markdown/note-color";

type Props = {
  /** Current colour (from the note's frontmatter), or null when unset. */
  color: NoteColor | null;
  /** Set the colour, or clear it (null). */
  onChange: (color: NoteColor | null) => void;
  label: string;
  clearLabel: string;
};

/**
 * The note's colour, beside its icon in the edit toolbar.
 *
 * It exists so `color:` is something you pick rather than something you type.
 * The value shows up on the notes board as the card's ground, and a field whose
 * only interface is remembering the ten words that work is a field most people
 * will never use. Same bargain the icon picker already makes with the fixed
 * NOTE_ICONS enum.
 *
 * Editing only: reading a note never showed the colour as anything but a dot
 * that repeated what the card on the board already says, and it is the one
 * control in that row with a panel wide enough to run off the side of a phone.
 */
export function ColorPicker({ color, onChange, label, clearLabel }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        title={label}
        aria-label={label}
        className={`grid h-7 w-7 place-items-center rounded-md text-ink-quiet hover:bg-fill/60 hover:text-ink-detail`}
      >
        <span
          className={`h-4 w-4 rounded-full border ${
            color
              ? `${noteColorClass(color)}`
              : "border-dashed border-zinc-400 dark:border-zinc-500"
          }`}
        />
      </button>
      {open && (
        <ColorPalette
          color={color}
          label={label}
          clearLabel={clearLabel}
          onPick={(c) => {
            onChange(c);
            setOpen(false);
          }}
          // Anchored to the button's right edge, not its left: this sits at the
          // end of the title row, so a 15rem panel opening rightwards hung
          // ~200px past the edge of a phone and most of the palette was simply
          // not there. Opening leftwards it ends where the row ends.
          className="absolute right-0 top-full z-30 mt-1"
        />
      )}
    </div>
  );
}

/**
 * The palette on its own, for a caller that opens it from somewhere else —
 * the desktop's top-right cluster, where the note's colour button lives as a
 * toolbar entry rather than as this component's own trigger. `className`
 * places it; picking (or clearing) reports through `onPick`.
 */
export function ColorPalette({
  color,
  label,
  clearLabel,
  onPick,
  className = "",
}: {
  color: NoteColor | null;
  label: string;
  clearLabel: string;
  onPick: (color: NoteColor | null) => void;
  className?: string;
}) {
  return (
    <div
      role="menu"
      aria-label={label}
      className={`wsd-glass wsd-glass-thick wsd-glass-lift wsd-pop-in flex w-max max-w-[15rem] flex-wrap gap-1.5 rounded-lg border p-2 ${className}`}
    >
      {NOTE_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="menuitem"
          title={c}
          aria-label={c}
          onClick={() => onPick(c)}
          className={`${noteColorClass(c)} h-6 w-6 rounded-full border transition hover:scale-110 ${
            color === c ? "ring-2 ring-zinc-900/60 ring-offset-1 dark:ring-zinc-100/60" : ""
          }`}
        />
      ))}
      <button
        type="button"
        role="menuitem"
        onClick={() => onPick(null)}
        className="h-6 rounded-full border border-dashed border-line-strong px-2 text-[11px] text-ink-muted hover:bg-fill/60"
      >
        {clearLabel}
      </button>
    </div>
  );
}

/** The swatch the colour button shows: the colour, or a dashed ring for none. */
export function ColorSwatch({ color }: { color: NoteColor | null }) {
  return (
    <span
      className={`block h-4 w-4 rounded-full border ${
        color ? noteColorClass(color) : "border-dashed border-zinc-400 dark:border-zinc-500"
      }`}
    />
  );
}
