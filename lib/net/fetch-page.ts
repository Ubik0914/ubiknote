// Fetching a URL somebody wrote in a note, without becoming an open door.
//
// This is the one thing the server does with an address it did not choose, and
// that makes it a server-side request forgery primitive unless it is fenced in.
// The fence, in one place so every caller (the bookmark card's link preview,
// the URL-to-Markdown import, and the MCP tools that clip a page or save an
// image) gets exactly the same one:
//
//   - http(s) only;
//   - every address the host resolves to must be public (see
//     lib/net/private-address.ts) — this is what keeps the deployment's own
//     network, and the cloud metadata endpoint, out of reach;
//   - redirects are followed by hand so each hop is re-checked, rather than
//     letting a public URL bounce us somewhere private;
//   - a timeout and a byte cap, so a slow or endless response can't tie up a
//     worker;
//   - only HTML and raster images are read, and each only when the response
//     says it is one.
//
// Being signed in and rate limited is the callers' half of the fence; it lives
// in the routes and the MCP tools, next to the session or grant they already
// have.
//
// Residual risk, accepted knowingly: between the DNS check and the connection,
// a hostile name server could answer differently (DNS rebinding). Closing that
// needs connecting by IP with a pinned Host header, which fetch() cannot
// express; it is the same best-effort posture documented for the rest of this
// GitHub-as-backend design.

import { promises as dns } from "node:dns";

import { isPublicAddress } from "@/lib/net/private-address";

const DEFAULT_TIMEOUT_MS = 6_000;
const DEFAULT_MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

export type FetchPageResult =
  | { ok: true; url: string; html: string }
  | { ok: false; reason: "unsupported-url" | "unreachable" | "not-html" };

export type FetchImageResult =
  | { ok: true; url: string; contentType: string; bytes: Uint8Array }
  | { ok: false; reason: "unsupported-url" | "unreachable" | "not-image" | "too-large" };

/** Refuses anything that isn't a public http(s) URL. */
async function assertFetchable(raw: string): Promise<URL | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // A literal IP is checked directly; a name is checked on every address it
  // resolves to, since one public answer alongside a private one is enough.
  try {
    const addresses = await dns.lookup(url.hostname, { all: true });
    if (addresses.length === 0) return null;
    if (!addresses.every((a) => isPublicAddress(a.address))) return null;
  } catch {
    return null;
  }
  return url;
}

/** Reads at most `maxBytes` of the body as text. */
async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (total >= maxBytes) {
      await reader.cancel();
      break;
    }
  }
  return text;
}

/**
 * One fenced GET, redirects walked by hand so every hop is re-checked. The
 * returned `url` is the address actually read — the last hop — which is what
 * relative links in a page have to be resolved against.
 *
 * Shared so that fetching an image cannot drift away from fetching a page:
 * there is one fence, and anything that reaches outside goes through it.
 */
async function fetchFenced(
  requested: string,
  { accept, userAgent, signal }: { accept: string; userAgent: string; signal: AbortSignal },
): Promise<
  { ok: true; url: string; res: Response } | { ok: false; reason: "unsupported-url" | "unreachable" }
> {
  let target = await assertFetchable(requested);
  if (!target) return { ok: false, reason: "unsupported-url" };

  let res: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    res = await fetch(target, {
      method: "GET",
      redirect: "manual",
      signal,
      headers: {
        // Sites serve very different bytes to unknown agents; ask plainly for
        // what we can read and identify ourselves.
        Accept: accept,
        "User-Agent": userAgent,
      },
      cache: "no-store",
    });
    if (res.status < 300 || res.status >= 400) break;
    const location = res.headers.get("location");
    if (!location) break;
    // Re-run the whole check on the hop: a public URL must not be able to
    // redirect us onto a private one.
    const next = await assertFetchable(new URL(location, target).toString());
    if (!next) return { ok: false, reason: "unsupported-url" };
    target = next;
    res = null;
  }

  if (!res || !res.ok) return { ok: false, reason: "unreachable" };
  return { ok: true, url: target.toString(), res };
}

/**
 * Fetch `requested` as HTML through the fence above. The returned `url` is the
 * address actually read — the last hop of any redirect chain — which is what
 * relative links in the page have to be resolved against.
 */
export async function fetchPublicHtml(
  requested: string,
  {
    userAgent,
    maxBytes = DEFAULT_MAX_BYTES,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  }: { userAgent: string; maxBytes?: number; timeoutMs?: number },
): Promise<FetchPageResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const fetched = await fetchFenced(requested, {
      accept: "text/html,application/xhtml+xml",
      userAgent,
      signal: controller.signal,
    });
    if (!fetched.ok) return fetched;

    const contentType = fetched.res.headers.get("content-type") ?? "";
    if (!/^text\/html|^application\/xhtml\+xml/i.test(contentType)) {
      return { ok: false, reason: "not-html" };
    }
    return { ok: true, url: fetched.url, html: await readCapped(fetched.res, maxBytes) };
  } catch {
    return { ok: false, reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch `requested` as an image through the same fence.
 *
 * Two things differ from the HTML side, both because the bytes are kept rather
 * than read. The response must call itself an image — not a filter on its own,
 * since a header is only a claim, but it stops this being a general-purpose
 * fetcher for a connector. And the cap refuses rather than truncates: half a
 * page still reads, half an image is a corrupt file nobody asked to commit.
 */
export async function fetchPublicImage(
  requested: string,
  {
    userAgent,
    maxBytes = DEFAULT_MAX_BYTES,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  }: { userAgent: string; maxBytes?: number; timeoutMs?: number },
): Promise<FetchImageResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const fetched = await fetchFenced(requested, {
      accept: "image/*",
      userAgent,
      signal: controller.signal,
    });
    if (!fetched.ok) return fetched;

    const contentType = (fetched.res.headers.get("content-type") ?? "").trim();
    if (!/^image\//i.test(contentType)) return { ok: false, reason: "not-image" };

    // A declared length that is already over the cap saves reading the body.
    const declared = Number(fetched.res.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > maxBytes) {
      await fetched.res.body?.cancel();
      return { ok: false, reason: "too-large" };
    }

    const bytes = await readBytesCapped(fetched.res, maxBytes);
    if (!bytes) return { ok: false, reason: "too-large" };
    return { ok: true, url: fetched.url, contentType, bytes };
  } catch {
    return { ok: false, reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** The whole body, or null once it goes past `maxBytes`. */
async function readBytesCapped(res: Response, maxBytes: number): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
