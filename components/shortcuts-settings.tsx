"use client";

import { useEffect, useMemo, useState } from "react";

import { SettingSection } from "@/components/settings-row";
import {
  chordFromEvent,
  formatChordLabel,
  isMacPlatform,
  serializeChord,
  KEYBINDING_ACTIONS,
  type KeybindingActionId,
  type AppKeybindings,
} from "@/lib/axisnote/keybindings";

/**
 * The keyboard shortcuts, as a settings panel.
 *
 * It was a modal of its own, opened from a menu and later from Settings —
 * which meant a dialog over a dialog to read a list that is a setting like any
 * other. The shell's own shortcuts are rebindable, and the thing you rebind
 * them from belongs beside the things you change about fonts and files.
 *
 * Content only: the panel around it, the rail that selects it and the way out
 * are the settings dialog's (components/workspace-shell.tsx).
 */

// Editor shortcuts are handled inside the editor components and stay fixed.
const EDITING_SHORTCUTS = [
  // `⌥⌘`, not `⌘⌥`: the order the rows above this section are written in, and
  // macOS's own (⌃⌥⇧⌘). See formatChordLabel in lib/axisnote/keybindings.ts.
  { keys: ["⌥⌘1"], description: "Heading 1" },
  { keys: ["⌥⌘2"], description: "Heading 2" },
  { keys: ["⌥⌘3"], description: "Heading 3" },
  { keys: ["⌘B"], description: "Bold" },
  { keys: ["⌘I"], description: "Italic" },
  { keys: ["⌘E"], description: "Inline code" },
  { keys: ["⌘⇧X"], description: "Strikethrough" },
  { keys: ["⌘⇧H"], description: "Highlight" },
  { keys: ["E"], description: "Edit (while reading)" },
  { keys: ["Esc"], description: "Back to reading (while editing)" },
  { keys: ["⌘F"], description: "Find in current note" },
  { keys: ["⌘S", "⌘⏎"], description: "Save (either one)" },
] as const;

const GROUP_TITLES: Record<string, string> = {
  general: "General",
};

const KBD =
  "rounded-md border border-line-strong/70 bg-fill-soft px-1.5 py-0.5 text-[11px] text-ink-muted";

export function ShortcutsSettings({
  keybindings,
  onChangeBinding,
  onResetBindings,
  hidden = [],
}: {
  keybindings: AppKeybindings;
  /** Actions not listed, e.g. a beta feature while beta is off. */
  hidden?: KeybindingActionId[];
  onChangeBinding: (action: KeybindingActionId, chords: string[]) => void;
  onResetBindings: () => void;
}) {
  const [capturing, setCapturing] = useState<KeybindingActionId | null>(null);
  const [isMac, setIsMac] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- platform is only knowable on the client
    setIsMac(isMacPlatform());
  }, []);

  // Rebind capture: while a row is armed, swallow the next keydown before any
  // other handler. Capture phase on window beats the global shortcut hook and
  // the settings dialog's own Escape-to-close, which is what lets Escape mean
  // "cancel this rebinding" here without also closing the screen it is on.
  // ⌫ clears the binding.
  useEffect(() => {
    if (!capturing) return;
    function onCapture(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(null);
        return;
      }
      if (
        (e.key === "Backspace" || e.key === "Delete") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        onChangeBinding(capturing!, []);
        setCapturing(null);
        return;
      }
      const chord = chordFromEvent(e, isMacPlatform());
      if (!chord) return; // a bare modifier — keep waiting
      onChangeBinding(capturing!, [serializeChord(chord)]);
      setCapturing(null);
    }
    window.addEventListener("keydown", onCapture, true);
    return () => window.removeEventListener("keydown", onCapture, true);
  }, [capturing, onChangeBinding]);

  const groups = useMemo(() => {
    const byGroup = new Map<string, (typeof KEYBINDING_ACTIONS)[number][]>();
    for (const action of KEYBINDING_ACTIONS) {
      if (hidden.includes(action.id)) continue;
      const list = byGroup.get(action.group) ?? [];
      list.push(action);
      byGroup.set(action.group, list);
    }
    return [...byGroup.entries()];
  }, [hidden]);

  return (
    <>
      {groups.map(([group, actions]) => (
        <div key={group}>
          <SettingSection label={GROUP_TITLES[group] ?? group} />
          {actions.map((action) => {
            const chords = keybindings[action.id] ?? [];
            const isCapturing = capturing === action.id;
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => setCapturing(isCapturing ? null : action.id)}
                title="Click, then press the new shortcut (⌫ to remove, Esc to cancel)"
                // The row is the whole control: a shortcut is rebound by
                // pressing its own row, so the target is the row and not a
                // small button at the end of one.
                className={`flex w-full items-center justify-between gap-3 border-b border-zinc-100 px-2 py-3 text-left last:border-0 md:border-0 md:py-2.5 dark:border-zinc-800/70 ${
                  isCapturing
                    ? "bg-blue-50/70 dark:bg-blue-950/40"
                    : "hover:bg-fill/60"
                }`}
              >
                <span className="min-w-0 text-sm text-ink-label">
                  {action.label}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {isCapturing ? (
                    <span className="text-xs text-blue-600 dark:text-blue-400">
                      Press keys…
                    </span>
                  ) : chords.length === 0 ? (
                    <span className="text-xs text-ink-faint">—</span>
                  ) : (
                    chords.map((c) => (
                      <kbd key={c} className={KBD}>
                        {formatChordLabel(c, isMac)}
                      </kbd>
                    ))
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ))}

      <SettingSection label="Editing" />
      {EDITING_SHORTCUTS.map(({ keys, description }) => (
        <div
          key={description}
          className="flex items-center justify-between gap-3 border-b border-zinc-100 px-2 py-3 last:border-0 md:border-0 md:py-2.5 dark:border-zinc-800/70"
        >
          <span className="min-w-0 text-sm text-ink-label">
            {description}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {keys.map((k) => (
              <kbd key={k} className={KBD}>
                {k}
              </kbd>
            ))}
          </span>
        </div>
      ))}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line-subtle/60 px-2 pt-3">
        <span className="text-xs text-ink-faint">
          Click a shortcut to rebind — saved to{" "}
          <code>.workspace-md/keybindings.json</code>
        </span>
        <button
          type="button"
          onClick={onResetBindings}
          className="shrink-0 rounded-md border border-line bg-zinc-50 px-2.5 py-1.5 text-xs text-ink-secondary transition hover:bg-fill dark:bg-zinc-900"
        >
          Reset to defaults
        </button>
      </div>
    </>
  );
}
