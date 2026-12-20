// Read/write a note's leading YAML frontmatter as an ordered list of simple
// key/value fields, for the in-note Properties editor.
//
// Like note-icon.ts, this deliberately avoids a YAML library: it recognises the
// common shapes (top-level `key: scalar`, flow lists `key: [a, b]`, and block
// lists `key:\n  - a`) and treats every value as text. Anything it can't
// confidently round-trip (nested maps, block scalars, comments, anchors) makes
// the block "not editable" — the caller then shows it read-only and points the
// user at the source editor, so a note's frontmatter is never corrupted.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
// A top-level (unindented) `key:` line. The key stops at the first colon.
const KEY_RE = /^([^\s#][^:]*?):[ \t]*(.*)$/;
const BLOCK_ITEM_RE = /^[ \t]+-[ \t]+(.*)$/;

export type FrontmatterField =
  | { key: string; kind: "text"; value: string }
  | { key: string; kind: "list"; items: string[] };

export type ParsedFrontmatter = {
  /** Whether the note already has a `--- … ---` block. */
  hasBlock: boolean;
  /** False when the block holds constructs this module won't rewrite. */
  editable: boolean;
  fields: FrontmatterField[];
};

function stripQuotes(s: string): string {
  const t = s.trim();
  if (
    t.length >= 2 &&
    ((t.startsWith('"') && t.endsWith('"')) ||
      (t.startsWith("'") && t.endsWith("'")))
  ) {
    return t.slice(1, -1);
  }
  return t;
}

// Splits a flow-list body (`a, "b, c", d`) on top-level commas, honouring
// quotes so a comma inside a quoted item doesn't split it.
function splitFlow(body: string): string[] {
  const items: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  for (const ch of body) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ",") {
      items.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== "" || items.length > 0) items.push(cur.trim());
  return items.filter((s) => s.length > 0);
}

/**
 * Parses a note's leading frontmatter into ordered fields. A note with no block
 * yields `{ hasBlock: false, editable: true, fields: [] }` (a block can be
 * created by adding a field). Sets `editable: false` when the block contains
 * anything this module can't safely round-trip.
 */
export function parseFrontmatter(raw: string): ParsedFrontmatter {
  const fm = FRONTMATTER_RE.exec(raw);
  if (!fm) return { hasBlock: false, editable: true, fields: [] };

  const lines = fm[1].split(/\r?\n/);
  const fields: FrontmatterField[] = [];
  let editable = true;

  for (let i = 0; i < lines.length && editable; i += 1) {
    const line = lines[i];
    if (line.trim() === "") continue; // blank separators are dropped on rewrite
    if (/^\s*#/.test(line)) {
      editable = false; // comments would be lost — leave the block untouched
      break;
    }
    const m = KEY_RE.exec(line);
    if (!m) {
      editable = false; // indented/continuation line we didn't expect
      break;
    }
    const key = m[1].trim();
    const rest = m[2];

    if (rest.trim() !== "") {
      const t = rest.trim();
      if (t.startsWith("[") && t.endsWith("]")) {
        fields.push({ key, kind: "list", items: splitFlow(t.slice(1, -1)) });
      } else {
        fields.push({ key, kind: "text", value: stripQuotes(t) });
      }
      continue;
    }

    // Empty value: a block list may follow, or it's an empty scalar.
    const items: string[] = [];
    let j = i + 1;
    while (j < lines.length) {
      const item = BLOCK_ITEM_RE.exec(lines[j]);
      if (!item) break;
      items.push(stripQuotes(item[1]));
      j += 1;
    }
    if (items.length > 0) {
      fields.push({ key, kind: "list", items });
      i = j - 1;
    } else if (j < lines.length && /^\s+\S/.test(lines[j])) {
      editable = false; // nested map / block scalar under this key
      break;
    } else {
      fields.push({ key, kind: "text", value: "" });
    }
  }

  return { hasBlock: true, editable, fields };
}

// Wraps a scalar in double quotes when leaving it bare would change its meaning
// (YAML indicators, leading/trailing space, empty, or a value that would parse
// as a number/bool/null).
function quoteScalar(value: string): string {
  const needsQuote =
    value === "" ||
    value !== value.trim() ||
    /^[[\]{}>|*&!%@`"',#?:-]/.test(value) ||
    /[:#]\s/.test(value) ||
    /^(true|false|null|yes|no|on|off|~)$/i.test(value) ||
    /^[+-]?(\d|\.\d)/.test(value);
  if (!needsQuote) return value;
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Rewrites `raw`'s frontmatter to exactly `fields`, preserving the note body.
 * Fields with a blank key are dropped; when no fields remain the whole block is
 * removed. Line endings follow the note's existing style. Produces canonical
 * output (scalars quoted only when needed, lists as block lists).
 */
export function applyFrontmatter(raw: string, fields: FrontmatterField[]): string {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const fm = FRONTMATTER_RE.exec(raw);
  const body = fm ? raw.slice(fm[0].length) : raw;

  const kept = fields.filter((f) => f.key.trim() !== "");
  if (kept.length === 0) return body;

  const inner: string[] = [];
  for (const field of kept) {
    const key = field.key.trim();
    if (field.kind === "list") {
      if (field.items.length === 0) {
        inner.push(`${key}: []`);
      } else {
        inner.push(`${key}:`);
        for (const item of field.items) inner.push(`  - ${quoteScalar(item)}`);
      }
    } else {
      inner.push(`${key}: ${quoteScalar(field.value)}`);
    }
  }

  const block = `---${eol}${inner.join(eol)}${eol}---${eol}`;
  if (!fm) {
    // No block yet — prepend one, keeping a blank line before the body so the
    // text isn't glued to the closing fence.
    const spaced = body.startsWith(eol) || body === "" ? body : `${eol}${body}`;
    return block + spaced;
  }
  return block + body;
}
