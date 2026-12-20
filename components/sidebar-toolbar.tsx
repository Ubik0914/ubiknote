"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import type { ToolbarItem } from "@/components/toolbar-items-context";
import { SidebarActionsMenu } from "@/components/sidebar-actions-menu";
import { KebabIcon } from "@/components/file-tree-icons";

const useBrowserLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Where the row is drawn, which is the only thing the two differ in.
 *
 * `sidebar` is the row at the top of the sidebar. `cluster` is the floating
 * controls over the note on a desktop, which draw both the arranged row and
 * the open note's own buttons — one shape for both, so the two stadiums side
 * by side cannot drift apart.
 *
 * Inside a stadium each button is a bare round target: the stadium already
 * supplies the border, the background and the shadow, so repeating them per
 * button draws a row of boxes inside a box. They are also smaller than the
 * lone circles beside them, deliberately — the stadium is pinned to their
 * height, so what is inside it has to leave room for its padding and its rim,
 * and a group's members sitting a little inside the group is what tells you it
 * is one.
 */
export type ToolbarVariant = "sidebar" | "cluster";

/**
 * Every button on the row is the same shape, whichever kind it is.
 *
 * In the sidebar that shape is a tile: a rounded square with a faint fill and
 * a hairline rim, there whether or not the pointer is on it. Bare icons that
 * only got a background on hover read as a line of glyphs rather than a row
 * of controls — nothing said which of them could be pressed, or where one
 * ended and the next began. As tiles they are one set, the selected view is
 * the brighter tile, and the phone's round close button at the start of the
 * row is the same family. A tile gives a little under a press.
 */
const ROW_BUTTON: Record<ToolbarVariant, string> = {
  sidebar:
    "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-[background-color,border-color,color,scale] duration-150 ease-out active:scale-95 md:h-8 md:w-8 md:rounded-lg md:touch:h-10 md:touch:w-10 [&_svg]:h-[18px] [&_svg]:w-[18px] md:[&_svg]:h-4 md:[&_svg]:w-4",
  cluster:
    "relative flex h-7 w-7 shrink-0 touch:h-9 touch:w-9 items-center justify-center rounded-full transition-colors [&_svg]:h-4 [&_svg]:w-4",
};
const IDLE: Record<ToolbarVariant, string> = {
  sidebar:
    "border-zinc-900/[0.06] bg-zinc-900/[0.03] text-ink-muted hover:bg-zinc-900/[0.07] hover:text-zinc-800 dark:border-white/[0.07] dark:bg-white/[0.04] dark:hover:bg-white/[0.09] dark:hover:text-zinc-100",
  cluster:
    "text-ink-muted hover:bg-fill hover:text-ink",
};
const ACTIVE: Record<ToolbarVariant, string> = {
  // The selected view: the same tile, lit — a brighter fill, a firmer rim.
  sidebar:
    "border-zinc-900/15 bg-zinc-900/[0.09] text-zinc-900 shadow-sm dark:border-white/20 dark:bg-white/[0.13] dark:text-white",
  cluster: "bg-fill text-ink",
};
/**
 * The three places a plain button is the wrong answer — see `tone` on
 * ToolbarItem. Each is the look that button already had when the note drew
 * its own: filled for the save that creates, red for the cancel that
 * discards, tinted for a toggle that is on.
 */
const TONE: Record<NonNullable<ToolbarItem["tone"]>, string> = {
  primary: "bg-blue-600 text-white hover:bg-blue-500",
  danger:
    "text-red-500 hover:bg-red-50 hover:text-red-600 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300",
  on: "bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950 dark:hover:text-blue-200",
};
const DISABLED = "disabled:opacity-40 disabled:hover:bg-transparent";
/** The gap between row items, as a class and as the px the fit is counted in. */
const GAP_CLASS: Record<ToolbarVariant, string> = {
  sidebar: "gap-2 md:gap-1.5",
  cluster: "gap-0.5",
};
/** Fallback only: the fit reads the row's real gap, which changes at `md`. */
const GAP: Record<ToolbarVariant, number> = { sidebar: 6, cluster: 2 };

/**
 * A view never folds away; everything else can become a menu entry. Nor does
 * anything the note itself put here — its Save and its way back out of edit
 * mode are not things to go looking for in a dropdown.
 */
function foldable(item: ToolbarItem): boolean {
  return item.pressed === undefined && item.tone === undefined && !item.text;
}

/**
 * How wide the row may be.
 *
 * Its own box, normally: the sidebar hands it one, and that width is the same
 * whatever the row decides to draw. The floating cluster hands it nothing —
 * the stadium around it is exactly as wide as what is in it — so measuring the
 * row there would be measuring the answer, and folding one button would narrow
 * the row enough to fold the next, all the way down. Given the line the
 * stadium sits on, the room is instead that line's width less what else is on
 * it, which no amount of folding changes.
 */
function roomFor(row: HTMLElement, line: HTMLElement | null | undefined): number {
  // The row's own padding is not room: on a phone the sidebar's row is
  // padded on the left to clear the floating close button.
  const style = getComputedStyle(row);
  const padding =
    (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
  if (!line) return row.clientWidth - padding;
  const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0;
  const kids = Array.from(line.children) as HTMLElement[];
  const used = kids.reduce((sum, el) => sum + el.offsetWidth, 0);
  const slack = line.clientWidth - used - gap * Math.max(0, kids.length - 1);
  return row.clientWidth + Math.max(0, slack);
}

/**
 * The sidebar's top row: one ordered list of buttons, arranged by the reader
 * (Settings → Appearance), drawn left to right in the order they give.
 *
 * It is one list rather than tabs-then-actions because it is one row. The
 * distinction that survives is about folding, not position: when the row runs
 * out of width the actions fold away from the end into a single "⋯", and the
 * views stay where they are — a tab inside a dropdown is not a tab, it is a
 * list of places you are not. So an action may sit before a view if that is how
 * it was arranged, and it is still the action that gives way.
 *
 * A hidden measurer carries every item at its natural width so the fit can be
 * computed in one pass rather than by reflowing the real row. Recomputed on
 * every render (items come and go with beta and with the setting) and on any
 * resize of the row — the sidebar is draggable.
 */
export function SidebarToolbar({
  items,
  moreLabel,
  variant = "sidebar",
  name,
  roomRef,
  className = "",
}: {
  items: ToolbarItem[];
  moreLabel: string;
  /** Which of the two places this row is being drawn in. */
  variant?: ToolbarVariant;
  /**
   * Which row this is, on the element itself. Three of them are drawn by this
   * component and two sit side by side in the same cluster, so without a name
   * on each there is no way — from the outside, or from a probe — to say which
   * one is which.
   */
  name?: string;
  /**
   * The flex line this row shares, for a row with no width of its own — see
   * {@link roomFor}. Omitted where the row is given a box to fill.
   */
  roomRef?: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  /** The ids folded into the "⋯", as one string so the state compares cheaply. */
  const [foldedIds, setFoldedIds] = useState("");

  const compute = useCallback(() => {
    const row = rowRef.current;
    const meas = measureRef.current;
    if (!row || !meas) return;

    const avail = roomFor(row, roomRef?.current);
    const slots = Array.from(meas.querySelectorAll<HTMLElement>("[data-item]"));
    const widths = new Map(
      slots.map((el) => [el.dataset.item ?? "", el.offsetWidth]),
    );
    const moreW = meas.querySelector<HTMLElement>("[data-more]")?.offsetWidth ?? 0;
    // An item measuring nothing is not drawn at this width at all, so it costs
    // no room and cannot be folded.
    const width = (id: string) => widths.get(id) ?? 0;
    const gap = Number.parseFloat(getComputedStyle(row).columnGap) || GAP[variant];
    const pitch = (id: string) => (width(id) === 0 ? 0 : width(id) + gap);

    let need = items.reduce((sum, item) => sum + pitch(item.id), 0);
    // Each pitch carries a gap, and the last item has nothing after it. In the
    // sidebar that one gap was slack in a row with plenty; in a row whose
    // width is its contents it is the difference between fitting and not.
    if (need > 0) need -= gap;
    // Everything on one line? Then nothing folds and there is no "⋯".
    if (need <= avail) {
      setFoldedIds("");
      return;
    }

    // Otherwise the "⋯" has to be paid for, and foldable items give way from
    // the end of the row until what is left fits beside it.
    need += moreW + gap;
    const folded: string[] = [];
    for (let i = items.length - 1; i >= 0 && need > avail; i--) {
      const item = items[i];
      if (!foldable(item) || width(item.id) === 0) continue;
      folded.unshift(item.id);
      need -= pitch(item.id);
    }
    setFoldedIds(folded.join(","));
  }, [items, variant, roomRef]);

  useBrowserLayoutEffect(() => {
    compute();
  });
  // The observer is installed once and reads the current `compute` through a
  // ref: the items change on nearly every render, and rebuilding the observer
  // each time would mean a fresh initial callback on every one of them.
  const computeRef = useRef(compute);
  useEffect(() => {
    computeRef.current = compute;
  });
  useBrowserLayoutEffect(() => {
    const ro = new ResizeObserver(() => computeRef.current());
    if (rowRef.current) ro.observe(rowRef.current);
    // The line, too, where there is one: a window resize changes how much of
    // it is free without the row itself changing size at all.
    if (roomRef?.current) ro.observe(roomRef.current);
    return () => ro.disconnect();
  }, [roomRef]);

  const folded = new Set(foldedIds ? foldedIds.split(",") : []);
  const overflow = items
    .filter((item) => folded.has(item.id))
    .map((item) => ({
      key: item.id,
      icon: item.icon,
      label: item.label,
      onSelect: item.onSelect,
    }));

  return (
    <div
      ref={rowRef}
      data-toolbar={name}
      className={`relative flex flex-nowrap items-center overflow-hidden ${GAP_CLASS[variant]} ${className}`}
    >
      {items.map((item) =>
        folded.has(item.id) ? null : (
          <RowButton key={item.id} item={item} variant={variant} />
        ),
      )}
      {overflow.length > 0 && (
        <SidebarActionsMenu
          items={overflow}
          label={moreLabel}
          className="relative shrink-0"
          triggerClassName={`${ROW_BUTTON[variant]} ${IDLE[variant]}`}
        />
      )}

      {/* Hidden measurer: every item at its natural width, and the "⋯", read to
          decide what fits. Laid out (not display:none) but invisible, and
          `inert` so the duplicate buttons are neither focusable nor announced. */}
      <div
        ref={measureRef}
        aria-hidden
        inert
        className={`pointer-events-none absolute left-0 top-0 -z-10 flex items-center opacity-0 ${GAP_CLASS[variant]}`}
      >
        {items.map((item) => (
          <div key={item.id} data-item={item.id} className="flex shrink-0 items-center">
            <RowButton item={item} variant={variant} />
          </div>
        ))}
        <button
          data-more
          type="button"
          tabIndex={-1}
          aria-label={moreLabel}
          className={`${ROW_BUTTON[variant]} ${IDLE[variant]}`}
        >
          <KebabIcon />
        </button>
      </div>
    </div>
  );
}

function RowButton({ item, variant }: { item: ToolbarItem; variant: ToolbarVariant }) {
  const title = item.hint ? `${item.label} — ${item.hint}` : item.label;
  const look = item.tone ? TONE[item.tone] : item.pressed ? ACTIVE[variant] : IDLE[variant];
  return (
    <button
      type="button"
      onClick={item.onSelect}
      disabled={item.disabled}
      aria-pressed={item.pressed}
      aria-label={item.label}
      title={title}
      // An entry with words is as wide as they are; everything else is the
      // round target the row is made of.
      className={`${ROW_BUTTON[variant]} ${look} ${DISABLED} ${
        item.text ? "w-auto gap-1.5 px-2.5 text-[11px] font-medium" : ""
      }`}
    >
      {item.icon}
      {item.text}
      {/* Beta reads as provisional with a dot rather than with the word, which
          a row of icon buttons has no room for. The label says it in full. */}
      {item.beta && (
        <span
          aria-hidden
          className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-blue-500 dark:bg-blue-400"
        />
      )}
    </button>
  );
}
