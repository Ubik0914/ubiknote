"use client";

import {
  dropQueuedEdit,
  isNetworkFailure,
  queuedEdit,
  queuedEdits,
  type QueuedEdit,
} from "@/lib/workspace/outbox";
import { saveDraft, type SaveNoteError } from "@/lib/workspace/save-note";

/** What sending a workspace's queue came to. */
export type FlushReport = {
  /** Notes committed as they were written. */
  sent: string[];
  /**
   * Notes that had changed on GitHub since they were queued. The queued text
   * was committed beside the note, under `copyPath`, rather than over it.
   */
  copied: { path: string; copyPath: string }[];
  /** Notes still queued: the network went again, or the server refused. */
  kept: number;
  /** The session has lapsed; nothing more can be sent until sign-in. */
  signedOut: boolean;
};

/**
 * Where the queued text of a note that changed meanwhile is put: beside it,
 * named for when it was written, so the two can be compared and merged by
 * hand. `Notes/Plan.md` → `Notes/Plan (offline 2026-11-30 1405).md`.
 */
export function offlineCopyPath(path: string, at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ` +
    `${pad(at.getHours())}${pad(at.getMinutes())}`;
  const dot = path.toLowerCase().endsWith(".md") ? path.length - 3 : path.length;
  return `${path.slice(0, dot)} (offline ${stamp})${path.slice(dot)}`;
}

async function send(edit: QueuedEdit): Promise<Response> {
  return fetch("/api/github/file", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      owner: edit.owner,
      repo: edit.repo,
      path: edit.path,
      branch: edit.branch,
      content: edit.content,
      message: edit.message,
      expectedSha: edit.expectedSha,
      baseCommitSha: edit.baseCommitSha,
    }),
  });
}

/** Commit the queued text as a new note beside the original. */
async function sendCopy(edit: QueuedEdit): Promise<string> {
  const at = new Date(edit.queuedAt);
  // A second copy written in the same minute takes the next free name.
  for (let n = 0; n < 5; n++) {
    const base = offlineCopyPath(edit.path, at);
    const copyPath = n === 0 ? base : base.replace(/\)(\.md)?$/, ` ${n + 1})$1`);
    try {
      await saveDraft({
        owner: edit.owner,
        repo: edit.repo,
        path: copyPath,
        branch: edit.branch,
        content: edit.content,
        message: `Offline copy of ${edit.path}`,
      });
      return copyPath;
    } catch (e) {
      if ((e as SaveNoteError).status !== 409) throw e;
    }
  }
  throw new Error("no free name for the offline copy");
}

let running: Promise<FlushReport> | null = null;

/**
 * Send a workspace's queued edits, oldest first.
 *
 * Each one is guarded the way the save that queued it would have been: by the
 * blob (and commit) the text was based on. When GitHub has moved on — someone
 * edited the note elsewhere meanwhile — the queued text is not forced over
 * theirs, and not thrown away either: it is committed as a copy beside the
 * note. Both versions end up on GitHub, and nothing is decided for anybody.
 *
 * One run at a time (in this tab, and across tabs where the browser offers
 * Web Locks), so two triggers do not send the same edit twice.
 */
export function flushOutbox(owner: string, repo: string): Promise<FlushReport> {
  if (running) return running;
  const run = async (): Promise<FlushReport> => {
    const report: FlushReport = { sent: [], copied: [], kept: 0, signedOut: false };
    const edits = await queuedEdits(owner, repo);
    for (let i = 0; i < edits.length; i++) {
      // Read again: an online save from the editor may have carried it since
      // the list was taken, and then there is nothing to send.
      const edit = await queuedEdit(owner, repo, edits[i].path);
      if (!edit) continue;
      try {
        const res = await send(edit);
        if (res.ok) {
          await dropQueuedEdit(owner, repo, edit.path);
          report.sent.push(edit.path);
          continue;
        }
        if (res.status === 409) {
          const copyPath = await sendCopy(edit);
          await dropQueuedEdit(owner, repo, edit.path);
          report.copied.push({ path: edit.path, copyPath });
          continue;
        }
        if (res.status === 401) {
          report.signedOut = true;
          report.kept += edits.length - i;
          break;
        }
        report.kept += 1;
      } catch (e) {
        if (isNetworkFailure(e)) {
          report.kept += edits.length - i;
          break;
        }
        report.kept += 1;
      }
    }
    return report;
  };
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  running = (locks ? locks.request(`axisnote-outbox:${owner}/${repo}`, run) : run()).finally(
    () => {
      running = null;
    },
  );
  return running;
}
