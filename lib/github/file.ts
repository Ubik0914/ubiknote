import "server-only";

import { GITHUB_API_VERSION, GithubError, githubFetch, githubJson } from "./client";
import { fetchWhileGitBusy } from "./git-busy";
import { GITHUB_API_URL } from "./hosts";
import { githubTraceEnabled, recordGithubCall } from "./trace";
import type { GithubContentFile } from "./types";

/**
 * Fetches a text file's decoded UTF-8 content via the Contents API.
 * Used for Markdown notes.
 */
export async function getFileContent(
  token: string,
  owner: string,
  repo: string,
  path: string,
  ref?: string,
): Promise<string> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const data = await githubJson<GithubContentFile>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/contents/${encodePath(path)}${query}`,
  );

  if (data.encoding === "base64") {
    return Buffer.from(data.content, "base64").toString("utf-8");
  }
  return data.content;
}

/**
 * Like getFileContent, but also returns the blob SHA so callers can detect
 * concurrent edits: a save that passes this SHA back is rejected by GitHub
 * with 409 when the file changed on the remote in the meantime.
 */
export async function getFileWithSha(
  token: string,
  owner: string,
  repo: string,
  path: string,
  ref?: string,
): Promise<{ content: string; sha: string }> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const data = await githubJson<GithubContentFile>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/contents/${encodePath(path)}${query}`,
  );

  const content =
    data.encoding === "base64"
      ? Buffer.from(data.content, "base64").toString("utf-8")
      : data.content;
  return { content, sha: data.sha };
}

/**
 * Fetches the file's current SHA, which the Contents API requires when
 * updating a file. Returns null if the file does not exist.
 */
export async function getFileSha(
  token: string,
  owner: string,
  repo: string,
  path: string,
  ref?: string,
): Promise<string | null> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  try {
    const data = await githubJson<GithubContentFile>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo,
      )}/contents/${encodePath(path)}${query}`,
    );
    return data.sha;
  } catch {
    return null;
  }
}

/** Commit metadata returned by write operations, used for audit logging. */
export type WriteResult = {
  commitSha: string | null;
  /**
   * Blob SHA of the file *after* the write (null for deletes). The client uses
   * this to keep editing without re-reading: GitHub's contents/tree reads are
   * eventually consistent, so a refetch right after a commit can still return
   * the pre-write blob. Handing the new SHA back lets the next save guard
   * against concurrent edits correctly instead of 409-ing on the user's own
   * just-saved version.
   */
  contentSha: string | null;
  githubRequestId: string | null;
};

/**
 * Creates or updates a UTF-8 text file via the Contents API. When `sha` is
 * omitted, GitHub creates the file; otherwise it updates the existing blob.
 */
export async function putFileContent(
  token: string,
  owner: string,
  repo: string,
  path: string,
  content: string,
  message: string,
  branch: string,
  sha?: string | null,
): Promise<WriteResult> {
  const body: Record<string, unknown> = {
    message,
    content: Buffer.from(content, "utf-8").toString("base64"),
    branch,
  };
  if (sha) body.sha = sha;

  const started = githubTraceEnabled() ? performance.now() : 0;
  const res = await fetchWhileGitBusy(() => fetch(
    `${GITHUB_API_URL}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/contents/${encodePath(path)}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": "axisnote",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    },
  ));
  traceWrite("PUT", path, started, res);

  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { message?: string };
      message = body.message ?? message;
    } catch {
      // ignore
    }
    throw new GithubError(res.status, message);
  }

  return await writeResult(res);
}

/**
 * Creates a binary file (image, etc.) via the Contents API. `base64Content` is
 * the file's bytes already Base64-encoded — the Contents API's native wire
 * format — so no lossy UTF-8 round-trip happens. Attachments are create-only
 * (the caller picks a unique name), so no `sha` parameter is accepted.
 */
export async function putBinaryFile(
  token: string,
  owner: string,
  repo: string,
  path: string,
  base64Content: string,
  message: string,
  branch: string,
): Promise<WriteResult> {
  const started = githubTraceEnabled() ? performance.now() : 0;
  const res = await fetchWhileGitBusy(() => fetch(
    `${GITHUB_API_URL}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/contents/${encodePath(path)}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": "axisnote",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message, content: base64Content, branch }),
      cache: "no-store",
    },
  ));
  traceWrite("PUT", path, started, res);

  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { message?: string };
      message = body.message ?? message;
    } catch {
      // ignore
    }
    throw new GithubError(res.status, message);
  }

  return await writeResult(res);
}

/**
 * Fetches a binary asset (image, etc.) as raw bytes plus its content type,
 * for streaming back through our own asset route.
 */
export async function getRawAsset(
  token: string,
  owner: string,
  repo: string,
  path: string,
  ref?: string,
): Promise<{ body: ArrayBuffer; contentType: string }> {
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const res = await githubFetch(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/contents/${encodePath(path)}${query}`,
    { accept: "application/vnd.github.raw+json" },
  );

  return {
    body: await res.arrayBuffer(),
    contentType: res.headers.get("content-type") ?? "application/octet-stream",
  };
}

/**
 * Deletes a file via the Contents API. `sha` is the current blob SHA,
 * required by GitHub to prevent lost-update races.
 */
export async function deleteFile(
  token: string,
  owner: string,
  repo: string,
  path: string,
  sha: string,
  message: string,
  branch: string,
): Promise<WriteResult> {
  const started = githubTraceEnabled() ? performance.now() : 0;
  const res = await fetchWhileGitBusy(() => fetch(
    `${GITHUB_API_URL}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": "axisnote",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message, sha, branch }),
      cache: "no-store",
    },
  ));
  traceWrite("DELETE", path, started, res);

  if (!res.ok) {
    let msg = res.statusText;
    try {
      const data = (await res.json()) as { message?: string };
      msg = data.message ?? msg;
    } catch {
      // ignore
    }
    throw new GithubError(res.status, msg);
  }

  return await writeResult(res);
}

// These three write helpers issue their own `fetch` rather than going through
// `githubFetch`, so the tracing in the client never sees them — and they are
// the whole save path. One line each, observation only; a no-op unless
// AXISNOTE_GH_TRACE=1 (lib/github/trace.ts).
function traceWrite(
  method: string,
  path: string,
  started: number,
  res: Response,
): void {
  if (!githubTraceEnabled()) return;
  recordGithubCall({
    method,
    // The path the request actually used, normalised inside recordGithubCall.
    path: `/repos/:owner/:repo/contents/${path}`,
    status: res.status,
    ms: performance.now() - started,
    rateRemaining: res.headers.get("x-ratelimit-remaining"),
    requestId: res.headers.get("x-github-request-id"),
  });
}

// Pulls the commit sha, new blob sha and GitHub request id out of a Contents
// API response.
async function writeResult(res: Response): Promise<WriteResult> {
  let commitSha: string | null = null;
  let contentSha: string | null = null;
  try {
    const data = (await res.json()) as {
      commit?: { sha?: string };
      content?: { sha?: string } | null;
    };
    commitSha = data.commit?.sha ?? null;
    contentSha = data.content?.sha ?? null;
  } catch {
    // ignore — audit entry simply lacks the sha
  }
  return {
    commitSha,
    contentSha,
    githubRequestId: res.headers.get("x-github-request-id"),
  };
}

// Encode each path segment but keep slashes as separators.
function encodePath(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}
