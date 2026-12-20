"use client";

import { useEffect, useRef } from "react";

import {
  ARMED_INPUT_CLASS,
  useDoubleEnterConfirm,
} from "@/components/use-double-enter-confirm";

// Obsidian-style inline title: the note's name shown as a large, borderless
// heading at the top of the note. Editing it renames the note (existing notes)
// or names it (unsaved drafts). It's a plain text field styled to read as an
// H1, so the title sits in the same visual space as the document body rather
// than in separate chrome.
type Props = {
  value: string;
  /** When false the title renders as a static heading (no rename affordance). */
  editable: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  onChange: (next: string) => void;
  /** Commit the current value (rename / name the note). Fired on Enter + blur. */
  onCommit: () => void;
  /** Revert to the last-committed title. Fired on Escape. */
  onCancel?: () => void;
  /**
   * The field itself, for the one caller that has to reach it: the editor
   * below hands focus up here when Up is pressed on the note's first line.
   */
  inputRef?: React.RefObject<HTMLInputElement | null>;
  /**
   * Down pressed here. The title is one line, so there is nowhere below it
   * inside the field — the note is what is below it, and the caller moves the
   * caret there. The other half of the editor's Up.
   */
  onLeaveDown?: () => void;
  /**
   * The title was pressed: it opens the note's properties (note-properties.tsx)
   * underneath it. Read-only, the title is then a button that toggles them,
   * with `expanded` and `controls` saying so to assistive tech. Editable, a
   * press still puts the caret in the name as it always did, and also opens
   * them — the caller decides whether a press may close them too.
   */
  onPress?: () => void;
  expanded?: boolean;
  controls?: string;
  /** The read-only title's tooltip: what pressing it does. */
  pressLabel?: string;
};

const TITLE_CLASS =
  "wsd-note-title w-full truncate bg-transparent text-3xl font-semibold leading-tight tracking-tight text-[var(--wsd-heading)] outline-none";

export function InlineTitle({
  value,
  editable,
  placeholder = "Untitled",
  autoFocus = false,
  className,
  onChange,
  onCommit,
  onCancel,
  inputRef,
  onLeaveDown,
  onPress,
  expanded,
  controls,
  pressLabel,
}: Props) {
  const own = useRef<HTMLInputElement | null>(null);
  // The caller's ref when there is one, so both sides point at the same node
  // rather than at two refs that have to be kept in step.
  const ref = inputRef ?? own;

  // Renaming applies on a second Enter — the first arms the field — so an IME
  // (kana→kanji) confirmation Enter can't commit a half-typed title. The
  // actual commit still flows through blur (onCommit below): the second Enter
  // just blurs the field, same as the original single-Enter behavior did.
  const doubleEnter = useDoubleEnterConfirm(
    () => ref.current?.blur(),
    () => {
      onCancel?.();
      ref.current?.blur();
    },
    editable,
  );

  useEffect(() => {
    if (autoFocus && ref.current) {
      ref.current.focus();
    }
    // `ref` is in the list now that it may be the caller's rather than this
    // component's own. Either one is a stable object, so this still runs when
    // `autoFocus` flips and not on every render.
  }, [autoFocus, ref]);

  if (!editable && onPress) {
    return (
      <button
        type="button"
        onClick={onPress}
        aria-expanded={expanded}
        aria-controls={controls}
        title={pressLabel}
        className={`${TITLE_CLASS} block cursor-pointer text-left focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-blue-400/60 ${
          value ? "" : "text-zinc-300 dark:text-zinc-600"
        } ${className ?? ""}`}
      >
        {value || placeholder}
      </button>
    );
  }

  return (
    // A single-line <input> (not a growing textarea): a long title truncates to
    // one line with an ellipsis when the field isn't focused (read view / after
    // a rename) instead of wrapping and pushing the note body down. Focusing to
    // edit scrolls the text horizontally so the caret stays visible.
    <input
      ref={ref}
      type="text"
      value={value}
      readOnly={!editable}
      placeholder={placeholder}
      aria-label="Note title"
      spellCheck={false}
      title={editable ? "Press Enter twice to apply" : undefined}
      onChange={(e) => {
        // Titles are a single line — swallow newlines so a paste can't sneak a
        // line break into a filename.
        onChange(e.target.value.replace(/[\r\n]+/g, " "));
        doubleEnter.disarm();
      }}
      onKeyDown={(e) => {
        // stopPropagation on Enter/Escape keeps NoteView's window-level Escape
        // listener (which exits edit mode entirely) and the global shortcut
        // handler from also reacting while the title field owns the keystroke.
        // A modified Enter is not this field's: ⌘⏎ is a save, and swallowing
        // it here is what would stop the row above from seeing it.
        const ownEnter = e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey;
        if (ownEnter || e.key === "Escape") e.stopPropagation();
        // Down leaves for the note. Unmodified only: ⇧↓ selects, and ⌥↓ and
        // ⌘↓ are the system's own motions, none of which mean "I am done
        // with this field".
        if (
          onLeaveDown &&
          e.key === "ArrowDown" &&
          !e.shiftKey &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey
        ) {
          e.preventDefault();
          e.stopPropagation();
          onLeaveDown();
          return;
        }
        doubleEnter.onKeyDown(e);
      }}
      onBlur={onCommit}
      onPointerDown={onPress}
      className={`${TITLE_CLASS} placeholder:text-zinc-300 read-only:cursor-default dark:placeholder:text-zinc-600 ${
        doubleEnter.armed ? ARMED_INPUT_CLASS : ""
      } ${className ?? ""}`}
    />
  );
}
