import { useEffect, useRef, useState } from "react";

// Inline edits that commit to the workspace (rename, new folder, note title, name
// prompt) apply only on a *second* Enter: the first Enter arms the field, the
// second commits. A single Enter never mutates the repo. This defends against
// the IME (kana→kanji) confirmation Enter committing a half-typed name — the
// exact keystroke that used to trigger accidental commits. Typing again
// disarms, so a stale arm can't complete a name the user has since changed.
// Returns `armed` for a visual "press Enter again" cue.
export function useDoubleEnterConfirm(
  commit: () => void,
  cancel: () => void,
  // False when the field isn't currently being edited. Some callers (a rename
  // input living on a long-lived tree row) keep this hook mounted across
  // separate edits, so a stale "armed" flag would otherwise let the *first*
  // Enter of the next edit commit. Reset whenever editing stops.
  active = true,
) {
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const set = (v: boolean) => {
    armedRef.current = v;
    setArmed(v);
  };

  useEffect(() => {
    if (!active) {
      armedRef.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the arm when editing stops
      setArmed(false);
    }
  }, [active]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      set(false);
      cancel();
      return;
    }
    if (e.key !== "Enter") return;
    // A held modifier makes it someone else's chord — ⌘⏎ saves the note —
    // so it neither arms nor commits, and is left to bubble.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // The Enter that confirms an in-progress IME conversion must count as
    // neither press — otherwise a half-composed name could commit. `keyCode
    // 229` and `isComposing` both flag that in-composition Enter across
    // browsers.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!armedRef.current) {
      set(true); // first Enter: arm, wait for confirmation
      return;
    }
    set(false);
    commit(); // second Enter: apply
  }

  // Any edit disarms so a later Enter can't complete a name that has since
  // changed (call this from the input's onChange).
  function disarm() {
    if (armedRef.current) set(false);
  }

  return { armed, onKeyDown, disarm };
}

// Ring shown on an inline-edit input once the first Enter has armed it, cueing
// the user that a second Enter applies. Appended to the input's base classes.
export const ARMED_INPUT_CLASS =
  "!border-emerald-500 ring-2 ring-emerald-400/60 dark:!border-emerald-400";
