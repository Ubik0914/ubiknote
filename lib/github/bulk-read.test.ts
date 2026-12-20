import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BULK_READ_BATCH, readManyFiles } from "@/lib/github/bulk-read";

// The reader exists to turn N requests into N/50, so what is pinned here is the
// request count, what each one asks for, and what it does with an answer that
// is partly unusable.

const calls: { query: string; variables: Record<string, string> }[] = [];

function respond(bodies: unknown[]) {
  let n = 0;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as {
      query: string;
      variables: Record<string, string>;
    };
    calls.push(body);
    const payload = bodies[Math.min(n, bodies.length - 1)];
    n += 1;
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

/** A repository answer: one alias per path, in the order asked for. */
function repo(paths: string[], notes: Record<string, { text?: string; oid?: string; isTruncated?: boolean }>) {
  const repository: Record<string, unknown> = {};
  paths.forEach((path, i) => {
    const note = notes[path];
    repository[`f${i}`] = note === undefined ? null : { oid: note.oid ?? `oid-${path}`, text: note.text ?? null, isTruncated: note.isTruncated ?? false };
  });
  return { data: { repository } };
}

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readManyFiles", () => {
  it("asks for every path in one request, and returns text with its version", async () => {
    const paths = ["A.md", "sub/B.md"];
    respond([repo(paths, { "A.md": { text: "one" }, "sub/B.md": { text: "two" } })]);

    const out = await readManyFiles("tok", "me", "notes", "main", paths);

    expect(calls).toHaveLength(1);
    expect(calls[0].variables).toMatchObject({
      owner: "me",
      repo: "notes",
      e0: "main:A.md",
      e1: "main:sub/B.md",
    });
    expect(out.get("A.md")).toEqual({ content: "one", sha: "oid-A.md" });
    expect(out.get("sub/B.md")).toEqual({ content: "two", sha: "oid-sub/B.md" });
  });

  it("splits a long list into batches rather than one enormous query", async () => {
    const paths = Array.from({ length: BULK_READ_BATCH + 1 }, (_, i) => `N${i}.md`);
    respond([repo(paths.slice(0, BULK_READ_BATCH), {}), repo(paths.slice(BULK_READ_BATCH), {})]);

    await readManyFiles("tok", "me", "notes", "main", paths);

    expect(calls).toHaveLength(2);
    expect(Object.keys(calls[0].variables)).toHaveLength(BULK_READ_BATCH + 2);
    expect(Object.keys(calls[1].variables)).toHaveLength(3);
  });

  it("leaves out what it could not read whole", async () => {
    const paths = ["Gone.md", "Binary.md", "Huge.md", "Fine.md"];
    respond([
      repo(paths, {
        "Binary.md": {}, // a blob with no text
        "Huge.md": { text: "half of it", isTruncated: true },
        "Fine.md": { text: "all of it" },
      }),
    ]);

    const out = await readManyFiles("tok", "me", "notes", "main", paths);

    expect([...out.keys()]).toEqual(["Fine.md"]);
  });

  it("throws when the query itself was refused, so a caller can fall back", async () => {
    respond([{ errors: [{ message: "Resource not accessible" }] }]);
    await expect(readManyFiles("tok", "me", "notes", "main", ["A.md"])).rejects.toThrow(
      "Resource not accessible",
    );
  });

  it("throws on an HTTP failure too", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 502 }));
    await expect(readManyFiles("tok", "me", "notes", "main", ["A.md"])).rejects.toThrow(
      "GraphQL request failed (502)",
    );
  });

  it("asks nothing when there is nothing to read", async () => {
    respond([]);
    expect((await readManyFiles("tok", "me", "notes", "main", [])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
