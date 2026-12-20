import { describe, expect, it } from "vitest";

import { colorFor, leaderOf, parseCollabRequest } from "@/lib/workspace/collab";

const SHA = "c".repeat(40);
const ok = { client: "client-abc123", path: "a/b.md", sha: SHA, since: -1 };

describe("parseCollabRequest", () => {
  it("takes a well-formed poll", () => {
    expect(parseCollabRequest({ ...ok, update: "AQID", awareness: "AA==" })).toEqual({
      ...ok,
      update: "AQID",
      awareness: "AA==",
    });
  });

  it("refuses what a client of this app never sends", () => {
    expect(parseCollabRequest({ ...ok, client: "x" })).toBeNull();
    expect(parseCollabRequest({ ...ok, path: "../etc/passwd" })).toBeNull();
    expect(parseCollabRequest({ ...ok, sha: "nope" })).toBeNull();
    expect(parseCollabRequest({ ...ok, since: 1.5 })).toBeNull();
    expect(parseCollabRequest({ ...ok, update: "not base64!" })).toBeNull();
    expect(parseCollabRequest({ ...ok, awareness: "A".repeat(10_000) })).toBeNull();
    expect(parseCollabRequest({ ...ok, committed: { sha: "x" } })).toBeNull();
  });

  it("keeps a commit report", () => {
    expect(parseCollabRequest({ ...ok, committed: { sha: SHA, body: "hi" } })?.committed).toEqual({
      sha: SHA,
      body: "hi",
    });
  });
});

describe("leaderOf", () => {
  it("is the editing tab with the lowest id", () => {
    expect(
      leaderOf([
        { id: 9, login: "a", editing: true },
        { id: 3, login: "b", editing: false },
        { id: 5, login: "c", editing: true },
      ]),
    ).toBe(5);
  });

  it("is nobody when nobody is editing", () => {
    expect(leaderOf([{ id: 1, login: "a", editing: false }])).toBeNull();
  });
});

describe("colorFor", () => {
  it("gives one login one colour", () => {
    expect(colorFor("alice")).toEqual(colorFor("alice"));
    expect(colorFor("alice").color).not.toBe(colorFor("bob").color);
  });
});
