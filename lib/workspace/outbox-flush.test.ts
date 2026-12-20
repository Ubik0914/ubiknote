import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueuedEdit } from "@/lib/workspace/outbox";

// The queue lives in IndexedDB; here it is a map, so what is tested is what
// the sender does with each answer GitHub gives.
const queue = new Map<string, QueuedEdit>();
vi.mock("@/lib/workspace/outbox", () => ({
  queuedEdits: async (owner: string, repo: string) =>
    [...queue.values()]
      .filter((e) => e.owner === owner && e.repo === repo)
      .sort((a, b) => a.queuedAt - b.queuedAt),
  queuedEdit: async (owner: string, repo: string, path: string) =>
    queue.get(`${owner}/${repo}/${path}`) ?? null,
  dropQueuedEdit: async (owner: string, repo: string, path: string) => {
    queue.delete(`${owner}/${repo}/${path}`);
  },
  isNetworkFailure: (e: unknown) => e instanceof TypeError,
}));

const { flushOutbox, offlineCopyPath } = await import("@/lib/workspace/outbox-flush");

function edit(path: string, at: number, extra: Partial<QueuedEdit> = {}): QueuedEdit {
  const e: QueuedEdit = {
    key: `me/notes/${path}`,
    owner: "me",
    repo: "notes",
    branch: "main",
    path,
    content: `text of ${path}`,
    message: `Update ${path}`,
    expectedSha: `sha-${path}`,
    queuedAt: at,
    ...extra,
  };
  queue.set(e.key, e);
  return e;
}

type Call = { path: string; expectedSha?: string; ifAbsent?: boolean; content: string };
let calls: Call[] = [];
let answer: (call: Call) => Response | Promise<Response>;

beforeEach(() => {
  queue.clear();
  calls = [];
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const call = JSON.parse(String(init.body)) as Call;
    calls.push(call);
    return answer(call);
  });
});
afterEach(() => vi.unstubAllGlobals());

const ok = () => new Response(JSON.stringify({ sha: "new" }), { status: 200 });

describe("offlineCopyPath", () => {
  it("names the copy beside the note, for when it was written", () => {
    const at = new Date(2026, 10, 30, 14, 5);
    expect(offlineCopyPath("Notes/Plan.md", at)).toBe("Notes/Plan (offline 2026-11-30 1405).md");
    expect(offlineCopyPath("README", at)).toBe("README (offline 2026-11-30 1405)");
  });
});

describe("flushOutbox", () => {
  it("sends each note, oldest first, guarded by the blob it was based on", async () => {
    edit("B.md", 2);
    edit("A.md", 1, { baseCommitSha: "c1" });
    answer = ok;
    const report = await flushOutbox("me", "notes");
    expect(calls.map((c) => [c.path, c.expectedSha])).toEqual([
      ["A.md", "sha-A.md"],
      ["B.md", "sha-B.md"],
    ]);
    expect(report.sent).toEqual(["A.md", "B.md"]);
    expect(queue.size).toBe(0);
  });

  it("saves the text beside a note that changed on GitHub meanwhile, and keeps theirs", async () => {
    edit("Plan.md", new Date(2026, 10, 30, 14, 5).getTime());
    answer = (c) => (c.ifAbsent ? ok() : new Response("{}", { status: 409 }));
    const report = await flushOutbox("me", "notes");
    expect(report.copied).toEqual([
      { path: "Plan.md", copyPath: "Plan (offline 2026-11-30 1405).md" },
    ]);
    // The copy is created, never written over anything.
    expect(calls[1]).toMatchObject({ path: "Plan (offline 2026-11-30 1405).md", ifAbsent: true });
    expect(calls[1].content).toBe("text of Plan.md");
    expect(queue.size).toBe(0);
  });

  it("takes the next name when a copy from the same minute exists", async () => {
    edit("Plan.md", new Date(2026, 10, 30, 14, 5).getTime());
    let creates = 0;
    answer = (c) => {
      if (!c.ifAbsent) return new Response("{}", { status: 409 });
      creates++;
      return creates === 1 ? new Response("{}", { status: 409 }) : ok();
    };
    const report = await flushOutbox("me", "notes");
    expect(report.copied[0].copyPath).toBe("Plan (offline 2026-11-30 1405 2).md");
  });

  it("keeps everything when the network goes again, and stops there", async () => {
    edit("A.md", 1);
    edit("B.md", 2);
    answer = () => {
      throw new TypeError("Failed to fetch");
    };
    const report = await flushOutbox("me", "notes");
    expect(report).toMatchObject({ sent: [], kept: 2 });
    expect(calls).toHaveLength(1);
    expect(queue.size).toBe(2);
  });

  it("keeps everything and says so when the session has lapsed", async () => {
    edit("A.md", 1);
    edit("B.md", 2);
    answer = () => new Response("{}", { status: 401 });
    const report = await flushOutbox("me", "notes");
    expect(report).toMatchObject({ signedOut: true, kept: 2 });
    expect(queue.size).toBe(2);
  });

  it("keeps a note the server refused for another reason, and goes on", async () => {
    edit("A.md", 1);
    edit("B.md", 2);
    answer = (c) => (c.path === "A.md" ? new Response("{}", { status: 500 }) : ok());
    const report = await flushOutbox("me", "notes");
    expect(report).toMatchObject({ sent: ["B.md"], kept: 1 });
    expect([...queue.keys()]).toEqual(["me/notes/A.md"]);
  });

  it("only sends the workspace it was asked to", async () => {
    edit("A.md", 1);
    edit("X.md", 1, { owner: "other", key: "other/notes/X.md" });
    answer = ok;
    await flushOutbox("me", "notes");
    expect(calls.map((c) => c.path)).toEqual(["A.md"]);
  });
});
