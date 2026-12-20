// Move a top-level Markdown block to a new position by relocating its line
// range in the source. Ranges come from the renderer (mdast positions), which
// are authoritative, so this never re-parses block boundaries itself — it only
// shuffles whole line ranges and tidies the blank-line separators at the two
// seams. Lines *inside* a block (e.g. blank lines within a fenced code block)
// are moved verbatim and never touched.

export type LineRange = { start: number; end: number }; // 1-based, inclusive

// A standalone thematic break (`---` / `***` / `___`). It only renders as a
// rule when blank-separated from its neighbours (`text\n---` is a setext
// heading instead) — moveBlock keeps that separation intact when relocating
// one rather than folding the blank lines into the block itself.
const HR_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;

// A bullet/todo or ordered list marker line. A run of these fans out to one
// block per line, same as a paragraph of prose (see `isPlainTextLine`) — each
// list item gets its own drag handle rather than the whole list moving as a
// unit.
const LIST_MARKER_RE = /^(?:[-*+]\s|\d+[.)]\s)/;
function isListMarkerLine(line: string): boolean {
  return LIST_MARKER_RE.test(line.trim());
}

const HEADING_RE = /^#{1,6}\s/;

/**
 * A line that is a block all by itself, however it is surrounded.
 *
 * Runs are otherwise gathered between blank lines, which is right for the
 * things that span lines — a table, a quote, a list item and its wrapped
 * continuation. It is wrong for these two. A heading *is* one line; a fence is
 * a region with its own two ends. Written without a blank line before the next
 * thing — `## Title` straight onto a ```` ```mermaid ```` — they used to come
 * out as a single block, so one handle, one highlight and one drag covered the
 * heading and the diagram under it together.
 */
function isStandaloneLine(line: string): boolean {
  const t = line.trim();
  return HEADING_RE.test(t) || /^(?:```+|~~~+)/.test(t);
}

/**
 * A "normal text" line: plain prose with no block-level Markdown marker. Each
 * such line is treated as its own block (Notion-style), so a paragraph typed as
 * several consecutive lines gets one drag handle per line. Lines that carry a
 * marker (heading, list, quote, rule, fence, table row) are not plain text and
 * stay grouped with their run.
 */
function isPlainTextLine(line: string): boolean {
  const t = line.trim();
  if (t === "") return false;
  if (/^#{1,6}\s/.test(t)) return false; // heading
  if (/^>/.test(t)) return false; // blockquote
  if (/^[-*+]\s/.test(t)) return false; // bullet / todo
  if (/^\d+[.)]\s/.test(t)) return false; // ordered list
  if (HR_RE.test(t)) return false; // thematic break
  if (/^(?:```+|~~~+)/.test(t)) return false; // fence marker
  if (t.includes("|")) return false; // table row
  return true;
}

/**
 * Segment `text` into top-level block line ranges (1-based, inclusive). Every
 * line belongs to some block — each blank line is a block in its own right (so
 * it gets a gutter handle and can be moved/duplicated/deleted like any other
 * block), never folded into a neighbour and never merged with an adjacent
 * blank line: a run of several consecutive blank lines fans out to one block
 * per line, the same way a paragraph's lines do. A fenced code block
 * (``` / ~~~) stays whole across any blank lines it contains — those are
 * inside the fence, not a separator between blocks. A leading YAML
 * frontmatter block (`---` … `---`) is skipped so it doesn't get a drag
 * handle. A run of plain text lines, and separately a run of list-marker
 * lines, each fan out to one block per line (see `isPlainTextLine` /
 * `isListMarkerLine`); other structured or mixed runs (tables, quotes, a list
 * item's wrapped continuation line, fences) stay whole. This is the block
 * model the editor gutter hangs handles off; block operations then reuse
 * `moveBlock`.
 */
export function topLevelBlocks(text: string): LineRange[] {
  const lines = text.split("\n");
  const blocks: LineRange[] = [];
  let cur: LineRange | null = null;
  let curBlank = false; // whether `cur` is a run of blank lines
  let curStandalone = false; // whether `cur` is a heading or a fenced region
  let fence = ""; // "```" or "~~~" while inside a fenced code block, else ""

  let start = 0;
  // Skip a leading frontmatter block: --- … --- at the very top.
  if (lines[0]?.trim() === "---") {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") {
        start = i + 1;
        break;
      }
    }
  }

  for (let i = start; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const fenceMark = /^(```+|~~~+)/.exec(trimmed)?.[1];
    if (fence) {
      if (cur) cur.end = i + 1;
      if (fenceMark && fenceMark[0] === fence[0]) fence = "";
      continue;
    }
    const isBlank = trimmed === "";
    const standalone = isStandaloneLine(lines[i]);
    // A blank line only continues `cur` when `cur` is itself a blank run —
    // otherwise it starts a new (blank) block, ending whatever came before.
    // A heading or a fence neither joins the run before it nor lets the line
    // after it join (see `isStandaloneLine`).
    if (cur && curBlank === isBlank && !standalone && !curStandalone) {
      cur.end = i + 1;
    } else {
      cur = { start: i + 1, end: i + 1 };
      blocks.push(cur);
      curBlank = isBlank;
      curStandalone = standalone;
    }
    if (fenceMark) fence = fenceMark[0].repeat(3);
  }

  // Split an all-plain-text or all-list-marker run into one block per line —
  // a paragraph's lines and a list's items are each their own block. Blank
  // runs fan out the same way (one block per blank line); fences, tables,
  // quotes and other structured/mixed runs stay whole.
  const out: LineRange[] = [];
  for (const b of blocks) {
    if (lines[b.start - 1].trim() === "") {
      // Blank run — one block per blank line, so every empty line gets its own
      // gutter handle rather than the whole run sharing a single one.
      for (let ln = b.start; ln <= b.end; ln++) out.push({ start: ln, end: ln });
      continue;
    }
    let allPlain = true;
    let allList = true;
    for (let ln = b.start; ln <= b.end; ln++) {
      if (!isPlainTextLine(lines[ln - 1])) allPlain = false;
      if (!isListMarkerLine(lines[ln - 1])) allList = false;
    }
    if ((allPlain || allList) && b.end > b.start) {
      for (let ln = b.start; ln <= b.end; ln++) out.push({ start: ln, end: ln });
    } else {
      out.push(b);
    }
  }
  return out;
}

/** The top-level block whose range contains 1-based `line`, or null. */
export function blockAtLine(text: string, line: number): LineRange | null {
  for (const b of topLevelBlocks(text)) {
    if (line >= b.start && line <= b.end) return b;
  }
  return null;
}

/**
 * Move the block containing `line` up/down past its neighbour and report where
 * the caret should follow (so a keyboard move keeps the caret on the block).
 * A blank-line block sitting next to it is skipped when picking the neighbour
 * to swap with — a blank run has no gutter-visible "content" to trade places
 * with, so a keyboard move always swaps with the nearest real block, the same
 * as before blank lines got their own block entries. Returns null at the ends
 * or when `line` isn't in a block. `cursorLine` assumes the single-blank-line
 * separation `moveBlock` maintains.
 */
export function moveBlockByLine(
  text: string,
  line: number,
  dir: "up" | "down",
): { text: string; cursorLine: number } | null {
  const lines = text.split("\n");
  const blocks = topLevelBlocks(text);
  const isBlankBlock = (b: LineRange) => lines[b.start - 1].trim() === "";
  const idx = blocks.findIndex((b) => line >= b.start && line <= b.end);
  if (idx < 0) return null;
  const cur = blocks[idx];
  const offset = line - cur.start;
  if (dir === "up") {
    let j = idx - 1;
    while (j >= 0 && isBlankBlock(blocks[j])) j--;
    if (j < 0) return null;
    const prev = blocks[j];
    const out = moveBlock(text, cur, prev, "before");
    if (out == null) return null;
    return { text: out, cursorLine: prev.start + offset };
  }
  let j = idx + 1;
  while (j < blocks.length && isBlankBlock(blocks[j])) j++;
  if (j >= blocks.length) return null;
  const next = blocks[j];
  const out = moveBlock(text, cur, next, "after");
  if (out == null) return null;
  const nextSize = next.end - next.start + 1;
  // One blank line sits between the two blocks unless they're line-adjacent
  // (a tight paragraph), in which case the move keeps them adjacent.
  const sep = next.start === cur.end + 1 ? 0 : 1;
  return { text: out, cursorLine: cur.start + nextSize + sep + offset };
}

/** Duplicate the block containing `line`; caret lands on the copy. */
export function duplicateBlock(
  text: string,
  line: number,
): { text: string; cursorLine: number } | null {
  const b = blockAtLine(text, line);
  if (!b) return null;
  const lines = text.split("\n");
  const n = lines.length;
  const block = lines.slice(b.start - 1, b.end);
  const blankAt = (ln: number) => ln >= 1 && ln <= n && lines[ln - 1].trim() === "";
  // A tight paragraph line (a single plain line sitting directly against a
  // non-blank neighbour) copies as an adjacent line, so the duplicate joins the
  // same paragraph rather than becoming a blank-separated block. A blank-edged
  // block (`---`) already carries its own separator. Otherwise insert one blank.
  const tight =
    b.start === b.end &&
    !blankAt(b.start) &&
    ((b.end < n && !blankAt(b.end + 1)) || (b.start > 1 && !blankAt(b.start - 1)));
  const sep = block[0].trim() === "" || tight ? [] : [""];
  const out = [...lines.slice(0, b.end), ...sep, ...block, ...lines.slice(b.end)];
  // Renumbering keeps the line count, so the caret line stays valid.
  return {
    text: renumberOrderedLists(out.join("\n")),
    cursorLine: b.end + sep.length + 1,
  };
}

/** Delete the block containing `line` (plus one adjacent blank separator). */
export function deleteBlock(
  text: string,
  line: number,
): { text: string; cursorLine: number } | null {
  const b = blockAtLine(text, line);
  if (!b) return null;
  const lines = text.split("\n");
  let from = b.start - 1; // 0-based, inclusive
  let to = b.end - 1;
  if (lines[to + 1]?.trim() === "") to += 1;
  else if (from > 0 && lines[from - 1]?.trim() === "") from -= 1;
  const out = [...lines.slice(0, from), ...lines.slice(to + 1)];
  // Removing an item renumbers the rest of its ordered list; line count is
  // unchanged by the renumber, so the caret line stays valid.
  const text2 = renumberOrderedLists(out.join("\n"));
  const cursorLine = Math.min(from + 1, Math.max(out.length, 1));
  return { text: text2, cursorLine };
}

// A top-level ordered-list marker (`1.` / `2)`), capturing the number, its
// punctuation and the single space after it. Only column-0 markers match — a
// nested/indented ordered item is left to its own (sub-list) numbering.
const ORDERED_MARKER_RE = /^(\d+)([.)])(\s)/;

/**
 * Renumber every top-level ordered list in `text` so its items read `1.`, `2.`,
 * `3.`, … in document order — the fix a reorder needs (`2. b` dragged above
 * `1. a` becomes `1. b`, `2. a`). Each contiguous list restarts at 1. A run
 * continues across blank lines (a loose list is still one list) and across
 * nested/indented lines (a sub-list or a wrapped continuation), and ends at the
 * first non-indented line that isn't an ordered item. Lines inside fenced code
 * blocks are never touched, and nested ordered lists keep their own numbers.
 * The line count never changes, so caret lines computed by the block ops stay
 * valid.
 */
export function renumberOrderedLists(text: string): string {
  const lines = text.split("\n");
  let next: number | null = null; // next number for the active top-level run
  let fence = "";
  const out = lines.map((line) => {
    const trimmed = line.trim();
    const fenceMark = /^(```+|~~~+)/.exec(trimmed)?.[1];
    if (fence) {
      if (fenceMark && fenceMark[0] === fence[0]) fence = "";
      return line;
    }
    if (fenceMark) {
      fence = fenceMark[0];
      return line;
    }
    // Blank and indented lines (nested items, wrapped continuations) neither
    // renumber nor break the top-level run.
    if (trimmed === "" || /^\s/.test(line)) return line;

    const m = ORDERED_MARKER_RE.exec(line);
    if (!m) {
      next = null; // a non-list top-level block ends the run
      return line;
    }
    const n = next ?? 1; // each list restarts at 1
    next = n + 1;
    return line.replace(ORDERED_MARKER_RE, `${n}${m[2]}${m[3]}`);
  });
  return out.join("\n");
}

export type BlockType =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "ordered"
  | "quote"
  | "todo";

// Strip any leading block marker (todo before bullet so `- [ ]` wins).
function stripBlockPrefix(line: string): string {
  return line.replace(
    /^\s*(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/,
    "",
  );
}

/** Turn the block containing `line` into another block type (Notion "turn into"). */
export function transformBlock(
  text: string,
  line: number,
  type: BlockType,
): string | null {
  const b = blockAtLine(text, line);
  if (!b) return null;
  const lines = text.split("\n");
  const body = lines.slice(b.start - 1, b.end).map(stripBlockPrefix);
  let out: string[];
  switch (type) {
    case "text":
      out = body;
      break;
    case "h1":
    case "h2":
    case "h3": {
      const hashes = "#".repeat(Number(type[1])) + " ";
      out = body.map((l, i) => (i === 0 ? hashes + l : l));
      break;
    }
    case "bullet":
      out = body.map((l) => `- ${l}`);
      break;
    case "ordered":
      out = body.map((l, i) => `${i + 1}. ${l}`);
      break;
    case "quote":
      out = body.map((l) => `> ${l}`);
      break;
    case "todo":
      out = body.map((l) => `- [ ] ${l}`);
      break;
  }
  const next = [...lines.slice(0, b.start - 1), ...out, ...lines.slice(b.end)];
  return renumberOrderedLists(next.join("\n"));
}

/**
 * Return `text` with the block at `from` moved to just before/after the block
 * at `to`. Returns null when the move is invalid (out of range, overlapping) or
 * a no-op (result identical to the input).
 */
export function moveBlock(
  text: string,
  from: LineRange,
  to: LineRange,
  place: "before" | "after",
): string | null {
  const lines = text.split("\n");
  const n = lines.length;
  if (from.start < 1 || from.end > n || from.start > from.end) return null;
  if (to.start < 1 || to.end > n || to.start > to.end) return null;
  // Overlapping ranges (incl. the same block) can't be reordered.
  if (from.start <= to.end && to.start <= from.end) return null;

  const isBlank = (idx: number) =>
    idx >= 0 && idx < n && lines[idx].trim() === "";
  const blankAtLine = (ln: number) =>
    ln >= 1 && ln <= n && lines[ln - 1].trim() === "";
  const bStart = from.start - 1;
  const bEnd = from.end - 1;
  const block = lines.slice(bStart, bEnd + 1);
  const carriesEdge = block[0].trim() === "" || block[block.length - 1].trim() === "";
  // A thematic break only renders as a rule when blank-separated from its
  // neighbours (glued to a line above it, `---` reads as a setext heading
  // underline instead) — it must never tight-join a destination the way a
  // plain paragraph line does.
  const isRule = from.start === from.end && HR_RE.test(block[0].trim());

  // A plain line dropped inside a tight paragraph (line-adjacent neighbours)
  // joins it rather than blank-separating. This keeps reordering lines of a
  // paragraph from blowing the paragraph apart into blank-separated blocks.
  const tightAbove =
    to.start > 1 && !blankAtLine(to.start - 1) && !blankAtLine(to.start);
  const tightBelow =
    to.end < n && !blankAtLine(to.end + 1) && !blankAtLine(to.end);
  const destAdjacent = !carriesEdge && !isRule && (tightAbove || tightBelow);

  // Pull the block out along with one adjacent blank separator so the vacated
  // spot doesn't collapse into a double blank. Prefer the trailing blank.
  let removeFrom = bStart;
  let removeTo = bEnd;
  if (isBlank(bEnd + 1)) removeTo = bEnd + 1;
  else if (isBlank(bStart - 1)) removeFrom = bStart - 1;
  const removedCount = removeTo - removeFrom + 1;

  const without = [...lines.slice(0, removeFrom), ...lines.slice(removeTo + 1)];
  // A block that carries its own blank edges (a `---` block) had no outside
  // separator to consume, so the vacated seam would fuse its two neighbours
  // into one paragraph — leave a single blank behind there instead. A plain
  // line-adjacent block has no such edges: its neighbours belong to the same
  // paragraph and are meant to close up, so no seam blank is inserted.
  let seamBlank = 0;
  if (
    removeFrom === bStart &&
    removeTo === bEnd &&
    carriesEdge &&
    removeFrom > 0 &&
    removeFrom < without.length
  ) {
    without.splice(removeFrom, 0, "");
    seamBlank = 1;
  }

  // Insertion anchor in original coords, mapped into the post-removal array.
  const origAnchor = place === "before" ? to.start - 1 : to.end;
  const insertAt =
    origAnchor > removeTo ? origAnchor - removedCount + seamBlank : origAnchor;

  // Keep exactly one blank line between the block and each non-boundary
  // neighbour. Blank edge lines the block carries count as that separator, and
  // a doc-side blank meeting a blank block edge is dropped so seams never
  // double up. When joining a tight paragraph (`destAdjacent`) the separator is
  // a single newline instead, so no blank line is added on either side.
  const head = without.slice(0, insertAt);
  const tail = without.slice(insertAt);
  // Carried blank edges are separators; at a document boundary there is
  // nothing to separate from, so drop them instead of leaving a stray blank
  // first/last line.
  if (head.length === 0 && block[0].trim() === "") block.shift();
  if (tail.length === 0 && block[block.length - 1]?.trim() === "") block.pop();
  const topBlank = block[0]?.trim() === "";
  const bottomBlank = block[block.length - 1]?.trim() === "";
  if (head.length > 0) {
    const prevBlank = head[head.length - 1].trim() === "";
    if (destAdjacent) {
      if (prevBlank) head.pop();
    } else if (!prevBlank && !topBlank) head.push("");
    else if (prevBlank && topBlank) head.pop();
  }
  if (tail.length > 0) {
    const nextBlank = tail[0].trim() === "";
    if (destAdjacent) {
      if (nextBlank) tail.shift();
    } else if (!nextBlank && !bottomBlank) tail.unshift("");
    else if (nextBlank && bottomBlank) tail.shift();
  }
  const result = [...head, ...block, ...tail];

  const out = result.join("\n");
  if (out === text) return null;
  // Reordering an ordered list leaves its source numbers out of sequence; fix
  // them so `2. b` dragged above `1. a` reads `1. b` / `2. a`.
  return renumberOrderedLists(out);
}

// --- Several blocks at once (#883) -------------------------------------------
//
// A range of blocks selected from the gutter (Shift+click on handles) is
// deleted, duplicated, turned into another type or moved as one: each of these
// is one edit, so one Undo takes it back.

/** Delete the lines of `range`, plus one blank separator beside it. */
export function deleteRange(
  text: string,
  range: LineRange,
): { text: string; cursorLine: number } | null {
  const lines = text.split("\n");
  if (range.start < 1 || range.end > lines.length || range.start > range.end) return null;
  let from = range.start - 1;
  let to = range.end - 1;
  if (lines[to + 1]?.trim() === "") to += 1;
  else if (from > 0 && lines[from - 1]?.trim() === "") from -= 1;
  const out = [...lines.slice(0, from), ...lines.slice(to + 1)];
  return {
    text: renumberOrderedLists(out.join("\n")),
    cursorLine: Math.min(from + 1, Math.max(out.length, 1)),
  };
}

/** Copy the lines of `range` just after it; reports where the copy is. */
export function duplicateRange(
  text: string,
  range: LineRange,
): { text: string; copy: LineRange } | null {
  const lines = text.split("\n");
  const n = lines.length;
  if (range.start < 1 || range.end > n || range.start > range.end) return null;
  const copy = lines.slice(range.start - 1, range.end);
  // Lines that run straight into the next one (list items, a paragraph's
  // lines) are copied alongside it; otherwise one blank line separates.
  const tight = range.end < n && lines[range.end].trim() !== "" && copy[copy.length - 1].trim() !== "";
  const sep = tight ? [] : [""];
  const out = [...lines.slice(0, range.end), ...sep, ...copy, ...lines.slice(range.end)];
  const start = range.end + sep.length + 1;
  return {
    text: renumberOrderedLists(out.join("\n")),
    copy: { start, end: start + copy.length - 1 },
  };
}

/** Turn every block in `range` into `type`; blank lines stay blank. */
export function transformRange(text: string, range: LineRange, type: BlockType): string | null {
  let out = text;
  for (const b of topLevelBlocks(text)) {
    if (b.start < range.start || b.end > range.end) continue;
    if (text.split("\n")[b.start - 1].trim() === "") continue;
    out = transformBlock(out, b.start, type) ?? out;
  }
  return out === text ? null : out;
}

/**
 * Where a run of lines sits in `text` after it was moved: the occurrence
 * nearest `near` (a 1-based line), since the same lines could appear twice.
 */
export function locateLines(text: string, moved: string[], near: number): LineRange | null {
  const lines = text.split("\n");
  // Blank edges may have been dropped or added by the move; match the core.
  let a = 0;
  let b = moved.length - 1;
  while (a <= b && moved[a].trim() === "") a++;
  while (b >= a && moved[b].trim() === "") b--;
  if (a > b) return null;
  const core = moved.slice(a, b + 1);
  let best: number | null = null;
  for (let i = 0; i + core.length <= lines.length; i++) {
    let ok = true;
    for (let k = 0; k < core.length && ok; k++) {
      // Renumbering may have changed an ordered list's numbers.
      const x = lines[i + k].replace(/^(\s*)\d+([.)])/, "$1#$2");
      const y = core[k].replace(/^(\s*)\d+([.)])/, "$1#$2");
      ok = x === y;
    }
    if (ok && (best === null || Math.abs(i + 1 - near) < Math.abs(best + 1 - near))) best = i;
  }
  return best === null ? null : { start: best + 1, end: best + core.length };
}
