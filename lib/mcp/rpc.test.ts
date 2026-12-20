import { describe, expect, it, vi } from "vitest";

import {
  handleMessage,
  LATEST_PROTOCOL_VERSION,
  parseMessage,
  type McpTool,
} from "./rpc";

const tools: McpTool[] = [
  {
    name: "read_note",
    description: "Read one note.",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
];

const serverInfo = { name: "vaulter", version: "0.1.0" };

function opts(run = vi.fn(async () => ({ ok: true, text: "body" }))) {
  return { tools, serverInfo, run };
}

describe("parseMessage", () => {
  it("rejects a body that isn't JSON", () => {
    const parsed = parseMessage("{nope");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.response.error?.code).toBe(-32700);
  });

  it("rejects JSON that isn't a JSON-RPC 2.0 request", () => {
    const parsed = parseMessage(JSON.stringify({ hello: "world" }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.response.error?.code).toBe(-32600);
  });

  it("accepts a well-formed request", () => {
    const parsed = parseMessage(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }));
    expect(parsed.ok).toBe(true);
  });
});

describe("initialize", () => {
  it("echoes a protocol version it speaks", async () => {
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
      opts(),
    );
    expect(res?.result).toMatchObject({
      protocolVersion: "2024-11-05",
      serverInfo,
      capabilities: { tools: {} },
    });
  });

  it("carries the workspace's conventions when it has some", async () => {
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 1, method: "initialize" },
      { ...opts(), instructions: async () => "the house style" },
    );
    expect(res?.result).toMatchObject({ instructions: "the house style" });
  });

  it("omits the field entirely for a workspace with none", async () => {
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 1, method: "initialize" },
      { ...opts(), instructions: async () => undefined },
    );
    expect(res?.result).not.toHaveProperty("instructions");
  });

  it("does not read them for anything but initialize", async () => {
    const instructions = vi.fn(async () => "the house style");
    await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, {
      ...opts(),
      instructions,
    });
    await handleMessage({ jsonrpc: "2.0", id: 2, method: "ping" }, { ...opts(), instructions });
    expect(instructions).not.toHaveBeenCalled();
  });

  it("answers with its own latest version for one it doesn't know", async () => {
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } },
      opts(),
    );
    expect(res?.result).toMatchObject({ protocolVersion: LATEST_PROTOCOL_VERSION });
  });
});

describe("notifications", () => {
  it("takes no reply", async () => {
    expect(
      await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, opts()),
    ).toBeNull();
  });

  it("does not answer method-not-found to an unknown notification", async () => {
    expect(await handleMessage({ jsonrpc: "2.0", method: "notifications/x" }, opts())).toBeNull();
  });
});

describe("tools/list", () => {
  it("returns the advertised tools", async () => {
    const res = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, opts());
    expect(res?.result).toEqual({ tools });
  });
});

describe("tools/call", () => {
  it("runs the tool and wraps its output as text content", async () => {
    const run = vi.fn(async () => ({ ok: true, text: "# Note" }));
    const res = await handleMessage(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "read_note", arguments: { path: "a.md" } },
      },
      opts(run),
    );
    expect(run).toHaveBeenCalledWith("read_note", { path: "a.md" });
    expect(res?.result).toEqual({ content: [{ type: "text", text: "# Note" }], isError: false });
  });

  it("reports a failing tool inside the result, not as a JSON-RPC error", async () => {
    const run = vi.fn(async () => ({ ok: false, text: "protected path" }));
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "read_note" } },
      opts(run),
    );
    expect(res?.error).toBeUndefined();
    expect(res?.result).toEqual({
      content: [{ type: "text", text: "protected path" }],
      isError: true,
    });
  });

  it("defaults missing arguments to an empty object rather than throwing", async () => {
    const run = vi.fn(async () => ({ ok: true, text: "ok" }));
    await handleMessage(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "read_note" } },
      opts(run),
    );
    expect(run).toHaveBeenCalledWith("read_note", {});
  });

  it("refuses a tool it does not advertise, without running anything", async () => {
    const run = vi.fn(async () => ({ ok: true, text: "" }));
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "run_shell" } },
      opts(run),
    );
    expect(run).not.toHaveBeenCalled();
    expect(res?.error?.code).toBe(-32602);
  });

  it("turns a thrown tool error into a JSON-RPC internal error", async () => {
    const run = vi.fn(async () => {
      throw new Error("GitHub is down");
    });
    const res = await handleMessage(
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "read_note" } },
      opts(run),
    );
    expect(res?.error).toMatchObject({ code: -32603, message: "GitHub is down" });
  });
});

describe("other methods", () => {
  it("answers ping", async () => {
    const res = await handleMessage({ jsonrpc: "2.0", id: 8, method: "ping" }, opts());
    expect(res?.result).toEqual({});
  });

  it("answers method-not-found for an unknown request", async () => {
    const res = await handleMessage({ jsonrpc: "2.0", id: 9, method: "resources/list" }, opts());
    expect(res?.error?.code).toBe(-32601);
  });
});
