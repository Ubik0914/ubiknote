"use client";

import type { ToolbarAction } from "@/components/markdown-editor";

type Props = {
  onAction: (action: ToolbarAction) => void;
  /** When provided, an attach-image button is shown that calls this. */
  onImagePick?: () => void;
  className?: string;
  style?: React.CSSProperties;
  /**
   * The editor measures the rendered bar so it can reserve exactly its height
   * below the note — it wraps to a second row on a narrow phone, so the height
   * is not a constant to hardcode.
   */
  ref?: React.Ref<HTMLDivElement>;
};

type ButtonDef = {
  action: ToolbarAction;
  label: string;
  icon: React.ReactNode;
};

const GROUPS: ButtonDef[][] = [
  [
    { action: "h1", label: "Heading 1", icon: <span className="text-[11px] font-semibold">H1</span> },
    { action: "h2", label: "Heading 2", icon: <span className="text-[11px] font-semibold">H2</span> },
    { action: "h3", label: "Heading 3", icon: <span className="text-[11px] font-semibold">H3</span> },
  ],
  [
    { action: "bold", label: "Bold (⌘B)", icon: <BoldIcon /> },
    { action: "italic", label: "Italic (⌘I)", icon: <ItalicIcon /> },
    { action: "strikethrough", label: "Strikethrough (⌘⇧X)", icon: <StrikeIcon /> },
    { action: "highlight", label: "Highlight (⌘⇧H)", icon: <HighlightIcon /> },
    { action: "code", label: "Inline code (⌘E)", icon: <CodeIcon /> },
  ],
  [
    { action: "ul", label: "Bulleted list", icon: <UlIcon /> },
    { action: "ol", label: "Numbered list", icon: <OlIcon /> },
    { action: "task", label: "Task list", icon: <TaskIcon /> },
    { action: "quote", label: "Blockquote", icon: <QuoteIcon /> },
    { action: "codeblock", label: "Code block", icon: <CodeBlockIcon /> },
  ],
  [
    { action: "link", label: "Link", icon: <LinkIcon /> },
    { action: "wikilink", label: "Wikilink ([[ ]])", icon: <span className="text-[11px] font-semibold">[[ ]]</span> },
  ],
];

export function MarkdownToolbar({ onAction, onImagePick, className, style, ref }: Props) {
  return (
    <div
      ref={ref}
      style={style}
      // Glass with no tint of its own: the blur, the rim, and no pale slab
      // across the note. What it stands on instead is a gradient of the
      // page's own colour, which the bar's own class carries
      // (--wsd-md-toolbar-solid in globals.css) — solid where the buttons
      // are, fading out at the edge the note arrives from. Blur alone was not
      // enough: this bar floats over the text at both sizes, and 24px of blur
      // still leaves the words underneath legible enough to read as a second
      // set of letters behind the first.
      // `md:flex-nowrap` and a sideways scroll, where this used to wrap onto
      // a second row. Wrapping is what made the bar's height a thing nobody
      // could predict: at one window width it was one row, at another it was
      // two, and the note below it moved by the difference. It now has the
      // height of the gap it sits in (globals.css) and keeps it, and the few
      // pixels a narrow desktop is short get scrolled rather than stacked.
      //   The sideways scroll is the row inside, not the bar itself. A box
      // that scrolls on one axis scrolls on both, and the bar's fade
      // (::after, globals.css) hangs 20px off its edge — so on the bar it
      // counted as overflow and gave a one-row toolbar a vertical scrollbar.
      // The inner row clips only what it holds; the bar stays unclipped, and
      // the fade shows.
      className={`wsd-glass wsd-glass-clear flex shrink-0 items-center px-1.5 py-1.5 md:py-0 ${className ?? ""}`}
    >
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden">
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          title="Undo (⌘Z)"
          aria-label="Undo"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onAction("undo")}
          className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-fill hover:text-ink active:scale-95 md:h-7 md:w-7"
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          title="Redo (⌘⇧Z)"
          aria-label="Redo"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onAction("redo")}
          className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-fill hover:text-ink active:scale-95 md:h-7 md:w-7"
        >
          <RedoIcon />
        </button>
        {/* Tab, for soft keyboards that have no Tab key — it is how you move
            between table cells, so without this the tables are barely editable
            on a phone. Hidden from md up, where the real key exists. Kept in
            the leading group so it stays reachable without scrolling the
            toolbar sideways. */}
        <button
          type="button"
          title="Tab (next table cell / indent)"
          aria-label="Tab"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onAction("tab")}
          className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-fill hover:text-ink active:scale-95 md:hidden"
        >
          <TabIcon />
        </button>
        <span className="mx-1 h-4 w-px bg-zinc-200 dark:bg-zinc-700" aria-hidden="true" />
      </div>
      {GROUPS.map((group, gi) => (
        <div key={gi} className="flex shrink-0 items-center gap-0.5">
          {gi > 0 && (
            <span className="mx-1 h-4 w-px bg-zinc-200 dark:bg-zinc-700" aria-hidden="true" />
          )}
          {group.map((btn) => (
            <button
              key={btn.action}
              type="button"
              title={btn.label}
              aria-label={btn.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onAction(btn.action)}
              className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-fill hover:text-ink active:scale-95 md:h-7 md:w-7"
            >
              {btn.icon}
            </button>
          ))}
        </div>
      ))}
      {onImagePick && (
        <div className="flex shrink-0 items-center gap-0.5">
          <span className="mx-1 h-4 w-px bg-zinc-200 dark:bg-zinc-700" aria-hidden="true" />
          <button
            type="button"
            title="Attach file (image, audio, video, PDF)"
            aria-label="Attach file"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onImagePick}
            className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-fill hover:text-ink active:scale-95 md:h-7 md:w-7"
          >
            <PaperclipIcon />
          </button>
        </div>
      )}
      </div>
    </div>
  );
}

const iconProps = {
  width: 14,
  height: 14,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function TabIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3 12h11" />
      <path d="m10 8 4 4-4 4" />
      <path d="M20 7v10" />
    </svg>
  );
}

function UndoIcon() {
  return (
    <svg {...iconProps}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 0 10h-1" />
    </svg>
  );
}
function RedoIcon() {
  return (
    <svg {...iconProps}>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9a5 5 0 0 0 0 10h1" />
    </svg>
  );
}
export function BoldIcon() {
  return (
    <svg {...iconProps}>
      <path d="M6 4h7a4 4 0 0 1 0 8H6z" />
      <path d="M6 12h8a4 4 0 0 1 0 8H6z" />
    </svg>
  );
}
/** A paper clip: attach a file — an image, a recording, a video or a PDF. */
function PaperclipIcon() {
  return (
    <svg {...iconProps}>
      <path d="m21.4 11.6-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8" />
    </svg>
  );
}
export function ItalicIcon() {
  return (
    <svg {...iconProps}>
      <line x1="19" y1="4" x2="10" y2="4" />
      <line x1="14" y1="20" x2="5" y2="20" />
      <line x1="15" y1="4" x2="9" y2="20" />
    </svg>
  );
}
export function StrikeIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 12h16" />
      <path d="M16 6c-1-1.5-2.5-2-4-2-3 0-4.5 1.5-4.5 3.5 0 1.5 1 2.5 3 3" />
      <path d="M8 18c1 1.5 2.5 2 4 2 3 0 4.5-1.5 4.5-3.5 0-1-.5-1.8-1.5-2.5" />
    </svg>
  );
}
export function HighlightIcon() {
  return (
    <svg {...iconProps}>
      <path d="m9 11-6 6v3h9l3-3" />
      <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
    </svg>
  );
}
export function CodeIcon() {
  return (
    <svg {...iconProps}>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  );
}
export function CodeBlockIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <polyline points="9 9 7 12 9 15" />
      <polyline points="15 9 17 12 15 15" />
    </svg>
  );
}
export function UlIcon() {
  return (
    <svg {...iconProps}>
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <circle cx="4" cy="6" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="18" r="1" fill="currentColor" />
    </svg>
  );
}
export function OlIcon() {
  return (
    <svg {...iconProps}>
      <line x1="10" y1="6" x2="21" y2="6" />
      <line x1="10" y1="12" x2="21" y2="12" />
      <line x1="10" y1="18" x2="21" y2="18" />
      <path d="M4 6h1V4H4" />
      <path d="M4 10h2l-2 2h2" />
      <path d="M4 16h2v1H5v1h1v1H4" />
    </svg>
  );
}
export function TaskIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="5" width="6" height="6" rx="1" />
      <polyline points="4 8 5.5 9.5 8 7" />
      <rect x="3" y="14" width="6" height="6" rx="1" />
      <line x1="12" y1="8" x2="21" y2="8" />
      <line x1="12" y1="17" x2="21" y2="17" />
    </svg>
  );
}
export function QuoteIcon() {
  return (
    <svg {...iconProps}>
      <path d="M6 17h3l2-4V7H5v6h3z" />
      <path d="M15 17h3l2-4V7h-6v6h3z" />
    </svg>
  );
}
function LinkIcon() {
  return (
    <svg {...iconProps}>
      <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
      <path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
    </svg>
  );
}
