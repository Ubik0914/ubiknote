"use client";

import { slashIconColumn } from "@/lib/markdown/slash-menu";
import { loadVim, onVimModeChange, readVimMode, registerVimActions } from "@/lib/markdown/vim-mode";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  codeFolding,
  defaultHighlightStyle,
  foldKeymap,
  syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, keymap, panels } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";

import { MarkdownToolbar } from "@/components/markdown-toolbar";
import { indentListCommand, outdentListCommand } from "@/lib/markdown/list-indent";
import { isAttachable } from "@/lib/workspace/media";
import { blockGutter, noteLinkName } from "@/lib/markdown/block-gutter";
import { normalizeEditorText } from "@/lib/markdown/dirty";
import { lineMotionKeymap, trailingLineAddedAt } from "@/lib/markdown/line-motion";
import { caretGlide } from "@/lib/markdown/caret-glide";
import { caretTyping } from "@/lib/markdown/caret-typing";
import { composeEditor } from "@/lib/markdown/editor-registry";
import { findPanel, type FindPanelLabels } from "@/lib/markdown/find-panel";
import { useT } from "@/components/i18n";
import { type SearchSort } from "@/lib/workspace/search-sort";
import {
  inPlaceHighlight,
  editorThemeLight,
  editorThemeDark,
  appIsDark,
} from "@/components/markdown-editor/theme";
import {
  ToolbarAction,
  formatKey,
  applyToolbarAction,
  handleLinkMousedown,
  slashComplete,
  makeWikiComplete,
} from "@/components/markdown-editor/actions";

/**
 * Put the caret at the end of the note, making a line to land on.
 *
 * Shared by the two gestures that mean "keep going at the bottom": Down on
 * the last line, and a click on the empty space below the note.
 *
 * They part company on one case, and `always` is that case: a note whose
 * last line is already empty, which is nearly every note, because a text
 * file conventionally ends with a newline. Pressing Down there is a person
 * asking for a line and has to produce one, or the key does nothing on the
 * notes it will mostly meet. Clicking the space below is a person asking to
 * *type there*, and the empty line they are pointing at will do — adding a
 * second one would grow the file every time somebody clicked into a note.
 */
export function openLineAtEnd(
  view: EditorView,
  { always = false }: { always?: boolean } = {},
): void {
  const { state } = view;
  const end = state.doc.length;
  if (!always && state.doc.lineAt(end).length === 0) {
    view.dispatch({ selection: { anchor: end }, scrollIntoView: true });
  } else {
    view.dispatch({
      changes: { from: end, insert: "\n" },
      selection: { anchor: end + 1 },
      scrollIntoView: true,
      userEvent: "input",
    });
  }
  view.focus();
}

export type MarkdownEditorHandle = {
  focus: () => void;
  /**
   * Put the caret at the start of the note's body and take focus. Used by the
   * title row when Down is pressed there: the editor is what is below it.
   */
  focusBodyStart: () => void;
  /** See `openLineAtEnd`. Used by the click on the space below the note. */
  openLineAtEnd: () => void;
  getView: () => EditorView | null;
  /**
   * Replace the current selection with `text` and drop the caret at its end.
   * Used to drop an `![[image]]` embed in after an attachment finishes
   * uploading. Focuses the editor so typing continues seamlessly.
   */
  insertText: (text: string) => void;
};

type Props = {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  showToolbar?: boolean;
  /**
   * Height of the chrome the note renders *below* this editor — on a phone,
   * the note's own bottom bar (read/edit toggle, search, overflow). Any CSS
   * length; `"0px"` when there is none.
   *
   * The formatting toolbar is `position: fixed` on mobile so it can ride above
   * the soft keyboard, which took it out of the flow that would otherwise have
   * stacked the two. It sat at `bottom: 0` like the bottom bar and, at a lower
   * z-index, simply disappeared behind it whenever the keyboard was closed.
   * Passing the bar's height here is what lets the toolbar sit *on* it.
   */
  bottomInset?: string;
  /**
   * How much of `bottomInset` is bare screen edge (the home indicator's strip)
   * rather than other chrome. The toolbar's background reaches down through
   * that much, so its buttons sit above the strip without a gap of note
   * showing under them.
   */
  bottomFill?: string;
  /**
   * Where the editor's bottom panels go instead of the end of the editor —
   * in practice Vim's mode line (`-- INSERT --`, the `:` prompt).
   *
   * The editor is as tall as the note and scrolls inside the note's column,
   * so a panel left at its end sat wherever the note ended: halfway down the
   * screen under a short note, and under a long one a sticky strip a few
   * pixels short of the bottom. The column puts an element at its own foot
   * and hands it in here; the line then stays on the bottom edge whatever the
   * note's length. CodeMirror copies the editor's theme classes onto it, so
   * the panel keeps its look. `null` leaves panels where CodeMirror puts them.
   */
  bottomPanelContainer?: HTMLElement | null;
  /** Markdown note paths used for `[[`/`@` link suggestions. */
  notePaths?: string[];
  /** How a link names this note, for "copy link to block". */
  noteName?: string;
  /** Note path → its frontmatter aliases, offered alongside the names. */
  noteAliases?: ReadonlyMap<string, string[]>;
  /** The daily-note path format, so an `@` date links to that day's note. */
  dailyNoteFormat?: string;
  /** When false, the editor is read-only (lock mode). */
  editable?: boolean;
  /**
   * Follow a link clicked in the editor — plain click in read-only mode, or
   * ⌘/Ctrl+click while editing. `wiki` is a `[[target]]`; `url` is a `[..](url)`.
   */
  onFollowLink?: (link: { wiki?: string; url?: string }) => void;
  /**
   * Called when Escape is pressed and nothing else consumed it (no open
   * autocomplete/search) — used to leave editing and return to read mode.
   */
  onExit?: () => void;
  /**
   * Up pressed on the first visual line, with nowhere above to go inside the
   * editor — the note's title row is what is above it, so the parent moves
   * focus there.
   */
  onLeaveTop?: () => void;
  /** ⌘S / Ctrl+S: save the note. */
  onSave?: () => void;
  /**
   * Attachments — images, audio, video, PDFs (lib/workspace/media.ts) — pasted
   * or dropped into the editor. The editor swallows the default paste/drop for
   * these so the parent can upload them and insert an embed via the
   * `insertText` handle. Anything else falls through to the normal paste/drop
   * path.
   */
  onImageFiles?: (files: File[]) => void;
  /**
   * Invoked by the toolbar's attach-image button. The parent opens a file
   * picker and routes the chosen files through the same upload path.
   */
  onImagePick?: () => void;
  /**
   * Search sort (Settings → Files). Orders the `[[`/`@` note suggestions, the
   * same setting that orders the search palette.
   */
  searchSort?: SearchSort;
  /** Paths in recently-opened order, for the recency sorts. */
  recentPaths?: string[];
  /**
   * Markdown features to leave out, by id (lib/markdown/editor-registry.ts) —
   * the workspace's `disabledMarkdownFeatures`. Read when the editor is built.
   */
  disabledFeatures?: readonly string[];
  /**
   * The co-editing binding (components/use-collab.ts) while this note is
   * shared live, or null. Swapped in and out without rebuilding the editor;
   * the caller makes sure the text already matches the shared document.
   */
  collab?: Extension | null;
};

/** Pull attachable files out of a clipboard/drag payload, ignoring everything else. */
function imageFilesFrom(data: DataTransfer | null): File[] {
  if (!data) return [];
  const out: File[] = [];
  for (const item of Array.from(data.files)) {
    if (isAttachable(item)) out.push(item);
  }
  return out;
}

const FRONTMATTER_FOR_CARET = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

/** Where the note's text starts: after the leading `---` block, if it has one. */
function bodyStart(doc: string): number {
  const m = FRONTMATTER_FOR_CARET.exec(doc);
  return m ? m[0].length : 0;
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, Props>(
  function MarkdownEditor(
    {
      value,
      onChange,
      className,
      collab = null,
      showToolbar = true,
      bottomInset = "0px",
      bottomFill = "0px",
      bottomPanelContainer = null,
      notePaths,
      noteName,
      noteAliases,
      dailyNoteFormat = "",
      editable = true,
      onFollowLink,
      onExit,
      onLeaveTop,
      onSave,
      onImageFiles,
      onImagePick,
      disabledFeatures,
      searchSort = "name",
      recentPaths,
    },
    ref,
  ) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    // The ⌘F panel's words, read each time it opens so a language change
    // applies to the next one (lib/markdown/find-panel.ts).
    const t = useT();
    const findLabelsRef = useRef<FindPanelLabels | null>(null);
    findLabelsRef.current = {
      find: t("find.find"),
      replace: t("find.replace"),
      previous: t("find.previous"),
      next: t("find.next"),
      matchCase: t("find.matchCase"),
      regexp: t("find.regexp"),
      wholeWord: t("find.wholeWord"),
      toggleReplace: t("find.toggleReplace"),
      replaceOne: t("find.replaceOne"),
      replaceAll: t("find.replaceAll"),
      close: t("find.close"),
      noResults: t("find.noResults"),
      invalidRegexp: t("find.invalidRegexp"),
      matches: t("find.matches"),
    };
    // Read fresh inside the (once-created) completion source without rebuilding
    // the editor when the path list changes.
    const notePathsRef = useRef<string[]>(notePaths ?? []);
    notePathsRef.current = notePaths ?? [];
    const noteNameRef = useRef(noteName ?? "");
    noteNameRef.current = noteName ?? "";
    const noteAliasesRef = useRef<ReadonlyMap<string, string[]>>(noteAliases ?? new Map());
    noteAliasesRef.current = noteAliases ?? new Map();
    const dailyFormatRef = useRef(dailyNoteFormat);
    dailyFormatRef.current = dailyNoteFormat;
    // Read through a ref for the same reason as the paths: the completion
    // source is built once with the rest of the extensions, so changing the
    // sort in Settings has to reach it without tearing the editor down.
    const suggestSortRef = useRef<{ sort: SearchSort; recentPaths: string[] }>({
      sort: searchSort,
      recentPaths: recentPaths ?? [],
    });
    suggestSortRef.current = { sort: searchSort, recentPaths: recentPaths ?? [] };
    // Lock mode: toggled live via a compartment so the editor isn't rebuilt.
    const editableCompartment = useRef(new Compartment());
    // Notion-style block gutter (drag handles / "+" / block menu). It's a
    // mouse-driven affordance, so it's enabled only on PC (a hover-capable,
    // fine-pointer device) and toggled via a compartment when the input kind
    // changes — a phone keeps the plain full-width editor.
    const blockGutterCompartment = useRef(new Compartment());
    // CodeMirror's light/dark base rules come from the theme's `dark` flag, so
    // the theme itself has to be swapped when the app's colour scheme changes.
    const themeCompartment = useRef(new Compartment());
    // Vim key bindings (lib/markdown/vim-mode.ts): first in the extension list
    // when on, so its keys are seen before every other keymap.
    const vimCompartment = useRef(new Compartment());
    // Live co-editing (components/use-collab.ts), swapped like vim.
    const collabCompartment = useRef(new Compartment());
    // Where bottom panels are mounted (`bottomPanelContainer`), swapped like vim.
    const panelsCompartment = useRef(new Compartment());
    const onFollowLinkRef = useRef(onFollowLink);
    onFollowLinkRef.current = onFollowLink;
    const onExitRef = useRef(onExit);
    onExitRef.current = onExit;
    const onLeaveTopRef = useRef(onLeaveTop);
    onLeaveTopRef.current = onLeaveTop;
    const disabledFeaturesRef = useRef(disabledFeatures);
    const onSaveRef = useRef(onSave);
    onSaveRef.current = onSave;
    const onImageFilesRef = useRef(onImageFiles);
    onImageFilesRef.current = onImageFiles;
    // Track the soft keyboard inset so the mobile toolbar can sit above it.
    // visualViewport shrinks when the keyboard opens; the gap between
    // window.innerHeight and the visible viewport bottom is the keyboard height.
    //
    // `null` means nobody has said: a browser without visualViewport never
    // will, and "no keyboard" and "no way to know" lead to different answers
    // below.
    const [kbInset, setKbInset] = useState<number | null>(null);
    // The toolbar's own height, measured rather than assumed: it wraps to a
    // second row on a narrow phone, and the editor reserves this much space so
    // the last lines of the note stay reachable instead of sitting under it.
    const toolbarRef = useRef<HTMLDivElement | null>(null);
    const [toolbarHeight, setToolbarHeight] = useState(0);

    // Whether the editor holds focus. The toolbar's buttons already
    // `preventDefault` on mousedown, so pressing one never takes focus out of
    // the editor and never hides the bar under the finger that reached for it.
    const [editorFocused, setEditorFocused] = useState(false);
    useEffect(() => {
      const el = hostRef.current;
      if (!el) return;
      const onFocusIn = () => setEditorFocused(true);
      const onFocusOut = () => setEditorFocused(false);
      el.addEventListener("focusin", onFocusIn);
      el.addEventListener("focusout", onFocusOut);
      return () => {
        el.removeEventListener("focusin", onFocusIn);
        el.removeEventListener("focusout", onFocusOut);
      };
    }, []);

    // The bar sits on top of the soft keyboard, so it is on screen exactly
    // while there is one to sit on: a row of formatting buttons is worth the
    // width only while something is being typed, and the rest of the time it
    // is a row nobody is about to press between the note and the screen edge.
    //
    // Focus as well, because the keyboard may well be up for something else —
    // the note's title sits right above this editor — and a formatting bar
    // pointing at the note while the title is being typed would be a lie.
    //
    // Where there is no visualViewport to ask, focus alone decides. It is the
    // best guess available, and it is what this used to do everywhere.
    const keyboardHeight = kbInset ?? 0;
    const toolbarOnScreen = editorFocused && (kbInset === null || kbInset > 0);

    useEffect(() => {
      const el = toolbarRef.current;
      if (!el || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => {
        setToolbarHeight(el.getBoundingClientRect().height);
      });
      observer.observe(el);
      return () => observer.disconnect();
    }, [showToolbar, toolbarOnScreen]);

    useEffect(() => {
      if (typeof window === "undefined") return;
      const vv = window.visualViewport;
      if (!vv) return;
      const update = () => {
        const inset = window.innerHeight - vv.height - vv.offsetTop;
        setKbInset(Math.max(0, Math.round(inset)));
      };
      update();
      vv.addEventListener("resize", update);
      vv.addEventListener("scroll", update);
      return () => {
        vv.removeEventListener("resize", update);
        vv.removeEventListener("scroll", update);
      };
    }, []);

    onChangeRef.current = onChange;

    useImperativeHandle(
      ref,
      () => ({
        focus: () => viewRef.current?.focus(),
        focusBodyStart: () => {
          const view = viewRef.current;
          if (!view) return;
          // The same place the editor opens at — past the frontmatter, not at
          // character zero, so arriving from the title does not unfold three
          // lines of YAML the Properties panel already edits.
          view.dispatch({
            selection: { anchor: bodyStart(view.state.doc.toString()) },
            scrollIntoView: true,
          });
          view.focus();
        },
        openLineAtEnd: () => {
          const view = viewRef.current;
          if (view) openLineAtEnd(view);
        },
        getView: () => viewRef.current,
        insertText: (text: string) => {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: text },
            selection: EditorSelection.cursor(from + text.length),
            scrollIntoView: true,
          });
          view.focus();
        },
      }),
      [],
    );

    useEffect(() => {
      if (!hostRef.current) return;

      // A "PC" is a hover-capable, fine-pointer device — where the block
      // gutter's hover-reveal and drag-to-reorder make sense. Touch devices
      // (no hover) keep the plain editor.
      const pcQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
      // Read once, like everything else here: the editor is built once.
      const features = composeEditor(disabledFeaturesRef.current);
      const view = new EditorView({
        parent: hostRef.current,
        state: EditorState.create({
          doc: value,
          // Past the frontmatter, not at character zero. The `---` block is
          // hidden while the caret is elsewhere (live-preview.ts), so starting
          // inside it would reveal the YAML every time the editor opened — and
          // the first thing you want to type is the note, not its metadata.
          selection: { anchor: bodyStart(value) },
          extensions: [
            vimCompartment.current.of([]),
            collabCompartment.current.of(collab ?? []),
            panelsCompartment.current.of([]),
            history(),
            // VSCode風の複数カーソル/複数選択を許可する。これが無いと
            // searchKeymap の Cmd+D (selectNextOccurrence) を押しても選択が
            // 1つに正規化され、複数カーソルが維持されない。
            EditorState.allowMultipleSelections.of(true),
            // cursorBlinkRate: 0 turns off CodeMirror's own blink; ours is a
            // CSS animation, so the rate and the halo are ours to set (see
            // `.cm-cursor-primary` in globals.css)…
            drawSelection({ cursorBlinkRate: 0 }),
            // …and holds the caret still while typing, so the blink never
            // flickers under your own fingers.
            caretTyping(),
            // Glide + trail on top of that same caret (lib/markdown/caret-glide.ts).
            caretGlide(),
            highlightActiveLine(),
            // Notion-style block handles in the left gutter (PC only; see the
            // compartment reconfigure below).
            blockGutterCompartment.current.of(
              pcQuery.matches ? blockGutter() : [],
            ),
            // ⌘F search panel for edit mode (#87). CodeMirror's virtualized
            // lines aren't reachable by the browser's native find, so this
            // wires up an in-editor search with next/prev and match count.
            search({ top: true, createPanel: findPanel(() => findLabelsRef.current!) }),
            // Folding: a heading folds its section, a list item its children
            // (lang-markdown says what folds). From the block menu (the grip)
            // and the keyboard — ⌘⌥[ / ⌘⌥] — with the folded part shown as a
            // "…" you can click to open again.
            codeFolding({ placeholderText: "…" }),
            noteLinkName.of(() => noteNameRef.current),
            keymap.of(foldKeymap),
            highlightSelectionMatches(),
            // Formatting shortcuts mirror the toolbar. Listed first so they take
            // precedence over the defaults. Link/wikilink are intentionally left
            // out to avoid clashing with the global ⌘K search palette.
            keymap.of([
              { key: "Mod-b", run: (v) => formatKey(v, "bold") },
              { key: "Mod-i", run: (v) => formatKey(v, "italic") },
              { key: "Mod-e", run: (v) => formatKey(v, "code") },
              { key: "Mod-Shift-x", run: (v) => formatKey(v, "strikethrough") },
              { key: "Mod-Shift-h", run: (v) => formatKey(v, "highlight") },
              // Headings. ⌘⌥ rather than the ⌘1..3 a desktop editor would
              // use: in a browser ⌘1..8 pick a tab and never reach the page.
              // Alt changes what the key *prints* (⌥1 is "¡" on a Mac), which
              // is the case CodeMirror's base-key matching is there for.
              { key: "Mod-Alt-1", run: (v) => formatKey(v, "h1") },
              { key: "Mod-Alt-2", run: (v) => formatKey(v, "h2") },
              { key: "Mod-Alt-3", run: (v) => formatKey(v, "h3") },
            ]),
            // `/` block menu and `[[`/`@` note-link suggestions. Listed before
            // the default keymap so Enter/Tab/↑↓ drive the open popup first.
            autocompletion({
              override: [
                slashComplete,
                makeWikiComplete(
                  () => notePathsRef.current,
                  () => suggestSortRef.current,
                  () => noteAliasesRef.current,
                  () => dailyFormatRef.current,
                ),
              ],
              icons: false,
              addToOptions: [slashIconColumn],
              activateOnTyping: true,
            }),
            keymap.of(completionKeymap),
            // The Markdown features' keys (lib/markdown/editor-registry.ts):
            // table cells, Japanese word motion. After the completion popup so
            // it can claim Tab/Enter first, before the default keymap so they
            // beat the plain newline/indent.
            ...features.keys,
            // Caret motion around rendered block widgets (fences, tables,
            // rules): ↑/↓ step *into* a block line by line instead of skipping
            // it, ←/→ step cleanly *over* it, and every move re-attaches the
            // goal column CodeMirror's atom-skipping drops. Before the default
            // keymap so it claims the arrow keys first, and after the
            // completion keymap so an open popup still owns ↑/↓.
            lineMotionKeymap(),
            // The two ends of the note.
            //
            // Down on the last line makes somewhere to go. A note you have
            // just finished typing ends at the last character, and there was
            // no way to add a line after it except pressing Enter — which is
            // the same keystroke, but you have to know the caret is already
            // where you want it. Down is the key that means "further on", and
            // at the bottom of a note "further on" has to be made.
            //
            // Up on the first line leaves for the title. The title is a plain
            // input above the editor and nothing but a click reached it.
            //
            // Both test the *visual* first and last line rather than the
            // first and last line of the document: a long paragraph wraps,
            // and arrowing through its rows is not arriving at either end.
            // `moveVertically` is what knows the difference — it is the same
            // call the default binding is about to make, asked a question
            // instead of told to move. After the block-motion keymap above,
            // so stepping into a fence still wins; before the defaults, which
            // would otherwise consume the key first.
            keymap.of([
              {
                key: "ArrowDown",
                run: (view) => {
                  const { state } = view;
                  const sel = state.selection.main;
                  if (!sel.empty) return false;
                  const line = state.doc.lineAt(sel.head);
                  if (line.number !== state.doc.lines) return false;
                  if (view.moveVertically(sel, true).head !== state.doc.length) {
                    return false;
                  }
                  // One line, and no more. Down at the bottom adds a line to
                  // type on (`always`, see openLineAtEnd) — once. While the
                  // line it added is still the empty last line, further
                  // presses only keep the caret at the end, so holding the
                  // key no longer grows the note by a line a press. Typing
                  // on that line is what earns the next one.
                  if (line.length === 0 && trailingLineAddedAt.get(view) === state.doc.length) {
                    return true;
                  }
                  openLineAtEnd(view, { always: true });
                  trailingLineAddedAt.set(view, view.state.doc.length);
                  return true;
                },
              },
              {
                key: "ArrowUp",
                run: (view) => {
                  if (!onLeaveTopRef.current) return false;
                  const { state } = view;
                  const sel = state.selection.main;
                  if (!sel.empty) return false;
                  if (state.doc.lineAt(sel.head).number !== 1) return false;
                  if (view.moveVertically(sel, false).head !== 0) return false;
                  onLeaveTopRef.current();
                  return true;
                },
              },
            ]),
            // ⌘F opens the find/replace panel. It was switched off while the
            // command palette shared the editor's stacking context; the palette
            // is portalled to <body> now (#874).
            keymap.of([
              ...searchKeymap,
              ...defaultKeymap,
              ...historyKeymap,
              // Tab indents, Shift-Tab outdents — which in Markdown is how a
              // list item is nested, so this is the key the whole structure of
              // a list is built with. CodeMirror leaves it unbound by default
              // and says so for a reason: a textbox that swallows Tab is a
              // keyboard trap. It is not one here, because Escape leaves edit
              // mode (bound at the bottom of this list) and always has.
              //
              // Last, so everything above still claims Tab first: the
              // completion popup, and the table editor, where Tab hops cells.
              //
              // On a list item, Tab nests it under the item above and
              // Shift-Tab brings it back out, renumbering as it goes
              // (lib/markdown/list-indent.ts); anywhere else, plain indent.
              { key: "Tab", run: indentListCommand, shift: outdentListCommand },
              indentWithTab,
            ]),
            // ⌘S is the gesture every editor has trained people to make, and
            // in a browser it opens the page-saving dialog — which is never
            // what someone editing a note wants. Bound above the defaults so
            // it is ours, and `preventDefault` so the browser's does not run.
            //
            // ⌘⏎ is the same save under the other hand's gesture — the "I am
            // done with this box" chord every chat and comment field has
            // trained the same people to make. It costs nothing to accept
            // both, and on a phone keyboard ⏎ is reachable where S with a
            // modifier is not. A bare Enter stays a newline.
            Prec.high(
              keymap.of([
                {
                  key: "Mod-s",
                  preventDefault: true,
                  run: () => {
                    if (!onSaveRef.current) return false;
                    onSaveRef.current();
                    return true;
                  },
                },
                {
                  key: "Mod-Enter",
                  preventDefault: true,
                  run: () => {
                    if (!onSaveRef.current) return false;
                    onSaveRef.current();
                    return true;
                  },
                },
              ]),
            ),
            // Lowest-precedence Escape: only fires when autocomplete/search
            // didn't consume it, to leave editing and return to read mode.
            keymap.of([
              {
                key: "Escape",
                run: () => {
                  if (!onExitRef.current) return false;
                  onExitRef.current();
                  return true;
                },
              },
            ]),
            markdown({ base: markdownLanguage }),
            // How the Markdown is drawn: footnotes, tables, fences, headings,
            // blank lines, live preview (lib/markdown/editor-registry.ts).
            ...features.decorations,
            syntaxHighlighting(inPlaceHighlight),
            syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
            EditorView.lineWrapping,
            editableCompartment.current.of([
              EditorView.editable.of(editable),
              EditorState.readOnly.of(!editable),
            ]),
            themeCompartment.current.of(
              appIsDark() ? editorThemeDark : editorThemeLight,
            ),
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                onChangeRef.current(update.state.doc.toString());
              }
            }),
            EditorView.domEventHandlers({
              mousedown: (e, view) =>
                handleLinkMousedown(e, view, onFollowLinkRef.current),
              // Intercept pasted/dropped images so the parent can upload them
              // and insert an embed. Anything without image files falls through
              // to CodeMirror's normal handling (and pasteHtmlToMarkdown below).
              paste: (e) => {
                if (!onImageFilesRef.current) return false;
                const images = imageFilesFrom(e.clipboardData);
                if (images.length === 0) return false;
                e.preventDefault();
                onImageFilesRef.current(images);
                return true;
              },
              drop: (e) => {
                if (!onImageFilesRef.current) return false;
                const images = imageFilesFrom(e.dataTransfer);
                if (images.length === 0) return false;
                e.preventDefault();
                onImageFilesRef.current(images);
                return true;
              },
            }),
            // Clipboard handlers: the link menu, then HTML → Markdown.
            ...features.paste,
          ],
        }),
      });
      viewRef.current = view;

      // Vim mode: `:w` / `:q` reach this editor's save and exit, and the key
      // bindings come and go with the setting without rebuilding the editor.
      registerVimActions(view, {
        save: () => onSaveRef.current?.(),
        exit: () => onExitRef.current?.(),
      });
      let vimAlive = true;
      const applyVim = (on: boolean) => {
        if (!on) {
          view.dispatch({ effects: vimCompartment.current.reconfigure([]) });
          return;
        }
        loadVim().then((ext) => {
          if (vimAlive && readVimMode()) {
            view.dispatch({ effects: vimCompartment.current.reconfigure(ext) });
          }
        });
      };
      if (readVimMode()) applyVim(true);
      const offVim = onVimModeChange(applyVim);

      // Swap the block gutter in/out if the pointer kind changes (e.g. plugging
      // in a mouse, or DevTools' device toggle) without rebuilding the editor.
      const onPcChange = () => {
        view.dispatch({
          effects: blockGutterCompartment.current.reconfigure(
            pcQuery.matches ? blockGutter() : [],
          ),
        });
      };
      pcQuery.addEventListener("change", onPcChange);

      // Follow the app's colour scheme. It is toggled by adding/removing
      // `.dark` on <html> from several places (the workspace settings, the docs
      // toggle, the pre-paint script), so watching the class is more reliable
      // than threading a prop down to the editor.
      let wasDark = appIsDark();
      const themeObserver = new MutationObserver(() => {
        const isDark = appIsDark();
        if (isDark === wasDark) return;
        wasDark = isDark;
        view.dispatch({
          effects: themeCompartment.current.reconfigure(
            isDark ? editorThemeDark : editorThemeLight,
          ),
        });
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });

      return () => {
        themeObserver.disconnect();
        pcQuery.removeEventListener("change", onPcChange);
        vimAlive = false;
        offVim();
        view.destroy();
        viewRef.current = null;
      };
      // Editor is created once; value/onChange updates flow through the effect below and refs above.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Bottom panels follow the container the column hands in. The element
    // arrives a render after mount (it is a ref callback's state), so this
    // runs after the editor exists and again whenever it changes.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: panelsCompartment.current.reconfigure(
          bottomPanelContainer ? panels({ bottomContainer: bottomPanelContainer }) : [],
        ),
      });
    }, [bottomPanelContainer]);

    // Sync external `value` changes (eg. cancel-revert) without disturbing local edits.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      // Compare with line endings normalized: the editor stores CRLF files as
      // LF, so a raw compare against the original (CRLF) `value` would re-insert
      // the whole doc on mount — resetting the cursor and, via the change
      // listener, flipping the buffer to LF and tripping a phantom dirty state.
      if (normalizeEditorText(current) === normalizeEditorText(value)) return;
      // Only the span that differs. Replacing the whole document moved the
      // caret to an edge on every outside change, and under co-editing it
      // would be sent to everyone as "delete it all, type it all again" —
      // which loses whatever somebody else typed in the meantime.
      let start = 0;
      const max = Math.min(current.length, value.length);
      while (start < max && current.charCodeAt(start) === value.charCodeAt(start)) start++;
      let end = 0;
      while (
        end < max - start &&
        current.charCodeAt(current.length - 1 - end) === value.charCodeAt(value.length - 1 - end)
      )
        end++;
      view.dispatch({
        changes: { from: start, to: current.length - end, insert: value.slice(start, value.length - end) },
      });
    }, [value]);

    // Co-editing on or off. Declared after the value effect, so it runs after
    // it in the same commit: the document it binds to is already the shared
    // one.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({ effects: collabCompartment.current.reconfigure(collab ?? []) });
    }, [collab]);

    // Toggle read-only (lock mode) without rebuilding the editor.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: editableCompartment.current.reconfigure([
          EditorView.editable.of(editable),
          EditorState.readOnly.of(!editable),
        ]),
      });
    }, [editable]);

    const handleAction = useCallback((action: ToolbarAction) => {
      const view = viewRef.current;
      if (!view) return;
      applyToolbarAction(view, action);
      view.focus();
    }, []);

    // How much chrome sits below the toolbar and has to be cleared.
    //
    // While the soft keyboard is up the toolbar rides on top of it and the
    // note's bottom bar is behind the keyboard, so there is nothing to clear.
    // With the keyboard down, the bar is on screen and the toolbar stacks on it.
    const bottomChrome = keyboardHeight > 0 ? "0px" : bottomInset;

    return (
      <div
        style={
          {
            "--kb-inset": `${keyboardHeight}px`,
            "--bottom-chrome": bottomChrome,
            "--md-toolbar-fill": keyboardHeight > 0 ? "0px" : bottomFill,
            "--md-toolbar-h": `${toolbarHeight}px`,
          } as React.CSSProperties
        }
        // A click on the room below the last line is a click on the note.
        //
        // That room is the scroller's own bottom padding — `--wsd-note-tail`,
        // around 300px of it — so it belongs to this component, not to the
        // column outside. CodeMirror ignores a mousedown there: it only
        // listens on `.cm-content`, which ends at the last line. So the
        // click went nowhere, on the one part of the page a person reaches
        // for when they want to keep writing.
        //
        // Tested by where the pointer is rather than by what it hit: the
        // padding is `.cm-scroller`, but so is the strip either side of the
        // text, and clicking beside a paragraph should still put the caret
        // in that paragraph, which is what CodeMirror already does.
        onMouseDown={(e) => {
          if (!editable) return;
          const view = viewRef.current;
          if (!view) return;
          const el = e.target as HTMLElement;
          if (el.closest(".cm-content") || el.closest(".wsd-md-toolbar")) return;
          if (e.clientY <= view.contentDOM.getBoundingClientRect().bottom) return;
          // Keep the browser from dropping focus on the div; the editor is
          // about to take it.
          e.preventDefault();
          openLineAtEnd(view);
        }}
        className={`relative flex min-h-0 cursor-text flex-col ${className ?? ""}`}
      >
        {/* On desktop the editor starts one handle-rail further left than the
            column around it (note-view.tsx pads the edit column by the rail's
            width to make the room). The rail then sits inside .cm-scroller,
            where it is actually drawn, and .cm-content lands back on the
            column's own edge.

            The mobile padding reserves the fixed toolbar's own height plus
            whatever sits below it, so the note's last lines can still be
            scrolled clear of both. Desktop drops it: the toolbar is in flow
            there and takes its own space. */}
        {/* In flow, not a scroller: the column outside this component is what
            scrolls, so this is as tall as the note. Its bottom padding is
            still what the last lines are scrolled clear of the mobile chrome
            by — it adds to the scrollable height of whatever is scrolling.
            On desktop the top padding is the gap under the toolbar, so the
            note's first line doesn't sit right against the buttons. */}
        <div
          ref={hostRef}
          className={`pb-[calc(var(--md-toolbar-h,0px)+var(--bottom-chrome,0px))] md:order-last md:pb-0${
            showToolbar ? " md:pt-4" : ""
          }`}
        />
        {showToolbar && (
          <MarkdownToolbar
            ref={toolbarRef}
            onAction={handleAction}
            onImagePick={onImagePick}
            // `bottom` tracks the soft keyboard and is deliberately *not*
            // transitioned: visualViewport reports the keyboard's height in
            // steps as it slides, and animating each step would leave the
            // toolbar lagging behind the keyboard it is supposed to sit on.
            // The offset that clears the note's bottom bar is a transform
            // instead, in globals.css because it is wanted below md only.
            // Sticky at the top of the column that scrolls, not static in a
            // pane that doesn't: the note's title scrolls away above it now
            // (note-view.tsx), and a row of formatting buttons that left with
            // the title would be gone for the rest of the note. It carries its
            // own background for the same reason — text passes under it.
            //
            // Hidden rather than unmounted, and only below `md`: the
            // breakpoint stays in CSS where the rest of this bar's responsive
            // behaviour lives, instead of being guessed again in JS. Hidden
            // measures 0, so the padding the editor reserves for it collapses
            // on its own and the note uses the room.
            className={`wsd-md-toolbar wsd-note-frame-md fixed inset-x-0 bottom-[var(--kb-inset,0px)] z-20 border-t border-line/80 transition-transform duration-200 ease-out md:sticky md:inset-auto md:top-0 md:bottom-auto md:z-10 md:border-0 md:border-b md:border-zinc-200/70 md:px-0 md:transition-none md:order-first md:dark:border-zinc-700/70${
              toolbarOnScreen ? "" : " max-md:hidden"
            }`}
          />
        )}
      </div>
    );
  },
);

export { applyToolbarAction, type ToolbarAction } from "@/components/markdown-editor/actions";
