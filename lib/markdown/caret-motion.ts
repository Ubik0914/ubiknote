/**
 * The arithmetic behind a caret that slides instead of teleporting.
 *
 * Separated from the plugin that moves the DOM (lib/markdown/caret-glide.ts)
 * because this half is the part with opinions in it — how long a jump should
 * take, when a move is too small to be worth a trail, when it is so big that a
 * streak across the screen would be noise rather than motion. None of that
 * needs a browser to check.
 *
 * Coordinates are whatever space the caret's own `left`/`top` are written in,
 * which in CodeMirror is the cursor layer's — see caret-glide.ts.
 */

export type CaretRect = { left: number; top: number; height: number };

/** The shortest glide, for a one-character step. */
const MIN_DURATION_MS = 90;
/** The longest, for a jump across the page. */
const MAX_DURATION_MS = 220;
/** Milliseconds per pixel between those two. */
const MS_PER_PX = 0.55;

/**
 * Past this, the caret is somewhere else rather than on its way there — a
 * search hit, the end of the document, a click three screens down. Neovide
 * does not streak across a jump either, and a 900px smear reads as a glitch.
 */
export const MAX_GLIDE_PX = 320;

/**
 * Under this, the move is a keystroke's worth — a character measures about 9px
 * at the default size. A trail on every character is a flicker under the
 * fingers, which is the thing caret-typing.ts already exists to prevent; a
 * line down (about 27px) or a jump across a word still leaves one.
 */
export const TRAIL_MIN_PX = 14;

/** Distance between two caret positions, by their centres. */
export function caretDistance(from: CaretRect, to: CaretRect): number {
  const dx = to.left - from.left;
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  return Math.hypot(dx, dy);
}

/**
 * How long a glide over `distance` should take. Longer for further, but
 * sub-linearly and inside a hard ceiling: the eye wants to see that the caret
 * moved, not to wait for it to arrive.
 */
export function glideDuration(distance: number): number {
  if (!Number.isFinite(distance) || distance <= 0) return MIN_DURATION_MS;
  return Math.min(MAX_DURATION_MS, MIN_DURATION_MS + Math.sqrt(distance) * MS_PER_PX * 10);
}

/** True when the caret should slide rather than appear at `to`. */
export function shouldGlide(from: CaretRect, to: CaretRect): boolean {
  const distance = caretDistance(from, to);
  return distance > 0 && distance <= MAX_GLIDE_PX;
}

export type TrailBar = {
  /** Where the bar starts — the caret's centre at the position it left. */
  left: number;
  top: number;
  /** Centre-to-centre distance: the bar is drawn pointing along it. */
  width: number;
  height: number;
  /** Radians, for a rotation about the bar's left edge. */
  angle: number;
};

/**
 * One bar from where the caret was to where it now is: the whole trail, as a
 * single element rotated and stretched. Null when the move is too small to
 * show or too big to be motion.
 *
 * The bar is positioned at the old caret's centre and rotated about its left
 * edge, so the plugin only has to set `left`/`top` and a transform — and the
 * retraction (scaleX → 0) then pulls it towards where the caret went.
 */
export function trailBar(from: CaretRect, to: CaretRect): TrailBar | null {
  const fromCentreY = from.top + from.height / 2;
  const toCentreY = to.top + to.height / 2;
  const dx = to.left - from.left;
  const dy = toCentreY - fromCentreY;
  const width = Math.hypot(dx, dy);
  if (width < TRAIL_MIN_PX || width > MAX_GLIDE_PX) return null;
  // The thinner of the two: crossing into a heading should not fatten the
  // trail to the heading's line height for its whole length.
  const height = Math.min(from.height, to.height) || from.height || to.height;
  return {
    left: from.left,
    top: fromCentreY - height / 2,
    width,
    height,
    angle: Math.atan2(dy, dx),
  };
}

/** What the setting means once the reader's motion preference is taken into account. */
export function caretMotionPlan(
  enabled: boolean,
  reducedMotion: boolean,
): { glide: boolean; trail: boolean } {
  // Reduced motion is not "less of it": the caret appears where it is, which
  // is what this app does everywhere else (see the prefers-reduced-motion
  // blocks in app/globals.css — the blink stops, the halo stays).
  const on = enabled && !reducedMotion;
  return { glide: on, trail: on };
}
