import "server-only";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import fs from "node:fs";
import git from "isomorphic-git";
import http from "isomorphic-git/http/node";

import {
  type BackupFailure,
  backupTagName,
  classifyRemote,
  redact,
} from "@/lib/gitlab-backup/policy";
import type { GitlabProject } from "@/lib/gitlab-backup/project";

/**
 * The copy itself: GitHub's default branch in, GitLab's default branch and a
 * dated tag out.
 *
 * Done with isomorphic-git rather than a git binary, because there is no git
 * binary here and nothing to shell out with. It speaks the same smart-HTTP
 * protocol, so the other end is an ordinary GitLab that cannot tell the
 * difference, and the only thing the token is ever put into is an
 * Authorization header that `onAuth` hands to the transport.
 *
 * Deliberately not `push --mirror`. A mirror deletes on the backup whatever
 * has gone from the source, which is the one thing a backup must not do: a
 * force-push or a deleted branch on GitHub would take the only surviving copy
 * with it. This pushes the default branch forward and adds the day's tag, and
 * removes nothing, ever.
 */

/** Where the work happens. A serverless instance gets `/tmp`, and only `/tmp`. */
const WORK_PREFIX = "axisnote-backup-";

/** Ceilings, so one workspace cannot take the whole instance with it. */
export const LIMITS = {
  /** Checked against GitHub's reported size before anything is fetched. */
  maxRepoKiB: 512 * 1024,
  /** The whole transfer, fetch and push together. */
  maxMillis: 240_000,
} as const;

export type TransferResult =
  | {
      ok: true;
      /** The GitHub commit copied. */
      sourceSha: string;
      /** What the GitLab default branch is at now. */
      backupSha: string;
      /** False when today's tag already existed and was left alone. */
      tagCreated: boolean;
      /** True when GitLab already had this commit and nothing was sent. */
      alreadyCurrent: boolean;
    }
  | { ok: false; reason: BackupFailure; detail: string };

type Options = {
  /** `https://github.com/owner/repo.git`, fetched with the App's token. */
  sourceGitUrl: string;
  sourceToken: string;
  project: GitlabProject;
  gitlabToken: string;
  /** Branch to copy. GitHub's default branch. */
  branch: string;
  /** JST day, for the tag. */
  day: string;
  /** Overridable so a test does not have to wait four minutes. */
  limits?: Partial<typeof LIMITS>;
  now?: () => number;
};

/** Both halves of a Basic credential, which is how GitLab takes a PAT. */
function auth(token: string) {
  return () => ({ username: "oauth2", password: token });
}

/** Anything thrown by the transport, reduced to a reason and a safe message. */
function classifyThrown(error: unknown, secrets: string[]): {
  reason: BackupFailure;
  detail: string;
} {
  const raw = error instanceof Error ? error.message : String(error);
  const detail = redact(raw, secrets);
  const status =
    error && typeof error === "object" && "data" in error
      ? (error as { data?: { statusCode?: number } }).data?.statusCode
      : undefined;
  if (status === 401 || /401|authentication|unauthorized/i.test(raw)) {
    return { reason: "gitlab-token-rejected", detail };
  }
  if (status === 403) return { reason: "gitlab-token-rejected", detail };
  if (status === 404 || /not found|repository not found/i.test(raw)) {
    return { reason: "gitlab-project-unavailable", detail };
  }
  if (/not a (simple )?fast.?forward|non-fast-forward|rejected/i.test(raw)) {
    return { reason: "gitlab-diverged", detail };
  }
  return { reason: "unknown", detail };
}

/**
 * Copy one day's state across.
 *
 * The shape of a run: fetch the source branch into a scratch repository, ask
 * GitLab what it already has, decide whether that is something we may push on
 * top of, push, then add the tag. The divergence check happens *before* the
 * push rather than being inferred from a rejection, so the reason the user
 * sees is the real one and not whatever the far end chose to say.
 */
export async function runTransfer(options: Options): Promise<TransferResult> {
  const limits = { ...LIMITS, ...options.limits };
  const now = options.now ?? (() => Date.now());
  const started = now();
  const secrets = [options.gitlabToken, options.sourceToken];
  const dir = await mkdtemp(join(tmpdir(), WORK_PREFIX));

  const spent = () => now() - started;
  const outOfTime = () => spent() > limits.maxMillis;

  try {
    // 1. The source, at the branch being copied. The whole history, not a
    //    shallow slice: a shallow fetch stops at a commit whose parent is
    //    missing, and a pack built from that cannot be completed by whatever
    //    receives it — git calls that "missing necessary objects", GitLab
    //    calls it "unpacker error", and either way the backup stays empty.
    //    Measured, not assumed: depth 3 of a 12-commit repository pushed to an
    //    empty one leaves it with no refs at all; the same push without a
    //    depth lands. One branch of a notes vault is small enough that the
    //    full history is the cheaper thing to be correct about.
    await git.init({ fs, dir, defaultBranch: options.branch });
    await git.addRemote({ fs, dir, remote: "source", url: options.sourceGitUrl });
    await git.fetch({
      fs,
      http,
      dir,
      remote: "source",
      ref: options.branch,
      singleBranch: true,
      tags: false,
      onAuth: auth(options.sourceToken),
    });
    if (outOfTime()) {
      return { ok: false, reason: "timed-out", detail: `fetch exceeded ${limits.maxMillis}ms` };
    }

    const sourceSha = await git.resolveRef({
      fs,
      dir,
      ref: `refs/remotes/source/${options.branch}`,
    });

    // 2. What the backup already holds. `listServerRefs` is one round trip and
    //    needs no objects, so a diverged backup costs a request, not a clone.
    const remoteRefs = await git.listServerRefs({
      http,
      url: options.project.gitUrl,
      prefix: "refs/",
      onAuth: auth(options.gitlabToken),
    });
    const backupHead = remoteRefs.find(
      (r) => r.ref === `refs/heads/${options.branch}`,
    )?.oid;
    const tagRef = `refs/tags/${backupTagName(options.day)}`;
    const tagExists = remoteRefs.some((r) => r.ref === tagRef);

    // 3. May we push on top of it? Fetch just the backup head to answer,
    //    since "is it an ancestor" is a question about objects.
    let shape: ReturnType<typeof classifyRemote> = "empty";
    if (backupHead) {
      if (backupHead === sourceSha) {
        shape = "identical";
      } else {
        await git.addRemote({ fs, dir, remote: "backup", url: options.project.gitUrl });
        try {
          await git.fetch({
            fs,
            http,
            dir,
            remote: "backup",
            ref: options.branch,
            singleBranch: true,
            tags: false,
            onAuth: auth(options.gitlabToken),
          });
          const isAncestor = await git.isDescendent({
            fs,
            dir,
            oid: sourceSha,
            ancestor: backupHead,
            depth: -1,
          });
          shape = classifyRemote({
            hasCommits: true,
            identical: false,
            backupIsAncestorOfSource: isAncestor,
          });
        } catch {
          // The backup's head is not reachable from the source's history, or
          // could not be fetched to find out. Treat it as diverged: the safe
          // answer, since the alternative is overwriting.
          shape = "diverged";
        }
      }
    }

    if (shape === "diverged") {
      return {
        ok: false,
        reason: "gitlab-diverged",
        detail: "the backup has commits the source does not",
      };
    }

    // 4. Push, unless there is nothing to send.
    if (shape !== "identical") {
      await git.push({
        fs,
        http,
        dir,
        url: options.project.gitUrl,
        ref: sourceSha,
        remoteRef: `refs/heads/${options.branch}`,
        force: false,
        onAuth: auth(options.gitlabToken),
      });
    }
    if (outOfTime()) {
      return { ok: false, reason: "timed-out", detail: `push exceeded ${limits.maxMillis}ms` };
    }

    // 5. The day's tag, once. An existing one is left exactly as it is: that
    //    is what makes yesterday's tag still mean yesterday.
    let tagCreated = false;
    if (!tagExists) {
      await git.push({
        fs,
        http,
        dir,
        url: options.project.gitUrl,
        ref: sourceSha,
        remoteRef: tagRef,
        force: false,
        onAuth: auth(options.gitlabToken),
      });
      tagCreated = true;
    }

    return {
      ok: true,
      sourceSha,
      backupSha: sourceSha,
      tagCreated,
      alreadyCurrent: shape === "identical",
    };
  } catch (error) {
    return { ok: false, ...classifyThrown(error, secrets) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Refuse a repository too big to carry, before a byte is fetched. */
export function withinSizeLimit(repoSizeKiB: number, limits = LIMITS): boolean {
  return repoSizeKiB <= limits.maxRepoKiB;
}
