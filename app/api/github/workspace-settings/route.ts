import { commitBatch } from "@/lib/github/batch";
import { githubErrorResponse } from "@/lib/github/errors";
import { withWorkspaceRoute } from "@/lib/security/route";
import { workspaceConfigFiles } from "@/lib/axisnote/workspace-config";
import { loadAppConfig } from "@/lib/axisnote/config";
import { loadWorkspaceAppSettings } from "@/lib/axisnote/workspace-settings";
import { BRAND } from "@/lib/branding";

// Where a workspace keeps imported pages, and whether this person may write
// to it: what the import page (components/import-chooser.tsx) shows under
// each workspace before anything is saved. Only these two, not the settings
// file: nothing else is needed there. A read, so a public read-only viewer is
// admitted and told they cannot write.
export const GET = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, owner, repo, branch, meta, mode }) => {
    const ref = branch || meta!.default_branch;
    try {
      const config = await loadAppConfig();
      const loaded = await loadWorkspaceAppSettings(token, owner, repo, ref, config.themes, {
        settings: config.settings,
        appearance: config.appearance,
        keybindings: config.keybindings,
      });
      return Response.json({
        importFolder: loaded.settings.importFolder,
        writable: mode === "readwrite",
      });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);

const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

type PutBody = {
  owner?: string;
  repo?: string;
  branch?: string;
  /**
   * The settings to save, as sent. Every value is `unknown` because none is
   * trusted: `parseSettingsObject` decides which keys exist and what each may
   * hold. Listing the twenty keys here as well only meant a new setting had to
   * be added in two places, and a mismatch would silently drop it (#469). The
   * two appearance keys are split out below by `parseAppearance`.
   */
  settings?: Record<string, unknown>;
  /** Optional keyboard-shortcut map; when present, keybindings.json is written too. */
  keybindings?: unknown;
};

// Saves the user's current workspace settings by committing
// settings.json, appearance.json and (when sent) keybindings.json into the
// workspace's config directory.
// The preamble — same origin, session, token, write budget, strict repo
// access, a writable branch — is the wrapper's (lib/security/route.ts, #470).
export const PUT = withWorkspaceRoute<PutBody>(
  {
    access: "write",
    target: "body",
    rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
  },
  async ({ token, body, owner, repo, branch, audit }) => {
    const { settings } = body;
    if (!branch || !settings || typeof settings !== "object") {
      return Response.json(
        { error: "owner, repo, branch and settings are required" },
        { status: 400 },
      );
    }

    // Validate strictly: unknown keys are dropped and any value that isn't
    // usable falls back to its default. The per-key rules are the schema's, the
    // same ones that parse `settings.json` off disk, so the route can't drift
    // from the loader (#469). Folder settings stay free-form paths; the schema
    // normalizes them (and refuses traversal, or a protected root-level
    // dot-directory). The files are built where the local workspace builds its
    // own, so the two write the same thing.
    const files = workspaceConfigFiles(settings as Record<string, unknown>, body.keybindings);

    try {
      const result = await commitBatch(
        token,
        owner,
        repo,
        branch,
        `Update ${BRAND.name} settings`,
        files.map((f) => ({ kind: "put" as const, path: f.path, content: f.content })),
      );

      if (!result.committed) {
        return Response.json({ ok: true, noChanges: true });
      }

      for (const f of files) {
        audit({ branch, path: f.path, op: "put", commit_sha: result.commitSha ?? null });
      }

      return Response.json({ ok: true, commitSha: result.commitSha });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
