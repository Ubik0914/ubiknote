import { describe, expect, it } from "vitest";

import { backendFor, capabilitiesFor } from "@/lib/workspace/backend";
import { LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

// The registry is now the one place that asks which backend a workspace is on
// (#467). These pin what each backend claims, so a UI affordance can't quietly
// change which workspaces it appears in, and so adding a third backend has a
// contract to satisfy rather than fifteen call sites to find.

const GITHUB = ["octocat", "notes"] as const;
const LOCAL = [LOCAL_OWNER, LOCAL_REPO] as const;

describe("backendFor", () => {
  it("puts an ordinary owner/repo on the GitHub backend", () => {
    expect(backendFor(...GITHUB).id).toBe("github");
  });

  it("puts the reserved local owner/repo on the local backend", () => {
    expect(backendFor(...LOCAL).id).toBe("local");
  });

  it("does not mistake a real repo that merely looks local", () => {
    expect(backendFor("local", "local").id).toBe("github");
  });
});

describe("capabilities", () => {
  it("gives a GitHub workspace everything", () => {
    expect(capabilitiesFor(...GITHUB)).toEqual({
      undo: true,
      assets: true,
      commitHistory: true,
      fullTextSearch: true,
      remoteSettings: true,
      agent: true,
      sharing: true,
      offline: false,
    });
  });

  // Each false here is a feature the UI hides rather than offers-and-fails.
  it("withholds everything server-backed from the local workspace", () => {
    // Attachments it keeps itself, on the device (lib/workspace/local-media.ts),
    // and Undo from its own record of each change (lib/workspace/local-journal.ts).
    expect(capabilitiesFor(...LOCAL)).toEqual({
      undo: true,
      assets: true,
      commitHistory: false,
      fullTextSearch: false,
      remoteSettings: false,
      agent: false,
      sharing: false,
      offline: true,
    });
  });

  it("answers the same for every workspace on a backend", () => {
    expect(capabilitiesFor("octocat", "notes")).toEqual(
      capabilitiesFor("someone-else", "other-repo"),
    );
  });
});

describe("assetUrl", () => {
  it("points a GitHub embed at the server-side asset route", () => {
    const url = backendFor(...GITHUB).assetUrl("octocat", "notes", "main", "img/a b.png");

    expect(url).toContain("/api/github/asset?");
    expect(url).toContain("owner=octocat");
    expect(url).toContain("repo=notes");
    expect(url).toContain(`path=${encodeURIComponent("img/a b.png")}`);
    expect(url).toContain("ref=main");
  });

  it("percent-encodes every parameter", () => {
    const url = backendFor("oct/cat", "note s").assetUrl(
      "oct/cat",
      "note s",
      "feature/x",
      "a b.png",
    );

    expect(url).toContain(`owner=${encodeURIComponent("oct/cat")}`);
    expect(url).toContain(`ref=${encodeURIComponent("feature/x")}`);
  });

  // The renderer checks for null and degrades the embed to its alt text, which
  // is why a backend without an asset store returns one rather than a URL that
  // would 404.
  it("points a local attachment at its bytes in this browser, and nothing else anywhere", () => {
    const local = backendFor(...LOCAL);
    expect(local.assetUrl(LOCAL_OWNER, LOCAL_REPO, "main", ".media/a b.png")).toBe("/local/media/.media/a%20b.png");
    expect(local.assetUrl(LOCAL_OWNER, LOCAL_REPO, "main", ".media/talk.mp3")).toBe("/local/media/.media/talk.mp3");
    expect(local.assetUrl(LOCAL_OWNER, LOCAL_REPO, "main", "notes.txt")).toBeNull();
  });

  it("agrees with the assets capability", () => {
    for (const [owner, repo] of [GITHUB, LOCAL]) {
      const backend = backendFor(owner, repo);
      const url = backend.assetUrl(owner, repo, "main", "a.png");
      expect(url !== null).toBe(backend.capabilities.assets);
    }
  });
});

// The done-criterion of #467, kept true: components and the renderer ask a
// backend what it can do, never whether the workspace is the local one.
describe("the backend seam", () => {
  it("leaves no component or renderer naming the local workspace", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = join(__dirname, "..", "..");
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? walk(join(dir, e.name))
          : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
            ? [join(dir, e.name)]
            : [],
      );
    const offenders = [...walk(join(root, "components")), ...walk(join(root, "lib", "markdown"))]
      .filter((file) => readFileSync(file, "utf8").includes("isLocalWorkspace"))
      .map((file) => file.slice(root.length + 1));
    expect(offenders).toEqual([]);
  });

  it("gives every backend the whole contract", async () => {
    const { githubBackend } = await import("@/lib/workspace/backend-github");
    const { localBackend } = await import("@/lib/workspace/backend-local");
    const keys = (b: object) => Object.keys(b).sort();
    expect(keys(localBackend)).toEqual(keys(githubBackend));
  });
});
