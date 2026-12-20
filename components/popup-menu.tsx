"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import { BottomSheet } from "@/components/bottom-sheet";
import { ModalOverlay } from "@/components/modal";
import { useIsPhone } from "@/components/use-is-phone";

// ─── PopupMenu ────────────────────────────────────────────────────────────────
//
// Shared action popup for the sidebar right-click / long-press menu and the "+"
// creation sheet. Built on the same ModalOverlay the "Name this note" save
// dialog uses, so it dims the background, closes when you click outside (or
// press Escape), traps focus, and animates in. On a phone it rises from the
// bottom edge as a sheet; wider, it is a card in the middle of the screen.
//
// Callers describe the menu as data (`PopupMenuItem[]`) rather than markup, so the
// look and behaviour stay the same wherever a popup menu appears.

export type PopupMenuItem = {
  /** Stable identity within the menu. */
  key: string;
  label: string;
  icon?: React.ReactNode;
  /** Renders the item in the destructive (red) style. */
  danger?: boolean;
  /** Draws a divider above this item, grouping it apart from the previous one. */
  separatorBefore?: boolean;
  /**
   * Leaves the menu open when picked. For an item whose job is to change what
   * the menu is showing — "from a template", which replaces the list with the
   * templates — rather than to do something and be done.
   */
  keepOpen?: boolean;
  onSelect: () => void;
};

export function PopupMenu({
  label,
  items,
  onClose,
  variant = "auto",
  showLabel,
}: {
  /** Accessible name for the menu (e.g. "Actions for note.md"). */
  label?: string;
  /**
   * Whether the label is also written above the items. Left out, the phone's
   * sheet writes it (a sheet has a head to put it in) and the card does not;
   * `false` keeps it to screen readers everywhere.
   */
  showLabel?: boolean;
  items: PopupMenuItem[];
  onClose: () => void;
  /**
   * Forwarded to ModalOverlay. "auto" (the default) is a bottom sheet on a
   * phone — where a thumb reaches the bottom of the screen, not its middle —
   * and the centred card everywhere wider.
   */
  variant?: "auto" | "center" | "sheet";
}) {
  const phone = useIsPhone();
  const shape = variant === "auto" ? (phone ? "sheet" : "center") : variant;
  if (shape === "sheet") {
    return <MenuSheet label={label} items={items} onClose={onClose} showLabel={showLabel ?? true} />;
  }
  return <MenuCard label={label} items={items} onClose={onClose} showLabel={showLabel ?? false} />;
}

// How long the sheet takes to leave (components/bottom-sheet.tsx keeps itself
// mounted this long once it is told to close).
const SHEET_EXIT_MS = 320;

/**
 * The menu on a phone: the app's own bottom sheet — the one the note's "⋯"
 * opens — with its grabber, its spring, the swipe down that puts it away, and
 * the rows grouped on a card the way that sheet groups them.
 *
 * The caller unmounts the menu the moment `onClose` is called, which would cut
 * the sheet off mid-air; so the sheet is shut here first, and `onClose` is told
 * once it has gone. A picked item runs straight away, not after the exit.
 */
function MenuSheet({
  label,
  items,
  onClose,
  showLabel,
}: {
  label?: string;
  items: PopupMenuItem[];
  onClose: () => void;
  showLabel: boolean;
}) {
  const [open, setOpen] = useState(true);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => onCloseRef.current(), SHEET_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  const close = useCallback(() => setOpen(false), []);

  // A divider in the data starts a new card here.
  const groups: PopupMenuItem[][] = [];
  for (const item of items) {
    if (groups.length === 0 || item.separatorBefore) groups.push([]);
    groups[groups.length - 1].push(item);
  }

  let index = 0;
  return (
    <BottomSheet open={open} onClose={close} label={label ?? ""} size="fit">
      {showLabel && label && (
        <div className="shrink-0 px-5 pb-2 pt-1">
          <h2 className="truncate text-base font-semibold text-ink-strong">{label}</h2>
        </div>
      )}
      <div role="menu" aria-label={label} className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-4">
        {groups.map((group, gi) => (
          <div key={gi} className="mb-3 overflow-hidden rounded-2xl bg-zinc-900/[0.04] dark:bg-white/[0.05]">
            {group.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  if (!item.keepOpen) close();
                  item.onSelect();
                }}
                className={[
                  "wsd-sheet-item wsd-sheet-row flex w-full items-center gap-3 border-b border-zinc-900/[0.05] px-3 py-2.5 text-left last:border-b-0 dark:border-white/[0.06]",
                  item.danger ? "text-red-600 dark:text-red-400" : "text-ink",
                ].join(" ")}
                style={{ "--i": index++ } as CSSProperties}
              >
                {item.icon && (
                  <span
                    className={[
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-raised shadow-sm [&_svg]:h-[18px] [&_svg]:w-[18px]",
                      item.danger ? "text-red-600 dark:text-red-400" : "text-ink-label",
                    ].join(" ")}
                  >
                    {item.icon}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[15px]">{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}

/** The menu on a wider screen: a card in the middle of it. */
function MenuCard({
  label,
  items,
  onClose,
  showLabel,
}: {
  label?: string;
  items: PopupMenuItem[];
  onClose: () => void;
  showLabel: boolean;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);

  // Arrow keys / Home / End move between items for keyboard users; ModalOverlay
  // already handles Escape-to-close and Tab focus trapping.
  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    const el = listRef.current;
    if (!el) return;
    const focusables = Array.from(
      el.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    if (focusables.length === 0) return;
    const current = document.activeElement as HTMLElement | null;
    const idx = current ? focusables.indexOf(current) : -1;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = (idx + 1) % focusables.length;
    else if (e.key === "ArrowUp")
      next = (idx - 1 + focusables.length) % focusables.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = focusables.length - 1;
    if (next !== null) {
      e.preventDefault();
      focusables[next]?.focus();
    }
  }, []);

  return (
    <ModalOverlay onClose={onClose} label={label}>
      {showLabel && label && (
        <div className="truncate px-3 pb-1.5 pt-0.5 text-xs font-medium text-ink-muted">
          {label}
        </div>
      )}
      <div
        ref={listRef}
        role="menu"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex flex-col gap-0.5"
      >
        {items.map((item) => (
          <div key={item.key}>
            {item.separatorBefore && (
              <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (!item.keepOpen) onClose();
                item.onSelect();
              }}
              className={[
                "flex w-full items-center gap-2.5 rounded-md px-3 py-3 text-left text-base md:gap-2 md:py-2 md:text-sm",
                item.danger
                  ? "text-red-600 hover:bg-red-50/80 dark:text-red-400 dark:hover:bg-red-950/40"
                  : "text-ink-soft hover:bg-fill/80",
              ].join(" ")}
            >
              {item.icon && (
                <span className="flex h-5 w-5 items-center justify-center md:h-4 md:w-4">
                  {item.icon}
                </span>
              )}
              {item.label}
            </button>
          </div>
        ))}
      </div>
    </ModalOverlay>
  );
}
