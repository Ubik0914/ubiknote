// What the protocol screens call, whichever backend the workspace is on.
//
// A GitHub workspace reaches lib/protocols/service.ts through
// /api/github/protocols (the token stays on the server); the local workspace
// runs the service in the browser against its own store. Both answer in the
// service's own shapes and throw ProtocolError, so the screens have one
// contract and never ask which workspace they are in.

import type { Protocol, ProtocolInput, ProtocolMetadata } from "@/lib/protocols/model";
import {
  createProtocol,
  deleteProtocol,
  getProtocol,
  loadProtocols,
  protocolHistory,
  ProtocolError,
  updateProtocol,
  filterProtocols,
  type HistoryEntry,
  type ProtocolErrorCode,
  type ProtocolStore,
} from "@/lib/protocols/service";
import { computeMetadata } from "@/lib/protocols/model";

export type ProtocolList = { protocols: Protocol[]; metadata: ProtocolMetadata };
export type ProtocolChange = { protocol: Protocol; metadata: ProtocolMetadata };

export type ProtocolClient = {
  /** False where nothing keeps a protocol's past versions (the local workspace). */
  readonly keepsHistory: boolean;
  list(): Promise<ProtocolList>;
  get(id: string): Promise<{ protocol: Protocol; history: HistoryEntry[] | null }>;
  create(input: ProtocolInput): Promise<ProtocolChange>;
  update(id: string, changes: ProtocolInput, expectedVersion: number): Promise<ProtocolChange>;
  remove(id: string, expectedVersion: number): Promise<{ metadata: ProtocolMetadata }>;
};

/** The service, run here against `store`: the local workspace's client. */
export function storeProtocolClient(store: ProtocolStore): ProtocolClient {
  return {
    keepsHistory: Boolean(store.history),
    async list() {
      const loaded = await loadProtocols(store);
      return { protocols: filterProtocols(loaded.protocols), metadata: await computeMetadata(loaded.protocols, loaded.broken) };
    },
    async get(id) {
      return { protocol: await getProtocol(store, id), history: await protocolHistory(store, id) };
    },
    create: (input) => createProtocol(store, input),
    update: (id, changes, expectedVersion) => updateProtocol(store, id, changes, expectedVersion),
    remove: (id, expectedVersion) => deleteProtocol(store, id, expectedVersion),
  };
}

type ErrorBody = { error?: string; code?: ProtocolErrorCode; fields?: ProtocolError["fields"]; current_version?: number };

const CODE_BY_STATUS: Record<number, ProtocolErrorCode> = { 400: "invalid", 401: "forbidden", 403: "forbidden", 404: "not-found", 409: "stale", 422: "limit" };

/** /api/github/protocols, for a repository workspace. */
export function routeProtocolClient(
  owner: string,
  repo: string,
  branch: string,
  onSessionExpired: () => void = () => {},
): ProtocolClient {
  const base = "/api/github/protocols";
  const where = { owner, repo, branch };
  const query = (extra: Record<string, string> = {}) => new URLSearchParams({ ...where, ...extra }).toString();

  async function call<T>(res: Promise<Response>): Promise<T> {
    let r: Response;
    try {
      r = await res;
    } catch {
      throw new ProtocolError("forbidden", "Could not reach the server. Check the connection and try again.");
    }
    if (r.ok) return (await r.json()) as T;
    if (r.status === 401) onSessionExpired();
    const body = (await r.json().catch(() => ({}))) as ErrorBody;
    throw new ProtocolError(
      body.code ?? CODE_BY_STATUS[r.status] ?? "forbidden",
      body.error ?? `The request failed (${r.status}).`,
      body.fields ?? [],
      body.current_version,
    );
  }
  const send = (method: string, body: unknown) =>
    fetch(base, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...where, ...(body as object) }) });

  return {
    keepsHistory: true,
    list: () => call<ProtocolList>(fetch(`${base}?${query()}`)),
    get: async (id) => {
      const res = await call<{ protocol: Protocol; history?: HistoryEntry[] | null }>(fetch(`${base}?${query({ id, history: "1" })}`));
      return { protocol: res.protocol, history: res.history ?? null };
    },
    create: (input) => call<ProtocolChange>(send("POST", { protocol: input })),
    update: (id, changes, expectedVersion) => call<ProtocolChange>(send("PATCH", { id, changes, expected_version: expectedVersion })),
    remove: (id, expectedVersion) => call<{ metadata: ProtocolMetadata }>(send("DELETE", { id, expected_version: expectedVersion })),
  };
}
