"use client";

import { useSettingRowTitleId } from "@/components/settings-row";

type Props = {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  /** The switch's accessible name, where no visible label is tied to it. */
  label?: string;
};

// The track's size is two variables, and everything about the knob is worked
// out from them: its size is the track's height less the inset on both sides,
// and "on" moves it by exactly the track's width less its height. The knob
// used to carry its own size and its own travel as separate numbers per
// breakpoint (16px knob, 18px move on desktop; 20px and 22px below), and the
// pairs only agreed while every one of them was applied as written — a knob
// that moved 16px instead of 18 sat off-centre against the right end. With one
// source there is nothing left to disagree.
const INSET = "2px";

export function Toggle({ checked, onChange, disabled = false, label }: Props) {
  const rowTitleId = useSettingRowTitleId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      // Unnamed, inside a settings row: named by the row's title.
      aria-labelledby={label ? undefined : rowTitleId}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      style={{ ["--toggle-inset" as string]: INSET }}
      className={`relative shrink-0 overflow-hidden rounded-full transition-colors [--toggle-h:1.5rem] [--toggle-w:2.75rem] md:[--toggle-h:1.25rem] md:[--toggle-w:2.25rem] h-[var(--toggle-h)] w-[var(--toggle-w)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-blue-500" : "bg-zinc-300 dark:bg-zinc-600"
      }`}
    >
      <span
        aria-hidden
        className="absolute left-[var(--toggle-inset)] top-[var(--toggle-inset)] size-[calc(var(--toggle-h)-2*var(--toggle-inset))] rounded-full bg-white shadow transition-transform"
        style={{
          transform: checked
            ? "translateX(calc(var(--toggle-w) - var(--toggle-h)))"
            : "translateX(0)",
        }}
      />
    </button>
  );
}
