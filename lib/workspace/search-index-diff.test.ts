import { describe, expect, it } from "vitest";

import {
  assembleIndex,
  planIndexRefresh,
  type IndexedDocument,
} from "@/lib/workspace/search-index-diff";

const doc = (path: string, sha: string, content = `body of ${path}`): IndexedDocument => ({
  path,
  sha,
  content,
});

describe("planIndexRefresh", () => {
  it("asks for nothing when the cache already covers the workspace", () => {
    const manifest = [
      { path: "a.md", sha: "s1" },
      { path: "b.md", sha: "s2" },
    ];
    const plan = planIndexRefresh(manifest, [doc("a.md", "s1"), doc("b.md", "s2")]);
    expect(plan.complete).toBe(true);
    expect(plan.fetch).toEqual([]);
    expect(plan.reused.map((d) => d.path)).toEqual(["a.md", "b.md"]);
  });

  it("asks only for the notes that changed", () => {
    const plan = planIndexRefresh(
      [
        { path: "a.md", sha: "s1" },
        { path: "b.md", sha: "s2-new" },
        { path: "c.md", sha: "s3" },
      ],
      [doc("a.md", "s1"), doc("b.md", "s2-old"), doc("c.md", "s3")],
    );
    expect(plan.fetch).toEqual(["s2-new"]);
    expect(plan.reused.map((d) => d.path)).toEqual(["a.md", "c.md"]);
    expect(plan.complete).toBe(false);
  });

  it("costs nothing to rename a note", () => {
    // The bytes did not change, so neither did the SHA.
    const plan = planIndexRefresh(
      [{ path: "renamed.md", sha: "s1" }],
      [doc("original.md", "s1", "the body")],
    );
    expect(plan.fetch).toEqual([]);
    expect(plan.reused).toEqual([{ path: "renamed.md", sha: "s1", content: "the body" }]);
  });

  it("fetches a blob once however many paths point at it", () => {
    const plan = planIndexRefresh(
      [
        { path: "a.md", sha: "same" },
        { path: "copy/a.md", sha: "same" },
      ],
      [],
    );
    expect(plan.fetch).toEqual(["same"]);
  });

  it("serves both copies of a duplicated note from one cached blob", () => {
    const plan = planIndexRefresh(
      [
        { path: "a.md", sha: "same" },
        { path: "copy/a.md", sha: "same" },
      ],
      [doc("a.md", "same", "shared body")],
    );
    expect(plan.complete).toBe(true);
    expect(plan.reused).toEqual([
      { path: "a.md", sha: "same", content: "shared body" },
      { path: "copy/a.md", sha: "same", content: "shared body" },
    ]);
  });

  it("drops a note the workspace no longer has", () => {
    const plan = planIndexRefresh([{ path: "a.md", sha: "s1" }], [
      doc("a.md", "s1"),
      doc("deleted.md", "s9"),
    ]);
    expect(plan.complete).toBe(true);
    expect(plan.reused.map((d) => d.path)).toEqual(["a.md"]);
  });

  it("asks for everything when there is no cache", () => {
    const plan = planIndexRefresh(
      [
        { path: "a.md", sha: "s1" },
        { path: "b.md", sha: "s2" },
      ],
      [],
    );
    expect(plan.fetch).toEqual(["s1", "s2"]);
    expect(plan.reused).toEqual([]);
  });

  it("handles an empty workspace", () => {
    expect(planIndexRefresh([], [doc("gone.md", "s1")])).toEqual({
      fetch: [],
      reused: [],
      complete: true,
    });
  });
});

describe("assembleIndex", () => {
  const manifest = [
    { path: "a.md", sha: "s1" },
    { path: "b.md", sha: "s2" },
    { path: "c.md", sha: "s3" },
  ];

  it("returns the workspace in manifest order, whatever came from where", () => {
    const out = assembleIndex(
      manifest,
      [doc("a.md", "s1", "A"), doc("c.md", "s3", "C")],
      [{ sha: "s2", content: "B" }],
    );
    expect(out).toEqual([
      { path: "a.md", sha: "s1", content: "A" },
      { path: "b.md", sha: "s2", content: "B" },
      { path: "c.md", sha: "s3", content: "C" },
    ]);
  });

  it("leaves out a blob that could not be read, rather than indexing it empty", () => {
    // An empty document matches nothing *and* claims the note says nothing.
    const out = assembleIndex(manifest, [doc("a.md", "s1", "A")], [{ sha: "s2", content: "B" }]);
    expect(out.map((d) => d.path)).toEqual(["a.md", "b.md"]);
  });

  it("prefers freshly fetched content over a cached blob of the same SHA", () => {
    const out = assembleIndex(
      [{ path: "a.md", sha: "s1" }],
      [doc("a.md", "s1", "stale")],
      [{ sha: "s1", content: "fresh" }],
    );
    expect(out[0].content).toBe("fresh");
  });
});
