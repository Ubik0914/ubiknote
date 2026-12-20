import { describe, expect, it } from "vitest";

import { missingName } from "@/lib/workspace/missing-note";

describe("missingName", () => {
  it("is the last part of the path, without .md", () => {
    expect(missingName("Inbox/Idea.md")).toBe("Idea");
    expect(missingName("board.canvas")).toBe("board.canvas");
    expect(missingName("a/b/")).toBe("b");
  });
});
