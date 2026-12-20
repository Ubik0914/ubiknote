// The workspace as a graph: every note a node, every link between two notes an
// edge. Pure — the graph view (components/graph/) draws what this returns.
//
// A link is a `[[wiki link]]` (resolved the way the renderer resolves it,
// lib/workspace/resolve.ts) or a Markdown link to a `.md` file, relative to the
// note it is in. A wiki link to a note that does not exist yet can be kept as a
// node of its own — a "ghost", drawn hollow — so the notes waiting to be
// written show where they would sit. Links are undirected and counted once:
// two notes that link to each other are one edge.

import { aliasMap } from "@/lib/workspace/aliases";
import { registerAliases, resolveNoteTarget } from "@/lib/workspace/resolve";

export type GraphNode = {
  /** The note's path; a ghost's is `ghost:` + its lowercased target. */
  id: string;
  /** What the node is labelled with: the file name, or the link's text. */
  title: string;
  /** The top-level folder, "" at the root — the node's colour. */
  folder: string;
  /** How many edges meet here. */
  degree: number;
  /** A link target with no note behind it. */
  ghost: boolean;
};

export type GraphLink = { source: string; target: string };

export type Graph = { nodes: GraphNode[]; links: GraphLink[] };

export type GraphOptions = {
  /** Keep notes with no links at all. */
  orphans: boolean;
  /** Keep wiki links to notes that do not exist as ghost nodes. */
  unresolved: boolean;
};

const WIKI_LINK = /(!?)\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|[^[\]]*)?\]\]/g;
const MD_LINK = /\]\(\s*<?([^)\s>]+?\.md)(?:#[^)\s>]*)?>?(?:\s+"[^"]*")?\s*\)/gi;

const basename = (path: string) => path.split("/").pop() ?? path;
const stripMd = (name: string) => name.replace(/\.md$/i, "");

/** A path relative to `fromDir`, with `.` and `..` worked out; null if it escapes. */
function joinRelative(fromDir: string, href: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    decoded = href;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(decoded)) return null; // a URL, not a note
  const parts = decoded.startsWith("/") ? [] : fromDir ? fromDir.split("/") : [];
  for (const seg of decoded.replace(/^\/+/, "").split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

/** A wiki target that names something other than a note (an image, a PDF). */
function isAsset(target: string): boolean {
  const ext = /\.([a-z0-9]+)$/i.exec(target.trim())?.[1]?.toLowerCase();
  return ext !== undefined && ext !== "md";
}

export function buildGraph(
  notes: readonly { path: string; content: string }[],
  options: GraphOptions,
): Graph {
  // With the notes' aliases, so a link written `[[Alias]]` is an edge too.
  const paths = registerAliases(
    notes.map((n) => n.path),
    aliasMap(notes),
  );
  const known = new Map(paths.map((p) => [p.toLowerCase(), p]));
  const edges = new Map<string, GraphLink>();
  const ghosts = new Map<string, string>();
  const addEdge = (a: string, b: string) => {
    if (a === b) return;
    const [source, target] = a < b ? [a, b] : [b, a];
    const key = `${source}\n${target}`;
    if (!edges.has(key)) edges.set(key, { source, target });
  };

  for (const { path, content } of notes) {
    if (!content.includes("[[") && !content.includes("](")) continue;
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    for (const m of content.matchAll(WIKI_LINK)) {
      const target = m[2].trim();
      if (!target || isAsset(target)) continue;
      const resolved = resolveNoteTarget(target, paths);
      if (resolved) addEdge(path, resolved);
      else if (options.unresolved && m[1] !== "!") {
        const id = `ghost:${stripMd(target).toLowerCase()}`;
        if (!ghosts.has(id)) ghosts.set(id, stripMd(basename(target)));
        addEdge(path, id);
      }
    }
    for (const m of content.matchAll(MD_LINK)) {
      const joined = joinRelative(dir, m[1]);
      const resolved = joined ? known.get(joined.toLowerCase()) : undefined;
      if (resolved) addEdge(path, resolved);
    }
  }

  const links = [...edges.values()];
  const degree = new Map<string, number>();
  for (const { source, target } of links) {
    degree.set(source, (degree.get(source) ?? 0) + 1);
    degree.set(target, (degree.get(target) ?? 0) + 1);
  }

  const nodes: GraphNode[] = [];
  for (const path of paths) {
    const d = degree.get(path) ?? 0;
    if (d === 0 && !options.orphans) continue;
    nodes.push({
      id: path,
      title: stripMd(basename(path)),
      folder: path.includes("/") ? path.slice(0, path.indexOf("/")) : "",
      degree: d,
      ghost: false,
    });
  }
  for (const [id, title] of ghosts) {
    nodes.push({ id, title, folder: "", degree: degree.get(id) ?? 0, ghost: true });
  }
  return { nodes, links };
}

/** The folders that hold the most notes, biggest first, for the legend's colours. */
export function topFolders(nodes: readonly GraphNode[], limit: number): string[] {
  const count = new Map<string, number>();
  for (const n of nodes) {
    if (n.ghost || n.folder === "") continue;
    count.set(n.folder, (count.get(n.folder) ?? 0) + 1);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([folder]) => folder);
}
