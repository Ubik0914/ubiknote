"use client";

import { useState } from "react";
import { ModalOverlay } from "@/components/modal";
import { useT } from "@/components/i18n";

// ─── ConfirmDialog ────────────────────────────────────────────────────────────

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Delete",
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ModalOverlay onClose={onCancel}>
      <p className="mb-1 text-sm font-medium text-ink-strong">
        {title}
      </p>
      <p className="mb-4 text-xs text-ink-muted">
        {message}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-md border border-line px-3 py-3 md:py-1.5 text-sm md:text-xs text-ink-secondary hover:bg-fill-soft"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="flex-1 rounded-md bg-red-600 px-3 py-3 md:py-1.5 text-sm md:text-xs font-medium text-white hover:bg-red-500"
        >
          {confirmLabel}
        </button>
      </div>
    </ModalOverlay>
  );
}

// ─── SelectionBar ─────────────────────────────────────────────────────────────

// Sticky bar for the active multi-select: replaces the tree's own top edge
// while any row is selected, so Move/Delete stay reachable without hunting
// through a per-row menu for each item.
export function SelectionBar({
  count,
  onMove,
  onDelete,
  onClear,
}: {
  count: number;
  onMove: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const t = useT();
  return (
    <div className="wsd-glass wsd-glass-thick wsd-glass-lift sticky top-0 z-10 mb-1 flex items-center gap-2 rounded-md border px-2 py-1.5">
      <span className="flex-1 truncate text-xs font-medium text-blue-900 dark:text-blue-100">
        {t("tree.selection.count", { n: count })}
      </span>
      <button
        type="button"
        onClick={onMove}
        className="rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100/80 dark:text-blue-300 dark:hover:bg-blue-900/60"
      >
        {t("tree.selection.move")}
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-100/70 dark:text-red-400 dark:hover:bg-red-900/40"
      >
        {t("tree.selection.delete")}
      </button>
      <button
        type="button"
        aria-label={t("tree.selection.cancel")}
        onClick={onClear}
        className="rounded-md p-1 text-blue-700/70 hover:bg-blue-100/80 dark:text-blue-300/70 dark:hover:bg-blue-900/60"
      >
        <CloseIcon />
      </button>
    </div>
  );
}

export function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <line x1="5" y1="5" x2="19" y2="19" />
      <line x1="19" y1="5" x2="5" y2="19" />
    </svg>
  );
}

// ─── MoveDialog ───────────────────────────────────────────────────────────────

// Destination picker for a bulk move: a free-typed folder path (empty = the
// workspace root) with the tree's existing folders offered as suggestions — same
// pattern as the folder settings in Settings → Files.
export function MoveDialog({
  count,
  folders,
  onConfirm,
  onCancel,
}: {
  count: number;
  folders: string[];
  onConfirm: (target: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [target, setTarget] = useState("");
  return (
    <ModalOverlay onClose={onCancel} label={t("tree.selection.moveTitle", { n: count })}>
      <p className="mb-3 text-sm font-medium text-ink-strong">
        {t("tree.selection.moveTitle", { n: count })}
      </p>
      <label className="mb-1 block text-xs text-ink-muted">
        {t("tree.selection.moveDestination")}
      </label>
      <datalist id="wsd-bulk-move-suggestions">
        <option value="" />
        {folders.map((path) => (
          <option key={path} value={path} />
        ))}
      </datalist>
      <input
        autoFocus
        type="text"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onConfirm(target);
        }}
        placeholder={t("tree.selection.moveDestination.placeholder")}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        list="wsd-bulk-move-suggestions"
        className="mb-4 w-full rounded-md border border-line bg-surface-raised px-2 py-1.5 text-sm text-ink outline-none focus:border-blue-400"
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-md border border-line px-3 py-3 md:py-1.5 text-sm md:text-xs text-ink-secondary hover:bg-fill-soft"
        >
          {t("note.cancel")}
        </button>
        <button
          type="button"
          onClick={() => onConfirm(target)}
          className="flex-1 rounded-md bg-blue-600 px-3 py-3 md:py-1.5 text-sm md:text-xs font-medium text-white hover:bg-blue-500"
        >
          {t("tree.selection.move")}
        </button>
      </div>
    </ModalOverlay>
  );
}
