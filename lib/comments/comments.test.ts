import { describe, expect, it } from "vitest";

import {
  anchorAt,
  applyOp,
  commentPath,
  emptyFile,
  isCommentPath,
  locate,
  parseCommentFile,
  serializeCommentFile,
  type Thread,
} from "@/lib/comments/comments";

const thread = (id: string, quote = "x"): Thread => ({
  id,
  anchor: { quote, prefix: "", suffix: "" },
  resolved: false,
  comments: [{ id: `${id}c`, author: "ann", body: "hi", createdAt: "2026-12-14T00:00:00Z" }],
});

describe("paths", () => {
  it("keeps a note's comments beside it under the config folder", () => {
    expect(commentPath("Blog/Hello.md")).toBe(".workspace-md/comments/Blog/Hello.md.json");
    expect(isCommentPath(".workspace-md/comments/Blog/Hello.md.json")).toBe(true);
    expect(isCommentPath(".workspace-md/comments/../settings.json")).toBe(false);
    expect(isCommentPath(".workspace-md/settings.json")).toBe(false);
  });
});

describe("file", () => {
  it("round-trips and refuses what is not a comment file", () => {
    const f = applyOp(emptyFile("A.md"), { kind: "add-thread", thread: thread("t1") });
    const back = parseCommentFile(serializeCommentFile(f), "A.md");
    expect(back.ok && back.file.threads[0].id).toBe("t1");
    expect(parseCommentFile("", "A.md")).toEqual({ ok: true, file: emptyFile("A.md") });
    expect(parseCommentFile("{}", "A.md").ok).toBe(false);
    expect(parseCommentFile('{"version":1,"threads":[{"id":1}]}', "A.md").ok).toBe(false);
  });
});

describe("operations", () => {
  const base = applyOp(emptyFile("A.md"), { kind: "add-thread", thread: thread("t1") });
  it("two people's changes made at once both land", () => {
    const mine = { kind: "reply" as const, threadId: "t1", comment: { id: "r1", author: "me", body: "yes", createdAt: "z" } };
    const theirs = { kind: "add-thread" as const, thread: thread("t2") };
    const a = applyOp(applyOp(base, theirs), mine);
    const b = applyOp(applyOp(base, mine), theirs);
    expect(a).toEqual(b);
    expect(a.threads.map((t) => t.comments.length)).toEqual([2, 1]);
    // Applying twice (a retried write) changes nothing.
    expect(applyOp(a, mine)).toEqual(a);
  });
  it("only the author edits or deletes a comment; the last one takes the thread", () => {
    const edited = applyOp(base, { kind: "edit", threadId: "t1", commentId: "t1c", body: "no", at: "z", author: "bob" });
    expect(edited.threads[0].comments[0].body).toBe("hi");
    const gone = applyOp(base, { kind: "delete", threadId: "t1", commentId: "t1c", author: "ann" });
    expect(gone.threads).toEqual([]);
  });
  it("resolves and reopens", () => {
    const r = applyOp(base, { kind: "resolve", threadId: "t1", resolved: true, by: "bob", at: "z" });
    expect(r.threads[0]).toMatchObject({ resolved: true, resolvedBy: "bob" });
    expect(applyOp(r, { kind: "resolve", threadId: "t1", resolved: false, by: "bob", at: "z" }).threads[0].resolved).toBe(false);
  });
});

describe("anchoring", () => {
  const text = "The cat sat. The cat ran. The dog sat.";
  it("finds the same occurrence again, by what surrounds it", () => {
    const second = text.indexOf("cat", 10);
    const anchor = anchorAt(text, second, second + 3);
    expect(locate(text, anchor)).toEqual({ start: second, end: second + 3 });
  });
  it("follows the passage when text is added above it", () => {
    const at = text.indexOf("dog");
    const anchor = anchorAt(text, at, at + 3);
    const edited = `A new first line. ${text}`;
    expect(locate(edited, anchor)).toEqual({ start: edited.indexOf("dog"), end: edited.indexOf("dog") + 3 });
  });
  it("is detached once the passage is gone", () => {
    expect(locate(text, { quote: "bird", prefix: "", suffix: "" })).toBeNull();
  });
});
