/**
 * The MCP JSON-RPC surface, as a pure function of (request, tool runner) so
 * the protocol can be unit-tested without a GitHub token or a live workspace.
 *
 * This is the Streamable HTTP transport in its simplest legal shape: one
 * JSON-RPC message per POST, answered with `application/json`. No session id
 * is assigned and no SSE stream is opened, which the spec permits for a
 * server that neither pushes notifications nor keeps per-connection state —
 * and this one does not: every request carries its own bearer token, and
 * every tool call is a self-contained GitHub round-trip.
 */

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

// JSON-RPC 2.0 codes, plus the ones MCP leans on.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export type McpTool = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

/** A readable thing the server offers (MCP Resources). */
export type McpResource = { uri: string; name: string; description?: string; mimeType?: string };
export type McpResourceTemplate = { uriTemplate: string; name: string; description?: string; mimeType?: string };
export type McpResourceContents = { uri: string; mimeType?: string; text: string };

/** Resources, when the server has any. Read-only by definition. */
export type ResourceProvider = {
  list: () => Promise<McpResource[]>;
  templates: () => McpResourceTemplate[];
  /** The resource's contents, or null for a URI that names nothing here. */
  read: (uri: string) => Promise<McpResourceContents[] | null>;
};

export type ToolRunner = (
  name: string,
  input: Record<string, unknown>,
) => Promise<{ ok: boolean; text: string }>;

export type ServerInfo = { name: string; version: string };

function ok(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function fail(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** True for a JSON-RPC notification — no `id`, so it takes no response. */
export function isNotification(message: JsonRpcRequest): boolean {
  return message.id === undefined;
}

export type ParsedMessage =
  | { ok: true; request: JsonRpcRequest }
  | { ok: false; response: JsonRpcResponse };

export function parseMessage(body: string): ParsedMessage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, response: fail(null, PARSE_ERROR, "Parse error") };
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as { jsonrpc?: unknown }).jsonrpc !== "2.0" ||
    typeof (parsed as { method?: unknown }).method !== "string"
  ) {
    return { ok: false, response: fail(null, INVALID_REQUEST, "Invalid Request") };
  }
  return { ok: true, request: parsed as JsonRpcRequest };
}

/**
 * Handles one request. Returns null for a notification (the caller answers
 * 202 with no body).
 */
export async function handleMessage(
  message: JsonRpcRequest,
  opts: {
    tools: McpTool[];
    run: ToolRunner;
    serverInfo: ServerInfo;
    /**
     * The workspace's own conventions, for the one place MCP has for them.
     * A function rather than a string because it costs a GitHub read, and
     * only `initialize` asks — see lib/mcp/instructions.ts.
     */
    instructions?: () => Promise<string | undefined>;
    resources?: ResourceProvider;
  },
): Promise<JsonRpcResponse | null> {
  const id = message.id ?? null;

  switch (message.method) {
    case "initialize": {
      // Echo the client's protocol version when we speak it, otherwise answer
      // with our latest and let the client decide whether to continue.
      const requested = (message.params?.protocolVersion ?? "") as string;
      const version = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : LATEST_PROTOCOL_VERSION;
      // The workspace's conventions ride along here, which is the only point
      // in the protocol where something reaches the model without a tool call.
      // A workspace with none simply omits the field.
      const instructions = opts.instructions ? await opts.instructions() : undefined;
      return ok(id, {
        protocolVersion: version,
        capabilities: {
          tools: { listChanged: false },
          ...(opts.resources ? { resources: { subscribe: false, listChanged: false } } : {}),
        },
        serverInfo: opts.serverInfo,
        ...(instructions ? { instructions } : {}),
      });
    }

    case "notifications/initialized":
    case "notifications/cancelled":
      return null;

    case "ping":
      return ok(id, {});

    case "tools/list":
      return ok(id, { tools: opts.tools });

    case "resources/list":
      if (!opts.resources) return fail(id, METHOD_NOT_FOUND, `Unknown method: ${message.method}`);
      try {
        return ok(id, { resources: await opts.resources.list() });
      } catch (e) {
        return fail(id, INTERNAL_ERROR, e instanceof Error ? e.message : "Could not list resources");
      }

    case "resources/templates/list":
      if (!opts.resources) return fail(id, METHOD_NOT_FOUND, `Unknown method: ${message.method}`);
      return ok(id, { resourceTemplates: opts.resources.templates() });

    case "resources/read": {
      if (!opts.resources) return fail(id, METHOD_NOT_FOUND, `Unknown method: ${message.method}`);
      const uri = message.params?.uri;
      if (typeof uri !== "string" || uri.length > 512) return fail(id, INVALID_PARAMS, "params.uri is required");
      try {
        const contents = await opts.resources.read(uri);
        // -32002 is MCP's "resource not found".
        if (!contents) return fail(id, -32002, `Resource not found: ${uri}`);
        return ok(id, { contents });
      } catch (e) {
        return fail(id, INTERNAL_ERROR, e instanceof Error ? e.message : "Could not read the resource");
      }
    }

    case "tools/call": {
      const name = message.params?.name;
      if (typeof name !== "string") {
        return fail(id, INVALID_PARAMS, "params.name is required");
      }
      const rawArgs = message.params?.arguments;
      const args =
        rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
          ? (rawArgs as Record<string, unknown>)
          : {};
      if (!opts.tools.some((t) => t.name === name)) {
        return fail(id, INVALID_PARAMS, `Unknown tool: ${name}`);
      }
      try {
        const result = await opts.run(name, args);
        // A tool that fails reports it *inside* the result (isError) rather
        // than as a JSON-RPC error, so the model can read what went wrong and
        // try something else instead of the whole call being rejected.
        return ok(id, {
          content: [{ type: "text", text: result.text }],
          isError: !result.ok,
        });
      } catch (e) {
        return fail(id, INTERNAL_ERROR, e instanceof Error ? e.message : "Tool call failed");
      }
    }

    default:
      if (isNotification(message)) return null;
      return fail(id, METHOD_NOT_FOUND, `Unknown method: ${message.method}`);
  }
}
