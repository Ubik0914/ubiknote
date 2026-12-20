// A line diff, for the version history: what a past version of a note has
// that the current one does not, and the other way round.
//
// Longest common subsequence over lines, which is exact and plenty for notes:
// the table is (old lines) × (new lines), and a note long enough for that to
// matter is cut off at MAX_CELLS rather than allowed to stall the page — the
// caller then shows the version's text instead of a diff.

export type DiffLine = {
  kind: "same" | "add" | "remove";
  text: string;
};

/** Past this many table cells, diffing is not attempted. */
export const MAX_CELLS = 4_000_000;

/**
 * The lines that turn `before` into `after`, in reading order: unchanged lines
 * as `same`, lines only in `before` as `remove`, lines only in `after` as
 * `add`. Null when the two are too long to compare here.
 */
export function diffLines(before: string, after: string): DiffLine[] | null {
  const a = before.replace(/\r\n/g, "\n").split("\n");
  const b = after.replace(/\r\n/g, "\n").split("\n");

  // Common head and tail first: an edit usually touches the middle of a note,
  // and the table only has to cover what is between.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if ((midA.length + 1) * (midB.length + 1) > MAX_CELLS) return null;

  // lcs[i][j]: the longest common subsequence of midA[i:] and midB[j:].
  const cols = midB.length + 1;
  const lcs = new Uint32Array((midA.length + 1) * cols);
  for (let i = midA.length - 1; i >= 0; i--) {
    for (let j = midB.length - 1; j >= 0; j--) {
      lcs[i * cols + j] =
        midA[i] === midB[j]
          ? lcs[(i + 1) * cols + j + 1] + 1
          : Math.max(lcs[(i + 1) * cols + j], lcs[i * cols + j + 1]);
    }
  }

  const out: DiffLine[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  let i = 0;
  let j = 0;
  while (i < midA.length && j < midB.length) {
    if (midA[i] === midB[j]) {
      out.push({ kind: "same", text: midA[i] });
      i++;
      j++;
    } else if (lcs[(i + 1) * cols + j] >= lcs[i * cols + j + 1]) {
      out.push({ kind: "remove", text: midA[i++] });
    } else {
      out.push({ kind: "add", text: midB[j++] });
    }
  }
  while (i < midA.length) out.push({ kind: "remove", text: midA[i++] });
  while (j < midB.length) out.push({ kind: "add", text: midB[j++] });
  for (const text of a.slice(endA)) out.push({ kind: "same", text });
  return out;
}

/** How many lines were added and removed. */
export function diffStats(lines: readonly DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.kind === "add") added++;
    else if (l.kind === "remove") removed++;
  }
  return { added, removed };
}

/**
 * The places two texts differ, as runs of changed lines (#886): each hunk is
 * one stretch where `before` has some lines (`remove`) and `after` has others
 * (`add`), between lines they share. A paragraph edited in one place and
 * another paragraph edited elsewhere are two hunks.
 */
export type Hunk = {
  /** Index into the diff of the hunk's first line. */
  from: number;
  /** Index into the diff just past its last line. */
  to: number;
};

export function hunksOf(lines: readonly DiffLine[]): Hunk[] {
  const out: Hunk[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind === "same") {
      i++;
      continue;
    }
    const from = i;
    while (i < lines.length && lines[i].kind !== "same") i++;
    out.push({ from, to: i });
  }
  return out;
}

/**
 * `before` with one hunk taken from `after`, every other difference left as
 * `before` has it. With `before` the note as it is now and `after` a past
 * version, this puts one passage back as it was and leaves the rest alone.
 */
export function applyHunk(lines: readonly DiffLine[], hunk: Hunk): string {
  const out: string[] = [];
  lines.forEach((line, i) => {
    const inHunk = i >= hunk.from && i < hunk.to;
    if (line.kind === "same") out.push(line.text);
    else if (line.kind === "remove" && !inHunk) out.push(line.text);
    else if (line.kind === "add" && inHunk) out.push(line.text);
  });
  return out.join("\n");
}
