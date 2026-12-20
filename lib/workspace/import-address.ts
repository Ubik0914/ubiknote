// An address that clips a web page into the workspace:
//
//   /workspace/note/<owner>/<repo>/<folder>/url=<page address>
//
// e.g. /workspace/note/owner/notes/Import/url=https://example.com/post?id=1
// opens a page that fetches example.com/post, turns it into Markdown and saves
// it as a note in Import/ — the same import as "URLから取り込み" in the + menu,
// reached by typing or by a bookmarklet, the way r.jina.ai/<url> is.
//
// The page's address arrives in pieces: the router splits it at every `/`, a
// browser or proxy may fold `https://` to `https:/`, and its query string is
// this page's query string. This puts it back together.

import { joinPathSegments, safeRepoPath } from "@/lib/workspace/path";

export type ImportAddress = {
  /** The folder the note goes in; "" for the root. */
  dir: string;
  /** The page to import, as an absolute http(s) address. */
  url: string;
};

const MARK = "url=";

/** The import an address asks for, or null when it is an ordinary note path. */
export function parseImportAddress(
  segments: readonly string[],
  search: Record<string, string | string[] | undefined> = {},
): ImportAddress | null {
  const decoded = segments.map((s) => joinPathSegments([s]));
  const at = decoded.findIndex((s) => s.startsWith(MARK));
  if (at === -1) return null;

  const dirRaw = decoded.slice(0, at).join("/");
  const dir = dirRaw === "" ? "" : safeRepoPath(dirRaw);
  if (dir === null) return null;

  let raw = [decoded[at].slice(MARK.length), ...decoded.slice(at + 1)].join("/").trim();
  if (!raw) return null;
  // Given encoded whole (url=https%3A%2F%2F…): the decode above already undid it.
  // `https:/host` (a folded double slash) or `https:host`: put the slashes back.
  raw = raw.replace(/^(https?):\/*/i, (_m, scheme: string) => `${scheme.toLowerCase()}://`);
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw.replace(/^\/+/, "")}`;

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) query.append(key, v);
  }
  const qs = query.toString();
  if (qs) raw += (raw.includes("?") ? "&" : "?") + qs;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
  return { dir, url: url.toString() };
}
