import { describe, expect, it } from "vitest";

import { parseGitlabProject, projectWebUrl } from "@/lib/gitlab-backup/project";

const ok = (input: string) => {
  const parsed = parseGitlabProject(input);
  if (!parsed.ok) throw new Error(`expected ok, got ${parsed.problem}`);
  return parsed.project;
};
const problem = (input: string) => {
  const parsed = parseGitlabProject(input);
  return parsed.ok ? null : parsed.problem;
};

describe("parseGitlabProject", () => {
  it("takes the ordinary project URL", () => {
    expect(ok("https://gitlab.com/me/notes-backup")).toEqual({
      origin: "https://gitlab.com",
      path: "me/notes-backup",
      projectId: "gitlab.com/me/notes-backup",
      gitUrl: "https://gitlab.com/me/notes-backup.git",
    });
  });

  it("takes the same project however it was copied", () => {
    const forms = [
      "https://gitlab.com/me/notes-backup/",
      "https://gitlab.com/me/notes-backup.git",
      "  https://gitlab.com/me/notes-backup  ",
      "https://gitlab.com/me/notes-backup?ref_type=heads",
      "https://gitlab.com/me/notes-backup#readme",
    ];
    for (const form of forms) {
      expect(ok(form).gitUrl).toBe("https://gitlab.com/me/notes-backup.git");
    }
  });

  it("keeps subgroups, which are part of the path", () => {
    expect(ok("https://gitlab.com/org/team/notes").path).toBe("org/team/notes");
  });

  it("distinguishes two instances holding the same path", () => {
    expect(ok("https://gitlab.example.co.jp/me/notes").projectId).toBe(
      "gitlab.example.co.jp/me/notes",
    );
  });

  it("refuses a URL carrying credentials instead of stripping them", () => {
    // Half of GitLab's own documentation shows this form. Accepting it would
    // write a token into a settings field and an audit line.
    expect(problem("https://oauth2:glpat-SECRET@gitlab.com/me/notes")).toBe(
      "credentials-in-url",
    );
    expect(problem("https://glpat-SECRET@gitlab.com/me/notes")).toBe("credentials-in-url");
  });

  it("refuses plain http off the machine, since the token rides every request", () => {
    expect(problem("http://gitlab.com/me/notes")).toBe("insecure-scheme");
    expect(problem("ssh://git@gitlab.com/me/notes")).toBe("insecure-scheme");
    expect(problem("git@gitlab.com:me/notes.git")).toBe("not-a-url");
  });

  it("allows loopback over http, which has no certificate to offer", () => {
    expect(ok("http://127.0.0.1:7788/backup/notes").gitUrl).toBe(
      "http://127.0.0.1:7788/backup/notes.git",
    );
    expect(ok("http://localhost:7788/backup/notes").path).toBe("backup/notes");
  });

  it("refuses an instance root, which is not a project", () => {
    expect(problem("https://gitlab.com")).toBe("no-project-path");
    expect(problem("https://gitlab.com/me")).toBe("no-project-path");
  });

  it("refuses what is not a URL at all", () => {
    expect(problem("")).toBe("empty");
    expect(problem("   ")).toBe("empty");
    expect(problem("me/notes-backup")).toBe("not-a-url");
  });

  it("links to the project's page, not to the Git URL it is fetched over", () => {
    expect(projectWebUrl(ok("https://gitlab.com/me/notes-backup"))).toBe(
      "https://gitlab.com/me/notes-backup",
    );
    // Whatever was pasted has been through the parser first, so the link
    // carries no .git, no query and no fragment.
    expect(projectWebUrl(ok("https://gitlab.com/me/notes-backup.git?x=1#y"))).toBe(
      "https://gitlab.com/me/notes-backup",
    );
    expect(projectWebUrl(ok("https://gitlab.com/group/sub/notes/"))).toBe(
      "https://gitlab.com/group/sub/notes",
    );
  });
});
