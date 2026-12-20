// The little popup menus the editor's own DOM opens — the block gutter's grip
// menu and the live table's row/column menus. Both are plain DOM (they hang off
// widgets and gutter markers, not React), and both used to grow their own copy
// of "build it, place it, close it on Escape or a click outside". This is that,
// once, with the keyboard included.
//
// Keyboard: opening the menu focuses its first item, ↑/↓ walk the items
// (wrapping), Home/End jump to the ends, and Escape closes and hands focus
// back where it came from. Enter and Space need no code — the items are real
// buttons, so the browser already clicks a focused one.
//
// Only one menu is open at a time, app-wide; opening a second closes the first.

export type MenuEntry =
  | { label: string; run: () => void }
  | { section: string }
  | "divider";

type OpenOptions = {
  /** The button the menu belongs to; the menu is placed against it. */
  anchor: HTMLElement;
  entries: MenuEntry[];
  /**
   * `below` hangs the menu under the anchor (a column header's ⋯), `right`
   * puts it beside it (the gutter grip, which sits in the margin).
   */
  placement?: "below" | "right";
  /** Scrolling this closes the menu — the anchor would slide out from under it. */
  scroller?: HTMLElement;
  /** Where focus goes when the menu closes without running anything. */
  restoreFocus?: () => void;
};

let openMenu: HTMLElement | null = null;
let menuCleanup: (() => void) | null = null;

export function closeDomMenu(restore = false) {
  const cleanup = menuCleanup;
  menuCleanup = null;
  openMenu?.remove();
  openMenu = null;
  cleanup?.();
  if (restore) restoreFocusFn?.();
  restoreFocusFn = null;
}

let restoreFocusFn: (() => void) | null = null;

/** The menu's focusable items, in visual order. */
function itemsOf(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>(".wsd-block-menu-item"));
}

function focusItem(menu: HTMLElement, index: number) {
  const items = itemsOf(menu);
  if (items.length === 0) return;
  const i = ((index % items.length) + items.length) % items.length;
  items[i].focus();
}

export function openDomMenu({
  anchor,
  entries,
  placement = "below",
  scroller,
  restoreFocus,
}: OpenOptions) {
  closeDomMenu();
  restoreFocusFn = restoreFocus ?? null;

  const menu = document.createElement("div");
  // The glass material (globals.css) — this menu floats over the editor, so
  // it is made of the same stuff as every other popover in the app.
  menu.className = "wsd-block-menu wsd-glass wsd-glass-thick wsd-glass-lift";
  menu.setAttribute("role", "menu");
  for (const entry of entries) {
    if (entry === "divider") {
      const el = document.createElement("div");
      el.className = "wsd-block-menu-divider";
      menu.appendChild(el);
      continue;
    }
    if ("section" in entry) {
      const el = document.createElement("div");
      el.className = "wsd-block-menu-label";
      el.textContent = entry.section;
      menu.appendChild(el);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wsd-block-menu-item";
    b.setAttribute("role", "menuitem");
    b.textContent = entry.label;
    b.addEventListener("click", (e) => {
      e.preventDefault();
      // Close first: the entry's own edit usually moves focus (back into the
      // editor), and restoring focus afterwards would yank it away again.
      closeDomMenu();
      entry.run();
    });
    menu.appendChild(b);
  }

  document.body.appendChild(menu);
  const rect = anchor.getBoundingClientRect();
  const left =
    placement === "right"
      ? Math.min(rect.right + 4, window.innerWidth - menu.offsetWidth - 8)
      : Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8);
  const top =
    placement === "right"
      ? Math.min(rect.top, window.innerHeight - menu.offsetHeight - 8)
      : Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  openMenu = menu;

  const onDown = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) closeDomMenu();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeDomMenu(true);
      return;
    }
    if (!menu.contains(document.activeElement)) return;
    const items = itemsOf(menu);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") focusItem(menu, at + 1);
    else if (e.key === "ArrowUp") focusItem(menu, at - 1);
    else if (e.key === "Home") focusItem(menu, 0);
    else if (e.key === "End") focusItem(menu, items.length - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  // Defer so the opening click doesn't immediately dismiss it.
  const timer = setTimeout(() => {
    document.addEventListener("mousedown", onDown, true);
    // Focused only now, for the same reason: the click that opened the menu is
    // still in flight, and a mousedown handler upstream may pull focus back.
    focusItem(menu, 0);
  }, 0);
  document.addEventListener("keydown", onKey, true);
  scroller?.addEventListener("scroll", closeScroll, { once: true });
  menuCleanup = () => {
    clearTimeout(timer);
    document.removeEventListener("mousedown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
    scroller?.removeEventListener("scroll", closeScroll);
  };
}

function closeScroll() {
  closeDomMenu();
}
