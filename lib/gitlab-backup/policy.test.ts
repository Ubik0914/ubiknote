import { describe, expect, it } from "vitest";

import {
  type BackupState,
  auditFields,
  backupTagName,
  classifyGithubFailure,
  classifyGitlabFailure,
  classifyRemote,
  decideRun,
  jstDay,
  redact,
} from "@/lib/gitlab-backup/policy";

const base: BackupState = { enabled: true };

describe("jstDay", () => {
  it("is the calendar day in Tokyo, not in UTC", () => {
    // 2026-10-15 23:00 UTC is already the 16th in Tokyo.
    expect(jstDay(new Date("2026-10-15T23:00:00Z"))).toBe("2026-10-16");
    expect(jstDay(new Date("2026-10-15T14:59:59Z"))).toBe("2026-10-15");
    expect(jstDay(new Date("2026-10-15T15:00:00Z"))).toBe("2026-10-16");
  });

  it("rolls over at midnight JST, not in the middle of the morning", () => {
    // The reason for JST at all: a UTC day would turn over at 09:00 local.
    expect(jstDay(new Date("2026-10-16T00:00:00+09:00"))).toBe("2026-10-16");
    expect(jstDay(new Date("2026-10-15T23:59:59+09:00"))).toBe("2026-10-15");
  });
});

describe("backupTagName", () => {
  it("names the day's tag", () => {
    expect(backupTagName("2026-10-16")).toBe("axisnote-backup/2026-10-16");
  });

  it("refuses anything that is not a day", () => {
    expect(() => backupTagName("2026-10")).toThrow();
    expect(() => backupTagName("")).toThrow();
  });
});

describe("decideRun", () => {
  const run = (over: Partial<Parameters<typeof decideRun>[0]> = {}) =>
    decideRun({
      state: base,
      githubBacked: true,
      headSha: "aaa",
      now: new Date("2026-10-16T01:00:00Z"),
      capable: true,
      ...over,
    });

  it("runs on the first access of the day", () => {
    expect(run()).toEqual({ run: true });
  });

  it("does not run twice for the same day and the same commit", () => {
    const state = { ...base, lastSuccessDay: "2026-10-16", lastSourceSha: "aaa" };
    expect(run({ state })).toEqual({ run: false, reason: "already-done-today" });
  });

  it("runs again when the day's commit has moved on", () => {
    // Otherwise the morning's writes would never reach a backup.
    const state = { ...base, lastSuccessDay: "2026-10-16", lastSourceSha: "old" };
    expect(run({ state })).toEqual({ run: true });
  });

  it("runs again the next day at the same commit", () => {
    const state = { ...base, lastSuccessDay: "2026-10-15", lastSourceSha: "aaa" };
    expect(run({ state })).toEqual({ run: true });
  });

  it("does nothing when the deployment cannot run it", () => {
    expect(run({ capable: false })).toEqual({ run: false, reason: "blocked" });
  });

  it("does nothing when it is off", () => {
    expect(run({ state: { ...base, enabled: false } })).toEqual({
      run: false,
      reason: "disabled",
    });
  });

  it("does nothing for a workspace with no GitHub repository", () => {
    expect(run({ githubBacked: false })).toEqual({
      run: false,
      reason: "not-github-backed",
    });
  });

  it("checks capability before anything else it could report", () => {
    expect(run({ capable: false, state: { ...base, enabled: false } })).toEqual({
      run: false,
      reason: "blocked",
    });
  });
});

describe("classifyRemote", () => {
  const call = (o: Partial<Parameters<typeof classifyRemote>[0]>) =>
    classifyRemote({
      hasCommits: true,
      identical: false,
      backupIsAncestorOfSource: true,
      ...o,
    });

  it("knows an untouched backup project", () => {
    expect(call({ hasCommits: false })).toBe("empty");
  });

  it("knows there is nothing to do", () => {
    expect(call({ identical: true })).toBe("identical");
  });

  it("allows the backup to be behind", () => {
    expect(call({ backupIsAncestorOfSource: true })).toBe("behind");
  });

  it("calls anything else diverged, which is what stops the run", () => {
    expect(call({ backupIsAncestorOfSource: false })).toBe("diverged");
  });
});

describe("failure classification", () => {
  it("tells apart losing GitHub access from losing the account", () => {
    expect(classifyGithubFailure(401)).toBe("github-unauthorized");
    expect(classifyGithubFailure(403)).toBe("github-unauthorized");
    expect(classifyGithubFailure(404)).toBe("github-account-unavailable");
    expect(classifyGithubFailure(500)).toBe("unknown");
  });

  it("tells apart a dead token from a missing project", () => {
    expect(classifyGitlabFailure(401)).toBe("gitlab-token-rejected");
    expect(classifyGitlabFailure(403)).toBe("gitlab-token-rejected");
    expect(classifyGitlabFailure(404)).toBe("gitlab-project-unavailable");
    expect(classifyGitlabFailure(502)).toBe("unknown");
  });
});

describe("redact", () => {
  it("removes the token we hold, wherever it appears", () => {
    const token = "glpat-ABCDEFGHIJKLMNOPQRST";
    expect(redact(`fatal: auth failed for ${token}`, [token])).not.toContain(token);
  });

  it("removes credentials embedded in a URL", () => {
    const out = redact("remote: https://oauth2:glpat-SECRETVALUE1234@gitlab.com/x/y.git");
    expect(out).not.toContain("glpat-SECRETVALUE1234");
    expect(out).toContain("https://[redacted]@gitlab.com/x/y.git");
  });

  it("removes an Authorization header whichever way it is written", () => {
    expect(redact("Authorization: Bearer abc.def.ghi")).toBe("Authorization: [redacted]");
    expect(redact("PRIVATE-TOKEN=glpat-AAAAAAAAAAAAAAAAAAAA")).toBe(
      "PRIVATE-TOKEN: [redacted]",
    );
  });

  it("removes a token shaped like one even when it is not ours", () => {
    // A transport error can quote somebody else's credential.
    expect(redact("saw glpat-ZZZZZZZZZZZZZZZZZZZZ in the log")).toBe(
      "saw [redacted] in the log",
    );
    expect(redact("ghp_0123456789012345678901234567890123")).toBe("[redacted]");
    expect(redact("github_pat_11ABCDEFG0123456789_abcdefg")).toBe("[redacted]");
  });

  it("leaves an ordinary message alone", () => {
    const msg = "fatal: repository 'https://gitlab.com/me/notes.git' not found";
    expect(redact(msg)).toBe(msg);
  });

  it("ignores a secret too short to be one, rather than redacting everything", () => {
    expect(redact("the quick brown fox", ["the"])).toBe("the quick brown fox");
  });
});

describe("auditFields", () => {
  it("records the outcome and the identifiers, and nothing else", () => {
    const fields = auditFields({
      ok: true,
      gitlabProjectId: "gitlab.com/me/notes-backup",
      sourceSha: "aaa",
      backupSha: "bbb",
    });
    expect(fields).toEqual({
      op: "gitlab-backup",
      ok: true,
      gitlab_project: "gitlab.com/me/notes-backup",
      source_sha: "aaa",
      backup_sha: "bbb",
    });
  });

  it("has no field a token could be put in", () => {
    // The shape is the guarantee: a later edit cannot leak one by accident.
    const fields = auditFields({ ok: false, gitlabProjectId: "gitlab.com/me/x" });
    expect(Object.keys(fields).sort()).toEqual([
      "backup_sha",
      "gitlab_project",
      "ok",
      "op",
      "source_sha",
    ]);
    expect(fields.source_sha).toBeNull();
    expect(fields.backup_sha).toBeNull();
  });
});
