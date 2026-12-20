// A minimal frontmatter reader for the browser, where gray-matter (which the
// server's note page uses) is not loaded. Used by the notes that are read in
// the browser: the local workspace's, and a GitHub workspace's read offline.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

// Minimal frontmatter reader for the properties aside: pulls simple `key: value`
// scalars out of the leading block. Anything richer (nested maps, flow arrays)
// is left out rather than mis-parsed — the note body is unaffected either way.
export function readFrontmatter(content: string): {
  data: Record<string, unknown>;
  body: string;
} {
  const m = FRONTMATTER_RE.exec(content);
  if (!m) return { data: {}, body: content };
  const data: Record<string, unknown> = {};
  for (const line of m[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    if (!key || /^\s/.test(line)) continue;
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value !== "") data[key] = value;
  }
  return { data, body: content.slice(m[0].length) };
}
