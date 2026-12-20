"use client";

import { ModalOverlay } from "@/components/modal";
import type { PathCommit } from "@/lib/github/types";
import {
  ARMED_INPUT_CLASS,
  useDoubleEnterConfirm,
} from "@/components/use-double-enter-confirm";

// Confirmation / naming dialogs for the note view. Extracted from note-view.tsx
// (#168); each is a self-contained modal driven entirely by props.

export function ConflictPrompt({
  saving,
  onKeepEditing,
  onReloadRemote,
  onOverwrite,
  commits,
}: {
  saving: boolean;
  onKeepEditing: () => void;
  onReloadRemote: () => void;
  onOverwrite: () => void;
  /**
   * What was committed to this note since the version in the editor, when the
   * server was able to say. Naming the change is the difference between a
   * warning you can act on and one you can only guess at.
   */
  commits?: PathCommit[];
}) {
  return (
    <ModalOverlay onClose={onKeepEditing} label="Note changed on the remote" alert>
      <p className="mb-1 text-sm font-medium text-ink-strong">
        Note changed on the remote
      </p>
      <p className="mb-3 text-xs text-ink-muted">
        Someone else (another device, tab, or an agent) rewrote this note on
        GitHub after you opened it, and their text isn&apos;t in your editor.
        Saving now would delete it.
      </p>
      {commits && commits.length > 0 && (
        <ul className="mb-4 flex flex-col gap-1 rounded-md bg-zinc-50 p-2 dark:bg-zinc-800/60">
          {commits.slice(0, 4).map((c) => (
            <li key={c.sha} className="text-xs text-ink-detail">
              <span className="font-mono text-[11px] text-ink-faint">
                {c.sha.slice(0, 7)}
              </span>{" "}
              {c.message}
              {c.author ? ` — ${c.author}` : ""}
              {c.date ? ` · ${new Date(c.date).toLocaleString()}` : ""}
            </li>
          ))}
          {commits.length > 4 && (
            <li className="text-xs text-ink-faint">
              …and {commits.length - 4} more
            </li>
          )}
        </ul>
      )}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          autoFocus
          onClick={onKeepEditing}
          disabled={saving}
          className="rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft disabled:opacity-50 md:py-1.5 md:text-xs"
        >
          Keep editing
        </button>
        <button
          type="button"
          onClick={onReloadRemote}
          disabled={saving}
          className="rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft disabled:opacity-50 md:py-1.5 md:text-xs"
        >
          Discard my edits &amp; load the remote version
        </button>
        <button
          type="button"
          onClick={onOverwrite}
          disabled={saving}
          className="rounded-md bg-red-600 px-3 py-3 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50 md:py-1.5 md:text-xs"
        >
          {saving ? "Saving..." : "Overwrite the remote version"}
        </button>
      </div>
    </ModalOverlay>
  );
}

export function DiscardPrompt({
  onDiscard,
  onKeepEditing,
}: {
  onDiscard: () => void;
  onKeepEditing: () => void;
}) {
  return (
    <ModalOverlay onClose={onKeepEditing} label="Discard unsaved changes?" alert>
      <p className="mb-1 text-sm font-medium text-ink-strong">
        Discard unsaved changes?
      </p>
      <p className="mb-4 text-xs text-ink-muted">
        This note has edits that haven&apos;t been saved. Leaving now will
        throw them away.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          autoFocus
          onClick={onKeepEditing}
          className="flex-1 rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft md:py-1.5 md:text-xs"
        >
          Keep editing
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="flex-1 rounded-md bg-red-600 px-3 py-3 text-sm font-medium text-white hover:bg-red-500 md:py-1.5 md:text-xs"
        >
          Discard
        </button>
      </div>
    </ModalOverlay>
  );
}

export function NamePrompt({
  value,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: string;
  saving: boolean;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  // Applies on a second Enter — the first arms the field — so an IME
  // (kana→kanji) confirmation Enter can't create a half-typed note. The Save
  // button beside it always submits immediately (it's a deliberate click, not
  // a keystroke that could be an IME artifact).
  const doubleEnter = useDoubleEnterConfirm(onSubmit, onCancel);
  return (
    <ModalOverlay onClose={onCancel} label="Name this note">
      <p className="mb-1 text-sm font-medium text-ink-strong">
        Name this note
      </p>
      <p className="mb-3 text-xs text-ink-muted">
        Pick a name to save the page to your workspace.
      </p>
      <input
        autoFocus
        type="text"
        placeholder="Note name"
        title="Press Enter twice to apply"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          doubleEnter.disarm();
        }}
        onKeyDown={doubleEnter.onKeyDown}
        className={`mb-4 w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-sm text-ink outline-none focus:border-blue-400 ${
          doubleEnter.armed ? ARMED_INPUT_CLASS : ""
        }`}
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="flex-1 rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft disabled:opacity-50 md:py-1.5 md:text-xs"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={saving || !value.trim()}
          className="flex-1 rounded-md bg-blue-600 px-3 py-3 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 md:py-1.5 md:text-xs"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </ModalOverlay>
  );
}

export function DraftRestorePrompt({
  onRestore,
  onDiscard,
}: {
  onRestore: () => void;
  onDiscard: () => void;
}) {
  return (
    <ModalOverlay onClose={onDiscard} label="Restore unsaved draft?" alert>
      <p className="mb-1 text-sm font-medium text-ink-strong">
        Restore unsaved draft?
      </p>
      <p className="mb-4 text-xs text-ink-muted">
        An unsaved draft was found for this note from a previous session.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          autoFocus
          onClick={onRestore}
          className="flex-1 rounded-md bg-blue-600 px-3 py-3 text-sm font-medium text-white hover:bg-blue-500 md:py-1.5 md:text-xs"
        >
          Restore draft
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="flex-1 rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft md:py-1.5 md:text-xs"
        >
          Discard
        </button>
      </div>
    </ModalOverlay>
  );
}
