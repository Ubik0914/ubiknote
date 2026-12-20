"use client";

import { useCallback, useRef, useState } from "react";

import { KebabIcon } from "@/components/file-tree-icons";
import type { PopupMenuItem } from "@/components/popup-menu";
import { SidebarRiseMenu } from "@/components/sidebar-rise-menu";

// Same highlight as the account menu's entries, so the two popups read as one.
const itemClass =
  "flex w-full items-center gap-2 px-3 py-2 text-sm text-ink-soft hover:bg-fill focus:bg-fill focus:outline-none";

/** The "⋯" as the sidebar's row draws it. */
const TRIGGER =
  "rounded-md p-3.5 md:p-2 md:touch:p-3.5 text-ink-quiet hover:bg-fill/60 hover:text-ink-soft [&_svg]:h-4 [&_svg]:w-4";

/**
 * The sidebar toolbar's "⋯" menu — workspace actions (new note/folder,
 * expand/collapse, refresh) that don't fit on the one toolbar row. It stays at
 * the top of the sidebar, and shares SidebarRiseMenu with the account footer
 * menu so both open with the same clip-path unroll — this one downward from the
 * button, the account one upward from the footer.
 */
export function SidebarActionsMenu({
  items,
  label,
  className = "relative ml-auto",
  triggerClassName = TRIGGER,
}: {
  items: PopupMenuItem[];
  label: string;
  /** Wrapper classes. Defaults to right-aligning the trigger. */
  className?: string;
  /**
   * Classes for the "⋯" itself. The sidebar's shape by default; the floating
   * cluster passes its own, so the button matches the row it ends.
   */
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const getAnchorRect = useCallback(
    () => triggerRef.current?.getBoundingClientRect() ?? null,
    [],
  );

  return (
    <div className={className}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        aria-label={label}
        className={triggerClassName}
      >
        <KebabIcon />
      </button>

      <SidebarRiseMenu
        open={open}
        setOpen={setOpen}
        direction="down"
        getAnchorRect={getAnchorRect}
        ignoreRef={triggerRef}
        triggerRef={triggerRef}
        label={label}
      >
        {items.map((item) => (
          <div key={item.key}>
            {item.separatorBefore && (
              <div className="my-1 border-t border-line-subtle/50" />
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={
                item.danger
                  ? "flex w-full items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-fill dark:text-red-400"
                  : itemClass
              }
            >
              {item.icon}
              {item.label}
            </button>
          </div>
        ))}
      </SidebarRiseMenu>
    </div>
  );
}
