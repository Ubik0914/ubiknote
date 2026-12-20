/**
 * How wide the desktop sidebar may be, and how wide it should be to fit what
 * it is showing.
 *
 * The fitting rule is deliberately about *rows on screen* rather than about
 * the tree behind them. Double-clicking the divider is a request to see the
 * names that are currently clipped, so a folder nobody has opened has no say
 * in the answer, and opening one changes it.
 */

export const SIDEBAR_DEFAULT_WIDTH = 256;
export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_MAX_WIDTH = 560;

/**
 * Room to the right of the longest name. A row keeps a little padding there,
 * and the "⋯" that appears on hover sits in it — fitting flush to the text
 * would mean the longest name is covered the moment you point at it.
 */
export const SIDEBAR_FIT_PADDING = 28;

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

/**
 * How much of the window a fit may take.
 *
 * A fit is a convenience, not a demand: one absurdly long filename should not
 * hand the file list half the screen and leave the note in a gutter. A quarter
 * of the window is about where a sidebar stops reading as a sidebar — and it
 * is a share rather than a number so that the same gesture behaves the same on
 * a laptop and on a wide monitor.
 */
export const SIDEBAR_FIT_SHARE = 0.25;

/** The widest a fit may go on a window this wide, inside the fixed bounds. */
export function fitSidebarCap(windowWidth: number): number {
  if (!Number.isFinite(windowWidth) || windowWidth <= 0) return SIDEBAR_MAX_WIDTH;
  return Math.min(
    SIDEBAR_MAX_WIDTH,
    Math.max(SIDEBAR_MIN_WIDTH, Math.round(windowWidth * SIDEBAR_FIT_SHARE)),
  );
}

/**
 * The width that shows every row whole, up to a quarter of the window.
 *
 * `rowWidths` are measured from the sidebar's left edge to the end of each
 * row's text — indentation and icons included, since they are what pushes a
 * name rightwards. With nothing to measure (an empty workspace, or a tab that
 * is not the file list) the sidebar goes back to its default rather than to
 * its minimum: a column collapsed to 180px is not a useful answer to "fit".
 *
 * Dragging is not bound by the share — asking for a wide column by hand is an
 * answer in itself, and that is what the fixed maximum is for.
 */
export function fitSidebarWidth(
  rowWidths: readonly number[],
  windowWidth: number,
): number {
  const usable = rowWidths.filter((width) => Number.isFinite(width) && width > 0);
  if (usable.length === 0) return SIDEBAR_DEFAULT_WIDTH;
  const wanted = clampSidebarWidth(Math.max(...usable) + SIDEBAR_FIT_PADDING);
  return Math.min(wanted, fitSidebarCap(windowWidth));
}
