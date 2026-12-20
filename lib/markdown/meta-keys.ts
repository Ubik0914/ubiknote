// The frontmatter keys the properties panel offers when a property is added
// to a note. A workspace keeps its own list in settings.json (`propertyKeys`),
// edited under Settings → Properties; until it does, the list is the keys the
// app reads itself (DEFAULT_PROPERTY_KEYS).
//
// A note may carry any other key — written by hand, by another tool, by MCP —
// and those are shown and edited like the rest, but the panel only adds keys
// from the list, so a note does not grow a `Status:` beside a `status:`.

import { NOTE_COLORS } from "./note-color";

export type PropertyKind = "text" | "list" | "choice";
export const PROPERTY_KINDS: readonly PropertyKind[] = ["text", "list", "choice"];

export type PropertyKeySpec =
  /** One line of text. */
  | { key: string; kind: "text" }
  /** A list, edited as chips. */
  | { key: string; kind: "list" }
  /** One of a fixed set of values. */
  | { key: string; kind: "choice"; choices: string[] };

/** The keys the app reads itself: the list until a workspace sets its own. */
export const DEFAULT_PROPERTY_KEYS: PropertyKeySpec[] = [
  // The heading shown instead of the file name (lib/workspace/note-preview.ts).
  { key: "title", kind: "text" },
  // lib/workspace/tags.ts reads these alongside #tags in the body.
  { key: "tags", kind: "list" },
  // Other names a [[link]] may use for the note (lib/workspace/aliases.ts).
  { key: "aliases", kind: "list" },
  // The note's type and status (lib/workspace/note-types.ts, note-meta.ts).
  { key: "type", kind: "text" },
  { key: "status", kind: "text" },
  // The icon and colour pickers beside the title write these too.
  { key: "icon", kind: "text" },
  { key: "color", kind: "choice", choices: [...NOTE_COLORS] },
];

/** Most a list may hold — a settings file is not a database. */
export const MAX_PROPERTY_KEYS = 50;
export const MAX_PROPERTY_CHOICES = 50;

/**
 * Whether `key` can be written as a frontmatter key as it is: non-empty, one
 * line, no surrounding spaces, no colon, and not starting with a character
 * that would make the line mean something else in YAML (`#` a comment, `-` a
 * list item, quotes and brackets a different kind of value).
 */
export function isValidPropertyKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 64 &&
    key === key.trim() &&
    !/[:\r\n]/.test(key) &&
    !/^[#\-'"[\]{}&*!|>%@`,?]/.test(key)
  );
}

/** A choice value: one line, trimmed, non-empty. */
function cleanChoice(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t && !/[\r\n]/.test(t) ? t : null;
}

/**
 * Reads `propertyKeys` from settings.json. Tolerant, like every setting: an
 * entry that is not usable — an invalid or repeated key, an unknown kind, a
 * choice key with no choices — is dropped rather than failing the file, and a
 * value that is not a list at all falls back.
 */
export function parsePropertyKeys(value: unknown, fallback: PropertyKeySpec[]): PropertyKeySpec[] {
  if (!Array.isArray(value)) return fallback;
  const out: PropertyKeySpec[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (out.length >= MAX_PROPERTY_KEYS) break;
    if (!entry || typeof entry !== "object") continue;
    const { key, kind, choices } = entry as { key?: unknown; kind?: unknown; choices?: unknown };
    if (typeof key !== "string" || !isValidPropertyKey(key) || seen.has(key)) continue;
    if (kind === "text" || kind === "list") {
      out.push({ key, kind });
    } else if (kind === "choice") {
      const list = Array.isArray(choices) ? choices.map(cleanChoice).filter((c): c is string => c !== null) : [];
      const unique = [...new Set(list)].slice(0, MAX_PROPERTY_CHOICES);
      if (unique.length === 0) continue;
      out.push({ key, kind, choices: unique });
    } else {
      continue;
    }
    seen.add(key);
  }
  return out;
}

/** The spec for `key` in `keys`, or null for a key the list does not offer. */
export function propertyKeySpec(keys: readonly PropertyKeySpec[], key: string): PropertyKeySpec | null {
  return keys.find((m) => m.key === key) ?? null;
}
