import "server-only";

import { cookies } from "next/headers";

import { openRaw, sealRaw } from "@/lib/auth/sealed";
import { GithubError } from "@/lib/github/client";
import { deleteFile, getFileWithSha, putFileContent } from "@/lib/github/file";
import type { BackupState } from "@/lib/gitlab-backup/policy";
import { type GitlabProject, parseGitlabProject } from "@/lib/gitlab-backup/project";
import { configPath } from "@/lib/workspace/config-dir";

/**
 * Where the GitLab registration lives: in the workspace itself, under
 * `.workspace-md/gitlab-backup.json`, with the token sealed.
 *
 * It used to be an encrypted cookie. That kept the ciphertext out of Git
 * entirely, which is the safer shape — but a cookie is one browser. Register
 * on a laptop and the phone has no backup at all, silently, which for a
 * feature whose whole job is "there is a copy somewhere" is the wrong way to
 * fail. The workspace is the one thing every device already shares, so that is
 * where it goes.
 *
 * What that costs, written here because the screen and the docs say it too:
 *
 * - **Git history is permanent.** Deleting the file does not take the
 *   ciphertext out of the history, and nothing can. Revoking a stored token
 *   means rotating it at GitLab; `clearRegistration` only stops this app from
 *   using it.
 * - **A key leak would be retroactive.** The seal is AES-256-GCM under
 *   `AUTH_SECRET`; if that ever leaked, every blob in the history opens, not
 *   only the current one.
 * - **So a public repository is refused outright** (`setRegistration` answers
 *   `public-repo`), and one that *becomes* public later stops the copy rather
 *   than carrying on — see `repo-went-public` in the route.
 *
 * The run state — when it last worked, which SHAs, what failed — stays in a
 * cookie. It is per-device and worth nothing to anyone else, and keeping it
 * out of the repository avoids a feedback loop: a commit per run would move
 * the head, and the head SHA is half of the "already done today" key.
 */

/** The registration, in the workspace's own config directory. */
export const CREDENTIAL_PATH = configPath("gitlab-backup.json");

// The cookie keeps the name it was first given (the app was Websidian then):
// renaming it would sign every registered backup out.
const COOKIE_NAME = "websidian-gitlab-backup";
const PURPOSE = "gitlab-backup";

/** Same 180 days the Agent key gets, and for the same reason. */
const MAX_AGE_SECONDS = 60 * 60 * 24 * 180;

/** How many workspaces one browser keeps run state for. */
export const MAX_WORKSPACES = 8;

/** Everything needed to read and write one workspace's default branch. */
export type RepoRef = {
  /** The user's GitHub token, already checked against the installation. */
  token: string;
  owner: string;
  repo: string;
  /** The default branch — a registration is not a per-branch thing. */
  branch: string;
};

/** The file's shape. The project is not a secret; the token is. */
type StoredFile = {
  v: 1;
  /** The project URL as it was entered, re-parsed on every read. */
  project: string;
  /** Sealed with AES-256-GCM under AUTH_SECRET and this purpose. */
  token: string;
  enabled: boolean;
};

/** What a caller may see. Deliberately no token field at all. */
export type BackupRegistration = {
  project: GitlabProject;
  state: BackupState;
};

// ── the workspace file ──────────────────────────────────────────────────────

function parseStored(text: string): StoredFile | null {
  try {
    const parsed = JSON.parse(text) as StoredFile;
    if (!parsed || parsed.v !== 1) return null;
    if (typeof parsed.project !== "string" || typeof parsed.token !== "string") {
      return null;
    }
    return { ...parsed, enabled: parsed.enabled !== false };
  } catch {
    return null;
  }
}

async function readStored(
  ref: RepoRef,
): Promise<{ file: StoredFile; sha: string } | null> {
  try {
    const { content, sha } = await getFileWithSha(
      ref.token,
      ref.owner,
      ref.repo,
      CREDENTIAL_PATH,
      ref.branch,
    );
    const file = parseStored(content);
    return file ? { file, sha } : null;
  } catch (error) {
    // "Not registered" is the ordinary answer here, not a fault. Anything
    // else — a revoked install, a rate limit — is not worth throwing over
    // either: the screen says "not registered" and the next request says why.
    if (error instanceof GithubError && error.status === 404) return null;
    return null;
  }
}

async function writeStored(
  ref: RepoRef,
  file: StoredFile,
  sha: string | null,
  message: string,
): Promise<boolean> {
  try {
    await putFileContent(
      ref.token,
      ref.owner,
      ref.repo,
      CREDENTIAL_PATH,
      `${JSON.stringify(file, null, 2)}\n`,
      message,
      ref.branch,
      sha,
    );
    return true;
  } catch {
    return false;
  }
}

// ── the registration ────────────────────────────────────────────────────────

/**
 * Register or replace a workspace's backup target.
 *
 * `repoIsPrivate` is not advisory. A public repository publishes the
 * ciphertext to everyone, for good, and no later key rotation takes that back.
 */
export async function setRegistration(
  ref: RepoRef,
  repoIsPrivate: boolean,
  projectUrl: string,
  token: string,
  repoId: number,
): Promise<{ ok: true } | { ok: false; problem: string }> {
  const parsed = parseGitlabProject(projectUrl);
  if (!parsed.ok) return { ok: false, problem: parsed.problem };
  if (!token.trim()) return { ok: false, problem: "empty-token" };
  if (!repoIsPrivate) return { ok: false, problem: "public-repo" };

  const current = await readStored(ref);
  const written = await writeStored(
    ref,
    {
      v: 1,
      project: projectUrl.trim(),
      token: sealRaw(token.trim(), PURPOSE),
      // Re-registering keeps the on/off state; a fresh one starts on.
      enabled: current?.file.enabled ?? true,
    },
    current?.sha ?? null,
    current ? "Update the GitLab backup copy" : "Set up the GitLab backup copy",
  );
  if (!written) return { ok: false, problem: "write-failed" };

  // A new token is an attempt to fix the old complaint, so the complaint goes.
  await recordRun(repoId, { lastFailure: undefined });
  return { ok: true };
}

/**
 * Forget the registration.
 *
 * This stops the app using the token. It does **not** unpublish it: the
 * ciphertext stays in the repository's history. Rotating the token at GitLab
 * is the only thing that actually revokes it, which is what the screen says.
 */
export async function clearRegistration(ref: RepoRef, repoId: number): Promise<void> {
  const current = await readStored(ref);
  if (current) {
    try {
      await deleteFile(
        ref.token,
        ref.owner,
        ref.repo,
        CREDENTIAL_PATH,
        current.sha,
        "Remove the GitLab backup copy",
        ref.branch,
      );
    } catch {
      // Best effort: the screen reloads either way and will show it is still
      // there, which is more honest than reporting a removal that did not land.
    }
  }
  await clearState(repoId);
}

/** On/off without re-entering the token. */
export async function setEnabled(ref: RepoRef, enabled: boolean): Promise<boolean> {
  const current = await readStored(ref);
  if (!current) return false;
  return writeStored(
    ref,
    { ...current.file, enabled },
    current.sha,
    enabled ? "Enable the GitLab backup copy" : "Disable the GitLab backup copy",
  );
}

/** What the settings screen renders. Never includes the token. */
export async function getRegistration(
  ref: RepoRef,
  repoId: number,
): Promise<BackupRegistration | null> {
  const current = await readStored(ref);
  if (!current) return null;
  const parsed = parseGitlabProject(current.file.project);
  if (!parsed.ok) return null;
  return {
    project: parsed.project,
    state: { ...(await readState(repoId)), enabled: current.file.enabled },
  };
}

/**
 * The token, for the one caller that has to have it: the transfer.
 *
 * Separate from `getRegistration` on purpose — a function that hands back a
 * secret should have to be asked for by name, so a reviewer can see every
 * place that asks.
 */
export async function getTransferCredentials(
  ref: RepoRef,
  repoId: number,
): Promise<{ project: GitlabProject; token: string; state: BackupState } | null> {
  const current = await readStored(ref);
  if (!current) return null;
  const parsed = parseGitlabProject(current.file.project);
  if (!parsed.ok) return null;
  const token = openRaw(current.file.token, PURPOSE);
  if (!token) return null;
  return {
    project: parsed.project,
    token,
    state: { ...(await readState(repoId)), enabled: current.file.enabled },
  };
}

// ── the run state, per device ───────────────────────────────────────────────

/** What one workspace's last runs looked like, on this browser. */
type StateEntry = { at: number; state: Omit<BackupState, "enabled"> };

/** v2 holds no token: that moved into the workspace. A v1 cookie is dropped. */
type StatePayload = { v: 2; w: Record<string, StateEntry> };

function key(repoId: number): string {
  return String(repoId);
}

async function readPayload(): Promise<StatePayload> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return { v: 2, w: {} };
  const opened = openRaw(raw, PURPOSE);
  if (!opened) return { v: 2, w: {} };
  try {
    const parsed = JSON.parse(opened) as StatePayload;
    if (!parsed || parsed.v !== 2 || typeof parsed.w !== "object") {
      return { v: 2, w: {} };
    }
    return parsed;
  } catch {
    return { v: 2, w: {} };
  }
}

async function writePayload(payload: StatePayload): Promise<void> {
  // Oldest out first, so the workspace someone is actually using survives.
  const entries = Object.entries(payload.w).sort((a, b) => b[1].at - a[1].at);
  const kept = Object.fromEntries(entries.slice(0, MAX_WORKSPACES));
  const store = await cookies();
  if (Object.keys(kept).length === 0) {
    store.delete(COOKIE_NAME);
    return;
  }
  store.set(COOKIE_NAME, sealRaw(JSON.stringify({ v: 2, w: kept }), PURPOSE), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

async function readState(repoId: number): Promise<Omit<BackupState, "enabled">> {
  const payload = await readPayload();
  return payload.w[key(repoId)]?.state ?? {};
}

async function clearState(repoId: number): Promise<void> {
  const payload = await readPayload();
  delete payload.w[key(repoId)];
  await writePayload(payload);
}

/** Record the outcome of a run, so the screen can show it next time. */
export async function recordRun(
  repoId: number,
  patch: Partial<BackupState>,
  now = Date.now(),
): Promise<void> {
  const payload = await readPayload();
  const previous = payload.w[key(repoId)]?.state ?? {};
  // `enabled` lives in the workspace file, where every device reads it; a run
  // has no business writing a copy of it here that could drift.
  const rest = { ...patch };
  delete rest.enabled;
  payload.w[key(repoId)] = { at: now, state: { ...previous, ...rest } };
  await writePayload(payload);
}
