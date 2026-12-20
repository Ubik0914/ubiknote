/**
 * First-open seeding of a workspace's config directory, and the one-time move
 * of a workspace that still has the old one.
 *
 * Obsidian creates a `.obsidian/` folder the first time you open a workspace;
 * this mirrors that: when a workspace repo has no `.workspace-md` yet, opening
 * it commits a minimal, documented config (settings + appearance + a README) so
 * the directory exists in the repo and is ready to hand-edit. The CSS theme
 * catalog is *not* seeded — themes ship with the app and would bloat every
 * notes repo with large CSS files.
 *
 * A workspace that already has the old `.websidian/` gets that renamed instead,
 * in a single commit, with every file inside it carried over — including any
 * templates. That is the only rename this app makes to somebody's vault
 * unasked, and it happens once.
 *
 * One `.websidian/` is exempt: the app's own, which holds the bundled themes
 * and ships in this repository. Opening this repository as a workspace once
 * moved those into `.workspace-md`, which broke the build and would have left
 * production with no themes at all — the move has no way to see that it is
 * standing in the house it was built in. It carries `.websidian/.app-owned`
 * now, and the move leaves anything under a directory marked that way alone
 * (`APP_CONFIG_MARKER` in `lib/workspace/config-dir.ts`).
 *
 * This is best-effort and must never break workspace loading: it is skipped
 * when the directory already exists, when the deployment forbids default-branch
 * writes, and any GitHub failure is swallowed (the loader still falls back to
 * the app's bundled defaults, and to the old directory, until the move lands).
 *
 * Server-only, like the rest of `lib/axisnote/*` and `lib/github/*`.
 */
import "server-only";

import { commitBatch } from "@/lib/github/batch";
import { GithubError } from "@/lib/github/client";
import type { GithubRepo, GithubTreeEntry } from "@/lib/github/types";
import { auditLog } from "@/lib/security/audit";

import {
  LEGACY_WORKSPACE_CONFIG_DIR,
  WORKSPACE_CONFIG_DIR,
  configPath,
  isAppOwnedConfigDir,
} from "@/lib/workspace/config-dir";

/** Where templates lived before either config directory existed. */
const OLDEST_TEMPLATE_DIR = ".template";

import { DEFAULT_APPEARANCE, DEFAULT_SETTINGS } from "./config";
import { DEFAULT_KEYBINDINGS } from "./keybindings";

/** README dropped alongside the seeded config, explaining the directory. */
const SEED_README = `# .workspace-md

Configuration for this workspace, created automatically the first time it was
opened — the workspace's own settings directory, versioned alongside the notes
it styles.

- \`settings.json\` — app behavior (e.g. beta features)
- \`appearance.json\` — default CSS theme + base color scheme
- \`keybindings.json\` — keyboard shortcuts (\`action → "Mod+Alt+Key"\` chords;
  \`Mod\` is ⌘ on macOS / Ctrl elsewhere, an empty array disables an action)
- \`template/\` — notes offered under the + button as a way to start a new one

Edit these files to change the defaults. You can also add your own CSS theme
under \`themes/<Name>/\` (a \`manifest.json\` + \`theme.css\`).
`;

/** A JSON config file serialized the way the seeded files are written. */
function jsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * Where a file that is still in one of this app's old folders belongs now, or
 * null for anything that is simply a note.
 */
function movedTo(path: string): string | null {
  const configPrefix = `${LEGACY_WORKSPACE_CONFIG_DIR}/`;
  if (path.startsWith(configPrefix)) {
    return `${WORKSPACE_CONFIG_DIR}/${path.slice(configPrefix.length)}`;
  }
  // The first home templates had, before either config directory existed.
  if (path.startsWith(`${OLDEST_TEMPLATE_DIR}/`)) {
    const name = path.slice(OLDEST_TEMPLATE_DIR.length + 1);
    if (!name.includes("/")) return `${WORKSPACE_CONFIG_DIR}/template/${name}`;
  }
  return null;
}

/** True when the tree holds `dir` itself or anything under it. */
function hasDir(entries: GithubTreeEntry[], dir: string): boolean {
  const prefix = `${dir}/`;
  return entries.some((e) => e.path === dir || e.path.startsWith(prefix));
}

/**
 * True when the repo tree already contains the config directory, so seeding is
 * a no-op on every open after the first.
 */
export function workspaceHasConfig(entries: GithubTreeEntry[]): boolean {
  return hasDir(entries, WORKSPACE_CONFIG_DIR);
}

type EnsureParams = {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  /** Repo metadata (for the audit entry and the default-branch guard). */
  meta: GithubRepo;
  /** The recursive tree already fetched for the file view. */
  entries: GithubTreeEntry[];
  /** Acting user, for the audit trail. */
  user?: { login: string | null; id: number | null };
};

/**
 * Seeds the config directory into the workspace repo if it is missing, or moves
 * the old one across if that is what is there. Returns `true` only when a
 * commit was actually created. Never throws.
 */
export async function ensureWorkspaceConfig(params: EnsureParams): Promise<boolean> {
  const { token, owner, repo, branch, meta, entries, user } = params;

  // What is still living somewhere this app no longer reads. Nothing falls
  // back to these any more, so this move is the only thing standing between a
  // workspace and its own settings — which is why it runs even for a workspace
  // that already has the new directory, as long as there is something left to
  // bring into it.
  //
  // File by file rather than as one `move-dir`: a directory move skips
  // whatever the write policy protects, and the config files are exactly that
  // — `settings.json` and its neighbours would have stayed behind while the
  // templates went on ahead. Named ops are not filtered, which is also how the
  // seeding below writes into a dot-directory at all.
  const existing = new Set(entries.map((e) => e.path));
  // Unless this `.websidian/` is the app's own, in which case it is not a
  // workspace's old config directory at all and nothing in it moves. Seeding
  // below still runs, so the repository gets a real `.workspace-md` of its own.
  const appOwned = isAppOwnedConfigDir(existing);
  const moves: { oldPath: string; newPath: string }[] = [];
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    if (appOwned && entry.path.startsWith(`${LEGACY_WORKSPACE_CONFIG_DIR}/`)) {
      continue;
    }
    const to = movedTo(entry.path);
    // A target that already exists is left alone: what is in the new place is
    // the version that counts, and overwriting it with an older copy from a
    // folder nobody reads would be the one unrecoverable thing here.
    if (to && !existing.has(to)) moves.push({ oldPath: entry.path, newPath: to });
  }
  const moving = moves.length > 0;
  if (!moving && workspaceHasConfig(entries)) return false;

  // Honor the deployment's default-branch write guard rather than silently
  // committing config to a branch the operator has marked off-limits.
  if (
    process.env.BLOCK_DEFAULT_BRANCH_WRITES === "true" &&
    branch === meta.default_branch
  ) {
    return false;
  }

  const files = moving
    ? []
    : [
        { path: configPath("settings.json"), content: jsonFile(DEFAULT_SETTINGS) },
        { path: configPath("appearance.json"), content: jsonFile(DEFAULT_APPEARANCE) },
        { path: configPath("keybindings.json"), content: jsonFile(DEFAULT_KEYBINDINGS) },
        { path: configPath("README.md"), content: SEED_README },
      ];

  try {
    const result = await commitBatch(
      token,
      owner,
      repo,
      branch,
      moving
        ? `Move workspace config into ${WORKSPACE_CONFIG_DIR}`
        : `Add ${WORKSPACE_CONFIG_DIR} config directory`,
      moving
        ? // One commit, so everything arrives at once and nothing is ever read
          // from a half-moved workspace.
          moves.map((m) => ({ kind: "move" as const, ...m }))
        : files.map((f) => ({ kind: "put" as const, path: f.path, content: f.content })),
    );

    if (!result.committed) return false;

    // One audit entry per affected path, mirroring the write API routes. A
    // move is one entry for the directory; the expansion is in the commit.
    const audited = moving
      ? moves.map((m) => ({ path: `${m.oldPath} -> ${m.newPath}` }))
      : files;
    for (const f of audited) {
      auditLog({
        user_login: user?.login ?? null,
        user_id: user?.id ?? null,
        repo_id: meta.id,
        repo_full_name: meta.full_name,
        branch,
        path: f.path,
        op: moving ? "move" : "put",
        commit_sha: result.commitSha ?? null,
        ip: null,
        user_agent: null,
      });
    }

    return true;
  } catch (error) {
    // Best-effort: a missing write permission, rate limit, or protected branch
    // must not break opening the workspace — the app still works on bundled
    // defaults. Log for diagnosis and carry on.
    const detail =
      error instanceof GithubError
        ? `${error.status} ${error.message}`
        : String(error);
    console.warn(
      `Failed to ${moving ? "move" : "seed"} ${WORKSPACE_CONFIG_DIR} for ${owner}/${repo}: ${detail}`,
    );
    return false;
  }
}
