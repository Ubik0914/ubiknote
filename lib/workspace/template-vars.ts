// What a template may say that is not literal text.
//
// The template folder started with no language at all, on the grounds that a
// substitution is a syntax to design and most of what one does can be written
// in words. Dates are the exception that earned it: a daily note whose heading
// has to be retyped every morning is a template that saves nothing, and a vault
// filed by date (日次/2026/2026-10-13.md) wants the day in the text as much as
// in the path.
//
// So the language is dates, and stops there. No conditionals, no lookups, no
// note properties — those want a real evaluator and a story about what happens
// when one is wrong, and nothing here is worth that yet.
//
//   {{date}}            2026-10-13
//   {{time}}            09:41
//   {{datetime}}        2026-10-13 09:41
//   {{date:YYYY/MM}}    2026/10
//   {{folder}}          the folder the new note is going into
//
// Expansion happens once, in the browser, as the draft opens: the clock that
// matters is the one the person is looking at, and a server rendering this
// would use UTC and be a day out for nine hours of every day in Japan.

/** The pieces a format string may name. Anything else is kept as written. */
const TOKENS: Record<string, (d: Date) => string> = {
  YYYY: (d) => String(d.getFullYear()).padStart(4, "0"),
  YY: (d) => String(d.getFullYear() % 100).padStart(2, "0"),
  MM: (d) => String(d.getMonth() + 1).padStart(2, "0"),
  DD: (d) => String(d.getDate()).padStart(2, "0"),
  HH: (d) => String(d.getHours()).padStart(2, "0"),
  mm: (d) => String(d.getMinutes()).padStart(2, "0"),
  ss: (d) => String(d.getSeconds()).padStart(2, "0"),
};

// Longest first, so `YYYY` is not eaten as `YY` + `YY`.
const TOKEN_RE = new RegExp(
  Object.keys(TOKENS)
    .sort((a, b) => b.length - a.length)
    .join("|"),
  "g",
);

/** Renders a date with the tokens above; everything else passes through. */
export function formatDate(date: Date, format: string): string {
  return format.replace(TOKEN_RE, (token) => TOKENS[token](date));
}

export const DEFAULT_DATE_FORMAT = "YYYY-MM-DD";
export const DEFAULT_TIME_FORMAT = "HH:mm";

/**
 * A `{{…}}` placeholder: a name, optionally followed by `:` and a format. The
 * name is letters only and the format runs to the closing braces, so a
 * `{{ date : YYYY-MM-DD }}` written with spaces still works and a stray `{{` in
 * prose is left alone.
 */
const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z]+)\s*(?::\s*([^}]*?)\s*)?\}\}/g;

/**
 * Expands a template's placeholders.
 *
 * An unknown name is left exactly as it was written rather than replaced with
 * nothing: a template that says `{{author}}` is a template with a mistake in
 * it, and showing the mistake is more useful than silently deleting it.
 */
export function expandTemplate(
  text: string,
  { now = new Date(), folder = "" }: { now?: Date; folder?: string } = {},
): string {
  return text.replace(PLACEHOLDER_RE, (whole, rawName: string, format?: string) => {
    switch (rawName.toLowerCase()) {
      case "date":
        return formatDate(now, format || DEFAULT_DATE_FORMAT);
      case "time":
        return formatDate(now, format || DEFAULT_TIME_FORMAT);
      case "datetime":
        return formatDate(now, format || `${DEFAULT_DATE_FORMAT} ${DEFAULT_TIME_FORMAT}`);
      case "folder":
        return folder;
      default:
        return whole;
    }
  });
}
