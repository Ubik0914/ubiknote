import { describe, expect, it } from "vitest";

import {
  compileProtocol,
  computeMetadata,
  findUnorderedPairs,
  normalizeScope,
  parseProtocol,
  serializeProtocol,
  type Protocol,
} from "./model";
import {
  createProtocol,
  deleteProtocol,
  filterProtocols,
  getProtocol,
  loadProtocols,
  memoryStore,
  ProtocolError,
  updateProtocol,
  validateProtocols,
  workspaceProtocol,
} from "./service";

const NOW = new Date("2026-12-19T00:00:00.000Z");

function base(over: Partial<Protocol> = {}): Protocol {
  return {
    id: "naming",
    name: "Naming",
    type: "constraint",
    description: "How notes are named",
    content: "Name a note by its subject.\n",
    scope: "/",
    priority: 50,
    status: "active",
    version: 1,
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
    ...over,
  };
}

async function rejects(p: Promise<unknown>): Promise<ProtocolError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ProtocolError) return e;
    throw e;
  }
  throw new Error("expected a ProtocolError");
}

describe("protocol files", () => {
  it("round-trip through the file format", () => {
    const p = base({ name: 'Quotes "and" colons: here', content: "---\nnot frontmatter\n" });
    expect(parseProtocol(p.id, serializeProtocol(p))).toEqual(p);
  });

  it("gives blank fields their defaults", () => {
    const p = parseProtocol("x", "---\nname: A\ntype: core\ndescription: ~\nscope:\npriority:\nstatus:\nversion: 1\ncreated_at: 2026-01-01\nupdated_at: 2026-01-01\n---\n");
    const same = parseProtocol("x", "---\nname: A\ntype: core\nversion: 1\ncreated_at: 2026-01-01\nupdated_at: 2026-01-01\n---\n");
    expect(p).toEqual(same);
  });

  it("writes quoted values with double quotes", () => {
    expect(serializeProtocol(base({ description: "a: b" }))).toContain('description: "a: b"');
  });

  it("refuse files that are not protocols, saying why", () => {
    expect(() => parseProtocol("x", "no frontmatter")).toThrow(/frontmatter/);
    expect(() => parseProtocol("x", "---\nname: A\ntype: core\nversion: 0\ncreated_at: 2026-01-01\nupdated_at: 2026-01-01\n---\n")).toThrow(/version/);
    expect(() => parseProtocol("x", "---\nname: A\ntype: Core!\nversion: 1\ncreated_at: 2026-01-01\nupdated_at: 2026-01-01\n---\n")).toThrow(/type/);
  });

  it("normalise scopes, and refuse ones a workspace could not hold", () => {
    expect(normalizeScope("")).toBe("/");
    expect(normalizeScope("Daily")).toBe("Daily/");
    expect(normalizeScope("/Daily//2026/")).toBe("Daily/2026/");
    expect(normalizeScope("../etc")).toBeNull();
    expect(normalizeScope(".github/")).toBeNull();
  });
});

describe("precedence", () => {
  const ws = base({ id: "ws", name: "Workspace", priority: 90 });
  const folder = base({ id: "daily", name: "Daily", scope: "Daily/", priority: 10 });
  const high = base({ id: "high", name: "High", priority: 95 });

  it("puts a narrower scope first, then the higher priority; type plays no part", () => {
    const text = compileProtocol([ws, folder, high, base({ id: "off", name: "Off", status: "draft" })]);
    expect(text.indexOf("## Daily")).toBeLessThan(text.indexOf("## High"));
    expect(text.indexOf("## High")).toBeLessThan(text.indexOf("## Workspace"));
    expect(text).not.toContain("## Off");
  });

  it("reports active protocols whose order nothing decides", () => {
    const twin = base({ id: "twin", name: "Twin", priority: 90 });
    expect(findUnorderedPairs([ws, twin, folder])).toEqual([{ a: "twin", b: "ws", scope: "/", priority: 90 }]);
    expect(findUnorderedPairs([ws, { ...twin, status: "draft" }])).toEqual([]);
  });
});

describe("metadata", () => {
  it("is computed from the protocols, and its hash follows every change", async () => {
    const a = await computeMetadata([base()]);
    const b = await computeMetadata([base({ content: "Changed.\n" })]);
    expect(a.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.content_hash).not.toBe(b.content_hash);
    expect(a.protocol_version).toBe(a.content_hash.slice(0, 12));
    expect(await computeMetadata([base()])).toEqual(a);
    expect(a).toMatchObject({ schema_version: 1, status: "ok", counts: { total: 1, active: 1, byType: { constraint: 1 } } });
  });

  it("says empty, warning or error from what it finds", async () => {
    expect((await computeMetadata([])).status).toBe("empty");
    expect((await computeMetadata([base(), base({ id: "b", name: "B" })])).status).toBe("warning");
    expect((await computeMetadata([], [{ id: "x", path: "x", error: "bad" }])).status).toBe("error");
  });
});

describe("the protocol service", () => {
  it("creates, reads, updates and deletes through one store", async () => {
    const store = memoryStore();
    const { protocol } = await createProtocol(store, { name: "Naming notes", type: "constraint", content: "Use nouns.", status: "active" }, NOW);
    expect(protocol).toMatchObject({ version: 1, scope: "/", priority: 50, status: "active" });
    expect(protocol.id).toMatch(/^naming-notes-[0-9a-z]{4}$/);
    expect(await getProtocol(store, protocol.id)).toEqual(protocol);

    const updated = await updateProtocol(store, protocol.id, { priority: 70 }, 1, NOW);
    expect(updated.protocol).toMatchObject({ version: 2, priority: 70 });
    expect(updated.metadata.counts.total).toBe(1);

    await deleteProtocol(store, protocol.id, 2);
    expect((await loadProtocols(store)).protocols).toEqual([]);
  });

  it("refuses a change based on an old version, and says which version is current", async () => {
    const store = memoryStore();
    const { protocol } = await createProtocol(store, { name: "A", type: "core" }, NOW);
    await updateProtocol(store, protocol.id, { content: "first" }, 1, NOW);
    const err = await rejects(updateProtocol(store, protocol.id, { content: "second" }, 1, NOW));
    expect(err).toMatchObject({ code: "stale", status: 409, currentVersion: 2 });
    expect((await rejects(deleteProtocol(store, protocol.id, 1))).code).toBe("stale");
    expect((await rejects(updateProtocol(store, protocol.id, { content: "x" }, undefined, NOW))).code).toBe("invalid");
  });

  it("refuses the store's own conflict when the file moved underneath", async () => {
    const store = memoryStore();
    const { protocol } = await createProtocol(store, { name: "A", type: "core" }, NOW);
    const real = store.write.bind(store);
    store.write = async (path, content, rev, message) => {
      store.files.set(path, `${store.files.get(path)}\n`);
      return real(path, content, rev, message);
    };
    expect((await rejects(updateProtocol(store, protocol.id, { content: "x" }, 1, NOW))).code).toBe("stale");
  });

  it("checks input, and names the fields that are wrong", async () => {
    const store = memoryStore();
    const err = await rejects(createProtocol(store, { name: "", type: "Not A Type", priority: 500, scope: "../x", status: "on" }));
    expect(err.code).toBe("invalid");
    expect(err.fields.map((f) => f.field).sort()).toEqual(["name", "priority", "scope", "status", "type"]);
    expect((await rejects(getProtocol(store, "../../etc/passwd"))).code).toBe("invalid");
    expect((await rejects(getProtocol(store, "missing"))).code).toBe("not-found");
  });

  it("leaves an unchanged update uncommitted and the version where it was", async () => {
    const store = memoryStore();
    const { protocol } = await createProtocol(store, { name: "A", type: "core" }, NOW);
    const res = await updateProtocol(store, protocol.id, { name: "A" }, 1, NOW);
    expect(res).toMatchObject({ changed: false, commitSha: null, protocol: { version: 1 } });
  });

  it("reports a broken file instead of failing the whole read", async () => {
    const store = memoryStore({ ".workspace-md/protocols/bad.md": "oops" });
    await createProtocol(store, { name: "Good", type: "core", status: "active", content: "x" }, NOW);
    const { metadata, protocols } = await workspaceProtocol(store);
    expect(protocols).toHaveLength(1);
    expect(metadata.status).toBe("error");
    expect(metadata.issues[0]).toMatchObject({ code: "unreadable", ids: ["bad"] });
  });

  it("validates a candidate against what is already there, without saving it", async () => {
    const store = memoryStore();
    await createProtocol(store, { name: "A", type: "core", status: "active", content: "x" }, NOW);
    const res = await validateProtocols(store, { name: "B", type: "core", status: "active", content: "y" });
    expect(res.valid).toBe(true);
    expect(res.metadata.issues.map((i) => i.code)).toEqual(["unordered"]);
    expect(store.files.size).toBe(1);
  });

  it("filters by type, status, scope, path and words", async () => {
    const all = [
      base({ id: "a", name: "Alpha", type: "core" }),
      base({ id: "b", name: "Beta", scope: "Daily/", content: "write the date" }),
      base({ id: "c", name: "Gamma", status: "archived" }),
    ];
    expect(filterProtocols(all, { type: "core" }).map((p) => p.id)).toEqual(["a"]);
    expect(filterProtocols(all, { status: "archived" }).map((p) => p.id)).toEqual(["c"]);
    expect(filterProtocols(all, { path: "Daily/2026.md" }).map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(filterProtocols(all, { path: "Other.md" }).map((p) => p.id)).toEqual(["a", "c"]);
    expect(filterProtocols(all, { query: "DATE write" }).map((p) => p.id)).toEqual(["b"]);
  });
});
