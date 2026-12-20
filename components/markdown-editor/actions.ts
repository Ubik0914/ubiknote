"use client";

import { dateOptions } from "@/lib/markdown/at-dates";
import { makeSlashComplete } from "@/lib/markdown/slash-menu";
import { enableReminders } from "@/lib/workspace/reminder-consent";

import { EditorSelection } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { indentMore, redo, undo } from "@codemirror/commands";
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";

import { collabUndo } from "@/lib/markdown/collab-undo";
import { followFootnoteAt } from "@/lib/markdown/footnotes";
import { isHttpUrl, linkSelectionChoices, mentionLabel } from "@/lib/markdown/link-paste";
import { focusTableCell } from "@/lib/markdown/table-widget";
import { baseName } from "@/lib/workspace/path";
import { makeCandidateComparator, type SearchSort } from "@/lib/workspace/search-sort";

export type ToolbarAction =
  | "undo"
  | "redo"
  | "bold"
  | "italic"
  | "strikethrough"
  | "highlight"
  | "code"
  | "codeblock"
  | "h1"
  | "h2"
  | "h3"
  | "quote"
  | "ul"
  | "ol"
  | "task"
  | "link"
  | "wikilink"
  | "tab";

// Run a toolbar action from a keybinding and report it as handled so the key
// event doesn't fall through to the browser (e.g. ⌘B's "bookmark").
export function formatKey(view: EditorView, action: ToolbarAction): boolean {
  applyToolbarAction(view, action);
  return true;
}

export function applyToolbarAction(view: EditorView, action: ToolbarAction) {
  switch (action) {
    case "undo":
      // Co-editing: only this tab's own changes (lib/markdown/collab-undo.ts).
      if (view.state.facet(collabUndo)?.undo()) return;
      undo(view);
      return;
    case "redo":
      if (view.state.facet(collabUndo)?.redo()) return;
      redo(view);
      return;
    case "bold":
      return wrapInline(view, "**");
    case "italic":
      return wrapInline(view, "*");
    case "strikethrough":
      return wrapInline(view, "~~");
    case "highlight":
      return wrapInline(view, "==");
    case "code":
      return wrapInline(view, "`");
    case "codeblock":
      return wrapBlock(view, "```\n", "\n```");
    case "h1":
      return toggleHeading(view, 1);
    case "h2":
      return toggleHeading(view, 2);
    case "h3":
      return toggleHeading(view, 3);
    case "quote":
      return togglePrefix(view, "> ");
    case "ul":
      return togglePrefix(view, "- ");
    case "ol":
      return togglePrefix(view, "1. ");
    case "task":
      return togglePrefix(view, "- [ ] ");
    case "link":
      return insertLink(view);
    case "wikilink":
      return wrapInlinePair(view, "[[", "]]");
    case "tab":
      return pressTab(view);
  }
}

// Soft keyboards have no Tab key, which on a phone put everything Tab drives
// out of reach — hopping table cells, and nesting a list item. Rather than
// re-implement that chain, replay a Tab through the editor's own registered
// keymap, so this button keeps doing whatever Tab does, including anything
// bound later. The `indentMore` below is now only reached if no handler takes
// it at all, which the editor's own keymap means should not happen.
export function pressTab(view: EditorView) {
  const event = new KeyboardEvent("keydown", {
    key: "Tab",
    code: "Tab",
    keyCode: 9,
    bubbles: true,
  });
  if (!runScopeHandlers(view, event, "editor")) indentMore(view);
}

export function wrapInline(view: EditorView, marker: string) {
  wrapInlinePair(view, marker, marker);
}

export function wrapInlinePair(view: EditorView, open: string, close: string) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    // Selection itself includes the surrounding markers — strip them.
    if (
      selected.startsWith(open) &&
      selected.endsWith(close) &&
      selected.length >= open.length + close.length
    ) {
      const unwrapped = selected.slice(
        open.length,
        selected.length - close.length,
      );
      return {
        changes: { from: range.from, to: range.to, insert: unwrapped },
        range: EditorSelection.range(range.from, range.from + unwrapped.length),
      };
    }
    // Markers sit immediately outside the selection (or cursor) — strip them.
    const beforeStart = range.from - open.length;
    const afterEnd = range.to + close.length;
    if (
      beforeStart >= 0 &&
      afterEnd <= state.doc.length &&
      state.sliceDoc(beforeStart, range.from) === open &&
      state.sliceDoc(range.to, afterEnd) === close
    ) {
      return {
        changes: [
          { from: beforeStart, to: range.from, insert: "" },
          { from: range.to, to: afterEnd, insert: "" },
        ],
        range: EditorSelection.range(beforeStart, range.to - open.length),
      };
    }
    const insert = open + selected + close;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(
        range.from + open.length,
        range.from + open.length + selected.length,
      ),
    };
  });
  view.dispatch(changes);
}

export function wrapBlock(view: EditorView, open: string, close: string) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    const insert = open + selected + close;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(
        range.from + open.length,
        range.from + open.length + selected.length,
      ),
    };
  });
  view.dispatch(changes);
}

// Replace any existing ATX heading prefix with the target level, or remove it
// when every selected line already uses that level. This is what the user
// expects from clicking H2 on a line that's already an H1: swap, don't stack.
export function toggleHeading(view: EditorView, level: number) {
  const target = `${"#".repeat(level)} `;
  const headingRe = /^(#{1,6}) /;
  const { state } = view;
  const lines: { from: number; existingLen: number }[] = [];
  const seen = new Set<number>();
  let allTarget = true;

  for (const range of state.selection.ranges) {
    const startLine = state.doc.lineAt(range.from);
    const endLine = state.doc.lineAt(range.to);
    for (let n = startLine.number; n <= endLine.number; n++) {
      if (seen.has(n)) continue;
      seen.add(n);
      const line = state.doc.line(n);
      const match = line.text.match(headingRe);
      const existingLen = match ? match[1].length + 1 : 0;
      if (!line.text.startsWith(target)) allTarget = false;
      lines.push({ from: line.from, existingLen });
    }
  }

  lines.sort((a, b) => a.from - b.from);
  const edits = lines.map(({ from, existingLen }) =>
    allTarget
      ? { from, to: from + target.length, insert: "" }
      : { from, to: from + existingLen, insert: target },
  );
  view.dispatch({ changes: edits });
}

export function togglePrefix(view: EditorView, prefix: string) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const startLine = state.doc.lineAt(range.from);
    const endLine = state.doc.lineAt(range.to);
    const edits: { from: number; to: number; insert: string }[] = [];
    let allHavePrefix = true;
    for (let n = startLine.number; n <= endLine.number; n++) {
      const line = state.doc.line(n);
      if (!line.text.startsWith(prefix)) {
        allHavePrefix = false;
        break;
      }
    }
    for (let n = startLine.number; n <= endLine.number; n++) {
      const line = state.doc.line(n);
      if (allHavePrefix) {
        edits.push({
          from: line.from,
          to: line.from + prefix.length,
          insert: "",
        });
      } else if (!line.text.startsWith(prefix)) {
        edits.push({ from: line.from, to: line.from, insert: prefix });
      }
    }
    const delta = allHavePrefix
      ? -prefix.length * edits.length
      : prefix.length * edits.length;
    const sign = allHavePrefix ? -prefix.length : prefix.length;
    return {
      changes: edits,
      range: EditorSelection.range(
        Math.max(0, range.anchor + sign),
        Math.max(0, range.head + delta),
      ),
    };
  });
  view.dispatch(changes);
}

export function insertLink(view: EditorView) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);

    // A selected URL already has the one half of a link that is hard to type.
    // The old behaviour wrapped it as `[https://…](url)` — the address as the
    // link text and a placeholder where the address should be, which is the
    // wrong way round and has to be undone by hand. Fold it into an inline
    // link instead, and leave the label selected so it can be retyped at once.
    // Same rewrite the selection menu offers, from one definition.
    if (isHttpUrl(selected)) {
      const insert = linkSelectionChoices(selected)[0].markdown;
      const labelStart = range.from + 1;
      const labelEnd = labelStart + mentionLabel(selected).length;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(labelStart, labelEnd),
      };
    }

    const text = selected || "text";
    const insert = `[${text}](url)`;
    const urlStart = range.from + 1 + text.length + 2;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(urlStart, urlStart + 3),
    };
  });
  view.dispatch(changes);
}

// --- Link following ----------------------------------------------------------

export const WIKILINK_AT = /(!?)\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]/g;
export const MDLINK_AT = /(!?)\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

// Find a link spanning column `col` on `lineText`, if any. Embeds (`!`-prefixed)
// are skipped — those are images, not navigation targets.
export function linkAt(
  lineText: string,
  col: number,
): { wiki?: string; url?: string } | null {
  WIKILINK_AT.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = WIKILINK_AT.exec(lineText))) {
    if (m[1] === "!") continue;
    if (col >= m.index && col <= m.index + m[0].length)
      return { wiki: m[2].trim() };
  }
  MDLINK_AT.lastIndex = 0;
  while ((m = MDLINK_AT.exec(lineText))) {
    if (m[1] === "!") continue;
    if (col >= m.index && col <= m.index + m[0].length) return { url: m[2] };
  }
  return null;
}

export function handleLinkMousedown(
  e: MouseEvent,
  view: EditorView,
  onFollowLink: ((link: { wiki?: string; url?: string }) => void) | undefined,
): boolean {
  if (e.button !== 0) return false;
  // Plain click follows in read-only mode; ⌘/Ctrl+click follows while editing.
  if (!view.state.readOnly && !e.metaKey && !e.ctrlKey) return false;
  const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
  if (pos == null) return false;
  // A footnote goes to its other end rather than out of the note, so it does
  // not need `onFollowLink` and is tried first — its `[^4]` sits inside a
  // bracket pair the link matcher would otherwise read as a reference.
  if (followFootnoteAt(view, pos)) {
    e.preventDefault();
    return true;
  }
  if (!onFollowLink) return false;
  const line = view.state.doc.lineAt(pos);
  const link = linkAt(line.text, pos - line.from);
  if (!link) return false;
  e.preventDefault();
  onFollowLink(link);
  return true;
}

// --- Autocomplete: `/` block menu and `[[`/`@` note links --------------------

// A table is inserted rendered: the editor's caret goes to the line after it
// (a caret inside a table shows its pipes, lib/markdown/table-widget.ts), and
// typing goes to the header's first cell. A table that does not end the note
// gets a blank line after it to stand on.
export const TABLE_TEMPLATE = "|  |  |\n| --- | --- |\n|  |  |\n";
export const applyTable: Completion["apply"] = (view, _completion, from, to) => {
  const after = view.state.doc.sliceString(to, to + 1);
  const insert = TABLE_TEMPLATE + (after && after !== "\n" ? "\n" : "");
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent: "input",
  });
  focusTableCell(view, view.state.doc.lineAt(from).number);
};

// The `/` menu: groups, icons, and turning a line's block into another
// (lib/markdown/slash-menu.ts).
export const slashComplete = makeSlashComplete({ insertTable: applyTable });

// `[[partial` or `@partial` suggests workspace notes, inserting a `[[wikilink]]`.
export function makeWikiComplete(
  getPaths: () => string[],
  getSort: () => { sort: SearchSort; recentPaths: string[] },
  getAliases: () => ReadonlyMap<string, string[]> = () => new Map(),
  getDailyFormat: () => string = () => "",
) {
  return function wikiComplete(
    context: CompletionContext,
  ): CompletionResult | null {
    const bracket = context.matchBefore(/\[\[[^[\]\n]*$/);
    // `@` also names days — 今日, tomorrow, 12/24, with a time for a reminder
    // (lib/markdown/at-dates.ts) — which is more than a note name's characters.
    const atDate = bracket ? null : context.matchBefore(/@[^\s@[\]]*(?: \d{1,2}:\d{2})?$/u);
    const dates: Completion[] = atDate
      ? dateOptions(atDate.text.slice(1), new Date(), getDailyFormat()).map((o) => ({
          label: o.label,
          detail: o.detail,
          type: "constant",
          boost: 1,
          apply: (view: EditorView, _c: Completion, _from: number, to: number) => {
            view.dispatch({
              changes: { from: atDate.from, to, insert: o.insert },
              selection: { anchor: atDate.from + o.insert.length },
            });
            if (o.reminder) enableReminders();
          },
        }))
      : [];
    const at = context.matchBefore(/@[\w\-./]*$/);
    if (!bracket && !at) {
      return dates.length > 0 && atDate ? { from: atDate.from, options: dates, filter: false } : null;
    }
    let from: number;
    let query: string;
    let wrap: (label: string) => string;
    if (bracket) {
      from = bracket.from + 2; // keep the typed `[[`
      query = bracket.text.slice(2);
      wrap = (label) => `${label}]]`;
    } else if (at) {
      from = at.from; // replace the `@`
      query = at.text.slice(1);
      wrap = (label) => `[[${label}]]`;
    } else {
      return null;
    }
    const q = query.toLowerCase();
    const { sort, recentPaths } = getSort();
    // Order by the Search sort before the cap, not after: taking the first 50
    // of the tree's own order and *then* showing them meant the setting was
    // ignored twice over — the list was unordered, and which fifty you got was
    // whatever the tree happened to list first.
    //
    // "Recently updated (commit)" is served by recently-opened here. The commit
    // dates behind it come from a network fetch the search palette makes only
    // when you pick that sort and open it; doing the same on every note would
    // cost a request for a dropdown. Both orders answer "what have I been
    // working on", and the local one is at hand — which is better than falling
    // back to a tie, where the setting would visibly do nothing.
    const compare = makeCandidateComparator(
      sort === "recent-commit" ? "recent" : sort,
      { recentPaths },
    );
    const options: Completion[] = getPaths()
      .map((p) => ({ label: baseName(p), path: p }))
      .filter(
        (x) =>
          !q ||
          x.label.toLowerCase().includes(q) ||
          x.path.toLowerCase().includes(q),
      )
      .sort(compare)
      .slice(0, 50)
      .map((x) => ({
        label: x.label,
        detail: x.path.includes("/")
          ? x.path.slice(0, x.path.lastIndexOf("/"))
          : undefined,
        type: "text",
        apply: wrap(x.label),
      }));
    // A note's aliases (frontmatter `aliases`) are offered too, written the
    // way Obsidian writes them: the note, then the alias as the link text.
    if (q) {
      for (const [path, aliases] of getAliases()) {
        for (const alias of aliases) {
          if (!alias.toLowerCase().includes(q)) continue;
          if (options.length >= 60) break;
          options.push({
            label: alias,
            detail: `→ ${baseName(path)}`,
            type: "text",
            apply: wrap(`${baseName(path)}|${alias}`),
          });
        }
      }
    }
    if (!bracket) options.unshift(...dates);
    if (options.length === 0) return null;
    return { from, options, filter: false };
  };
}
