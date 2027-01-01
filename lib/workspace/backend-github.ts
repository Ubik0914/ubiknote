// A GitHub repository as a workspace backend (#467).
//
// Everything runs through this app's own API routes, which hold the token
// server-side — the browser never talks to GitHub directly. The request and
// response shapes are those routes' (app/api/github/*, app/api/workspace/*).

import { routeProtocolClient } from "@/lib/protocols/client";
import { notifyPublishTouched } from "@/lib/publish/publish-client";
import { emit } from "@/lib/workspace/events";
import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import { GITHUB_WEB_URL } from "@/lib/github/hosts";
import { dropQueuedEdit, isNetworkFailure, queueEdit } from "@/lib/workspace/outbox";
import { dayKey } from "@/lib/workspace/home-store";
import {
  BatchApiError,
  type NoteVersion,
  type SaveNoteError,
  type SaveNoteResponse,
  type WorkspaceBackend,
} from "@/lib/workspace/backend-types";

function redirectOnSessionExpiry(res: Response): void {
  if (res.status === 401) redirectToLoginExpired();
}

/** The route's `{ error }`, or `fallback` when the body carries none. */
async function failure(res: Response, fallback: string): Promise<BatchApiError> {
  redirectOnSessionExpiry(res);
  const d = (await res.json().catch(() => ({}))) as { error?: string };
  return new BatchApiError(d.error ?? fallback, res.status);
}

/**
 * A write landed: the published copies of what it touched follow (#867), and
 * whatever summarises the notes is told to read them again.
 */
function afterWrite(owner: string, repo: string, branch: string, paths: string[] | "all"): void {
  notifyPublishTouched(owner, repo, branch, paths);
  emit("workspace-write", { owner, repo, branch });
  emit("notes-written", { owner, repo, paths });
}

function fileQuery(owner: string, repo: string, ref: string, path: string): string {
  return (
    `owner=${encodeURIComponent(owner)}` +
    `&repo=${encodeURIComponent(repo)}` +
    `&path=${encodeURIComponent(path)}` +
    `&ref=${encodeURIComponent(ref)}`
  );
}

function postJson(url: string, method: string, body: unknown, keepalive = false) {
  return fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    keepalive,
    body: JSON.stringify(body),
  });
}

/** A save's failure, in the shape NoteView's conflict handling reads. */
async function saveFailure(res: Response): Promise<SaveNoteError> {
  const error = (await res.json().catch(() => ({}))) as {
    error?: string;
    commits?: SaveNoteError["commits"];
  };
  return { status: res.status, error: error.error, commits: error.commits };
}

export const githubBackend: WorkspaceBackend = {
  id: "github",
  // The catch-all: any owner/repo no other backend claims is a repository.
  matches: () => true,
  capabilities: {
    undo: true,
    assets: true,
    commitHistory: true,
    fullTextSearch: true,
    remoteSettings: true,
    agent: true,
    sharing: true,
    offline: false,
  },
  noteList: "index",

  assetUrl(owner, repo, ref, path) {
    return `/api/github/asset?${fileQuery(owner, repo, ref, path)}`;
  },

  workspaceName: (_owner, repo) => repo,
  // The upload is Base64 in a JSON body, and the platform refuses a request
  // body over 4.5 MB: a third larger in transit leaves about 3 MB of file.
  maxAttachmentBytes: 3 * 1024 * 1024,

  webUrl(owner, repo, ref, path) {
    return (
      `${GITHUB_WEB_URL}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` +
      `/blob/${encodeURIComponent(ref)}/${path.split("/").map(encodeURIComponent).join("/")}`
    );
  },

  async readFile({ owner, repo, branch }, path) {
    const res = await fetch(`/api/github/file?${fileQuery(owner, repo, branch, path)}`);
    if (!res.ok) throw await failure(res, "Failed to read file");
    const data = (await res.json().catch(() => ({}))) as {
      content?: string;
      sha?: string;
      commitSha?: string;
    };
    return { content: data.content ?? "", sha: data.sha, commitSha: data.commitSha ?? undefined };
  },

  async readVersion({ owner, repo, branch }, path) {
    const res = await fetch(`/api/github/file?${fileQuery(owner, repo, branch, path)}&version=1`);
    if (!res.ok) {
      // A 401 here is the session going away mid-poll, and it means the same
      // thing it means everywhere else.
      redirectOnSessionExpiry(res);
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as { sha?: string | null };
    return data.sha ?? null;
  },

  async deleteFile({ owner, repo, branch }, path) {
    const res = await postJson("/api/github/file", "DELETE", { owner, repo, branch, path });
    if (!res.ok) {
      const error = await failure(res, "Failed to delete");
      throw new Error(error.message);
    }
    afterWrite(owner, repo, branch, [path]);
    return (await res.json().catch(() => ({}))) as { commitSha?: string };
  },

  // Undo = revert the commit server-side. No content snapshot needed, so it
  // works for folders of any size and costs a single request.
  async revert({ owner, repo, branch }, commitSha) {
    const res = await postJson("/api/github/revert", "POST", { owner, repo, branch, commitSha });
    if (!res.ok) {
      const error = await failure(res, "Failed to undo");
      throw new Error(error.message);
    }
    afterWrite(owner, repo, branch, "all");
  },

  async batch({ owner, repo, branch }, message, operations, overwrite) {
    const res = await postJson("/api/github/batch", "POST", {
      owner,
      repo,
      branch,
      message,
      operations,
      overwrite,
    });
    if (!res.ok) throw await failure(res, "Failed to commit");
    afterWrite(
      owner,
      repo,
      branch,
      operations.some((op) => op.kind !== "put") ? "all" : operations.map((op) => (op as { path: string }).path),
    );
    return (await res.json().catch(() => ({}))) as { commitSha?: string; skipped?: string[] };
  },

  // Rewrites the `[[wiki links]]` that pointed at the note in the same commit
  // (see /api/workspace/rename-note).
  async renameNote({ owner, repo, branch }, oldPath, newPath, message, overwrite) {
    const res = await postJson("/api/workspace/rename-note", "POST", {
      owner,
      repo,
      branch,
      oldPath,
      newPath,
      message,
      overwrite,
    });
    if (!res.ok) throw await failure(res, "Failed to rename");
    // Links to it were rewritten in other notes too: every copy is re-read.
    afterWrite(owner, repo, branch, "all");
    return (await res.json().catch(() => ({}))) as { updatedLinks?: number; commitSha?: string };
  },

  async createNote({ owner, repo, branch, path, content, message, keepalive = false }) {
    const res = await postJson(
      "/api/github/file",
      "PUT",
      // Don't overwrite an existing file.
      { owner, repo, path, branch, content, message, ifAbsent: true },
      keepalive,
    );
    if (!res.ok) throw await saveFailure(res);
    afterWrite(owner, repo, branch, [path]);
    return (await res.json().catch(() => ({}))) as SaveNoteResponse;
  },

  async updateNote(args) {
    const { owner, repo, branch, path, content, message, expectedSha, baseCommitSha } = args;
    // No network: keep the text on this device and send it when there is one.
    // The editor treats this as saved, still based on the blob it had — so a
    // later save, queued or sent, is guarded by the same remote state.
    const queue = async (): Promise<SaveNoteResponse> => {
      await queueEdit({ owner, repo, branch, path, content, message, expectedSha, baseCommitSha });
      return { sha: expectedSha, queued: true };
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) return queue();

    let res: Response;
    try {
      res = await postJson(
        "/api/github/file",
        "PUT",
        {
          owner,
          repo,
          path,
          branch,
          content,
          message,
          expectedSha,
          parentCommitSha: args.parentCommitSha,
          baseCommitSha,
        },
        args.keepalive ?? false,
      );
    } catch (e) {
      if (isNetworkFailure(e)) return queue();
      throw e;
    }
    if (!res.ok) throw await saveFailure(res);

    // This buffer held every word queued for the note, so the commit that just
    // landed carries them: nothing is left to send.
    void dropQueuedEdit(owner, repo, path);
    afterWrite(owner, repo, branch, [path]);
    return (await res.json().catch(() => ({}))) as SaveNoteResponse;
  },

  async saveNoteAs(args) {
    const { owner, repo, branch, oldPath, newPath, content, message, parentCommitSha } = args;
    const res = await postJson(
      "/api/workspace/rename-note",
      "POST",
      { owner, repo, branch, oldPath, newPath, content, message, parentCommitSha },
      args.keepalive ?? false,
    );
    if (!res.ok) throw await saveFailure(res);
    afterWrite(owner, repo, branch, oldPath === newPath ? [newPath] : "all");
    return (await res.json().catch(() => ({}))) as SaveNoteResponse;
  },

  async uploadAsset({ owner, repo, branch }, path, contentBase64) {
    const res = await postJson("/api/github/upload", "POST", {
      owner,
      repo,
      branch,
      path,
      contentBase64,
    });
    if (!res.ok) throw await failure(res, "Failed to upload");
  },

  async saveSettings({ owner, repo, branch }, settings, keybindings) {
    const res = await postJson("/api/github/workspace-settings", "PUT", {
      owner,
      repo,
      branch,
      settings,
      keybindings,
    });
    if (!res.ok) throw await failure(res, "Failed to save settings");
  },

  async recentFiles(owner, repo, signal) {
    const res = await fetch(
      `/api/github/recent-files?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
      { signal },
    );
    if (!res.ok) throw await failure(res, "Failed to read recent files");
    const data = (await res.json()) as { files?: Record<string, string> };
    return data.files ?? {};
  },

  async noteDates(owner, repo, signal) {
    const res = await fetch(
      `/api/github/recent-files?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
      { signal },
    );
    if (!res.ok) throw await failure(res, "Failed to read recent files");
    const data = (await res.json()) as {
      files?: Record<string, string>;
      added?: Record<string, string>;
      since?: string | null;
    };
    const ms = (map: Record<string, string> | undefined) => {
      const out: Record<string, number> = {};
      for (const [path, iso] of Object.entries(map ?? {})) {
        const at = Date.parse(iso);
        if (Number.isFinite(at)) out[path] = at;
      }
      return out;
    };
    const since = data.since ? Date.parse(data.since) : NaN;
    return {
      updated: ms(data.files),
      created: ms(data.added),
      createdPerDay: null,
      since: Number.isFinite(since) ? since : null,
    };
  },

  async activity({ owner, repo, branch }, signal) {
    const query = new URLSearchParams({ owner, repo, ref: branch });
    const res = await fetch(`/api/workspace/activity?${query}`, { signal });
    if (!res.ok) throw await failure(res, "Failed to read activity");
    const data = (await res.json()) as { dates?: string[]; truncated?: boolean };
    // Bucketed here, in the reader's own time zone.
    const days: Record<string, number> = {};
    for (const iso of data.dates ?? []) {
      const at = Date.parse(iso);
      if (!Number.isFinite(at)) continue;
      const key = dayKey(at);
      days[key] = (days[key] ?? 0) + 1;
    }
    return { days, truncated: data.truncated === true };
  },

  protocols: ({ owner, repo, branch }) => routeProtocolClient(owner, repo, branch, redirectToLoginExpired),

  async noteHistory({ owner, repo, branch }, path, limit) {
    const query = new URLSearchParams({ owner, repo, branch, path, limit: String(limit) });
    const res = await fetch(`/api/github/history?${query}`);
    if (!res.ok) throw new BatchApiError(String(res.status), res.status);
    const data = (await res.json()) as { commits?: NoteVersion[] };
    return data.commits ?? [];
  },
};
