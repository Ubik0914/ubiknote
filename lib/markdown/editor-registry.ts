// The editor's Markdown features, as a list (#475) — the CodeMirror half of
// lib/markdown/registry.tsx, kept in its own file so the read-only renderer
// never imports CodeMirror.
//
// components/markdown-editor.tsx used to import each of these by name and
// write them into a 120-line extension array. The array is still there for
// what makes it an editor — history, selection, the save and escape keys,
// the language itself — but the Markdown features are folded from this list,
// into three slots that keep the order CodeMirror's precedence depends on:
//
//  - `keys`: keymaps that must beat the default keymap, placed after the
//    completion popup's (so an open popup still owns Tab, Enter, ↑↓).
//  - `decorations`: how the text is drawn, after the Markdown language.
//  - `paste`: clipboard handlers, last, in list order — the link menu before
//    the HTML converter, which would otherwise claim a copied link first.
//
// Ids share one namespace with the renderer's, so `disabledMarkdownFeatures`
// in settings.json switches a feature off in both places at once.

import type { Extension } from "@codemirror/state";

import { blankLines } from "@/lib/markdown/blank-lines";
import { fenceAutoclose } from "@/lib/markdown/fence-autoclose";
import { fenceWidgets } from "@/lib/markdown/fence-widgets";
import { footnoteMarks } from "@/lib/markdown/footnotes";
import { headingLines } from "@/lib/markdown/heading-lines";
import { linkPasteMenu } from "@/lib/markdown/link-paste-menu";
import { livePreview } from "@/lib/markdown/live-preview";
import { pasteHtmlToMarkdown } from "@/lib/markdown/paste-html";
import { tableEditKeymap } from "@/lib/markdown/table-edit";
import { tableWidgets } from "@/lib/markdown/table-widget";
import { wordMotionKeymap } from "@/lib/markdown/word-motion";

export type EditorFeature = {
  /** Shared with lib/markdown/registry.tsx. */
  id: string;
  keys?: () => Extension;
  decorations?: () => Extension;
  paste?: () => Extension;
};

/** Every editor feature; within a slot, extensions keep this order. */
export const EDITOR_FEATURES: readonly EditorFeature[] = [
  // A pipe table drawn as a live widget, with Obsidian's keys inside it: Tab
  // and Shift+Tab hop cells, Enter drops to the row below, every move
  // re-aligns the pipes.
  { id: "tables", keys: tableEditKeymap, decorations: tableWidgets },
  // Word motion (⌥←/→, ⌃←/→ elsewhere) stopping where a Japanese word ends,
  // which CodeMirror's own group motion does not see.
  { id: "word-motion", keys: wordMotionKeymap },
  // `[^4]` drawn as a footnote rather than as a broken shortcut link.
  { id: "footnotes", decorations: footnoteMarks },
  // Closed ``` fences and --- rules drawn like the read view; clicking one
  // reveals its source.
  { id: "fences", decorations: fenceWidgets },
  // ``` typed on an empty line writes the closing fence too, with the caret
  // between them. An input handler rather than a key, but it goes with the
  // keys: it changes what typing does.
  { id: "fence-autoclose", keys: fenceAutoclose },
  // Whole heading lines sized, so every heading keeps one height and stays in
  // step with the block gutter.
  { id: "headings", decorations: headingLines },
  // Blank lines shorter than a line of text: separators, not content.
  { id: "blank-lines", decorations: blankLines },
  { id: "live-preview", decorations: livePreview },
  // A pasted bare URL offers URL / embed / bookmark / mention.
  { id: "link-paste", paste: linkPasteMenu },
  // Rich clipboard (HTML) becomes Markdown.
  { id: "html-paste", paste: pasteHtmlToMarkdown },
];

export type ComposedEditor = {
  keys: Extension[];
  decorations: Extension[];
  paste: Extension[];
};

/** Folds the enabled editor features into their slots. */
export function composeEditor(
  disabled: readonly string[] = [],
  features: readonly EditorFeature[] = EDITOR_FEATURES,
): ComposedEditor {
  const off = new Set(disabled);
  const enabled = features.filter((f) => !off.has(f.id));
  const slot = (key: "keys" | "decorations" | "paste") =>
    enabled.flatMap((f) => {
      const make = f[key];
      return make ? [make()] : [];
    });
  return { keys: slot("keys"), decorations: slot("decorations"), paste: slot("paste") };
}
