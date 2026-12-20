"use client";

import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

// In-place styling: bold renders bold, links get the link colour, etc.
// Heading size/weight/line-height is NOT set here — it's applied to the whole
// heading line by `headingLines()` (lib/markdown/heading-lines.ts) + the
// `.cm-line.cm-h*` rules in globals.css, so the marker, text, and any wrapped
// continuation share one uniform line height instead of the inline content span
// alone driving it.
export const inPlaceHighlight = HighlightStyle.define([
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--wsd-link)", textDecoration: "underline" },
  { tag: t.url, color: "var(--wsd-link)" },
  { tag: t.monospace, fontFamily: "var(--wsd-code-font)" },
  // Upright, as the read view sets a quote; the bar is the line's
  // (.cm-lp-quote, lib/markdown/live-preview.ts).
  { tag: t.quote, color: "var(--wsd-muted)" },
  // List markers/content keep the normal text colour (no accent recolour) so
  // the editor reads like the rendered note rather than tinting list lines.
  { tag: t.contentSeparator, color: "var(--wsd-muted)" },
  // Dim the syntax markers (** _ # >) so the rendered text reads cleanly.
  { tag: t.processingInstruction, color: "var(--wsd-muted)", opacity: "0.55" },
  { tag: t.meta, color: "var(--wsd-muted)" },
]);

export const editorThemeSpec: Parameters<typeof EditorView.theme>[0] = {
  "&": {
    // Grows with its content instead of filling a pane and scrolling inside
    // itself. What scrolls is the column around it (note-view.tsx), which is
    // what lets the note's title scroll away with the text rather than sit
    // pinned above it — the read view has always worked that way.
    height: "auto",
    fontSize: "var(--wsd-note-font-size)",
    backgroundColor: "transparent",
    color: "inherit",
    // Fill the pane. The cap is .cm-content's below, matching the read view's
    // .wsd-note-frame, so the note is the same width read or edited.
    width: "100%",
  },
  ".cm-scroller": {
    // Not a scroller any more; see the height above. CodeMirror supports this
    // and measures its viewport against the scrolling ancestor instead.
    overflow: "visible",
    fontFamily: "var(--wsd-note-font)",
    // The same token the read view's prose uses, so a note does not change
    // shape when you start editing it (Settings → Appearance → Line height).
    lineHeight: "var(--wsd-note-line-height)",
    // The scroller spans the whole pane so its scrollbar lands at the pane's
    // outer edge, matching the read view. What is centred inside it is the
    // rail-plus-text group — see .wsd-note-frame in globals.css.
    justifyContent: "center",
    paddingTop: "var(--wsd-note-title-gap)",
    paddingInline: "0",
    // Room past the last line, matching the read pane's (globals.css). It goes
    // inside the scroller, not on the host: the host's own `pb-*` reserves
    // space for fixed chrome by shrinking the scroller's box, which moves the
    // bottom edge up rather than adding anywhere to scroll to.
    paddingBottom: "var(--wsd-note-tail)",
  },
  ".cm-content": {
    caretColor: "var(--wsd-accent)",
    // The read view's frame is [left padding | text | right padding], capped
    // and centred. Here the rail is the left padding, so .cm-content is the
    // other two: the cap plus the right padding, which makes the centred group
    // the same width as the frame and the text land on the same column.
    //
    // The padding itself sits on `.cm-line` below rather than here, because
    // that is where CodeMirror's own selection geometry reads it from — see
    // --wsd-cm-line-pad-left in globals.css. This box still measures the same:
    // the cap is the whole [text + right padding] either way.
    maxWidth: "var(--wsd-cm-max)",
    padding: "0",
    // The scroller is a flex row (CodeMirror base CSS) and this is a flex
    // item: without this, `min-width: auto` keeps the content at the widest
    // unbreakable child (e.g. a fence widget's long code line) instead of
    // shrinking to the viewport — the overflow-x boxes inside the widgets
    // (fence-widgets.ts) can only scroll when the column itself stays put.
    minWidth: "0",
  },
  // The note's side padding, plus the small inset the lines and block widgets
  // share — one pair of tokens (globals.css), which is also where the phone
  // values live. Every block widget takes the same pair as its horizontal
  // margin, because a rendered table, fence or rule has to sit in the same
  // column as the prose around it, and that only holds if one number drives
  // both.
  //
  // On desktop the left is just the inset, which is 0: the block-handle rail
  // supplies the gap to the text's left, so a line inset on top of it would
  // only push the text further right.
  ".cm-line": {
    paddingBlock: "0",
    paddingLeft: "var(--wsd-cm-line-pad-left)",
    paddingRight: "var(--wsd-cm-line-pad-right)",
  },
  ".cm-activeLine": { backgroundColor: "transparent" },
  // The block gutter (block-gutter.ts) — kill CodeMirror's default light
  // gutter chrome so it follows the app/color theme instead of showing a
  // light bar on dark themes.
  ".cm-gutters": {
    backgroundColor: "transparent",
    border: "none",
    color: "var(--wsd-muted)",
  },
  ".cm-gutterElement": { color: "var(--wsd-muted)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--wsd-accent)" },
  // CodeMirror's base theme sets the selection colour through a deep selector
  // (`&light.cm-focused > .cm-scroller > .cm-selectionLayer
  // .cm-selectionBackground` — five classes), so a plain `.cm-selectionBackground`
  // override silently lost to it and the editor kept CM's stock colour. Mirror
  // that shape so ours matches on specificity and wins on order.
  "& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
    {
      backgroundColor: "var(--wsd-selection)",
    },
  // Widgets render their own editable islands (table cells), where the browser
  // still paints a native selection rather than CM's drawn layer.
  ".cm-content ::selection": {
    backgroundColor: "var(--wsd-selection)",
  },
  // Other occurrences of the current selection / search matches.
  ".cm-selectionMatch": {
    backgroundColor: "color-mix(in srgb, var(--wsd-accent) 18%, transparent)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in srgb, var(--wsd-accent) 22%, transparent)",
    borderRadius: "2px",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in srgb, var(--wsd-accent) 45%, transparent)",
  },
  // Autocomplete popup — the `/` block menu and `[[`/`@` link suggestions.
  // CodeMirror's default chrome is a bare light box; theme it like the app.
  // The same glass as every other popover (globals.css). Written out rather
  // than taken as a class because CodeMirror builds these elements itself —
  // but out of the same tokens, so it follows the theme and falls back with
  // the rest of them when there is no backdrop-filter or the reader has asked
  // for less transparency.
  ".cm-tooltip": {
    backgroundColor:
      "color-mix(in srgb, var(--wsd-glass-tint) var(--wsd-glass-amount-thick), transparent)",
    backgroundImage:
      "linear-gradient(135deg, var(--wsd-glass-sheen) 0%, var(--wsd-glass-sheen-end) 100%)",
    backdropFilter: "var(--wsd-glass-filter)",
    WebkitBackdropFilter: "var(--wsd-glass-filter)",
    border: "1px solid var(--wsd-glass-rim)",
    borderRadius: "0.625rem",
    color: "inherit",
    boxShadow: "0 0 0 0.5px var(--wsd-glass-ring), var(--wsd-glass-lift)",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "var(--wsd-ui-font)",
    fontSize: "0.8125rem",
    maxHeight: "16rem",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    padding: "0.25rem 0.625rem",
    lineHeight: "1.5",
    color: "inherit",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--wsd-accent)",
    color: "#fff",
  },
  ".cm-completionDetail": {
    marginLeft: "0.5rem",
    fontStyle: "normal",
    fontSize: "0.75rem",
    color: "var(--wsd-muted)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionDetail":
    {
      color: "color-mix(in srgb, #fff 82%, transparent)",
    },
  // The `/` menu's icons and group headings (lib/markdown/slash-menu.ts).
  ".cm-slash-icon": {
    display: "inline-flex",
    verticalAlign: "-3px",
    marginRight: "0.5rem",
    opacity: "0.75",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > completion-section": {
    display: "list-item",
    padding: "0.375rem 0.625rem 0.125rem",
    fontSize: "0.6875rem",
    fontWeight: "600",
    letterSpacing: "0.02em",
    color: "var(--wsd-muted)",
    borderBottom: "none",
    opacity: "1",
  },
  ".cm-completionMatchedText": {
    textDecoration: "none",
    fontWeight: "600",
    color: "var(--wsd-accent)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionMatchedText":
    {
      color: "#fff",
    },
  // Find/replace panel — restyle CodeMirror's default chrome to match the app.
  // Glass, like every popover: it is sticky over the note while the note
  // scrolls under it, and a transparent panel let the text and the formatting
  // toolbar show through its buttons. CodeMirror gives it z-index 300 with no
  // stacking context above it, which put it over the command palette and the
  // dialogs (z-50) too; 20 keeps it over the note's own widgets and under
  // anything that opens on top of the page.
  ".cm-panels": {
    backgroundColor:
      "color-mix(in srgb, var(--wsd-glass-tint) var(--wsd-glass-amount-thick), transparent)",
    backgroundImage:
      "linear-gradient(135deg, var(--wsd-glass-sheen) 0%, var(--wsd-glass-sheen-end) 100%)",
    backdropFilter: "var(--wsd-glass-filter)",
    WebkitBackdropFilter: "var(--wsd-glass-filter)",
    color: "inherit",
    zIndex: "20",
  },
  ".cm-panels.cm-panels-top": {
    borderBottom: "1px solid var(--wsd-border)",
  },
  // A folded section's stand-in: a quiet pill, not CodeMirror's grey box.
  ".cm-foldPlaceholder": {
    backgroundColor: "color-mix(in srgb, var(--wsd-muted) 16%, transparent)",
    border: "none",
    borderRadius: "0.375rem",
    color: "var(--wsd-muted)",
    padding: "0 0.4em",
    margin: "0 0.35em",
    fontSize: "0.8em",
    verticalAlign: "middle",
    cursor: "pointer",
  },
  ".cm-foldPlaceholder:hover": {
    backgroundColor: "color-mix(in srgb, var(--wsd-accent) 22%, transparent)",
    color: "var(--wsd-accent)",
  },
  // The find bar (lib/markdown/find-panel.ts): one rounded field with the
  // count and the option toggles inside it, icon buttons beside it, and the
  // replace row folded underneath.
  ".wsd-find": {
    display: "flex",
    flexDirection: "column",
    gap: "0.375rem",
    // Clear of the sidebar's edge tab, which sits over the editor's left edge.
    padding: "0.5rem 0.75rem 0.5rem 1.5rem",
    fontFamily: "var(--wsd-ui-font)",
    fontSize: "0.8125rem",
  },
  ".wsd-find-row": {
    display: "flex",
    alignItems: "center",
    gap: "0.25rem",
    maxWidth: "40rem",
    minWidth: "0",
  },
  ".wsd-find-replace-row": {
    paddingLeft: "2rem",
  },
  ".wsd-find-replace-row[hidden]": {
    display: "none",
  },
  ".wsd-find-box": {
    flex: "1",
    minWidth: "0",
    display: "flex",
    alignItems: "center",
    gap: "0.125rem",
    height: "2rem",
    padding: "0 0.25rem 0 0.5rem",
    borderRadius: "0.5rem",
    backgroundColor: "var(--wsd-fill)",
    border: "1px solid transparent",
    transition: "border-color 120ms, background-color 120ms",
  },
  ".wsd-find-box:focus-within": {
    borderColor: "color-mix(in srgb, var(--wsd-accent) 55%, transparent)",
    backgroundColor: "var(--background)",
  },
  ".wsd-find-invalid .wsd-find-box, .wsd-find-none .wsd-find-box": {
    borderColor: "color-mix(in srgb, #ef4444 70%, transparent)",
  },
  ".wsd-find-lens": {
    display: "inline-flex",
    color: "var(--wsd-muted)",
    flexShrink: "0",
  },
  ".wsd-find-field": {
    flex: "1",
    minWidth: "2.5rem",
    height: "100%",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "inherit",
    font: "inherit",
    padding: "0 0.25rem",
  },
  ".wsd-find-replace-field": {
    height: "2rem",
    borderRadius: "0.5rem",
    backgroundColor: "var(--wsd-fill)",
    border: "1px solid transparent",
    padding: "0 0.625rem",
  },
  ".wsd-find-replace-field:focus": {
    borderColor: "color-mix(in srgb, var(--wsd-accent) 55%, transparent)",
    backgroundColor: "var(--background)",
  },
  // On a narrow screen the count gives way first, so the buttons beside the
  // field never get pushed over each other.
  ".wsd-find-count": {
    flexShrink: "1",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    padding: "0 0.375rem",
    fontSize: "0.75rem",
    fontVariantNumeric: "tabular-nums",
    color: "var(--wsd-muted)",
    whiteSpace: "nowrap",
  },
  ".wsd-find-invalid .wsd-find-count, .wsd-find-none .wsd-find-count": {
    color: "#ef4444",
  },
  ".wsd-find-btn": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: "0",
    width: "1.75rem",
    height: "1.75rem",
    border: "none",
    borderRadius: "0.375rem",
    background: "transparent",
    color: "var(--wsd-muted)",
    cursor: "pointer",
    font: "inherit",
    transition: "background-color 120ms, color 120ms",
  },
  ".wsd-find-btn:hover:not(:disabled)": {
    backgroundColor: "color-mix(in srgb, var(--wsd-muted) 16%, transparent)",
    color: "inherit",
  },
  ".wsd-find-btn:disabled": {
    opacity: "0.4",
    cursor: "default",
  },
  ".wsd-find-btn:focus-visible": {
    outline: "2px solid var(--wsd-accent)",
    outlineOffset: "-2px",
  },
  ".wsd-find-toggle": {
    width: "1.625rem",
    height: "1.5rem",
    fontSize: "0.75rem",
    fontWeight: "600",
    fontFamily: "var(--wsd-code-font, ui-monospace, monospace)",
  },
  ".wsd-find-word": {
    textDecoration: "underline",
    textUnderlineOffset: "3px",
  },
  // The replace toggle is a disclosure: a chevron that turns down when open.
  ".wsd-find-replace-toggle svg": {
    transition: "transform 150ms",
  },
  ".wsd-find-replace-toggle.wsd-find-on svg": {
    transform: "rotate(90deg)",
  },
  ".wsd-find-replace-toggle.wsd-find-on": {
    color: "inherit",
  },
  ".wsd-find-toggle[aria-pressed='true'], .wsd-find-toggle[aria-pressed='true']:hover:not(:disabled)": {
    backgroundColor: "color-mix(in srgb, var(--wsd-accent) 22%, transparent)",
    color: "var(--wsd-accent)",
  },
  ".wsd-find-text-btn": {
    flexShrink: "0",
    height: "2rem",
    padding: "0 0.75rem",
    border: "none",
    borderRadius: "0.5rem",
    backgroundColor: "var(--wsd-fill)",
    color: "inherit",
    font: "inherit",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "background-color 120ms",
  },
  ".wsd-find-text-btn:hover": {
    backgroundColor: "var(--wsd-fill-strong)",
  },
  ".wsd-find-text-btn:focus-visible": {
    outline: "2px solid var(--wsd-accent)",
    outlineOffset: "1px",
  },
};

// CodeMirror decides which of its own `&light` / `&dark` base rules apply from
// the `dark` flag on the theme, not from any class on the page — and it
// defaulted to light here while the app was in dark mode. Its light selection
// colour then won on specificity over ours (a five-class selector against our
// three), painting a near-white slab behind pale text. Both variants are built
// from one spec and swapped by a compartment as the app's theme changes.
export const editorThemeLight = EditorView.theme(editorThemeSpec);
export const editorThemeDark = EditorView.theme(editorThemeSpec, { dark: true });

/** Whether the app is currently in dark mode (the `.dark` class on <html>). */
export function appIsDark(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("dark")
  );
}
