/**
 * `.meta` — per-folder workspace metadata.
 *
 * Historically `.meta` was an empty placeholder written so an otherwise-empty
 * folder survives in git (see `isFolderMarker` in `./path`). It is now promoted
 * to a small JSON document that carries folder-scoped settings. The first
 * consumer is task scanning (the TODO view), but the schema is deliberately
 * open-ended so future features can add their own namespaced keys.
 *
 * Compatibility rules that callers MUST preserve:
 *  - An empty file (or `{}`) means "defaults" — i.e. it still behaves exactly
 *    like the old placeholder. Existing workspaces keep working untouched.
 *  - Unknown top-level keys are preserved on read and never stripped, so an
 *    older client can round-trip a `.meta` written by a newer one.
 */

/** Whether a folder (and its descendants) opt into `- [ ]` task scanning. */
export type TaskScan = "include" | "exclude";

export type WorkspaceMeta = {
  tasks?: { scan?: TaskScan };
  // Forward-compatible: keys we don't understand are kept verbatim.
  [key: string]: unknown;
};

/** Upper bound on a `.meta` document. These are tiny config files, not notes. */
export const MAX_META_BYTES = 8 * 1024;

export type ParseMetaResult =
  | { ok: true; meta: WorkspaceMeta }
  | { ok: false; error: string };

/**
 * Parses and validates `.meta` file contents. An empty/whitespace-only file is
 * valid and yields `{}` (the placeholder/default case). Returns a structured
 * error instead of throwing so write routes can reject malformed input with a
 * 400 rather than a 500.
 */
export function parseMeta(text: string): ParseMetaResult {
  if (text.trim().length === 0) return { ok: true, meta: {} };

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "Invalid JSON" };
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Expected a JSON object" };
  }

  const obj = value as Record<string, unknown>;

  if ("tasks" in obj && obj.tasks !== undefined) {
    const tasks = obj.tasks;
    if (typeof tasks !== "object" || tasks === null || Array.isArray(tasks)) {
      return { ok: false, error: "`tasks` must be an object" };
    }
    const scan = (tasks as Record<string, unknown>).scan;
    if (scan !== undefined && scan !== "include" && scan !== "exclude") {
      return { ok: false, error: '`tasks.scan` must be "include" or "exclude"' };
    }
  }

  return { ok: true, meta: obj as WorkspaceMeta };
}

/** Serializes a `.meta` document. `{}` round-trips to an empty file so it stays
 * byte-identical to the legacy placeholder and never produces a spurious diff. */
export function serializeMeta(meta: WorkspaceMeta): string {
  if (Object.keys(meta).length === 0) return "";
  return `${JSON.stringify(meta, null, 2)}\n`;
}

/**
 * Resolves the explicit task-scan setting for a directory, honouring
 * inheritance: a `.meta` applies to its own folder and all descendants, and the
 * nearest ancestor that states a preference wins. Returns `null` when no
 * ancestor opts in or out, which callers treat as the default.
 *
 * @param metaByDir map of directory path -> WorkspaceMeta. The repo root is keyed
 *   by the empty string `""`.
 * @param dir the directory to resolve, e.g. `"notes/projects"` (`""` = root).
 */
export function resolveTaskScan(
  metaByDir: Map<string, WorkspaceMeta>,
  dir: string,
): TaskScan | null {
  // Walk from the directory up to the root, taking the first explicit setting.
  let current = dir;
  while (true) {
    const scan = metaByDir.get(current)?.tasks?.scan;
    if (scan) return scan;
    if (current === "") break;
    const slash = current.lastIndexOf("/");
    current = slash === -1 ? "" : current.slice(0, slash);
  }
  return null;
}

/**
 * Whether a note path should be scanned for tasks. Task scanning is **opt-in**:
 * a note is only scanned when an ancestor folder's `.meta` sets
 * `tasks.scan: "include"` and no nearer ancestor overrides it with `"exclude"`.
 */
export function isTaskScanEnabled(
  metaByDir: Map<string, WorkspaceMeta>,
  notePath: string,
): boolean {
  const slash = notePath.lastIndexOf("/");
  const dir = slash === -1 ? "" : notePath.slice(0, slash);
  return resolveTaskScan(metaByDir, dir) === "include";
}
