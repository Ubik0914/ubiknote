import type { GithubTreeEntry } from "@/lib/github/types";
import { isHtml, isImage } from "@/lib/workspace/path";
import { isCanvasPath } from "@/lib/canvas/json-canvas";

export type TreeNode = {
  name: string;
  path: string;
  type: "file" | "dir";
  /** Only for Markdown files: convenience flag for the UI. */
  isMarkdown: boolean;
  /** Only for image files: convenience flag for the UI's "show images" toggle. */
  isImage: boolean;
  /** Only for `.html` / `.htm` files, which open in a sandboxed viewer. */
  isHtml: boolean;
  /** Only for `.canvas` files (JSON Canvas, #870), which open in the canvas view. */
  isCanvas?: boolean;
  /** Only for directories: true when the folder holds a `.meta` marker file. */
  hasMeta: boolean;
  children: TreeNode[];
  /**
   * Shown before the server has it: a write that is still on its way, laid
   * over the tree optimistically (lib/workspace/optimistic-tree.ts).
   */
  pending?: boolean;
};

/**
 * Builds a nested folder/file tree from GitHub's flat tree entries.
 * Folders are sorted before files; both alphabetically (case-insensitive).
 */
export function buildFileTree(entries: GithubTreeEntry[]): TreeNode[] {
  const root: TreeNode = {
    name: "",
    path: "",
    type: "dir",
    isMarkdown: false,
    isImage: false,
    isHtml: false,
    hasMeta: false,
    children: [],
  };

  for (const entry of entries) {
    if (entry.type !== "blob") continue; // directories are created implicitly
    const parts = entry.path.split("/");
    const filename = parts[parts.length - 1];
    const isMeta = filename === ".meta";
    let current = root;

    parts.forEach((part, index) => {
      const isLeaf = index === parts.length - 1;
      if (isLeaf && isMeta) {
        // Don't add .meta as a visible node, but remember that its parent
        // directory carries the marker so the UI keeps showing the folder
        // even when it holds nothing else.
        current.hasMeta = true;
        return;
      }
      const path = parts.slice(0, index + 1).join("/");

      let child = current.children.find((c) => c.name === part);
      if (!child) {
        child = {
          name: part,
          path,
          type: isLeaf ? "file" : "dir",
          isMarkdown: isLeaf ? part.toLowerCase().endsWith(".md") : false,
          isImage: isLeaf ? isImage(part) : false,
          isHtml: isLeaf ? isHtml(part) : false,
          isCanvas: isLeaf ? isCanvasPath(part) : false,
          hasMeta: false,
          children: [],
        };
        current.children.push(child);
      }
      current = child;
    });
  }

  sortTree(root);
  return root.children;
}

/** Returns the path of the first Markdown file in DFS order, or null if none. */
export function firstMarkdownPath(nodes: TreeNode[]): string | null {
  for (const node of nodes) {
    if (node.type === "file" && node.isMarkdown) return node.path;
    if (node.type === "dir") {
      const found = firstMarkdownPath(node.children);
      if (found) return found;
    }
  }
  return null;
}

function sortTree(node: TreeNode): void {
  node.children.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  node.children.forEach(sortTree);
}
