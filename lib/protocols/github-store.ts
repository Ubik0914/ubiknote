import "server-only";

import { BatchConflictError, BatchStaleError, commitBatch } from "@/lib/github/batch";
import { readManyFiles } from "@/lib/github/bulk-read";
import { GithubError, githubJson } from "@/lib/github/client";
import { getFileSha } from "@/lib/github/file";
import { recentCommitsForPath } from "@/lib/github/history";
import { ProtocolError, type ProtocolStore } from "@/lib/protocols/service";
import { PROTOCOLS_DIR } from "@/lib/workspace/config-dir";

/**
 * Protocol files in a GitHub repository: every write is one commit, guarded
 * by the blob SHA the file was read at, and the file's commits are its
 * history. Used by /api/github/protocols and by the MCP tools, so both reach
 * the repository through the same guards.
 */
export function githubProtocolStore(token: string, owner: string, repo: string, branch: string): ProtocolStore {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const commit = async (message: string, op: Parameters<typeof commitBatch>[5][number]) => {
    try {
      const res = await commitBatch(token, owner, repo, branch, message, [op]);
      return { commitSha: res.commitSha ?? null };
    } catch (e) {
      if (e instanceof BatchStaleError || e instanceof BatchConflictError) {
        throw new ProtocolError("stale", "The protocol changed after it was read. Read it again and redo the change.");
      }
      throw e;
    }
  };

  return {
    async list() {
      let entries: { type: string; path: string; name: string }[];
      try {
        const dir = encodeURIComponent(PROTOCOLS_DIR).replace(/%2F/g, "/");
        entries = await githubJson(token, `${repoPath}/contents/${dir}?ref=${encodeURIComponent(branch)}`);
      } catch (e) {
        if (e instanceof GithubError && e.status === 404) return [];
        throw e;
      }
      if (!Array.isArray(entries)) return [];
      const paths = entries.filter((e) => e.type === "file" && e.name.endsWith(".md")).map((e) => e.path);
      if (paths.length === 0) return [];
      const files = await readManyFiles(token, owner, repo, branch, paths);
      return paths.flatMap((path) => {
        const f = files.get(path);
        return f ? [{ path, content: f.content, rev: f.sha }] : [];
      });
    },

    write(path, content, expectedRev, message) {
      return commit(
        message,
        expectedRev === null
          ? { kind: "put", path, content, ifAbsent: true }
          : { kind: "put", path, content, expectedSha: expectedRev },
      );
    },

    async remove(path, expectedRev, message) {
      // A batch delete carries no SHA guard of its own, so the file is checked
      // just before: deleting a version nobody here has seen is refused.
      const now = await getFileSha(token, owner, repo, path, branch);
      if (now !== expectedRev) {
        throw new ProtocolError("stale", "The protocol changed after it was read. Read it again before deleting it.");
      }
      return commit(message, { kind: "delete", path });
    },

    async history(path, limit) {
      const commits = await recentCommitsForPath(token, owner, repo, branch, path, limit);
      return commits.map((c) => ({ sha: c.sha, message: c.message, author: c.author, date: c.date }));
    },
  };
}
