import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

// The relay end to end: real Yjs documents on two "tabs", exchanged through
// the route and its in-memory store, must end up with the same text and lose
// nothing either typed.

const auth = vi.hoisted(() => vi.fn());
const getSessionJwt = vi.hoisted(() => vi.fn());
const resolveRepoAccess = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/auth/token", () => ({ getSessionJwt }));
vi.mock("@/lib/security/repo-access", () => ({
  resolveRepoAccess,
  checkRepoAccess: vi.fn(),
  checkBranchWritable: vi.fn(() => null),
}));
vi.mock("server-only", () => ({}));
// The limiter is the route wrapper's, tested there; a test that polls a few
// hundred times must not run into it.
vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => ({ ok: true, remaining: 1, retryAfterSeconds: 0 })),
  rateLimitResponse: (s: number) => Response.json({ error: "Rate limited" }, { status: 429, headers: { "retry-after": String(s) } }),
}));

const { POST } = await import("@/app/api/workspace/collab/route");
const { resetCollabMemory } = await import("@/lib/workspace/collab-store");
const { LOG_COMPACT_AT } = await import("@/lib/workspace/collab");

const META = { id: 1, private: true, default_branch: "main", full_name: "o/r" };
const SHA = "a".repeat(40);
const SHA2 = "b".repeat(40);

function req(body: unknown): NextRequest {
  return {
    method: "POST",
    headers: new Headers({ "sec-fetch-site": "same-origin" }),
    nextUrl: new URL("https://example.test/api/workspace/collab"),
    json: async () => body,
  } as unknown as NextRequest;
}

function as(login: string, mode: "readwrite" | "readonly" = "readwrite") {
  getSessionJwt.mockResolvedValue({ accessToken: "gho_token", githubId: login.length, githubLogin: login });
  resolveRepoAccess.mockResolvedValue({ ok: true, meta: META, mode });
}

const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
const bytes = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

/** A tab: its own Y.Doc, the changes it has not sent, and where it is in the room. */
class Tab {
  doc = new Y.Doc();
  text = this.doc.getText("note");
  pending: Uint8Array[] = [];
  since = -1;
  constructor(
    readonly client: string,
    readonly login: string,
  ) {
    this.doc.on("update", (u: Uint8Array, origin: unknown) => {
      if (origin !== "remote") this.pending.push(u);
    });
  }
  async poll(extra: Record<string, unknown> = {}) {
    as(this.login);
    const update = this.pending.length ? b64(Y.mergeUpdates(this.pending)) : undefined;
    this.pending = [];
    const res = await POST(
      req({ owner: "o", repo: "r", client: this.client, path: "a.md", sha: SHA, since: this.since, update, ...extra }),
    );
    const data = (await res.json()) as {
      seq: number;
      empty?: boolean;
      state?: string;
      updates?: string[];
      awareness?: string[];
    };
    return data;
  }
  /** Join: seed an empty room with `body`, or take the room's document. */
  async join(body: string) {
    const first = await this.poll();
    if (first.empty) {
      this.text.insert(0, body);
      const seed = b64(Y.encodeStateAsUpdate(this.doc));
      this.pending = [];
      const second = await this.poll({ seed });
      if (second.state) {
        // Lost the seed race: start over from the room's document.
        this.doc = new Y.Doc();
        this.text = this.doc.getText("note");
        this.doc.on("update", (u: Uint8Array, origin: unknown) => {
          if (origin !== "remote") this.pending.push(u);
        });
        Y.applyUpdate(this.doc, bytes(second.state), "remote");
      }
      this.since = second.seq;
      return;
    }
    if (first.state) Y.applyUpdate(this.doc, bytes(first.state), "remote");
    this.since = first.seq;
  }
  async sync() {
    const data = await this.poll();
    if (data.state) Y.applyUpdate(this.doc, bytes(data.state), "remote");
    for (const u of data.updates ?? []) Y.applyUpdate(this.doc, bytes(u), "remote");
    this.since = data.seq;
    return data;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  resetCollabMemory();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  auth.mockResolvedValue({ user: { name: "x" } });
});

describe("POST /api/workspace/collab", () => {
  it("merges two people typing in the same paragraph without losing either", async () => {
    const alice = new Tab("client-alice1", "alice");
    const bob = new Tab("client-bob0001", "bob");
    await alice.join("The cat sat.\n");
    await bob.join("The cat sat.\n");
    expect(bob.text.toString()).toBe("The cat sat.\n");

    // Both edit the same sentence before either hears of the other.
    alice.text.insert(4, "black ");
    bob.text.insert(11, " on the mat");
    await alice.sync();
    await bob.sync();
    await alice.sync();

    expect(alice.text.toString()).toBe("The black cat sat on the mat.\n");
    expect(bob.text.toString()).toBe(alice.text.toString());
  });

  it("gives a seed race to one tab; the other takes its document, not the text twice", async () => {
    const alice = new Tab("client-alice1", "alice");
    const bob = new Tab("client-bob0001", "bob");
    // Both find the room empty before either seeds.
    expect((await alice.poll()).empty).toBe(true);
    expect((await bob.poll()).empty).toBe(true);
    alice.text.insert(0, "Hello\n");
    bob.text.insert(0, "Hello\n");
    const aSeed = b64(Y.encodeStateAsUpdate(alice.doc));
    const bSeed = b64(Y.encodeStateAsUpdate(bob.doc));
    alice.pending = [];
    bob.pending = [];
    const a = await alice.poll({ seed: aSeed });
    const b = await bob.poll({ seed: bSeed });
    expect(a.state).toBeUndefined();
    expect(b.state).toBeDefined();
    const fresh = new Y.Doc();
    Y.applyUpdate(fresh, bytes(b.state!));
    expect(fresh.getText("note").toString()).toBe("Hello\n");
  });

  it("hands a late joiner everything, past a compaction", async () => {
    const alice = new Tab("client-alice1", "alice");
    await alice.join("");
    for (let i = 0; i < LOG_COMPACT_AT + 20; i++) {
      alice.text.insert(alice.text.length, String(i % 10));
      await alice.sync();
    }
    // Let the compaction (fired without waiting) land.
    await new Promise((r) => setTimeout(r, 10));
    const bob = new Tab("client-bob0001", "bob");
    await bob.join("ignored");
    expect(bob.text.toString()).toBe(alice.text.toString());
    expect(bob.text.length).toBe(LOG_COMPACT_AT + 20);
  });

  it("relays cursors to the others and drops them on leave", async () => {
    const alice = new Tab("client-alice1", "alice");
    const bob = new Tab("client-bob0001", "bob");
    await alice.join("x");
    await bob.join("x");
    await alice.poll({ awareness: "AQID" });
    expect((await bob.sync()).awareness).toEqual(["AQID"]);
    await alice.poll({ leave: true });
    expect((await bob.sync()).awareness).toEqual([]);
  });

  it("starts afresh from a leftover room on another version nobody is in", async () => {
    const alice = new Tab("client-alice1", "alice");
    await alice.join("old\n");
    await alice.poll({ leave: true });
    as("bob");
    const res = await POST(
      req({ owner: "o", repo: "r", client: "client-bob0001", path: "a.md", sha: SHA2, since: -1 }),
    );
    expect(((await res.json()) as { empty?: boolean }).empty).toBe(true);
  });

  it("keeps a room somebody is in, even on another version", async () => {
    const alice = new Tab("client-alice1", "alice");
    await alice.join("live\n");
    await alice.poll({ awareness: "AQID" });
    as("bob");
    const res = await POST(
      req({ owner: "o", repo: "r", client: "client-bob0001", path: "a.md", sha: SHA2, since: -1 }),
    );
    const data = (await res.json()) as { empty?: boolean; state?: string };
    expect(data.empty).toBeUndefined();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, bytes(data.state!));
    expect(doc.getText("note").toString()).toBe("live\n");
  });

  it("refuses read-only viewers", async () => {
    as("eve", "readonly");
    const res = await POST(req({ owner: "o", repo: "r", client: "client-eve0001", path: "a.md", sha: SHA, since: -1 }));
    expect(res.status).toBe(403);
  });

  it("refuses a malformed request", async () => {
    as("alice");
    const res = await POST(req({ owner: "o", repo: "r", client: "x", path: "a.md", sha: SHA, since: -1 }));
    expect(res.status).toBe(400);
  });
});
