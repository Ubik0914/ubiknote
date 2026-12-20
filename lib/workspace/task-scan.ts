import "server-only";

import { getFileContent } from "@/lib/github/file";
import { getTree } from "@/lib/github/tree";

import { dirName, isMarkdown, isMeta } from "./path";
import { isTaskScanEnabled, parseMeta, resolveTaskScan, type TaskScan, type WorkspaceMeta } from "./meta";
import { parseTasks, type WorkspaceTask } from "./tasks";

/**
 * Collecting the workspace's open tasks: read every `.meta` to learn which
 * folders opted in, then read the notes in those folders and pull their
 * `- [ ]` lines out.
 *
 * Extracted from the tasks API route so the MCP connector answers from the
 * same scan rather than a second one that could drift from it — the opt-in
 * rule in particular is a user-visible setting, and two implementations of it
 * would eventually disagree about which folders count.
 *
 * It fans one request out into a GitHub call per `.meta` and per scanned note,
 * so every caller has to budget it (VAULT-007). The cap here bounds the worst
 * case; the rate limiting belongs to the caller, which knows who is asking.
 */

/** Hard cap on notes scanned. Opt-in keeps this small in practice. */
export const MAX_SCAN_FILES = 500;
const FETCH_CONCURRENCY = 8;

export type FolderInfo = {
  /** Directory path; the repo root is the empty string. */
  dir: string;
  /** Setting written directly on this folder's `.meta`, if any. */
  explicit: TaskScan | null;
  /** Setting after inheritance from ancestor folders. */
  effective: TaskScan | null;
};

export type TaskScanResult = {
  tasks: WorkspaceTask[];
  folders: FolderInfo[];
  /** True when the tree or the file cap kept this from being the whole answer. */
  truncated: boolean;
};

/** Runs `fn` over `items` with bounded concurrency, preserving order. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  for (let i = 0; i < items.length; i += limit) {
    const slice = items.slice(i, i + limit);
    const results = await Promise.all(slice.map(fn));
    results.forEach((r, idx) => {
      out[i + idx] = r;
    });
  }
  return out;
}

export async function scanWorkspaceTasks(
  token: string,
  owner: string,
  repo: string,
  ref: string,
): Promise<TaskScanResult> {
  const tree = await getTree(token, owner, repo, ref);
  const blobs = tree.tree.filter((e) => e.type === "blob");
  const dirs = tree.tree.filter((e) => e.type === "tree").map((e) => e.path);

  // 1. Load every `.meta` so we know which folders opt in.
  const metaPaths = blobs.map((e) => e.path).filter(isMeta);
  const metaByDir = new Map<string, WorkspaceMeta>();
  await mapLimit(metaPaths, FETCH_CONCURRENCY, async (path) => {
    try {
      const content = await getFileContent(token, owner, repo, path, ref);
      const parsed = parseMeta(content);
      if (parsed.ok) metaByDir.set(dirName(path), parsed.meta);
    } catch {
      // A `.meta` we can't read just leaves that folder at its default.
    }
  });

  // 2. Scan markdown notes in opted-in folders.
  const notePaths = blobs
    .map((e) => e.path)
    .filter((p) => isMarkdown(p) && isTaskScanEnabled(metaByDir, p));
  const truncated = tree.truncated || notePaths.length > MAX_SCAN_FILES;
  const scanPaths = notePaths.slice(0, MAX_SCAN_FILES);

  const tasks: WorkspaceTask[] = [];
  await mapLimit(scanPaths, FETCH_CONCURRENCY, async (path) => {
    try {
      const content = await getFileContent(token, owner, repo, path, ref);
      tasks.push(...parseTasks(path, content));
    } catch {
      // Skip notes that fail to load rather than failing the whole request.
    }
  });
  tasks.sort((a, b) => (a.path === b.path ? a.line - b.line : a.path.localeCompare(b.path)));

  // 3. Report folder opt-in state (including the root) for the UI toggles.
  const folders: FolderInfo[] = ["", ...dirs].map((dir) => ({
    dir,
    explicit: metaByDir.get(dir)?.tasks?.scan ?? null,
    effective: resolveTaskScan(metaByDir, dir),
  }));

  return { tasks, folders, truncated };
}
