"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useT } from "@/components/i18n";
import { useRovingFocus } from "@/components/use-roving-focus";
import {
  EMOJI_CATEGORIES,
  NoteGlyph,
  SVG_ICON_IDS,
  SVG_ICON_PREFIX,
  SVG_ICONS,
} from "@/components/note-icons-data";

type Props = {
  /** Current icon (from the note's frontmatter), or null when unset. */
  icon: string | null;
  /** Read-only notes just display the icon; editable ones get the picker. */
  editable: boolean;
  /** Set the icon (an emoji or `svg:<id>`) or clear it (null). */
  onChange: (icon: string | null) => void;
  className?: string;
  /** Put "Add icon" at the line's right end: its left is taken. */
  addOnRight?: boolean;
};

/** The large page icon's box and glyph size, the same in reading and editing. */
const ICON_BOX = "mb-2 flex h-[3.75rem] w-[3.75rem] shrink-0 items-center justify-center md:h-[4.75rem] md:w-[4.75rem]";
const GLYPH = "text-[2.75rem] leading-none md:text-[3.75rem]";

/** Icons per row in the grid below — the arrow keys need to know the shape. */
const COLUMNS = 7;

/**
 * The note's page icon, laid out as Notion lays one out: large, on its own
 * line above the title. In editable mode it is a button that opens a panel of
 * built-in SVG icons and a wide, categorised emoji set (plus a clear option);
 * read-only notes render the glyph statically.
 *
 * A note with no icon shows nothing in reading. While editing, "Add icon"
 * appears above the title on hover or focus — positioned over the page's top
 * padding rather than in the flow, so the title is in the same place in both
 * modes (P10) whether or not the button is showing. The caller's wrapper is
 * `relative` and the editing frame is a `group`.
 */
export function IconPicker({ icon, editable, onChange, className, addOnRight = false }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // The grid is a grid, so all four arrows mean something: ←/→ step one icon,
  // ↑/↓ a whole row. Opening lands on the icon already set.
  const close = useCallback(() => setOpen(false), []);
  useRovingFocus({
    open,
    containerRef: gridRef,
    columns: COLUMNS,
    onClose: close,
    triggerRef,
  });

  if (!editable) {
    if (!icon) return null;
    return (
      // The same box, in the same place, as the editable trigger, so the
      // title under it does not move when you press edit.
      <span className={`${ICON_BOX} ${className ?? ""}`}>
        <NoteGlyph value={icon} testid="note-icon" className={GLYPH} />
      </span>
    );
  }

  function choose(next: string | null) {
    onChangeRef.current(next);
    setOpen(false);
  }

  // The column's width, not a fixed 36px: seven fixed cells and their gaps
  // came to 276px in a 262px panel, and the grid scrolled sideways.
  const cellClass =
    "flex h-9 w-full items-center justify-center rounded-md text-xl leading-none transition hover:bg-fill focus:bg-fill focus:ring-2 focus:ring-blue-400 focus:outline-none";

  return (
    <div
      ref={rootRef}
      // Raised while the picker is open. The root is positioned, and the
      // absolute one has a z-index, so it is the stacking context the picker
      // is ranked in: at z-10 it tied with the editor's sticky toolbar (also
      // z-10, and later in the page), which was then drawn over the open
      // picker. z-30 clears the toolbar on both widths (z-10 sticky from md
      // up, z-20 fixed below).
      className={
        icon
          ? `relative ${open ? "z-30" : ""} ${className ?? ""}`
          : // Over the page's top padding, just above the title: out of the
            // flow, so showing it moves nothing.
            `absolute bottom-full mb-1 ${addOnRight ? "right-0" : "left-0"} ${open ? "z-30" : "z-10"} ${className ?? ""}`
      }
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={icon ? t("icon.change") : t("icon.add")}
        onClick={() => setOpen((v) => !v)}
        className={
          icon
            ? `${ICON_BOX} rounded-xl transition hover:bg-fill`
            : // Shown on hover, or while anything in the title area has focus
              // (so it is reachable on touch while editing), or while open.
              `flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-ink-quiet transition-[opacity,background-color,color] hover:bg-fill hover:text-ink-detail focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 ${
                open ? "opacity-100" : "opacity-0"
              }`
        }
      >
        {icon ? (
          <NoteGlyph value={icon} testid="note-icon" className={GLYPH} />
        ) : (
          <>
            <SmileIcon />
            {t("icon.add")}
          </>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Note icon"
          // Opens to the right of the trigger, which now sits at the left of the
          // title — `right-0` ran the panel off the left edge of the screen. The
          // width is clamped so it can't overflow a narrow phone either.
          className={`wsd-glass wsd-glass-thick wsd-glass-lift absolute z-20 mt-1 w-[17.5rem] max-w-[calc(100vw-1rem)] rounded-lg border p-2 ${
            addOnRight && !icon ? "right-0" : "left-0"
          }`}
        >
          <div ref={gridRef} className="max-h-72 overflow-y-auto overflow-x-hidden overscroll-contain pr-0.5">
            <Section label="Icons">
              <div className="grid grid-cols-7 gap-1">
                {SVG_ICON_IDS.map((id) => {
                  const value = `${SVG_ICON_PREFIX}${id}`;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-glyph={value}
                      {...(value === icon ? { "data-active": "" } : {})}
                      onClick={() => choose(value)}
                      aria-label={id}
                      aria-pressed={value === icon}
                      style={{ color: "var(--wsd-heading)" }}
                      className={`${cellClass} ${value === icon ? "bg-blue-50 dark:bg-blue-950/40" : ""}`}
                    >
                      {SVG_ICONS[id]}
                    </button>
                  );
                })}
              </div>
            </Section>

            {EMOJI_CATEGORIES.map((cat) => (
              <Section key={cat.label} label={cat.label}>
                <div className="grid grid-cols-7 gap-1">
                  {cat.emoji.map((glyph, i) => (
                    <button
                      key={`${glyph}-${i}`}
                      type="button"
                      data-glyph={glyph}
                      {...(glyph === icon ? { "data-active": "" } : {})}
                      onClick={() => choose(glyph)}
                      aria-label={glyph}
                      aria-pressed={glyph === icon}
                      className={`${cellClass} ${glyph === icon ? "bg-blue-50 dark:bg-blue-950/40" : ""}`}
                    >
                      {glyph}
                    </button>
                  ))}
                </div>
              </Section>
            ))}
          </div>
          {icon && (
            <button
              type="button"
              onClick={() => choose(null)}
              className="mt-2 w-full rounded-md px-2 py-1.5 text-left text-xs text-ink-dim transition hover:bg-fill hover:text-ink-soft"
            >
              {t("icon.remove")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-1.5 last:mb-0">
      <div className="px-1 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </div>
      {children}
    </div>
  );
}

function SmileIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2" />
      <line x1="9" y1="9" x2="9.01" y2="9" />
      <line x1="15" y1="9" x2="15.01" y2="9" />
    </svg>
  );
}
