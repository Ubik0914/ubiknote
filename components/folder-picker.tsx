"use client";

import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { FolderIcon, FolderPlusIcon } from "@/components/file-tree-icons";
import { useModalFocusTrap } from "@/components/modal";
import { useT } from "@/components/i18n";
import { fuzzyRank } from "@/lib/workspace/fuzzy";
import { safeRepoPath } from "@/lib/workspace/path";

/**
 * One destination in the picker. `disabledReason`, when set, is shown beside
 * the row and makes it unpickable — the folder the item already lives in, and
 * a folder's own subtree, are still *listed* rather than filtered out. Hiding
 * them would just leave the reader searching for a folder that isn't there and
 * no reason why.
 */
export type FolderChoice = {
  path: string;
  disabledReason?: string;
};

// Sentinel key for the workspace root row. U+0000 can't appear in a repo
// path, so this never collides with a real folder. Written as an escape
// rather than a raw byte: a literal NUL in the source makes git and grep
// treat this whole file as binary (#479).
const ROOT_KEY = "\u0000root";

/**
 * Pick a destination folder for a move: a search field over every folder in
 * the workspace, plus the root. Typing narrows the list; a query that names no
 * existing folder offers to use it as a new one, which is how a folder gets
 * created here at all — a move writes the file at its new path, and the folder
 * exists because something is in it.
 *
 * Replaces reaching for a folder by dragging a row onto it, which touch could
 * never do well: your finger covers the target, and the list you are aiming at
 * is also the list you scroll.
 */
export function FolderPicker({
  title,
  choices,
  onPick,
  onCancel,
}: {
  title: string;
  choices: FolderChoice[];
  /** `""` is the workspace root. */
  onPick: (path: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const dialogRef = useModalFocusTrap(onCancel);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);

  const trimmed = query.trim().replace(/^\/+|\/+$/g, "");

  const rows = useMemo(() => {
    const withRoot = choices.map((c) => ({
      ...c,
      // The root has no path to match on, so it matches the word people would
      // actually type for it.
      label: c.path === "" ? t("tree.move.root") : c.path,
    }));
    if (!trimmed) return withRoot;

    const ranked = fuzzyRank(
      trimmed,
      withRoot.map((c) => ({ label: c.label, path: c.path || ROOT_KEY })),
      200,
    );
    const byKey = new Map(withRoot.map((c) => [c.path || ROOT_KEY, c]));
    const hits = ranked
      .map((r) => byKey.get(r.path))
      .filter((c): c is (typeof withRoot)[number] => Boolean(c));

    // Nothing named this yet: offer it as a new folder, as long as it is a
    // path the workspace would accept.
    const exact = withRoot.some((c) => c.path === trimmed);
    if (!exact && safeRepoPath(trimmed) === trimmed) {
      return [
        { path: trimmed, label: trimmed, isNew: true } as const,
        ...hits,
      ];
    }
    return hits;
  }, [choices, trimmed, t]);

  const pickable = rows.filter((r) => !("disabledReason" in r && r.disabledReason));
  const at = Math.min(cursor, Math.max(pickable.length - 1, 0));
  const active = pickable[at];

  function move(delta: number) {
    if (pickable.length === 0) return;
    const next = Math.min(pickable.length - 1, Math.max(0, at + delta));
    setCursor(next);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${next}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="wsd-glass-scrim wsd-fade-in fixed inset-0 z-50 flex items-center justify-center md:p-4"
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="wsd-glass wsd-glass-thick wsd-glass-lift wsd-pop-in flex h-full w-full flex-col overflow-hidden md:h-[min(28rem,80vh)] md:w-96 md:rounded-xl md:border"
      >
        <div className="shrink-0 border-b border-line-subtle/70 px-4 py-3">
          <p className="mb-2 text-sm font-medium text-ink-strong">
            {title}
          </p>
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") move(1);
              else if (e.key === "ArrowUp") move(-1);
              else if (e.key === "Enter") {
                if (active) onPick(active.path);
              } else return;
              e.preventDefault();
            }}
            placeholder={t("tree.move.search")}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            className="w-full rounded-md border border-line bg-surface-raised px-2 py-2 text-sm text-ink outline-none focus:border-blue-400 md:py-1.5"
          />
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2">
          {rows.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-ink-faint">
              {t("tree.move.noMatch")}
            </p>
          )}
          {rows.map((row) => {
            const disabled =
              "disabledReason" in row ? row.disabledReason : undefined;
            const idx = pickable.indexOf(row);
            const isNew = "isNew" in row && row.isNew === true;
            return (
              <button
                key={`${row.path}:${isNew ? "new" : "existing"}`}
                type="button"
                data-idx={idx}
                disabled={Boolean(disabled)}
                onMouseEnter={() => idx >= 0 && setCursor(idx)}
                onClick={() => onPick(row.path)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-3 text-left text-sm md:py-1.5 md:text-xs ${
                  disabled
                    ? "cursor-default text-ink-hint"
                    : idx === at
                      ? "bg-blue-100/70 text-ink dark:bg-blue-900/40"
                      : "text-ink-label hover:bg-fill/70"
                }`}
              >
                <span className="flex w-3.5 shrink-0 items-center justify-center text-ink-faint">
                  {isNew ? <FolderPlusIcon /> : <FolderIcon />}
                </span>
                <span className="truncate">{row.label}</span>
                {isNew && (
                  <span className="ml-auto shrink-0 text-[11px] text-ink-faint">
                    {t("tree.move.newFolder")}
                  </span>
                )}
                {disabled && (
                  <span className="ml-auto shrink-0 text-[11px]">{disabled}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="shrink-0 border-t border-line-subtle/70 px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft md:py-1.5 md:text-xs"
          >
            {t("note.cancel")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
