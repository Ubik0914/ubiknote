// The beta settings, behind the gesture Android put its developer options
// behind: tap the build number until it lets you in.
//
// Why hide them at all. Beta here means half-built features (the Tasks and
// Agent tabs) that a curious person switches on, forgets about, and then
// experiences as the app being broken. A settings category called "Beta" in
// the main list is an invitation; a build-number row is not. Anyone who knows
// the Android gesture can still find it in five seconds, and anyone who
// doesn't was not the audience.
//
// The counting rule, and the reason it is here rather than inline in the
// dialog: it is the only part with edge cases (when to start talking, when to
// stop, what a tap after unlocking does), and it is worth being able to test
// without a browser.

/** Taps on the build row that open the beta settings. Android's number. */
export const TAPS_TO_UNLOCK = 7;

/**
 * How many taps before the end the app starts counting down out loud. Android
 * stays silent for the first few so an accidental double-tap says nothing;
 * once you are clearly doing it on purpose, it tells you how far is left.
 */
const ANNOUNCE_FROM_REMAINING = 3;

export type TapResult = {
  /** The new tap count to hold on to. */
  count: number;
  /** True on the tap that opens the settings — announce it once. */
  unlocked: boolean;
  /**
   * Taps still needed, when the app should say so out loud. Null means stay
   * quiet: too early to count down, or already unlocked.
   */
  countdown: number | null;
};

/**
 * Advance the tap counter.
 *
 * `alreadyUnlocked` is not the same as a high count: the unlock persists across
 * sessions, so someone who unlocked last week starts a new visit at zero taps
 * and must not be told they are "3 steps away" from something they already
 * have. Tapping then does nothing at all, which is also what Android does.
 */
export function tap(count: number, alreadyUnlocked: boolean): TapResult {
  if (alreadyUnlocked) return { count, unlocked: false, countdown: null };
  const next = count + 1;
  if (next >= TAPS_TO_UNLOCK) {
    return { count: next, unlocked: true, countdown: null };
  }
  const remaining = TAPS_TO_UNLOCK - next;
  return {
    count: next,
    unlocked: false,
    countdown: remaining <= ANNOUNCE_FROM_REMAINING ? remaining : null,
  };
}

/**
 * Whether the beta category appears in the settings rail.
 *
 * `betaOn` is the part that matters for anyone who already had beta switched
 * on before this gate existed. Hiding the category from them would strand
 * them: beta features stay on with no visible way to turn them off, and the
 * app looks broken with the fix locked behind a gesture nobody told them
 * about. So an enabled beta shows its own switch, unlock or no unlock.
 */
export function betaSettingsVisible({
  unlocked,
  betaOn,
}: {
  unlocked: boolean;
  betaOn: boolean;
}): boolean {
  return unlocked || betaOn;
}

/**
 * Whether to offer "hide these again".
 *
 * Only with beta off, because `betaSettingsVisible` keeps the category open
 * while beta is on — a lock button there would appear to do nothing. Turning
 * beta off on the user's behalf to make the button work would be worse: a
 * control labelled "hide" that silently changes what the app does.
 */
export function canRelock({
  unlocked,
  betaOn,
}: {
  unlocked: boolean;
  betaOn: boolean;
}): boolean {
  return unlocked && !betaOn;
}
