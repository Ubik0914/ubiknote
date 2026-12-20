import { describe, expect, it } from "vitest";

import { GITHUB_WEB_URL } from "@/lib/github/hosts";
import {
  avatarUrl,
  collaboratorsOn,
  decodeEntry,
  editorsOn,
  entryField,
  freshEntries,
  needsRecheck,
  parseReport,
  STALE_AFTER_MS,
  type PresenceEntry,
} from "@/lib/workspace/presence";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

function entry(over: Partial<PresenceEntry>): PresenceEntry {
  return {
    login: "alice",
    client: "client-aaaa",
    path: "notes/plan.md",
    state: "viewing",
    sha: SHA_A,
    at: 1_000_000,
    ...over,
  };
}

describe("parseReport", () => {
  const ok = { client: "client-aaaa", path: "notes/plan.md", state: "editing", sha: SHA_A };

  it("accepts what the client sends", () => {
    expect(parseReport(ok)).toEqual(ok);
    expect(parseReport({ ...ok, sha: null })).toEqual({ ...ok, sha: null });
  });

  it("ignores fields it does not know, including a forged login", () => {
    expect(parseReport({ ...ok, login: "mallory", at: 1 })).toEqual(ok);
  });

  it.each([
    ["no body", null],
    ["short client", { ...ok, client: "abc" }],
    ["odd client characters", { ...ok, client: "client aaaa!" }],
    ["absolute path", { ...ok, path: "/etc/passwd" }],
    ["path escaping", { ...ok, path: "a/../b.md" }],
    ["empty path", { ...ok, path: "" }],
    ["huge path", { ...ok, path: "a".repeat(2000) }],
    ["unknown state", { ...ok, state: "typing" }],
    ["bad sha", { ...ok, sha: "xyz" }],
  ])("refuses %s", (_name, body) => {
    expect(parseReport(body)).toBeNull();
  });
});

describe("decodeEntry / entryField", () => {
  it("round-trips a stored entry", () => {
    const e = entry({});
    expect(decodeEntry(JSON.stringify(e))).toEqual(e);
  });

  it("drops anything that is not an entry", () => {
    expect(decodeEntry("not json")).toBeNull();
    expect(decodeEntry(JSON.stringify({ ...entry({}), login: "" }))).toBeNull();
    expect(decodeEntry(JSON.stringify({ ...entry({}), at: "now" }))).toBeNull();
  });

  it("keys a tab by login and client, case-insensitively on the login", () => {
    expect(entryField("Alice", "c1")).toBe(entryField("alice", "c1"));
    expect(entryField("alice", "c1")).not.toBe(entryField("alice", "c2"));
  });
});

describe("freshEntries", () => {
  it("drops reports older than three heartbeats", () => {
    const now = 2_000_000;
    const fresh = entry({ at: now - 1000 });
    const stale = entry({ client: "client-bbbb", at: now - STALE_AFTER_MS });
    expect(freshEntries([fresh, stale], now)).toEqual([fresh]);
  });
});

describe("collaboratorsOn", () => {
  it("leaves me out, case-insensitively, and other notes too", () => {
    const list = [
      entry({ login: "Me", client: "client-me01" }),
      entry({ login: "bob", client: "client-bob1", path: "other.md" }),
      entry({ login: "carol", client: "client-car1" }),
    ];
    expect(collaboratorsOn(list, "notes/plan.md", { login: "me" }).map((c) => c.login)).toEqual([
      "carol",
    ]);
  });

  it("folds one person's tabs into one, editing if any tab is", () => {
    const list = [
      entry({ login: "bob", client: "client-bob1", state: "viewing", sha: SHA_A, at: 5 }),
      entry({ login: "bob", client: "client-bob2", state: "editing", sha: SHA_B, at: 9 }),
    ];
    const [bob] = collaboratorsOn(list, "notes/plan.md", { login: "me" });
    expect(bob).toEqual({ login: "bob", editing: true, shas: [SHA_A, SHA_B], at: 9 });
  });

  it("puts editors first, then sorts by name", () => {
    const list = [
      entry({ login: "zed", client: "client-zed1", state: "viewing" }),
      entry({ login: "amy", client: "client-amy1", state: "viewing" }),
      entry({ login: "max", client: "client-max1", state: "editing" }),
    ];
    expect(collaboratorsOn(list, "notes/plan.md", { login: "me" }).map((c) => c.login)).toEqual([
      "max",
      "amy",
      "zed",
    ]);
    expect(editorsOn(list, "notes/plan.md", { login: "me" })).toEqual(["max"]);
  });
});

describe("needsRecheck", () => {
  const me = { client: "client-me01", sha: SHA_A };

  it("says nothing while everyone is on my version", () => {
    expect(needsRecheck([entry({ sha: SHA_A })], "notes/plan.md", me, new Set())).toEqual([]);
  });

  it("asks once about a version somebody else holds", () => {
    const list = [entry({ sha: SHA_B }), entry({ client: "client-bbbb", sha: SHA_B })];
    expect(needsRecheck(list, "notes/plan.md", me, new Set())).toEqual([SHA_B]);
    expect(needsRecheck(list, "notes/plan.md", me, new Set([SHA_B]))).toEqual([]);
  });

  it("counts my own other tabs, but not this one", () => {
    const list = [
      entry({ login: "me", client: "client-me02", sha: SHA_B }),
      entry({ login: "me", client: "client-me01", sha: SHA_B }),
    ];
    expect(needsRecheck(list, "notes/plan.md", me, new Set())).toEqual([SHA_B]);
    expect(needsRecheck([list[1]], "notes/plan.md", me, new Set())).toEqual([]);
  });

  it("ignores other notes, drafts, and a tab with no version yet", () => {
    expect(needsRecheck([entry({ path: "x.md", sha: SHA_B })], "notes/plan.md", me, new Set())).toEqual([]);
    expect(needsRecheck([entry({ sha: null })], "notes/plan.md", me, new Set())).toEqual([]);
    expect(needsRecheck([entry({ sha: SHA_B })], "notes/plan.md", { ...me, sha: null }, new Set())).toEqual([]);
  });
});

describe("avatarUrl", () => {
  it("asks GitHub for a double-size image", () => {
    expect(avatarUrl("alice", 24)).toBe(`${GITHUB_WEB_URL}/alice.png?size=48`);
  });
});
