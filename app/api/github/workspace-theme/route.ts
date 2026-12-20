import { commitBatch } from "@/lib/github/batch";
import { GithubError } from "@/lib/github/client";
import { githubErrorResponse } from "@/lib/github/errors";
import { getFileContent } from "@/lib/github/file";
import { withWorkspaceRoute } from "@/lib/security/route";
import {
  THEME_COLOR_KEYS,
  customThemePaths,
  customThemeSlug,
  generateManifest,
  generateThemeCss,
  normalizeHex,
  paletteForEditing,
  parseThemeCss,
  validThemeName,
  type ThemeColors,
  type ThemePalette,
} from "@/lib/workspace/custom-theme";

/**
 * A workspace's custom themes (lib/workspace/custom-theme.ts), read and
 * written on GitHub.
 *
 * Its own route because the generic file routes only take Markdown, and a
 * theme is a `.css` and a `.json` in the config directory — two files that
 * route keeps out of reach on purpose. This one opens exactly them, and only
 * as colours: what it writes is generated from a validated palette, and what
 * it hands back is the parsed variables, never the file's own text.
 */

const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;
const MAX_THEME_BYTES = 64 * 1024;

async function readOptional(
  token: string,
  owner: string,
  repo: string,
  path: string,
  ref: string | undefined,
): Promise<string | null> {
  try {
    return await getFileContent(token, owner, repo, path, ref);
  } catch (error) {
    if (error instanceof GithubError && error.status === 404) return null;
    throw error;
  }
}

export const GET = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, owner, repo, branch, searchParams }) => {
    const dir = validThemeName(searchParams.get("name") ?? "");
    if (!dir) return Response.json({ error: "A valid name is required" }, { status: 400 });
    const ref = branch || undefined;
    try {
      const paths = customThemePaths(dir);
      const [css, manifest] = await Promise.all([
        readOptional(token, owner, repo, paths.css, ref),
        readOptional(token, owner, repo, paths.manifest, ref),
      ]);
      if (css === null) return Response.json({ error: "Theme not found" }, { status: 404 });
      const slug = customThemeSlug(dir);
      const variables = parseThemeCss(css.slice(0, MAX_THEME_BYTES), slug);
      return Response.json({
        name: dir,
        slug,
        variables,
        palette: paletteForEditing(manifest, variables),
      });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);

function paletteFromBody(value: unknown): ThemePalette | null {
  if (!value || typeof value !== "object") return null;
  const variant = (v: unknown): ThemeColors | null => {
    if (!v || typeof v !== "object") return null;
    const out: Partial<ThemeColors> = {};
    for (const key of THEME_COLOR_KEYS) {
      const hex = normalizeHex((v as Record<string, unknown>)[key]);
      if (!hex) return null;
      out[key] = hex;
    }
    return out as ThemeColors;
  };
  const light = variant((value as Record<string, unknown>).light);
  const dark = variant((value as Record<string, unknown>).dark);
  return light && dark ? { light, dark } : null;
}

type PutBody = { owner?: string; repo?: string; branch?: string; name?: string; palette?: unknown };

export const PUT = withWorkspaceRoute<PutBody>(
  {
    access: "write",
    target: "body",
    rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
  },
  async ({ token, body, owner, repo, branch, audit }) => {
    const name = validThemeName(typeof body.name === "string" ? body.name : "");
    const palette = paletteFromBody(body.palette);
    if (!branch || !name || !palette) {
      return Response.json(
        { error: "owner, repo, branch, a valid name and a full palette are required" },
        { status: 400 },
      );
    }

    const paths = customThemePaths(name);
    const files = [
      { path: paths.css, content: generateThemeCss(name, palette) },
      { path: paths.manifest, content: generateManifest(name, palette) },
    ];

    try {
      const result = await commitBatch(
        token,
        owner,
        repo,
        branch,
        `Save theme "${name}"`,
        files.map((f) => ({ kind: "put" as const, path: f.path, content: f.content })),
      );
      if (result.committed) {
        for (const f of files) {
          audit({ branch, path: f.path, op: "put", commit_sha: result.commitSha ?? null });
        }
      }
      return Response.json({
        ok: true,
        name,
        slug: customThemeSlug(name),
        commitSha: result.commitSha ?? null,
      });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
