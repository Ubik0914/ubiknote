// The editor's `/` menu (#882).
//
// Typed at the start of a line, or after a space, `/` opens a menu of blocks
// in groups, each with an icon. On an empty line a choice inserts that block.
// On a line that already has text, a choice that is a kind of block —
// heading, list, to-do, quote, plain text — turns the line's block into it,
// as the block menu's 変換 does (lib/markdown/blocks.ts), and the `/query`
// typed to ask for it goes away. Either way it is one change, so one Undo
// takes it back.

import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";

import { transformBlock, type BlockType } from "@/lib/markdown/blocks";

type Icon =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "ordered"
  | "todo"
  | "quote"
  | "callout"
  | "code"
  | "divider"
  | "table"
  | "diagram"
  | "math"
  | "html";

type Choice = {
  label: string;
  section: "基本" | "リスト" | "ブロック" | "図と埋め込み";
  icon: Icon;
  /** Matched against the query, with the label: English and Japanese words. */
  keywords: string[];
  /** What it inserts on an empty line, and where the caret goes in it. */
  insert: string;
  caret?: number;
  /** The block it turns a line with text into; absent where it cannot. */
  turnInto?: BlockType;
  /** Inserted by a function of its own (the table). */
  custom?: "table";
};

const CHOICES: Choice[] = [
  { label: "テキスト", section: "基本", icon: "text", keywords: ["text", "paragraph", "plain", "本文"], insert: "", turnInto: "text" },
  { label: "見出し 1", section: "基本", icon: "h1", keywords: ["h1", "heading", "title", "#", "見出し"], insert: "# ", turnInto: "h1" },
  { label: "見出し 2", section: "基本", icon: "h2", keywords: ["h2", "heading", "##", "見出し"], insert: "## ", turnInto: "h2" },
  { label: "見出し 3", section: "基本", icon: "h3", keywords: ["h3", "heading", "###", "見出し"], insert: "### ", turnInto: "h3" },
  { label: "箇条書き", section: "リスト", icon: "bullet", keywords: ["ul", "bullet", "list", "リスト"], insert: "- ", turnInto: "bullet" },
  { label: "番号付き", section: "リスト", icon: "ordered", keywords: ["ol", "number", "numbered", "list", "リスト"], insert: "1. ", turnInto: "ordered" },
  { label: "ToDo", section: "リスト", icon: "todo", keywords: ["todo", "task", "checkbox", "タスク", "チェック"], insert: "- [ ] ", turnInto: "todo" },
  { label: "引用", section: "ブロック", icon: "quote", keywords: ["quote", "blockquote", "引用"], insert: "> ", turnInto: "quote" },
  {
    label: "コールアウト",
    section: "ブロック",
    icon: "callout",
    keywords: ["callout", "admonition", "note", "tip", "warning", "info", "注意"],
    insert: "> [!note] ",
  },
  { label: "コードブロック", section: "ブロック", icon: "code", keywords: ["code", "fence", "pre", "コード"], insert: "```\n\n```", caret: 4 },
  { label: "区切り線", section: "ブロック", icon: "divider", keywords: ["hr", "divider", "rule", "線"], insert: "---\n" },
  { label: "表（2×2）", section: "ブロック", icon: "table", keywords: ["table", "grid", "表"], insert: "", custom: "table" },
  {
    label: "図（Mermaid）",
    section: "図と埋め込み",
    icon: "diagram",
    keywords: ["mermaid", "diagram", "flowchart", "chart", "図"],
    insert: "```mermaid\nflowchart LR\n  A --> B\n```",
    caret: 11,
  },
  {
    label: "データベース",
    section: "図と埋め込み",
    icon: "table",
    keywords: ["database", "base", "board", "kanban", "calendar", "gallery", "データベース", "ボード", "カンバン", "カレンダー"],
    insert: "```base\nfrom: \nview: table\n```",
    caret: 14,
  },
  { label: "数式", section: "図と埋め込み", icon: "math", keywords: ["math", "latex", "katex", "equation", "数式"], insert: "$$\n\n$$", caret: 3 },
  {
    label: "HTML（サンドボックス）",
    section: "図と埋め込み",
    icon: "html",
    keywords: ["html", "sandbox", "iframe", "embed", "preview"],
    insert: "```sandbox\n\n```",
    caret: 11,
  },
];

/** Changes `before` into `after` as one replacement over the part that differs. */
export function minimalChange(before: string, after: string): { from: number; to: number; insert: string } {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let endB = before.length;
  let endA = after.length;
  while (endB > start && endA > start && before[endB - 1] === after[endA - 1]) {
    endB--;
    endA--;
  }
  return { from: start, to: endB, insert: after.slice(start, endA) };
}

/**
 * The document after turning the block on `lineNumber` into `type`, with the
 * `/query` at [from, to) removed first. Null when there is no block there.
 */
export function turnIntoAfterSlash(
  doc: string,
  from: number,
  to: number,
  lineNumber: number,
  type: BlockType,
): string | null {
  // A space left before the slash goes with it, so "Hello /h1" is "Hello".
  const cutFrom = from > 0 && doc[from - 1] === " " && (to >= doc.length || doc[to] === "\n") ? from - 1 : from;
  const without = doc.slice(0, cutFrom) + doc.slice(to);
  return transformBlock(without, lineNumber, type);
}

// Group headings, in the order the menu shows them: turning what is there
// into something else first, when that is on offer.
const SECTIONS = {
  変換: { name: "変換", rank: 0 },
  基本: { name: "基本", rank: 1 },
  リスト: { name: "リスト", rank: 2 },
  ブロック: { name: "ブロック", rank: 3 },
  図と埋め込み: { name: "図と埋め込み", rank: 4 },
} as const;

type SlashDeps = {
  /** The table insert, which also puts the caret in its first cell. */
  insertTable: Completion["apply"];
};

export function makeSlashComplete({ insertTable }: SlashDeps) {
  return function slashComplete(context: CompletionContext): CompletionResult | null {
    const word = context.matchBefore(/\/[^\s/]*/u);
    if (!word) return null;
    const line = context.state.doc.lineAt(word.from);
    const before = word.from > line.from ? context.state.sliceDoc(word.from - 1, word.from) : "";
    if (before !== "" && !/\s/.test(before)) return null;
    const rest = (context.state.sliceDoc(line.from, word.from) + context.state.sliceDoc(word.to, line.to)).trim();
    // Only the list/heading/quote markers: a line that is "- " alone is
    // still an empty block to insert into.
    const hasText = rest.replace(/^(#{1,6}|>|[-*+](\s+\[[ xX]\])?|\d+\.)\s*/, "") !== "";
    const query = word.text.slice(1).toLowerCase();

    const options: Completion[] = [];
    for (const c of CHOICES) {
      if (query && !c.label.toLowerCase().includes(query) && !c.keywords.some((k) => k.startsWith(query))) {
        continue;
      }
      const turning = hasText && c.turnInto;
      if (!turning && c.turnInto === "text") continue; // "plain text" means nothing on an empty line
      const apply: Completion["apply"] = turning
        ? (view: EditorView, _c: Completion, from: number, to: number) => {
            const doc = view.state.doc.toString();
            const next = turnIntoAfterSlash(doc, from, to, line.number, c.turnInto!);
            if (next == null) return;
            const change = minimalChange(doc, next);
            // Where the caret was in the line's text, kept past the new marker.
            const lineEnd = next.split("\n").slice(0, line.number).join("\n").length;
            view.dispatch({ changes: change, selection: { anchor: lineEnd }, userEvent: "input.block" });
          }
        : c.custom === "table"
          ? insertTable
          : (view: EditorView, _c: Completion, from: number, to: number) => {
              view.dispatch({
                changes: { from, to, insert: c.insert },
                selection: { anchor: from + (c.caret ?? c.insert.length) },
                userEvent: "input",
              });
            };
      options.push({
        label: c.label,
        detail: turning ? "に変換" : undefined,
        section: SECTIONS[turning ? "変換" : c.section],
        type: "slash",
        apply,
        // Read by the icon column (slashIconColumn).
        ...({ slashIcon: c.icon } as object),
      });
    }
    if (options.length === 0) return null;
    return { from: word.from, to: word.to, options, filter: false };
  };
}

// --- Icons -------------------------------------------------------------------

const ICON_PATHS: Record<Icon, string> = {
  text: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  h1: '<path d="M4 6v12M12 6v12M4 12h8M17 9l2-2v11"/>',
  h2: '<path d="M4 6v12M12 6v12M4 12h8M16 10a2 2 0 1 1 4 0c0 1.5-4 3.5-4 8h4"/>',
  h3: '<path d="M4 6v12M12 6v12M4 12h8M16 8h4l-2 3a2.5 2.5 0 1 1-2 4"/>',
  bullet: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  ordered: '<path d="M10 6h10M10 12h10M10 18h10M4 4l1.5-1v5M3.5 14h3l-3 4h3"/>',
  todo: '<rect x="3" y="4" width="7" height="7" rx="1.5"/><path d="M4.5 7.5l1.5 1.5 2.5-3M13 7.5h8M3 15.5h7v5H3zM13 18h8"/>',
  quote: '<path d="M5 5v14M9 8h11M9 12h11M9 16h7"/>',
  callout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 8v5M12 16v.01"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  divider: '<path d="M3 12h18M7 6h10M7 18h10"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 4v16"/>',
  diagram: '<rect x="3" y="3" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/><path d="M6.5 9v5a2 2 0 0 0 2 2H14"/>',
  math: '<path d="M18 5H7l5 7-5 7h11"/>',
  html: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 13l-2 2 2 2M16 13l2 2-2 2"/>',
};

/**
 * The icon column of the autocomplete list: drawn for the `/` menu's choices,
 * empty for every other completion (note links, dates).
 */
export const slashIconColumn = {
  render(completion: Completion): Node | null {
    const icon = (completion as Completion & { slashIcon?: Icon }).slashIcon;
    if (!icon) return null;
    const span = document.createElement("span");
    span.className = "cm-slash-icon";
    span.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[icon]}</svg>`;
    return span;
  },
  position: 20,
};
