import "server-only";

import { GithubError } from "@/lib/github/client";
import { GITHUB_GRAPHQL_URL } from "@/lib/github/hosts";
import { githubTraceEnabled, recordGithubCall } from "@/lib/github/trace";

/**
 * Reading many notes without spending a rate-limit unit on each one.
 *
 * The REST contents endpoint answers for exactly one path, so converting a
 * vault of eight hundred notes costs eight hundred requests before a single
 * byte is written — and the primary rate limit is counted in requests, not in
 * bytes. GraphQL counts the same way and does not have that one-path shape: a
 * query may ask for any number of blobs at once, under aliases, and the whole
 * thing is one request.
 *
 * So this is the same read, batched. It is not a different source of truth —
 * `object(expression: "<ref>:<path>")` resolves exactly what the contents API
 * would have returned for that ref — and it is not required: every caller keeps
 * its per-path path for the cases this cannot serve, because GraphQL is denied
 * to some tokens, is absent on old Enterprise Server versions, and refuses
 * binary blobs by design.
 */

/** Paths per query. GitHub costs a query by what it returns; this is a size
 * that stays comfortably inside the node limit while cutting requests ~50×. */
export const BULK_READ_BATCH = 50;

type BlobNode = {
  oid?: string | null;
  text?: string | null;
  isTruncated?: boolean | null;
} | null;

/** One note as this module reads it: its text, and the version it is at. */
export type BulkFile = { content: string; sha: string };

/**
 * Reads the text of many paths at one ref.
 *
 * Returns what it could read. A path that is missing, binary, or over GitHub's
 * blob-text ceiling is simply absent from the map rather than an error: the
 * caller knows which paths it asked for, and "could not read this one" is a
 * normal answer for a workspace that is being changed while it is read.
 *
 * Throws only when the whole request failed — no token, no GraphQL, a network
 * error — so a caller can fall back to reading one at a time.
 */
export async function readManyFiles(
  token: string,
  owner: string,
  repo: string,
  ref: string,
  paths: readonly string[],
): Promise<Map<string, BulkFile>> {
  const out = new Map<string, BulkFile>();
  for (let i = 0; i < paths.length; i += BULK_READ_BATCH) {
    const slice = paths.slice(i, i + BULK_READ_BATCH);
    const fields = slice
      .map(
        (_, n) =>
          `f${n}: object(expression: $e${n}) { ... on Blob { oid text isTruncated } }`,
      )
      .join("\n    ");
    const params = slice.map((_, n) => `$e${n}: String!`).join(", ");
    const query = `query($owner: String!, $repo: String!, ${params}) {
  repository(owner: $owner, name: $repo) {
    ${fields}
  }
}`;
    const variables: Record<string, string> = { owner, repo };
    slice.forEach((path, n) => {
      variables[`e${n}`] = `${ref}:${path}`;
    });

    const data = await graphql<{
      repository: Record<string, BlobNode> | null;
    }>(token, query, variables);
    const repository = data.repository;
    if (!repository) continue;
    slice.forEach((path, n) => {
      const node = repository[`f${n}`];
      // `isTruncated` means GitHub declined to hand over the whole text, and
      // half a note is worse than none: a conversion would write the half back.
      // `oid` is the blob SHA the contents API calls `sha`, so a write guarded
      // by it is guarded by the version this actually read.
      if (node && typeof node.text === "string" && !node.isTruncated && node.oid) {
        out.set(path, { content: node.text, sha: node.oid });
      }
    });
  }
  return out;
}

/**
 * Reads many blobs by their object id, for a caller that already knows what it
 * is missing rather than which paths it wants — the search index asks this way,
 * because a blob is immutable and named by its own hash.
 */
export async function readManyBlobs(
  token: string,
  owner: string,
  repo: string,
  oids: readonly string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < oids.length; i += BULK_READ_BATCH) {
    const slice = oids.slice(i, i + BULK_READ_BATCH);
    const fields = slice
      .map((_, n) => `f${n}: object(oid: $o${n}) { ... on Blob { text isTruncated } }`)
      .join("\n    ");
    const params = slice.map((_, n) => `$o${n}: GitObjectID!`).join(", ");
    const query = `query($owner: String!, $repo: String!, ${params}) {
  repository(owner: $owner, name: $repo) {
    ${fields}
  }
}`;
    const variables: Record<string, string> = { owner, repo };
    slice.forEach((oid, n) => {
      variables[`o${n}`] = oid;
    });
    const data = await graphql<{ repository: Record<string, BlobNode> | null }>(
      token,
      query,
      variables,
    );
    const repository = data.repository;
    if (!repository) continue;
    slice.forEach((oid, n) => {
      const node = repository[`f${n}`];
      if (node && typeof node.text === "string" && !node.isTruncated) {
        out.set(oid, node.text);
      }
    });
  }
  return out;
}

async function graphql<T>(
  token: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const started = githubTraceEnabled() ? performance.now() : 0;
  const res = await fetch(GITHUB_GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "axisnote",
    },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  if (githubTraceEnabled()) {
    recordGithubCall({
      method: "POST",
      path: "/graphql",
      status: res.status,
      ms: performance.now() - started,
      rateRemaining: res.headers.get("x-ratelimit-remaining"),
      requestId: res.headers.get("x-github-request-id"),
    });
  }
  if (!res.ok) {
    throw new GithubError(res.status, `GraphQL request failed (${res.status})`);
  }
  const body = (await res.json()) as { data?: T; errors?: { message?: string }[] };
  if (body.errors?.length) {
    // One bad alias fails the field, not the query, so errors here mean the
    // query itself was refused — the caller should fall back rather than treat
    // this as "the workspace has no such notes".
    throw new GithubError(200, body.errors[0]?.message ?? "GraphQL error");
  }
  if (!body.data) throw new GithubError(200, "GraphQL returned no data");
  return body.data;
}
