// Which links leave the app, and therefore which ones open in a new tab.
//
// A note is a place you are working. Following a reference in it used to
// replace the workspace with somebody's website, so coming back meant the
// browser's Back button and a fresh load of the note you were already reading.
// Anything that leaves for the open web now opens beside it instead.
//
// Everything that stays inside the app keeps navigating in place, because
// that is the app's own routing — a new tab there would be a second copy of
// the workspace, not a convenience.

/**
 * Links that hand off to another program: a mail client, the phone dialler, a
 * chat client. The sanitiser lets `mailto`, `irc`, `ircs` and `xmpp` through,
 * so they are worth naming rather than falling into the catch-all below.
 */
const HANDOFF_SCHEMES = /^(mailto|tel|sms|facetime|callto|irc|ircs|xmpp):/i;

/** The open web. Protocol-relative `//host/path` is the web too. */
const WEB_URL = /^(https?:\/\/|\/\/)/i;

/**
 * Whether `href` should open in a new tab.
 *
 * The rule is "does this leave the app", and it is deliberately about the
 * *scheme*, not about the host: a note that spells out a full `https://` URL
 * to this very app is still a link out to the web as far as the reader is
 * concerned, and treating it as in-app navigation would mean guessing at a
 * deployment's own hostname from inside a pure function.
 *
 * Everything else — a root-relative route, a relative path, an in-page
 * anchor — is the app navigating itself, and stays put. So does a handoff
 * scheme: `mailto:` opens a mail client and would leave an empty tab behind.
 * An unknown scheme also stays put; it should never have survived the
 * sanitiser, and a new window is not a thing to grant on the way out.
 */
export function opensInNewTab(href: string | null | undefined): boolean {
  if (typeof href !== "string") return false;
  const value = href.trim();
  if (value === "") return false;
  if (value.startsWith("#")) return false;
  if (HANDOFF_SCHEMES.test(value)) return false;
  return WEB_URL.test(value);
}

/**
 * The anchor attributes for `href` — spread onto an `<a>`.
 *
 * `noopener` denies the opened page a handle on ours, `noreferrer` keeps it
 * from learning which note the reader came from, and `nofollow` is the honest
 * answer for links somebody typed into their own notes: we are not vouching
 * for them.
 */
export function linkTargetProps(
  href: string | null | undefined,
): { target: "_blank"; rel: string } | Record<string, never> {
  if (!opensInNewTab(href)) return {};
  return { target: "_blank", rel: "noopener noreferrer nofollow" };
}
