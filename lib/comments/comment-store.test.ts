import { describe, expect, it, vi } from "vitest";

import { emptyFile, serializeCommentFile, applyOp, type Thread } from "@/lib/comments/comments";

// A backend whose file someone else writes to between our read and our write,
// once: the store must read again and put its change on top.
let remote = serializeCommentFile(emptyFile("A.md"));
let version = 1;
let raceOnce = true;
const writes: string[] = [];
vi.mock("@/lib/workspace/backend", () => ({
  backendFor: () => ({
    capabilities: { sharing: true },
    readFile: async () => ({ content: remote, sha: `v${version}` }),
    readVersion: async () => `v${version}`,
    createNote: async () => {
      throw Object.assign(new Error("exists"), { status: 409 });
    },
    updateNote: async ({ content, expectedSha }: { content: string; expectedSha: string }) => {
      if (raceOnce) {
        raceOnce = false;
        const theirs: Thread = {
          id: "theirs",
          anchor: { quote: "b", prefix: "", suffix: "" },
          resolved: false,
          comments: [{ id: "c2", author: "bob", body: "mine first", createdAt: "x" }],
        };
        remote = serializeCommentFile(applyOp(JSON.parse(remote), { kind: "add-thread", thread: theirs }));
        version++;
      }
      if (expectedSha !== `v${version}`) throw Object.assign(new Error("conflict"), { status: 409 });
      remote = content;
      version++;
      writes.push(content);
      return { sha: `v${version}` };
    },
  }),
}));

describe("changeComments", () => {
  it("keeps both people's comments when someone else saved first", async () => {
    const { changeComments, loadComments } = await import("@/lib/comments/comment-store");
    const k = { owner: "o", repo: "r", ref: "main", path: "A.md" };
    // An existing file, so the write is an update.
    remote = serializeCommentFile(emptyFile("A.md"));
    await loadComments(k);
    await changeComments(
      k,
      {
        kind: "add-thread",
        thread: { id: "mine", anchor: { quote: "a", prefix: "", suffix: "" }, resolved: false, comments: [{ id: "c1", author: "ann", body: "hi", createdAt: "x" }] },
      },
      "Comment",
    );
    const saved = JSON.parse(remote);
    expect(saved.threads.map((t: Thread) => t.id).sort()).toEqual(["mine", "theirs"]);
    expect(writes).toHaveLength(1);
  });
});
