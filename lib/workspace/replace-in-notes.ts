// The text half of a workspace-wide find/replace: turning "this pattern, that
// replacement" into what each note becomes, with no GitHub and no I/O in sight.
//
// It is separate from the MCP tool that uses it because the decisions worth
// pinning are all here — what a plain-text find means when the text contains
// regex punctuation, what a pattern is allowed to be, how a change is counted,
// and what the caller is shown of it before committing to anything.

/** A pattern that cannot be used, and why, in words for whoever sent it. */
export type PatternError = { error: string };

/**
 * Builds the matcher.
 *
 * Plain text is escaped rather than passed through, so a find of `a.b` means
 * `a.b` and not "a, anything, b" — a conversion run against the wrong notes is
 * not something the caller gets to notice afterwards.
 *
 * A regular expression is taken as written, with `g` and `m`: global because
 * replacing the first occurrence in each note is never what a conversion means,
 * and multiline so `^` and `$` are line anchors, which is what a pattern
 * written for Markdown assumes.
 */
export function buildPattern(
  find: string,
  { regex = false, maxLength = 500 }: { regex?: boolean; maxLength?: number } = {},
): RegExp | PatternError {
  if (find === "") return { error: "find must not be empty" };
  if (find.length > maxLength) {
    return { error: `find is too long (max ${maxLength} characters)` };
  }
  if (!regex) return new RegExp(escapeRegex(find), "gm");
  try {
    return new RegExp(find, "gm");
  } catch (err) {
    return { error: `find is not a valid regular expression: ${(err as Error).message}` };
  }
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type NoteChange = {
  path: string;
  /** The note after the replacement. */
  content: string;
  /** How many matches were replaced. */
  count: number;
  /** One match in context, for a dry run's report. */
  sample: string;
};

/**
 * Applies the pattern to one note.
 *
 * Returns null when nothing matched, and also when every match replaced itself
 * — a conversion run twice should be a no-op, not a commit that rewrites half
 * the vault with the bytes it already had.
 */
export function replaceInNote(
  path: string,
  content: string,
  pattern: RegExp,
  replacement: string,
  { previewChars = 60 }: { previewChars?: number } = {},
): NoteChange | null {
  // A fresh regex per note: `g` carries `lastIndex` between calls, and a shared
  // one would start each note wherever the previous one left off.
  const re = new RegExp(pattern.source, pattern.flags);
  let count = 0;
  let firstAt = -1;
  const next = content.replace(re, (...args) => {
    const match = args[0] as string;
    const offset = args[args.length - 2] as number;
    if (count === 0) firstAt = offset;
    count += 1;
    // Hand the backreferences to the engine rather than re-implementing $1:
    // one call on the match alone does exactly what the whole-string replace
    // would have done for this occurrence.
    return match.replace(new RegExp(pattern.source, pattern.flags.replace("g", "")), replacement);
  });
  if (count === 0 || next === content) return null;
  return { path, content: next, count, sample: contextAround(content, firstAt, previewChars) };
}

/** A one-line window onto the text around `at`, for a report. */
function contextAround(text: string, at: number, width: number): string {
  const from = Math.max(0, at - Math.floor(width / 3));
  const slice = text.slice(from, from + width).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${slice}${from + width < text.length ? "…" : ""}`;
}

/** Whether `path` is inside `folder` (the whole workspace when it is empty). */
export function underFolder(path: string, folder: string): boolean {
  const dir = folder.replace(/^\/+|\/+$/g, "");
  return dir === "" || path.startsWith(`${dir}/`);
}

/**
 * The report a dry run returns, and the one a real run prefixes its commit
 * with: what changed, how much, and where it stopped looking.
 */
export function formatChanges(
  changes: NoteChange[],
  {
    dryRun,
    scanned,
    truncated,
    maxFiles,
  }: { dryRun: boolean; scanned: number; truncated: boolean; maxFiles: number },
): string {
  if (changes.length === 0) {
    return `Nothing matched in ${scanned} note${scanned === 1 ? "" : "s"}.${
      truncated ? ` Only the first ${maxFiles} were read.` : ""
    }`;
  }
  const total = changes.reduce((n, c) => n + c.count, 0);
  const head = `${dryRun ? "Would replace" : "Replaced"} ${total} occurrence${
    total === 1 ? "" : "s"
  } in ${changes.length} of ${scanned} note${scanned === 1 ? "" : "s"}.`;
  const shown = changes.slice(0, 20);
  const lines = shown.map((c) => `  ${c.path} (${c.count})  ${c.sample}`);
  const rest =
    changes.length > shown.length ? [`  …and ${changes.length - shown.length} more`] : [];
  const note = truncated
    ? [`Only the first ${maxFiles} notes were read, so there may be more.`]
    : [];
  return [head, ...lines, ...rest, ...note].join("\n");
}
