// What the Markdown renderer understands, as a list of features (#475).
//
// MarkdownView (components/markdown-view.tsx) used to name every plugin and
// every special code fence itself: a remark array written inline in its JSX,
// a rehype array in a useMemo, and an `if (lang === "mermaid")` chain in its
// code renderer. Dropping Mermaid, or adding a fence of your own, meant
// editing that file — and a fork that edits it can no longer take upstream's
// changes to it cleanly. The parts were already one file per feature in
// lib/markdown/ and components/; only the wiring was fixed.
//
// Now a feature is a record below, and MarkdownView folds whatever this list
// holds. To remove one, delete its line from MARKDOWN_FEATURES (its imports
// then fall out of the bundle). To add one, write a record and add a line. A
// workspace can also switch features off at runtime with
// `disabledMarkdownFeatures` in its settings.json; that hides them without
// shrinking the bundle.
//
// The editor's half is lib/markdown/editor-registry.ts, kept apart so the
// read-only renderer — which also runs on the server, for the docs — never
// pulls in CodeMirror.
//
// ## What a feature cannot do
//
// The sanitizer is not a feature and cannot be skipped by one. The pipeline
// is fixed by {@link composeMarkdown}: raw HTML is materialised, then
// sanitised, and only then do the features' rehype plugins run — on vetted
// nodes, so the DOM they generate (KaTeX spans, highlight classes) is trusted
// and the DOM a note supplies never is. A feature that needs a class or an
// attribute to survive sanitising declares it through `sanitize`, which adds
// to the schema; nothing a feature declares runs before the sanitizer.

import type { ReactNode } from "react";
import type { PluggableList } from "unified";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";

import { DataviewCode, DataviewPre } from "@/components/dataview-block";
import { BaseCode } from "@/components/database-view";
import { Drawio } from "@/components/drawio";
import { HtmlSandbox } from "@/components/html-sandbox";
import { LinkBookmark } from "@/components/link-bookmark";
import { LinkEmbed } from "@/components/link-embed";
import { Mermaid } from "@/components/mermaid";
import { HTML_FENCES, isHtmlFence } from "@/lib/markdown/html-sandbox";
import { rehypeCallouts } from "@/lib/markdown/rehype-callouts";
import { rehypeNoteEmbeds } from "@/lib/markdown/note-embed";
import { rehypeBlockRefs } from "@/lib/markdown/block-refs";
import { rehypeHighlightMarks } from "@/lib/markdown/rehype-highlight-marks";
import { rehypeTableLists } from "@/lib/markdown/rehype-table-lists";
import { baseSanitizeSchema, type SanitizeSchema } from "@/lib/markdown/sanitize-schema";

/** A fenced code block a feature draws itself (```mermaid, ```embed, …). */
export type FenceFeature = {
  /** The info-string languages it claims, exactly as written. */
  languages: readonly string[];
  /**
   * Whether a fence's language is this feature's. Defaults to membership of
   * `languages`; a feature that accepts more spellings says so here.
   */
  matches?: (lang: string) => boolean;
  /**
   * Draws the fence. `source` is its body without the final newline;
   * `fallback` is the plain code element, for a feature that only sometimes
   * takes over.
   */
  render: (source: string, fallback: ReactNode) => ReactNode;
  /**
   * The `<pre>` around it. `"bare"` drops the code box, so a diagram is not
   * drawn inside a code background; a function draws its own. Omitted, the
   * fence keeps the ordinary code box.
   */
  pre?: "bare" | ((args: { line?: number; children: ReactNode; fallback: ReactNode }) => ReactNode);
  /** Kept out of syntax highlighting, so `render` receives the source untouched. */
  plainText?: boolean;
};

/** What the composed pipeline tells a feature's rehype plugins. */
export type RehypeContext = {
  /** Fence languages no highlighter may touch. */
  plainTextFences: readonly string[];
};

export type MarkdownFeature = {
  /** Stable name, used by `disabledMarkdownFeatures` in settings.json. */
  id: string;
  remark?: PluggableList;
  /** Run after the sanitizer, in list order. */
  rehype?: PluggableList | ((ctx: RehypeContext) => PluggableList);
  fences?: readonly FenceFeature[];
  /** Adds what this feature needs to survive sanitising. */
  sanitize?: (schema: SanitizeSchema) => SanitizeSchema;
};

/** Appends allowed `className` values for `tag` to a schema. */
function allowClasses(schema: SanitizeSchema, tag: string, classes: string[]): SanitizeSchema {
  return {
    ...schema,
    attributes: {
      ...schema.attributes,
      [tag]: [...(schema.attributes?.[tag] ?? []), ["className", ...classes]],
    },
  };
}

const trimEnd = (source: string) => source.replace(/\n$/, "");

/**
 * Every feature, in pipeline order: remark plugins run in this order, and so
 * do rehype plugins after the sanitizer.
 */
export const MARKDOWN_FEATURES: readonly MarkdownFeature[] = [
  // Tables, task lists, strikethrough, autolinks, footnotes.
  { id: "gfm", remark: [remarkGfm] },
  {
    id: "math",
    remark: [remarkMath],
    // `$…$` / `$$…$$` become KaTeX. The classes remark-math puts on math nodes
    // have to survive the sanitizer for rehype-katex to find them afterwards.
    rehype: [rehypeKatex],
    sanitize: (schema) =>
      allowClasses(
        allowClasses(allowClasses(schema, "code", ["math-inline", "math-display"]), "span", [
          "math",
          "math-inline",
          "math-display",
        ]),
        "div",
        ["math", "math-display"],
      ),
  },
  // A single newline is a line break, the way Obsidian reads it. Without it
  // CommonMark folds a lone newline into a space and line breaks typed in the
  // editor vanish in the read view.
  { id: "breaks", remark: [remarkBreaks] },
  // A table cell whose lines are all list items is drawn as a list.
  { id: "table-lists", rehype: [rehypeTableLists] },
  // `> [!note] Title` — Obsidian's callouts, as a coloured box with an icon
  // (lib/markdown/rehype-callouts.ts). The quote stays a quote in the file.
  { id: "callouts", rehype: [rehypeCallouts] },
  // `![[Note]]` / `![[Note#Heading]]`: another note drawn inside this one
  // (lib/markdown/note-embed.ts, components/note-embed.tsx).
  { id: "note-embeds", rehype: [rehypeNoteEmbeds] },
  // `^id` at the end of a block names it: the marker becomes the block's id,
  // so `[[Note#^id]]` lands on it (lib/markdown/block-refs.ts).
  { id: "block-refs", rehype: [rehypeBlockRefs] },
  // `==text==` as <mark>, the way Obsidian reads it.
  { id: "mark", rehype: [rehypeHighlightMarks] },
  {
    id: "mermaid",
    fences: [
      { languages: ["mermaid"], render: (s) => <Mermaid chart={trimEnd(s)} />, pre: "bare", plainText: true },
    ],
  },
  {
    id: "drawio",
    fences: [
      { languages: ["drawio"], render: (s) => <Drawio xml={trimEnd(s)} />, pre: "bare", plainText: true },
    ],
  },
  {
    // ```dataview: a query over the workspace's notes, drawn as its result
    // (components/dataview-block.tsx) where the note says it may — beta on,
    // inside a workspace. Anywhere else it stays the code it is; the choice
    // is made on the client, since this renderer also runs on the server.
    id: "dataview",
    fences: [
      {
        languages: ["dataview"],
        render: (s, fallback) => <DataviewCode source={trimEnd(s)} fallback={fallback} />,
        // A dataview result is its own card, not a code box — when it renders.
        pre: ({ line, children, fallback }) => (
          <DataviewPre line={line} fallback={fallback}>
            {children}
          </DataviewPre>
        ),
      },
    ],
  },
  {
    // ```base: notes chosen by folder, tag or type, as a table, board,
    // calendar or gallery whose cells and cards rewrite their frontmatter
    // (components/database-view.tsx, #865). Same gate as ```dataview.
    id: "database",
    fences: [
      {
        languages: ["base", "database"],
        render: (s, fallback) => <BaseCode source={trimEnd(s)} fallback={fallback} />,
        pre: ({ line, children, fallback }) => (
          <DataviewPre line={line} fallback={fallback}>
            {children}
          </DataviewPre>
        ),
      },
    ],
  },
  {
    // ```embed / ```bookmark hold nothing but a URL — see link-paste.ts. The
    // drawing is built from that URL by our own components, so a note never
    // supplies the markup, which is what lets the sanitizer keep refusing
    // raw iframes.
    id: "link-cards",
    fences: [
      { languages: ["embed"], render: (s) => <LinkEmbed url={s} />, pre: "bare", plainText: true },
      { languages: ["bookmark"], render: (s) => <LinkBookmark url={s} />, pre: "bare", plainText: true },
    ],
  },
  {
    // ```html, drawn as the page it holds in a frame of its own rather than in
    // this page — which is what lets it keep its scripts and styles while the
    // sanitizer goes on stripping raw markup from the note itself. See
    // lib/markdown/html-sandbox.ts. Switched off (left as highlighted code)
    // when the reader chose to see the source: the `htmlBlocks` setting adds
    // this id to the disabled features.
    id: "html",
    fences: [
      {
        languages: [...HTML_FENCES],
        matches: isHtmlFence,
        render: (s) => <HtmlSandbox html={trimEnd(s)} />,
        pre: "bare",
        plainText: true,
      },
    ],
  },
  {
    // `hljs-*` token classes on code, themed in globals.css. Last, and told
    // which fences are someone else's, so their source is left untouched.
    id: "highlight",
    rehype: ({ plainTextFences }) => [
      [rehypeHighlight, { detect: false, plainText: [...plainTextFences] }],
    ],
  },
];

/** The renderer's configuration, folded from the enabled features. */
export type ComposedMarkdown = {
  remarkPlugins: PluggableList;
  /** Rehype plugins to run after the sanitizer, in order. */
  rehypeAfterSanitize: PluggableList;
  /** The schema the sanitizer runs with: the base plus what features added. */
  sanitizeSchema: SanitizeSchema;
  fences: readonly FenceFeature[];
};

/**
 * Folds a feature list into plugins, a schema and fences.
 *
 * `disabled` names features to leave out (settings.json's
 * `disabledMarkdownFeatures`); an unknown name is ignored.
 */
export function composeMarkdown(
  disabled: readonly string[] = [],
  features: readonly MarkdownFeature[] = MARKDOWN_FEATURES,
): ComposedMarkdown {
  const off = new Set(disabled);
  const enabled = features.filter((f) => !off.has(f.id));
  const fences = enabled.flatMap((f) => f.fences ?? []);
  const plainTextFences = fences.filter((f) => f.plainText).flatMap((f) => f.languages);
  return {
    remarkPlugins: enabled.flatMap((f) => f.remark ?? []),
    rehypeAfterSanitize: enabled.flatMap((f) =>
      typeof f.rehype === "function" ? f.rehype({ plainTextFences }) : (f.rehype ?? []),
    ),
    sanitizeSchema: enabled.reduce(
      (schema, f) => (f.sanitize ? f.sanitize(schema) : schema),
      baseSanitizeSchema,
    ),
    fences,
  };
}

/** The fence that claims `lang`, if any. */
export function fenceFor(
  fences: readonly FenceFeature[],
  lang: string | undefined,
): FenceFeature | undefined {
  if (!lang) return undefined;
  return fences.find((f) => (f.matches ? f.matches(lang) : f.languages.includes(lang)));
}
