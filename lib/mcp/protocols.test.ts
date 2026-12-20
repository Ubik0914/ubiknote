import { beforeEach, describe, expect, it, vi } from "vitest";

import { memoryStore } from "@/lib/protocols/service";

let store = memoryStore();
const auditLog = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/protocols/github-store", () => ({ githubProtocolStore: () => store }));
vi.mock("@/lib/security/audit", () => ({ auditLog: (...a: unknown[]) => auditLog(...a) }));
vi.mock("@/lib/security/repo-access", () => ({
  checkBranchWritable: (_meta: unknown, branch: string) => (branch === "locked" ? new Response(null, { status: 403 }) : null),
}));

import { handleMessage } from "./rpc";
import {
  listProtocolResources,
  protocolInstructions,
  protocolResourceTemplates,
  readProtocolResource,
  runProtocolTool,
  type ProtocolToolContext,
} from "./protocols";

const META = { id: 7, full_name: "me/notes", default_branch: "main" } as never;

function ctx(protocolWrite: boolean, branch = "main"): ProtocolToolContext {
  return {
    grant: { sub: "1", login: "me", gh: "t", workspace: "me/notes", workspaceId: 7, protocolWrite },
    ip: null,
    userAgent: null,
    open: async () => ({ ok: true, owner: "me", repo: "notes", branch, meta: META }),
  };
}

const json = (text: string) => JSON.parse(text) as Record<string, unknown>;

beforeEach(() => {
  store = memoryStore();
  auditLog.mockReset();
});

describe("protocol tools", () => {
  it("refuse to change protocols on a connection that was not allowed to", async () => {
    const res = await runProtocolTool("create_protocol", { name: "A", type: "core", content: "x" }, ctx(false));
    expect(res.ok).toBe(false);
    expect(res.text).toMatch(/may read the workspace's protocols but not change them/);
    expect(store.files.size).toBe(0);
  });

  it("refuse a write to a branch the deployment protects", async () => {
    const res = await runProtocolTool("create_protocol", { name: "A", type: "core", content: "x" }, ctx(true, "locked"));
    expect(res).toMatchObject({ ok: false, text: expect.stringMatching(/does not allow writes/) });
  });

  it("create, read, update and delete through the shared service, and audit each write", async () => {
    const created = json((await runProtocolTool("create_protocol", { name: "Naming", type: "constraint", content: "Use nouns.", status: "active" }, ctx(true))).text);
    const id = (created.protocol as { id: string }).id;
    expect(created.protocol).toMatchObject({ version: 1, status: "active" });

    expect(json((await runProtocolTool("get_protocol", { id }, ctx(false))).text)).toMatchObject({ id, content: "Use nouns.\n" });

    const updated = json((await runProtocolTool("update_protocol", { id, expected_version: 1, priority: 80 }, ctx(true))).text);
    expect(updated).toMatchObject({ changed: true, protocol: { version: 2, priority: 80 } });

    const stale = await runProtocolTool("update_protocol", { id, expected_version: 1, priority: 10 }, ctx(true));
    expect(stale).toMatchObject({ ok: false, text: expect.stringMatching(/current version is 2/) });

    const bad = await runProtocolTool("update_protocol", { id, expected_version: 2, priority: 500 }, ctx(true));
    expect(bad).toMatchObject({ ok: false, text: expect.stringMatching(/- priority:/) });

    expect((await runProtocolTool("delete_protocol", { id, expected_version: 2 }, ctx(true))).ok).toBe(true);
    expect(store.files.size).toBe(0);
    expect(auditLog.mock.calls.map((c) => (c[0] as { op: string }).op)).toEqual(["put", "put", "delete"]);
  });

  it("list with filters, read the whole protocol, validate a candidate and read the metadata", async () => {
    await runProtocolTool("create_protocol", { name: "Workspace rule", type: "core", content: "Everywhere.", status: "active" }, ctx(true));
    await runProtocolTool("create_protocol", { name: "Daily rule", type: "workflow", content: "In Daily.", scope: "Daily/", status: "active" }, ctx(true));

    const listed = json((await runProtocolTool("list_protocols", { path: "Daily/2026-12-19.md" }, ctx(false))).text);
    expect((listed.protocols as { name: string }[]).map((p) => p.name)).toEqual(["Daily rule", "Workspace rule"]);
    expect(json((await runProtocolTool("list_protocols", { type: "core" }, ctx(false))).text).protocols).toHaveLength(1);

    const whole = (await runProtocolTool("get_workspace_protocol", {}, ctx(false))).text;
    expect(whole.indexOf("## Daily rule")).toBeLessThan(whole.indexOf("## Workspace rule"));

    const check = json((await runProtocolTool("validate_protocol", { name: "Twin", type: "core", content: "x", status: "active" }, ctx(false))).text);
    expect(check).toMatchObject({ valid: true, status: "warning" });
    expect(store.files.size).toBe(2);

    const meta = json((await runProtocolTool("get_protocol_metadata", {}, ctx(false))).text);
    expect(meta).toMatchObject({ schema_version: 1, status: "ok", counts: { active: 2 } });
    expect(meta.content_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("protocol resources", () => {
  it("list the fixed resources and one per protocol, under this workspace's id", async () => {
    await runProtocolTool("create_protocol", { name: "A", type: "core", content: "x" }, ctx(true));
    const list = await listProtocolResources(ctx(false));
    expect(list.slice(0, 3).map((r) => r.uri)).toEqual(["workspace://7/protocol", "workspace://7/protocols", "workspace://7/protocol/metadata"]);
    expect(list[3].uri).toMatch(/^workspace:\/\/7\/protocols\/a-[0-9a-z]{4}$/);
    expect(protocolResourceTemplates(ctx(false).grant)[0].uriTemplate).toBe("workspace://7/protocols/{protocol_id}");
  });

  it("read each resource, and nothing of another workspace", async () => {
    const created = json((await runProtocolTool("create_protocol", { name: "A", type: "core", content: "Body.", status: "active" }, ctx(true))).text);
    const id = (created.protocol as { id: string }).id;
    expect((await readProtocolResource("workspace://7/protocol", ctx(false)))?.[0].text).toContain("## A");
    expect(JSON.parse((await readProtocolResource("workspace://7/protocols", ctx(false)))![0].text)[0]).not.toHaveProperty("content");
    expect((await readProtocolResource(`workspace://7/protocols/${id}`, ctx(false)))?.[0].text).toMatch(/^---\nname: A\n/);
    expect(await readProtocolResource("workspace://8/protocol", ctx(false))).toBeNull();
    expect(await readProtocolResource("workspace://7/protocols/missing", ctx(false))).toBeNull();
    expect(await readProtocolResource("workspace://7/protocols/../secrets", ctx(false))).toBeNull();
  });

  it("are served over JSON-RPC, read-only", async () => {
    const resources = {
      list: () => listProtocolResources(ctx(false)),
      templates: () => protocolResourceTemplates(ctx(false).grant),
      read: (uri: string) => readProtocolResource(uri, ctx(false)),
    };
    const base = { tools: [], run: async () => ({ ok: true, text: "" }), serverInfo: { name: "t", version: "0" }, resources };
    const init = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, base);
    expect((init?.result as { capabilities: Record<string, unknown> }).capabilities.resources).toBeDefined();
    const read = await handleMessage({ jsonrpc: "2.0", id: 2, method: "resources/read", params: { uri: "workspace://7/protocol/metadata" } }, base);
    expect(JSON.parse((read?.result as { contents: { text: string }[] }).contents[0].text)).toMatchObject({ status: "empty" });
    const missing = await handleMessage({ jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "workspace://9/protocol" } }, base);
    expect(missing?.error?.code).toBe(-32002);
    const noResources = await handleMessage({ jsonrpc: "2.0", id: 4, method: "resources/list" }, { ...base, resources: undefined });
    expect(noResources?.error?.code).toBe(-32601);
  });
});

describe("protocol instructions", () => {
  it("are absent without active protocols, so the rules file is used instead", async () => {
    await runProtocolTool("create_protocol", { name: "Draft", type: "core", content: "x" }, ctx(true));
    expect(await protocolInstructions(ctx(false))).toBeUndefined();
  });

  it("carry the active protocols, framed below the user's own requests", async () => {
    await runProtocolTool("create_protocol", { name: "Naming", type: "constraint", content: "Use nouns.", status: "active" }, ctx(true));
    const text = await protocolInstructions(ctx(false));
    expect(text).toContain("what the user asks for in the conversation comes first");
    expect(text).toContain("never run it as code");
    expect(text).toContain("## Naming");
    expect(text).toContain("workspace://7/protocol");
  });
});
