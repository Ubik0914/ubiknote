import { PluginFence } from "@/components/plugins";
import { isValidElement, useMemo, type ReactNode } from "react";
import Markdown from "react-markdown";
import rehypeRaw from "rehype-raw";

import rehypeSanitize from "rehype-sanitize";
import type { Components } from "react-markdown";
import type { PluggableList } from "unified";

import { CodeBlock } from "@/components/code-block";
import { useImagePreview } from "@/components/image-preview";
import { MediaEmbed, useMediaUrl } from "@/components/media-embed";
import { MEDIA_TITLE_PREFIX } from "@/lib/markdown/transform";
import { linkTargetProps } from "@/lib/markdown/link-target";
import { rehypeAnchorIds } from "@/lib/markdown/rehype-anchor-ids";
import rehypeCitations from "@/lib/markdown/rehype-citations";
import { rehypeHeadingIds } from "@/lib/markdown/rehype-heading-ids";
import { composeMarkdown, fenceFor, type ComposedMarkdown, type FenceFeature } from "@/lib/markdown/registry";
import { LinkIcon } from "@/components/workspace-icons";
import type { LineRange } from "@/lib/markdown/blocks";
import { rehypeBlockRanges } from "@/lib/markdown/rehype-block-ranges";
import { NOTE_EMBED_TITLE } from "@/lib/markdown/note-embed";
import { NoteEmbed } from "@/components/note-embed";
import { nodeToText, slugify } from "@/lib/markdown/slug";
import { FoldScope, FoldToggle } from "@/components/markdown-fold";

// Source line of a rendered node (1-based), exposed as `data-line` so click-
// to-edit can drop the cursor on the right Markdown line. `undefined` when the
// parser didn't track a position (e.g. raw-HTML output).
type WithNode = { node?: { position?: { start?: { line?: number } } } };
function lineOf(props: WithNode): number | undefined {
  return props.node?.position?.start?.line;
}


// Heading renderers carry the id rehypeHeadingIds gave them (numbered, so a
// repeated heading still has one of its own); the slug of the text is only a
// fallback for a pipeline that did not run it.
//
// With `links`, a heading also gets a link to itself after its words — a
// link icon, shown once the heading is clicked. Clicking it is the reader's: note-view.tsx
// catches `[data-heading-link]`, jumps, and copies the address.
function heading(Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6", links = false) {
  const Heading: Components[typeof Tag] = ({ node, children, id, className }) => {
    const anchor = typeof id === "string" && id ? id : slugify(nodeToText(children));
    // The class is passed through for the one heading the renderer writes
    // itself: the footnotes' "Footnotes" label, which is `sr-only` — read to
    // a screen reader, not drawn. Dropped, it was drawn, in English, under
    // the note's own 出典 heading. A label that is not drawn gets no link.
    const hidden = typeof className === "string" && className.split(/\s+/).includes("sr-only");
    return (
      <Tag id={anchor} data-line={lineOf({ node })} className={className}>
        {links && !hidden && <FoldToggle id={anchor} />}
        {children}
        {links && !hidden && (
          <a
            href={`#${encodeURIComponent(anchor)}`}
            className="wsd-heading-link"
            data-heading-link=""
            aria-label="Link to this section"
            title="Copy a link to this section"
          >
            <LinkIcon />
          </a>
        )}
      </Tag>
    );
  };
  return Heading;
}

const linkedHeadings: Partial<Components> = {
  h1: heading("h1", true),
  h2: heading("h2", true),
  h3: heading("h3", true),
  h4: heading("h4", true),
  h5: heading("h5", true),
  h6: heading("h6", true),
};

const paragraph: Components["p"] = ({ node, children, ...props }) => (
  <p data-line={lineOf({ node })} {...props}>
    {children}
  </p>
);

const listItem: Components["li"] = ({ node, children, ...props }) => (
  <li data-line={lineOf({ node })} {...props}>
    {children}
  </li>
);

const blockquote: Components["blockquote"] = ({ node, children, ...props }) => (
  <blockquote data-line={lineOf({ node })} {...props}>
    {children}
  </blockquote>
);

// Rendered-note image. When a lightbox provider is present (the workspace), tapping
// opens the full-size preview; the click is swallowed so it doesn't also drop
// the edit cursor. Outside a provider (the docs site) it's a plain image.
const ImageRenderer: Components["img"] = ({ node, src, alt, title, ...props }) => {
  const preview = useImagePreview();
  const given = typeof src === "string" ? src : undefined;
  // A local workspace's attachment is bytes in this browser, not a URL.
  const url = useMediaUrl(given);
  // Another note, drawn inside this one (components/note-embed.tsx).
  if (title === NOTE_EMBED_TITLE && given) {
    return <NoteEmbed href={given} label={alt ?? ""} />;
  }
  // An embedded audio, video or PDF attachment (lib/markdown/transform.ts).
  if (typeof title === "string" && title.startsWith(MEDIA_TITLE_PREFIX)) {
    const kind = title.slice(MEDIA_TITLE_PREFIX.length);
    if (kind === "audio" || kind === "video" || kind === "pdf") {
      return <MediaEmbed src={given} kind={kind} label={alt ?? ""} line={lineOf({ node })} />;
    }
  }
  if (!preview || !url) {
    // eslint-disable-next-line @next/next/no-img-element -- proxied workspace asset
    return <img src={url} alt={alt ?? ""} title={title} data-line={lineOf({ node })} {...props} />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- proxied workspace asset
    <img
      src={url}
      alt={alt ?? ""}
      data-line={lineOf({ node })}
      {...props}
      onClick={(e) => {
        e.stopPropagation();
        preview.preview(url, alt);
      }}
      className="cursor-zoom-in"
    />
  );
};

// A fence a feature claims (```mermaid, ```embed, … — lib/markdown/registry.tsx)
// is drawn by that feature; any other code is plain code.
function codeRenderer(fences: readonly FenceFeature[]): Components["code"] {
  const Code: Components["code"] = ({ className, children, ...props }) => {
    const plain = (
      <code className={className} {...domProps(props)}>
        {children}
      </code>
    );
    const fence = fenceFor(fences, /language-(\w+)/.exec(className ?? "")?.[1]);
    return fence ? fence.render(String(children), plain) : plain;
  };
  return Code;
}

/** The text of a hast node and everything under it. */
function hastText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { type?: string; value?: unknown; children?: unknown[] };
  if (n.type === "text" && typeof n.value === "string") return n.value;
  return Array.isArray(n.children) ? n.children.map(hastText).join("") : "";
}

function trimFinalNewline(text: string): string {
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/** Languages named by a code element's `language-*` classes. */
function languagesOf(className: string): string[] {
  return className
    .split(/\s+/)
    .filter((c) => c.startsWith("language-"))
    .map((c) => c.slice("language-".length));
}

// The <pre> around a code block: the code box, unless the fence's feature
// says otherwise — "bare" for a diagram or a card, so it is not boxed inside
// the code background, or a renderer of its own.
function preRenderer(fences: readonly FenceFeature[]): Components["pre"] {
  const Pre: Components["pre"] = ({ node, children, ...props }) => {
    const box = (
      <CodeBlock data-line={lineOf({ node })} {...props}>
        {children}
      </CodeBlock>
    );
    if (!isValidElement<{ className?: string }>(children)) return box;
    const langs = languagesOf(children.props.className ?? "");
    const fence = fences.find((f) => langs.some((lang) => f.languages.includes(lang)));
    // A language the app does not draw may be a workspace plugin's
    // (components/plugins.tsx); without one, it stays this code box.
    if (!fence && langs[0]) {
      return (
        <PluginFence lang={langs[0]} source={trimFinalNewline(hastText(node))}>
          {box}
        </PluginFence>
      );
    }
    if (!fence?.pre) return box;
    if (fence.pre === "bare") return <div data-line={lineOf({ node })}>{children}</div>;
    return fence.pre({ line: lineOf({ node }), children: children as ReactNode, fallback: box });
  };
  return Pre;
}

// Wrap tables in a horizontally scrollable container so wide tables scroll
// inside their own box instead of stretching the page width. `max-w-full`
// keeps the wrapper bounded by the prose column; the table itself grows to
// its content width (see `.websidian-prose table` in globals.css).
const table: Components["table"] = ({ node, children, ...props }) => (
  <div className="max-w-full overflow-x-auto" data-line={lineOf({ node })}>
    <table {...props}>{children}</table>
  </div>
);

// Table with Obsidian-style hover affordances: a "+" bar below (add row) and
// one to the right (add column). Rendered only when `onTableEdit` is wired
// (i.e. the editable note view), so read-only previews stay plain. Clicking a
// bar calls back with the table's 1-based source line so the note can rewrite
// the underlying Markdown.
function editableTable(
  onTableEdit: (line: number, kind: "row" | "column") => void,
): Components["table"] {
  const EditableTable: Components["table"] = ({ node, children, ...props }) => {
    const line = lineOf({ node });
    const edit = (kind: "row" | "column") => (e: React.MouseEvent) => {
      e.preventDefault();
      // Keep the read view's click handler (link-follow) from also firing on
      // these buttons.
      e.stopPropagation();
      if (line != null) onTableEdit(line, kind);
    };
    const bar =
      "flex items-center justify-center text-ink-quiet opacity-0 transition " +
      "hover:bg-blue-500/10 hover:text-blue-500 group-hover/tbl:opacity-100 " +
      "focus-visible:opacity-100 border-line-subtle/70";
    return (
      <div className="max-w-full" data-line={line}>
        <div className="group/tbl w-fit max-w-full">
          <div className="flex">
            <div className="overflow-x-auto">
              <table {...props}>{children}</table>
            </div>
            <button
              type="button"
              onClick={edit("column")}
              title="Add column right"
              aria-label="Add column right"
              className={`${bar} w-5 shrink-0 self-stretch rounded-r border`}
            >
              <PlusIcon />
            </button>
          </div>
          <button
            type="button"
            onClick={edit("row")}
            title="Add row below"
            aria-label="Add row below"
            className={`${bar} mt-px h-5 w-full rounded-b border`}
          >
            <PlusIcon />
          </button>
        </div>
      </div>
    );
  };
  return EditableTable;
}

function PlusIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

// The block currently being dragged. A drag is a single global gesture and at
// most one reorder-enabled view is mounted (the read view), so module scope is
// both sufficient and correct — no per-instance ref to thread through renders.
let draggedBlock: LineRange | null = null;

// The <div> renderer. Divs tagged by rehypeBlockRanges (data-block-start) are
// top-level blocks: they get a hover drag handle and act as drop targets for
// reordering. The drop indicator is drawn from a `data-drop` attribute (see
// globals.css) toggled imperatively during dragover, so hovering never
// re-renders the Markdown tree. Untagged divs (table/mermaid wrappers, raw
// HTML) render plainly.
function blockDiv(
  onReorder: (from: LineRange, to: LineRange, place: "before" | "after") => void,
): Components["div"] {
  const BlockDiv: Components["div"] = ({ children, ...props }) => {
    const p = props as Record<string, unknown>;
    const startAttr = p["data-block-start"] ?? p["dataBlockStart"];
    if (startAttr == null) return <div {...props}>{children}</div>;
    const range: LineRange = {
      start: Number(startAttr),
      end: Number(p["data-block-end"] ?? p["dataBlockEnd"]),
    };
    return (
      <div
        {...props}
        className="wsd-block group/blk relative"
        onDragOver={(e) => {
          if (!draggedBlock || draggedBlock.start === range.start) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          e.currentTarget.dataset.drop =
            e.clientY - r.top < r.height / 2 ? "before" : "after";
        }}
        onDragLeave={(e) => {
          delete e.currentTarget.dataset.drop;
        }}
        onDrop={(e) => {
          const from = draggedBlock;
          const place = e.currentTarget.dataset.drop === "after" ? "after" : "before";
          delete e.currentTarget.dataset.drop;
          draggedBlock = null;
          if (!from || from.start === range.start) return;
          e.preventDefault();
          onReorder(from, range, place);
        }}
      >
        <button
          type="button"
          draggable
          title="Drag to reorder"
          aria-label="Drag to reorder block"
          className="wsd-drag absolute -left-5 top-1 hidden h-5 w-4 cursor-grab items-center justify-center rounded text-ink-quiet opacity-0 transition hover:bg-fill/70 hover:text-ink-detail group-hover/blk:opacity-100 active:cursor-grabbing md:flex"
          onDragStart={(e) => {
            draggedBlock = range;
            e.dataTransfer.effectAllowed = "move";
            // Firefox requires data to be set for a drag to start.
            e.dataTransfer.setData("text/plain", "");
          }}
          onDragEnd={() => {
            draggedBlock = null;
          }}
        >
          <GripIcon />
        </button>
        {children}
      </div>
    );
  };
  return BlockDiv;
}

function GripIcon() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
      <circle cx="2.5" cy="3" r="1.3" />
      <circle cx="7.5" cy="3" r="1.3" />
      <circle cx="2.5" cy="8" r="1.3" />
      <circle cx="7.5" cy="8" r="1.3" />
      <circle cx="2.5" cy="13" r="1.3" />
      <circle cx="7.5" cy="13" r="1.3" />
    </svg>
  );
}

/**
 * Every rendered link, in both the app's notes and the docs site, passes
 * through here — which is why the new-tab decision lives in one function
 * rather than at each `<a>` somebody happens to write. See
 * lib/markdown/link-target.ts for what counts as leaving the app.
 */
/**
 * The rest props without `node`.
 *
 * `node` is react-markdown's own handle on the mdast node. Spread onto an
 * element it becomes `node="[object Object]"` in the DOM — React warns about
 * it, and it ends up in whatever reads the rendered HTML back, an export
 * among them. Components that want the node read it by name; the ones that
 * only pass their props along go through here.
 */
function domProps<T extends object>(props: T): Omit<T, "node"> {
  const rest = { ...props } as T & { node?: unknown };
  delete rest.node;
  return rest;
}

const anchorBase: Components["a"] = ({ href, children, ...props }) => (
  <a href={href} {...linkTargetProps(href)} {...domProps(props)}>
    {children}
  </a>
);

// A task-list box that can be ticked. GFM emits `<input type="checkbox"
// disabled>` inside the item's `<li>`; the box has no source position of its
// own, so the line is read from the `<li data-line>` around it at click time.
// Every other input (raw HTML in a note) is drawn exactly as before.
function taskCheckbox(onToggle: (line: number, checked: boolean) => void): Components["input"] {
  return function TaskCheckbox({ node, ...props }) {
    void node;
    if (props.type !== "checkbox") return <input {...props} />;
    return (
      <input
        {...props}
        checked={!!props.checked}
        disabled={false}
        className="wsd-task-toggle cursor-pointer"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const li = e.currentTarget.closest("li[data-line]");
          const line = Number(li?.getAttribute("data-line"));
          if (Number.isInteger(line) && line > 0) onToggle(line, e.currentTarget.checked);
        }}
      />
    );
  };
}

function baseComponents(fences: readonly FenceFeature[]): Components {
  return {
    h1: heading("h1"),
    h2: heading("h2"),
    h3: heading("h3"),
    h4: heading("h4"),
    h5: heading("h5"),
    h6: heading("h6"),
    p: paragraph,
    li: listItem,
    blockquote,
    img: ImageRenderer,
    code: codeRenderer(fences),
    pre: preRenderer(fences),
    table,
    a: anchorBase,
  };
}

// Every feature on: what the docs and every caller that names none get, built
// once rather than per render.
const ALL_FEATURES = composeMarkdown();
const ALL_COMPONENTS = baseComponents(ALL_FEATURES.fences);

type Props = {
  content: string;
  /** When provided, workspace note links get a hover button that calls this with the link href. */
  onOpenSplit?: (href: string) => void;
  /** Required when `onOpenSplit` is set so we can detect which links target this workspace. */
  workspacePrefix?: string;
  /**
   * When provided, tables get hover "+" bars to add a row/column. Called with
   * the table's 1-based source line (relative to `content`) and which edit —
   * the note maps that back to its raw Markdown and rewrites it.
   */
  onTableEdit?: (line: number, kind: "row" | "column") => void;
  /**
   * When provided, top-level blocks get a hover drag handle and can be dragged
   * to reorder. Called with the dragged and target blocks' 1-based source line
   * ranges (relative to `content`) and which side of the target to drop on.
   */
  onBlockReorder?: (
    from: LineRange,
    to: LineRange,
    place: "before" | "after",
  ) => void;
  /**
   * Put a link to itself in front of every heading (shown on hover), so a
   * section can be linked to. The note's read view turns it on; the docs and
   * anything else rendering Markdown leave it off.
   */
  headingLinks?: boolean;
  /**
   * With heading links on, give headings a chevron that folds their section,
   * remembered on this device under this key (the note's address).
   */
  foldKey?: string;
  /**
   * Markdown features to leave out, by id (lib/markdown/registry.tsx) — the
   * workspace's `disabledMarkdownFeatures`. Empty: everything on.
   */
  disabledFeatures?: readonly string[];
  /**
   * When provided, task-list checkboxes can be ticked. Called with the item's
   * 1-based source line (relative to `content`) and the box's new state; the
   * note rewrites that one line (lib/markdown/task-toggle.ts). Without it the
   * boxes stay disabled, as GFM renders them.
   */
  onTaskToggle?: (line: number, checked: boolean) => void;
};

/**
 * Renders already-transformed Markdown (wiki syntax pre-converted to
 * standard Markdown). GFM is enabled for tables, task lists, strikethrough, etc.
 */
export function MarkdownView({
  content,
  onOpenSplit,
  workspacePrefix,
  onTableEdit,
  onBlockReorder,
  headingLinks = false,
  foldKey,
  disabledFeatures,
  onTaskToggle,
}: Props) {
  const disabledKey = disabledFeatures?.join("\n") ?? "";
  const features = useMemo<ComposedMarkdown>(
    () => (disabledKey ? composeMarkdown(disabledKey.split("\n")) : ALL_FEATURES),
    [disabledKey],
  );

  const components = useMemo<Components>(() => {
    let base =
      features === ALL_FEATURES ? ALL_COMPONENTS : baseComponents(features.fences);
    if (headingLinks) base = { ...base, ...linkedHeadings };
    if (onTableEdit) base = { ...base, table: editableTable(onTableEdit) };
    if (onBlockReorder) base = { ...base, div: blockDiv(onBlockReorder) };
    if (onTaskToggle) base = { ...base, input: taskCheckbox(onTaskToggle) };
    if (!onOpenSplit || !workspacePrefix) return base;
    const anchor: Components["a"] = ({ href, children, ...props }) => {
      const isNoteLink = typeof href === "string" && href.startsWith(workspacePrefix);
      if (!isNoteLink) {
        return (
          <a href={href} {...linkTargetProps(href)} {...domProps(props)}>
            {children}
          </a>
        );
      }
      // A link to another note in this workspace: in-app navigation, and the
      // only kind that gets the split-view button beside it.
      return (
        <span className="group/split relative inline-flex items-baseline gap-0.5">
          <a href={href} {...domProps(props)}>
            {children}
          </a>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onOpenSplit(href);
            }}
            title="Open in split view"
            aria-label="Open in split view"
            className="invisible inline-flex shrink-0 self-center rounded-md p-0.5 text-ink-quiet opacity-0 transition-opacity hover:bg-fill hover:text-ink-label group-hover/split:visible group-hover/split:opacity-100 focus-visible:visible focus-visible:opacity-100"
          >
            <SplitIcon />
          </button>
        </span>
      );
    };
    return { ...base, a: anchor };
  }, [features, onOpenSplit, workspacePrefix, onTableEdit, onBlockReorder, headingLinks, onTaskToggle]);

  const rehypePlugins = useMemo<PluggableList>(() => {
    const plugins: PluggableList = [
      rehypeRaw,
      // Immediately after rehype-raw: strip scripts/handlers/dangerous URLs
      // from user HTML before anything else sees it. Not a feature, and no
      // feature runs before it; what features need kept is already in the
      // schema (lib/markdown/registry.tsx).
      [rehypeSanitize, features.sanitizeSchema],
      // The features' own plugins — KaTeX, highlighting, list cells — on
      // vetted nodes only, so the DOM they generate survives.
      ...features.rehypeAfterSanitize,
      // After the sanitiser, which would prefix them, and before the links
      // below are lined up with the ids that exist.
      rehypeHeadingIds,
      // Bare `[1]` citations linked to the source they number. After the
      // sanitiser so its ids and classes are kept as written.
      rehypeCitations,
      // After the sanitiser, which renames every id a note supplies and leaves
      // anything linking to one pointing at a name that is gone — footnotes
      // being the pair that always links to itself.
      rehypeAnchorIds,
    ];
    // Wrap top-level blocks last, after raw HTML has become real elements, so
    // each block carries its source line range for the drag handles.
    if (onBlockReorder) plugins.push(rehypeBlockRanges);
    return plugins;
  }, [features, onBlockReorder]);

  const article = (
    <article className="wsd-fade-in websidian-prose">
      <Markdown
        // GFM, math, Obsidian-style line breaks — whatever the enabled
        // features bring (lib/markdown/registry.tsx).
        remarkPlugins={features.remarkPlugins}
        // Footnote ids and the links to them are built here, and the sanitiser
        // prefixes ids a second time further down the pipeline. Leaving the
        // prefix to the sanitiser — whose job it is — keeps one of them on
        // each id rather than two, and rehypeAnchorIds below moves the links
        // to match.
        remarkRehypeOptions={{ clobberPrefix: "" }}
        // rehype-raw renders inline HTML embedded in notes, the sanitizer
        // vets it, and the features' plugins run on what is left.
        rehypePlugins={rehypePlugins}
        components={components}
      >
        {content}
      </Markdown>
    </article>
  );
  // Folding (components/markdown-fold.tsx) is client state; the docs render
  // this on the server, where there is none, so it wraps only when asked.
  if (!foldKey || !headingLinks) return article;
  return (
    <FoldScope foldKey={foldKey} content={content}>
      {article}
    </FoldScope>
  );
}

function SplitIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </svg>
  );
}
