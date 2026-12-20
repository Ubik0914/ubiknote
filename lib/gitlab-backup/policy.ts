/**
 * The rules of the GitLab 退避コピー, with no I/O in them.
 *
 * Everything here is a decision the feature has to make the same way wherever
 * the transfer eventually runs: which day it is in JST, whether today's copy is
 * already done, what the day's tag is called, what a failure means, and which
 * side is the 正本 right now. Keeping them here means they can be proved before
 * any infrastructure exists, and that the runtime — whatever it turns out to be
 * — cannot quietly disagree with the screen about any of it.
 *
 * GitHub is the only 正本. GitLab holds a copy and never becomes the place
 * notes are read or written from — so there is no promotion step, no second
 * writable side, and no mode this can get stuck in. If GitHub goes away, the
 * copy is a Git repository the user opens wherever they like; the app does
 * not need to change mode for that to work.
 *
 * What survives from that thinking is `classifyRemote`: a copy that has
 * commits of its own is never overwritten. That is not about which side is
 * 正本 — it is about not destroying something somebody put there.
 */

/** Why a run did not happen, or did not finish. */
export type BackupFailure =
  /** The GitHub App was uninstalled or lost access to the repository. */
  | "github-unauthorized"
  /** GitHub answered, but not for this account — suspended or deleted. */
  | "github-account-unavailable"
  /** The GitLab token was revoked, expired, or never had Code: Push. */
  | "gitlab-token-rejected"
  /** The GitLab project is gone, or the token cannot see it. */
  | "gitlab-project-unavailable"
  /** The GitLab copy has commits that GitHub does not. Never overwritten. */
  | "gitlab-diverged"
  /** The repository is larger than the transfer is allowed to carry. */
  | "too-large"
  /** The notes repository is public now, so the stored token is readable. */
  | "repo-went-public"
  /** The transfer ran out of its time budget. */
  | "timed-out"
  /** Anything else. The message is redacted before it is kept. */
  | "unknown";

/** What the settings screen shows about the last attempt. */
export type BackupState = {
  enabled: boolean;
  /** ISO 8601, UTC. Absent until a copy has succeeded once. */
  lastSuccessAt?: string;
  /** The GitHub commit the last successful copy was made from. */
  lastSourceSha?: string;
  /** The GitLab commit that copy produced. */
  lastBackupSha?: string;
  /** JST day of the last successful copy, as `YYYY-MM-DD`. */
  lastSuccessDay?: string;
  /** Redacted. Never a token, never an Authorization header. */
  lastFailure?: { reason: BackupFailure; detail: string; at: string };
};

/** Why a run was or was not started, for the screen and for the audit line. */
export type RunDecision =
  | { run: true }
  | {
      run: false;
      reason:
        | "disabled"
        | "not-github-backed"
        | "already-done-today"
        | "blocked";
    };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The calendar day in JST, as `YYYY-MM-DD`.
 *
 * JST rather than the viewer's clock, and rather than UTC: "one copy a day"
 * has to mean the same day to a user in Osaka whichever device they open, and
 * a UTC day would roll over at 09:00 local — in the middle of a working
 * morning, so two copies would land before lunch and none after dinner.
 *
 * Computed by shifting the instant, not by formatting in a locale: JST has no
 * daylight saving and has been UTC+9 throughout, so the offset is a constant
 * and this stays correct without a timezone database.
 */
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function jstDay(at: Date): string {
  return new Date(at.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * The day's tag. Immutable by contract: a tag that already exists is left
 * alone, so yesterday's copy still points at yesterday's tree even if the
 * branch has moved on. That is the whole value of keeping tags at all.
 */
export function backupTagName(day: string): string {
  if (!DAY.test(day)) throw new Error("backupTagName: expected YYYY-MM-DD");
  return `axisnote-backup/${day}`;
}

/**
 * Whether to start a copy now.
 *
 * The de-duplication key is (JST day, repository id, default-branch SHA). The
 * SHA is in it because the day alone would skip a copy after the morning's
 * writes, and the day is in it because the SHA alone would copy again every
 * time anything is committed — this is a daily backup, not a mirror.
 */
export function decideRun(input: {
  state: BackupState;
  /** False for the local workspace, which has no GitHub repository to copy. */
  githubBacked: boolean;
  /** Head of the default branch, as GitHub reports it right now. */
  headSha: string;
  now: Date;
  /** False when the deployment is missing a prerequisite. */
  capable: boolean;
}): RunDecision {
  if (!input.capable) return { run: false, reason: "blocked" };
  if (!input.state.enabled) return { run: false, reason: "disabled" };
  if (!input.githubBacked) return { run: false, reason: "not-github-backed" };
  const today = jstDay(input.now);
  if (
    input.state.lastSuccessDay === today &&
    input.state.lastSourceSha === input.headSha
  ) {
    return { run: false, reason: "already-done-today" };
  }
  return { run: true };
}

/**
 * What the GitLab side looks like before anything is pushed.
 *
 * `ahead` means GitLab holds commits that GitHub does not — someone pushed to
 * the backup, or promoted it and kept writing. A backup copy is allowed to be
 * behind and is allowed to be identical; it is never allowed to be rewritten,
 * so this is the one shape that stops the run.
 */
export function classifyRemote(input: {
  /** True when the GitLab head is reachable from the GitHub head. */
  backupIsAncestorOfSource: boolean;
  /** True when both sides are at the same commit. */
  identical: boolean;
  /** False when the backup project has no commits yet. */
  hasCommits: boolean;
}): "empty" | "identical" | "behind" | "diverged" {
  if (!input.hasCommits) return "empty";
  if (input.identical) return "identical";
  return input.backupIsAncestorOfSource ? "behind" : "diverged";
}

/** HTTP status from GitHub → what the user is told. */
export function classifyGithubFailure(status: number): BackupFailure {
  if (status === 401) return "github-unauthorized";
  if (status === 403) return "github-unauthorized";
  if (status === 404) return "github-account-unavailable";
  return "unknown";
}

/** HTTP status from GitLab → what the user is told. */
export function classifyGitlabFailure(status: number): BackupFailure {
  if (status === 401) return "gitlab-token-rejected";
  if (status === 403) return "gitlab-token-rejected";
  if (status === 404) return "gitlab-project-unavailable";
  return "unknown";
}

/**
 * Strip anything that must never be stored or shown.
 *
 * Belt and braces rather than a single rule: the token is removed by value
 * where it is known, and anything *shaped* like a credential is removed
 * whether or not it was the one we hold — a git transport error can quote a
 * URL, a header, or another token entirely, and the failure reason is written
 * to a settings field and an audit line.
 */
export function redact(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 8) out = out.split(secret).join("[redacted]");
  }
  return out
    // Credentials in a URL: https://user:token@host/…
    .replace(/(https?:\/\/)[^/\s@]*:[^/\s@]*@/gi, "$1[redacted]@")
    // Authorization / PRIVATE-TOKEN / Job-Token headers. To the end of the
    // line, not to the next space: `Bearer <token>` is two words and the
    // second one is the secret.
    .replace(
      /\b(authorization|private-token|job-token|x-gitlab-token)\b\s*[:=].*$/gim,
      "$1: [redacted]",
    )
    // GitLab's own token prefixes, whatever the surrounding text.
    .replace(/\bgl(pat|ptt|soat|dt|rt|cbt|ft)-[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[redacted]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[redacted]");
}

/**
 * The op-specific half of the audit line. The shape is the guarantee: there is
 * no field here a token could be put in, so no later edit can leak one by
 * accident. The common half (user, repo, ip) is added by the caller.
 */
export function auditFields(input: {
  ok: boolean;
  gitlabProjectId: string;
  sourceSha?: string;
  backupSha?: string;
}): {
  op: "gitlab-backup";
  ok: boolean;
  gitlab_project: string;
  source_sha: string | null;
  backup_sha: string | null;
} {
  return {
    op: "gitlab-backup",
    ok: input.ok,
    gitlab_project: input.gitlabProjectId,
    source_sha: input.sourceSha ?? null,
    backup_sha: input.backupSha ?? null,
  };
}
