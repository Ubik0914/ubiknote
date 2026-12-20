"use client";

// Sizes and classes the note view and its panes share (#168).

import { useEffect, useLayoutEffect } from "react";

// localStorage draft recovery (#80) is temporarily deactivated. The team
// decided the restore/discard flow isn't wanted right now, so the persistence
// and restore-prompt paths below are gated off behind this flag rather than
// deleted — flip it back to `true` to re-enable the whole feature.
export const DRAFT_RECOVERY_ENABLED = false;

// The mobile bottom bar, sized and weighted like the bar every phone app puts
// there. Its three icons used to render at whatever size each glyph declared —
// 14px for the book and the kebab, 20px for search, because that one had been
// given an explicit override at some point. Small enough to read as decoration
// rather than as the app's main controls, and not even consistent with each
// other. `[&_svg]` sets the size in one place, on the button, so a glyph's own
// width/height attributes stop mattering and every icon in the bar matches.
//
// 48px with a 22px glyph, down from 56 and 26: the correction for that went too
// far the other way and the bar read as heavier than the note above it. This is
// about where a phone's own tab bar sits, and still comfortably past both the
// 44px touch minimum and the 14px these glyphs started at. BOTTOM_BAR_HEIGHT
// below is this number — they have to move together.
export const BAR_BUTTON =
  "flex h-12 w-12 items-center justify-center [&_svg]:h-[22px] [&_svg]:w-[22px]";
// Dimmed to `zinc-400` on dark, these read as disabled next to the note. The
// bar is the primary navigation on a phone: its icons should be as legible as
// the text they sit under, and only the edit-mode blue should stand out.
export const BAR_ICON_IDLE = "text-ink-label";

// How much room the mobile bottom bar takes: the h-12 button row plus the
// home-indicator inset it pads itself by. The editor's formatting toolbar is
// `position: fixed` (so it can ride above the soft keyboard), which put it at
// the same `bottom: 0` as this bar and, at a lower z-index, straight behind it.
// Handing it this height is what makes it sit on the bar instead — so this
// tracks BAR_BUTTON's height above, or the toolbar floats off the bar.
// The bar floats now — a stadium beside the FAB rather than a strip across the
// bottom edge — so what the editor's formatting toolbar has to clear is the
// pill's own height plus the gap under it, not a docked bar's height.
export const BOTTOM_BAR_HEIGHT = "calc(3.5rem + 1.5rem + var(--wsd-safe-bottom))";

// Where the pill's first button (Save, while writing) sits while the note is
// being written: pinned to the left edge as the mirror of the FAB's read/edit
// switch at the right, same 1.5rem inset and same 3.5rem box
// (workspace-shell.tsx's FAB is `right-6` and `h-14 w-14`).
//
// A left/right *pair* on the box that holds the pill, rather than a width or a
// transform. A transform on the glass cancels its backdrop-filter, and one on
// an ancestor makes that ancestor the backdrop root — so the move has to be
// made of properties that are neither. `left` and `right` animate, and because
// the pill stays centred inside this box it rides from the middle of the screen
// to the edge without anything ever being measured in JS.
export const EDGE_INSET = "1.5rem";
export const EDIT_PEN_RIGHT = "calc(100% - 5rem)"; // the 1.5rem inset plus the 3.5rem button
export const useBrowserLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** `gap-0.5` between the pill's buttons, in px. */
export const PILL_GAP = 2;
/** The pill's own padding and rim, outside its buttons (`px-1.5` plus border). */
export const PILL_CHROME = 14;
/**
 * The room the FAB needs at the right-hand end of the row.
 *
 * The pill is centred in the whole row, so what it may not do is grow until it
 * reaches the button in the corner — 8rem is that button plus the gap the two
 * were measured to keep at 390px. This is the one place the number lives: the
 * CSS cap below is only an animation ceiling, and the fitting is done here.
 */
export const PILL_FAB_ROOM = 128;
