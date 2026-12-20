// Paste a URL, then pick what it should become.
//
// The paste itself is never blocked: the plain URL goes in immediately, exactly
// as before, and a small menu appears offering to rewrite it as a link, an
// embed, a bookmark card or a mention. Ignore it and you have what you pasted —
// carrying on typing, moving the caret or pressing Escape all dismiss it. That
// ordering matters on a flaky connection or a slow hand: nothing is ever
// waiting on a choice.

import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  showTooltip,
  type Tooltip,
} from "@codemirror/view";

import { emitToast } from "@/components/toast";
import { articleMarkdown } from "@/lib/markdown/article";
import { importErrorMessage } from "@/lib/workspace/import-url";
import {
  inlineLink,
  isHttpUrl,
  linkPasteChoices,
  linkSelectionChoices,
  mentionLabel,
  type LinkPasteChoice,
} from "@/lib/markdown/link-paste";

/** The URL the menu is offering to rewrite, and the range it occupies. */
type PendingPaste = {
  from: number;
  to: number;
  url: string;
  /** Text the paste replaced, so "URL" can keep it as the link text. */
  selection: string;
  /**
   * Where the URL came from. A pasted one is new text the user has not looked
   * at yet; a selected one is already in the note and was deliberately picked
   * out, which changes what is worth offering (see `linkSelectionChoices`).
   */
  origin: "paste" | "selection";
};

const openMenu = StateEffect.define<PendingPaste>();
const closeMenu = StateEffect.define<null>();

const pasteMenuState = StateField.define<PendingPaste | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(openMenu)) return effect.value;
      if (effect.is(closeMenu)) return null;
    }
    if (!value) return null;
    // Any further edit, or moving the caret out of the pasted range, means the
    // moment has passed — the pasted URL stands as-is.
    if (tr.docChanged) return null;
    if (tr.selection) {
      const head = tr.state.selection.main.head;
      if (head < value.from || head > value.to) return null;
    }
    return value;
  },
  provide: (field) =>
    showTooltip.compute([field], (state) => buildTooltip(state.field(field))),
});

function buildTooltip(pending: PendingPaste | null): Tooltip | null {
  if (!pending) return null;
  return {
    pos: pending.from,
    above: false,
    strictSide: false,
    arrow: false,
    create: (view) => {
      const dom = renderMenu(view, pending);
      return { dom, destroy: () => { if (activeMenu?.dom === dom) activeMenu = null; } };
    },
  };
}

/**
 * Write the inline link, then upgrade its text to the page's title.
 *
 * The host goes in first and the note is correct from that instant — a link
 * reading `example.com` is a worse link than one reading the article's name,
 * but it is not a broken one, and nothing waits on the network. If the title
 * arrives, only the label is rewritten; if the request fails, is refused (the
 * local workspace has no session for /api/link-preview) or the page has no
 * title, the host simply stands.
 *
 * The swap is keyed on the exact text this wrote still being there, so an edit
 * made in the meantime is never clobbered.
 */
async function inlineWithTitle(view: EditorView, pending: PendingPaste) {
  const host = mentionLabel(pending.url);
  const first = inlineLink(host, pending.url);
  view.dispatch({
    changes: { from: pending.from, to: pending.to, insert: first },
    selection: { anchor: pending.from + first.length },
    effects: closeMenu.of(null),
    userEvent: "input.paste",
  });
  view.focus();

  let title: string | null = null;
  try {
    const res = await fetch(
      `/api/link-preview?url=${encodeURIComponent(pending.url)}`,
    );
    if (res.ok) {
      const data = (await res.json()) as { title?: string | null };
      const trimmed = data.title?.replace(/\s+/g, " ").trim();
      if (trimmed) title = trimmed;
    }
  } catch {
    // Offline, blocked, or refused: the host stands.
  }
  if (!title || title === host) return;

  const upgraded = inlineLink(title, pending.url);
  const at = view.state.doc.toString().indexOf(first);
  if (at < 0) return; // Edited or undone since; leave the note alone.
  view.dispatch({
    changes: { from: at, to: at + first.length, insert: upgraded },
    userEvent: "input.paste",
  });
}

function applyChoice(
  view: EditorView,
  pending: PendingPaste,
  choice: LinkPasteChoice,
) {
  if (choice.kind === "import") {
    importPage(view, pending);
    return;
  }
  // Only the selection menu's inline choice goes and gets a title. The paste
  // menu's mention is a different intent — a deliberately short host label.
  if (pending.origin === "selection" && choice.kind === "mention") {
    void inlineWithTitle(view, pending);
    return;
  }
  view.dispatch({
    changes: { from: pending.from, to: pending.to, insert: choice.markdown },
    selection: { anchor: pending.from + choice.markdown.length },
    effects: closeMenu.of(null),
    userEvent: "input.paste",
  });
  view.focus();
}

/**
 * Fetch the page and drop its article in place of the pasted URL.
 *
 * Unlike the other choices this is a round trip, so the URL is first replaced
 * by a line saying so — the note is never left looking like nothing happened,
 * and the placeholder is what the result is swapped for, which keeps the edit
 * correct even if the caret has wandered or the document has grown meanwhile.
 * A failure puts the URL back exactly as pasted: an import that could not
 * happen should cost nothing.
 */
async function importPage(view: EditorView, pending: PendingPaste) {
  const placeholder = `取り込み中… ${pending.url}`;
  view.dispatch({
    changes: { from: pending.from, to: pending.to, insert: placeholder },
    effects: closeMenu.of(null),
    userEvent: "input.paste",
  });
  view.focus();

  // Where the placeholder lives *now* — later edits elsewhere move it.
  const start = () => view.state.doc.toString().indexOf(placeholder);

  const replaceWith = (text: string) => {
    const at = start();
    if (at < 0) return; // The user deleted or replaced it; leave the note alone.
    view.dispatch({
      changes: { from: at, to: at + placeholder.length, insert: text },
      selection: { anchor: at + text.length },
      userEvent: "input.paste",
    });
  };

  try {
    const res = await fetch(
      `/api/url-to-markdown?url=${encodeURIComponent(pending.url)}`,
    );
    if (!res.ok) {
      replaceWith(pending.url);
      emitToast("error", importErrorMessage(res.status));
      return;
    }
    const data = (await res.json()) as {
      url?: string;
      title?: string | null;
      markdown?: string;
    };
    if (!data.markdown) {
      replaceWith(pending.url);
      emitToast("error", "本文を読み取れませんでした");
      return;
    }
    replaceWith(
      articleMarkdown({
        title: data.title ?? null,
        url: data.url ?? pending.url,
        markdown: data.markdown,
      }),
    );
  } catch {
    replaceWith(pending.url);
    emitToast("error", "ページを取得できませんでした");
  }
}

/**
 * The menu currently on screen, so the keymap below can drive it.
 *
 * Held here rather than in editor state on purpose: a highlight that lived in
 * state would rebuild the tooltip's DOM on every arrow press, losing focus and
 * any scroll position with it. There is only ever one of these menus, and it
 * clears itself when the tooltip is destroyed.
 */
let activeMenu: {
  dom: HTMLElement;
  move: (delta: number) => void;
  confirm: () => boolean;
} | null = null;

function renderMenu(view: EditorView, pending: PendingPaste): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "cm-link-paste-menu";
  // The menu is chrome, not content: keep a press from moving the caret and
  // dismissing the very thing being pressed. `touchstart` as well as
  // `mousedown`, or the first tap on a phone collapses the selection the menu
  // is anchored to and the menu vanishes before the tap becomes a click.
  wrap.addEventListener("mousedown", (e) => e.preventDefault());
  wrap.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });

  const buttons: HTMLButtonElement[] = [];
  const choices =
    pending.origin === "selection"
      ? linkSelectionChoices(pending.url)
      : linkPasteChoices(pending.url, pending.selection);

  for (const choice of choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-link-paste-item";
    const label = document.createElement("span");
    label.className = "cm-link-paste-label";
    label.textContent = choice.label;
    const detail = document.createElement("span");
    detail.className = "cm-link-paste-detail";
    detail.textContent = choice.detail;
    button.append(label, detail);
    button.addEventListener("click", () => applyChoice(view, pending, choice));
    // Hovering is the mouse's way of saying which one it means; keep the
    // keyboard's highlight in step with it rather than having two ideas of
    // "current" fighting each other.
    button.addEventListener("mouseenter", () => highlight(buttons.indexOf(button)));
    buttons.push(button);
    wrap.appendChild(button);
  }

  // -1 means "nothing chosen yet": the menu opens with no item preselected, so
  // the first ArrowDown lands on the first choice rather than the second.
  let current = -1;
  function highlight(next: number) {
    current = next;
    buttons.forEach((b, i) => {
      b.classList.toggle("cm-link-paste-item-active", i === current);
      if (i === current) b.scrollIntoView({ block: "nearest" });
    });
  }

  activeMenu = {
    dom: wrap,
    move: (delta) => {
      if (buttons.length === 0) return;
      // Wraps around, so holding one arrow cycles rather than sticking.
      const next = (current + delta + buttons.length * 2) % buttons.length;
      highlight(next);
    },
    confirm: () => {
      if (current < 0 || current >= choices.length) return false;
      applyChoice(view, pending, choices[current]);
      return true;
    },
  };

  return wrap;
}

/** True when 1-based `lineNumber` sits inside a ``` / ~~~ fenced code block. */
function insideFence(doc: string, lineNumber: number): boolean {
  const lines = doc.split("\n");
  let open = false;
  let marker = "";
  for (let i = 0; i < lineNumber - 1 && i < lines.length; i++) {
    const m = /^(```+|~~~+)/.exec(lines[i].trim());
    if (!m) continue;
    if (!open) {
      open = true;
      marker = m[1][0];
    } else if (m[1][0] === marker) {
      open = false;
    }
  }
  return open;
}

/** A URL pasted into a link target or an existing link is already spoken for. */
function alreadyInLink(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  return /\]\($/.test(before) || /<$/.test(before);
}

/**
 * The pending menu for the current selection, when it is exactly one whole URL
 * sitting in the note — or null when there is nothing to offer.
 *
 * "Exactly" is strict on purpose: the slice has to be the URL with no
 * surrounding whitespace, so a sloppy drag that catches a trailing space is
 * left alone rather than rewritten into a link whose text has a gap in it.
 */
function selectionPending(state: EditorState): PendingPaste | null {
  const range = state.selection.main;
  if (range.empty) return null;
  const text = state.sliceDoc(range.from, range.to);
  if (text !== text.trim() || !isHttpUrl(text)) return null;
  if (insideFence(state.doc.toString(), state.doc.lineAt(range.from).number)) {
    return null;
  }
  // Already the target of a link, or inside angle brackets: it is spoken for.
  if (alreadyInLink(state, range.from)) return null;
  return {
    from: range.from,
    to: range.to,
    url: text,
    selection: "",
    origin: "selection",
  };
}

export function linkPasteMenu(): Extension {
  return [
    pasteMenuState,
    // Select a URL that is already in the note and the same menu appears. This
    // is the only trigger a phone has: there is no paste to hang it off when
    // the address was typed or arrived with the note, and long-press-to-select
    // is a gesture every mobile browser already provides.
    EditorView.updateListener.of((update) => {
      if (!update.selectionSet && !update.docChanged) return;
      const open = update.state.field(pasteMenuState);
      const pending = selectionPending(update.state);
      if (!pending) return;
      // Already showing for this exact range — reopening would rebuild the
      // tooltip under the user's finger on every selection nudge.
      if (open && open.from === pending.from && open.to === pending.to) return;
      // Dispatching from inside an update is not allowed; queue it instead.
      queueMicrotask(() => {
        // The selection may have moved on while this waited.
        const still = selectionPending(update.view.state);
        if (!still || still.from !== pending.from || still.to !== pending.to) return;
        update.view.dispatch({ effects: openMenu.of(still) });
      });
    }),
    EditorView.domEventHandlers({
      paste(event, view) {
        const plain = event.clipboardData?.getData("text/plain") ?? "";
        const url = plain.trim();
        if (!isHttpUrl(url)) return false;

        const range = view.state.selection.main;
        if (insideFence(view.state.doc.toString(), view.state.doc.lineAt(range.from).number)) {
          return false;
        }
        if (alreadyInLink(view.state, range.from)) return false;

        const selection = view.state.sliceDoc(range.from, range.to);
        event.preventDefault();
        view.dispatch({
          changes: { from: range.from, to: range.to, insert: url },
          selection: { anchor: range.from + url.length },
          effects: openMenu.of({
            from: range.from,
            to: range.from + url.length,
            url,
            selection,
            origin: "paste",
          }),
          userEvent: "input.paste",
        });
        return true;
      },
    }),
    // Above the editor's own Escape binding, which leaves edit mode entirely —
    // dismissing this menu has to come first. Raising the precedence here keeps
    // the extension self-contained, rather than depending on where in the
    // editor's extension list it happens to be placed.
    // Above the editor's own bindings for the same reason Escape is: while the
    // menu is up, the arrows belong to it. Each of these returns false when the
    // menu is closed, so the editor keeps every one of them the rest of the
    // time — ArrowDown still moves the caret, Enter still breaks the line.
    Prec.high(
      keymap.of([
        {
          key: "Escape",
          run: (view) => {
            if (!view.state.field(pasteMenuState)) return false;
            view.dispatch({ effects: closeMenu.of(null) });
            return true;
          },
        },
        {
          key: "ArrowDown",
          run: (view) => {
            if (!view.state.field(pasteMenuState) || !activeMenu) return false;
            activeMenu.move(1);
            return true;
          },
        },
        {
          key: "ArrowUp",
          run: (view) => {
            if (!view.state.field(pasteMenuState) || !activeMenu) return false;
            activeMenu.move(-1);
            return true;
          },
        },
        {
          key: "Enter",
          run: (view) => {
            if (!view.state.field(pasteMenuState) || !activeMenu) return false;
            // Nothing highlighted yet: Enter is still the editor's, so a
            // pasted URL followed by Return behaves exactly as it always did.
            return activeMenu.confirm();
          },
        },
      ]),
    ),
  ];
}
