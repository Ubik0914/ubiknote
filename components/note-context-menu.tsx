"use client";

// Right-click in a note's text, while reading and while editing: the app's own
// menu (components/popup-menu.tsx), with what can be done to what was clicked —
// the selection, a link, an image, or the note.
//
// Left to the browser:
//   - Shift+right-click, for spelling suggestions, "Inspect" and the rest
//   - a press and hold on a touch screen, which is how text is selected there
//   - text boxes inside the note (the title, a table's cells, the find panel),
//     whose selection the editor does not hold

import { useCallback, useState, type ReactNode } from "react";

import type { EditorView } from "@codemirror/view";

import { PencilIcon } from "@/components/file-tree-icons";
import { type Translate } from "@/components/i18n";
import { applyToolbarAction, linkAt, type ToolbarAction } from "@/components/markdown-editor/actions";
import {
  BoldIcon,
  CodeBlockIcon,
  CodeIcon,
  HighlightIcon,
  ItalicIcon,
  OlIcon,
  QuoteIcon,
  StrikeIcon,
  TaskIcon,
  UlIcon,
} from "@/components/markdown-toolbar";
import { CutIcon, PasteIcon, SelectAllIcon } from "@/components/note-view-icons";
import { PopupMenu, type PopupMenuItem } from "@/components/popup-menu";
import { emitToast } from "@/components/toast";
import { ExternalIcon } from "@/components/ui-glyphs";
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, DocumentIcon, LinkIcon } from "@/components/workspace-icons";
import { canPasteFromMenu, pasteFromClipboard } from "@/lib/markdown/paste-from-clipboard";
import { writeClipboard } from "@/lib/workspace/clipboard";

type LinkTarget = { open: () => void; url: string | null };

type Target = {
  editing: boolean;
  /** The words selected when the menu opened; "" for none. */
  selected: string;
  /** Reading: the selection itself, and the text "select all" covers. */
  range: Range | null;
  article: HTMLElement | null;
  link: LinkTarget | null;
  image: HTMLImageElement | null;
};

type Page = "main" | "text" | "block";

const OWN_FIELD =
  'input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""]';

const heading = (n: number) => <span aria-hidden="true" className="text-[11px] font-semibold">H{n}</span>;

const TEXT_STYLES: [ToolbarAction, ReactNode][] = [
  ["bold", <BoldIcon key="i" />],
  ["italic", <ItalicIcon key="i" />],
  ["strikethrough", <StrikeIcon key="i" />],
  ["highlight", <HighlightIcon key="i" />],
  ["code", <CodeIcon key="i" />],
];
const BLOCK_TYPES: [ToolbarAction, ReactNode][] = [
  ["h1", heading(1)],
  ["h2", heading(2)],
  ["h3", heading(3)],
  ["ul", <UlIcon key="i" />],
  ["ol", <OlIcon key="i" />],
  ["task", <TaskIcon key="i" />],
  ["quote", <QuoteIcon key="i" />],
  ["codeblock", <CodeBlockIcon key="i" />],
];

/** A right-click made by a finger or a pen is the hold that selects text. */
function fromTouch(e: MouseEvent): boolean {
  const type = (e as PointerEvent).pointerType;
  if (type) return type !== "mouse";
  return window.matchMedia("(pointer: coarse)").matches;
}

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

async function copyImage(img: HTMLImageElement, t: Translate): Promise<void> {
  // Handed over as a promise: Safari only takes an image whose write began in
  // the click itself.
  const png = (async () => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
    );
  })();
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    emitToast("success", t("note.menu.imageCopied"));
  } catch {
    png.catch(() => {});
    emitToast("error", t("note.menu.imageCopyFailed"));
  }
}

export function useNoteContextMenu({
  t,
  locked,
  readOnly,
  getView,
  followLink,
  wikiUrl,
  startEditing,
}: {
  t: Translate;
  /** Reading rather than editing. */
  locked: boolean;
  readOnly: boolean;
  getView: () => EditorView | null;
  followLink: (link: { wiki?: string; url?: string }) => void;
  /** The address of the note a `[[link]]` names, or null when there is none. */
  wikiUrl: (wiki: string) => string | null;
  startEditing: () => void;
}): { onContextMenu: (e: React.MouseEvent<HTMLElement>) => void; menu: ReactNode } {
  const [target, setTarget] = useState<Target | null>(null);
  const [page, setPage] = useState<Page>("main");

  function onContextMenu(e: React.MouseEvent<HTMLElement>) {
    if (e.defaultPrevented || e.shiftKey || fromTouch(e.nativeEvent)) return;
    if (!(e.target instanceof Element)) return;
    const view = locked ? null : getView();
    if (!locked && !view) return;
    const field = e.target.closest(OWN_FIELD);
    if (field && field !== view?.contentDOM) return;

    const img = e.target.closest("img");
    // One that did not load has nothing to open or copy.
    const image = img && img.naturalWidth > 0 ? img : null;
    const next: Target = { editing: !locked, selected: "", range: null, article: null, link: null, image };

    if (view) {
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      // Clicking outside the selection moves the caret there first, as every
      // editor does; inside it, the selection is what the menu is for.
      if (pos != null && !view.state.selection.ranges.some((r) => pos >= r.from && pos <= r.to)) {
        view.dispatch({ selection: { anchor: pos } });
      }
      next.selected = view.state.selection.ranges
        .filter((r) => !r.empty)
        .map((r) => view.state.sliceDoc(r.from, r.to))
        .join("\n");
      if (pos != null) {
        const line = view.state.doc.lineAt(pos);
        const link = linkAt(line.text, pos - line.from);
        if (link) {
          const url = link.wiki
            ? wikiUrl(link.wiki)
            : link.url && isWebUrl(link.url)
              ? link.url
              : link.url?.startsWith("/")
                ? new URL(link.url, window.location.origin).href
                : null;
          next.link = { open: () => followLink(link), url };
        }
      }
    } else {
      next.article = e.currentTarget.querySelector<HTMLElement>("article.websidian-prose");
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0 && e.currentTarget.contains(sel.anchorNode)) {
        next.selected = sel.toString();
        next.range = sel.getRangeAt(0).cloneRange();
      }
      const anchor = e.target.closest<HTMLAnchorElement>("a[href]");
      if (anchor) next.link = { open: () => anchor.click(), url: anchor.href };
    }

    e.preventDefault();
    setPage("main");
    setTarget(next);
  }

  const close = useCallback(() => {
    setTarget(null);
    if (!locked) getView()?.focus();
    // `getView` reads a ref, so any render's copy of it is the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  if (!target) return { onContextMenu, menu: null };

  const { editing, selected, range, article, link, image } = target;
  const copyFailed = () => emitToast("error", t("copy.failed"));

  /** Copy the editor's selection; true once it is on the clipboard. */
  const copyText = async () => {
    const ok = await writeClipboard(selected);
    if (!ok) copyFailed();
    getView()?.focus();
    return ok;
  };
  const select = (r: Range) => {
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
  };
  const copyReading = async () => {
    // The browser's own copy keeps the formatting beside the words.
    if (range) {
      select(range);
      if (document.execCommand("copy")) return;
    }
    if (!(await writeClipboard(selected))) copyFailed();
  };
  const format = (action: ToolbarAction) => {
    const view = getView();
    if (!view) return;
    applyToolbarAction(view, action);
    view.focus();
  };

  // Each group is set off from the one above it by a divider.
  const groups: PopupMenuItem[][] = [];

  if (page !== "main") {
    groups.push([
      { key: "back", icon: <ChevronLeftIcon />, label: t("note.menu.back"), keepOpen: true, onSelect: () => setPage("main") },
    ]);
    groups.push(
      (page === "text" ? TEXT_STYLES : BLOCK_TYPES).map(([action, icon]) => ({
        key: action,
        icon,
        label: t(`note.menu.${action}` as Parameters<Translate>[0]),
        onSelect: () => format(action),
      })),
    );
  } else {
    if (link) {
      const { url } = link;
      groups.push([
        { key: "open-link", icon: <LinkIcon />, label: t("note.menu.openLink"), onSelect: link.open },
        ...(url && isWebUrl(url)
          ? [{ key: "open-link-tab", icon: <ExternalIcon />, label: t("note.menu.openLinkNewTab"), onSelect: () => void window.open(url, "_blank", "noopener") }]
          : []),
        ...(url
          ? [{
              key: "copy-link",
              icon: <CopyIcon />,
              label: t("copy.url"),
              onSelect: () =>
                void writeClipboard(url).then((ok) => (ok ? emitToast("success", t("copy.url.done")) : copyFailed())),
            }]
          : []),
      ]);
    }
    if (image) {
      const src = image.currentSrc || image.src;
      groups.push([
        { key: "open-image", icon: <ExternalIcon />, label: t("note.menu.openImage"), onSelect: () => void window.open(src, "_blank", "noopener") },
        ...(typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function"
          ? [{ key: "copy-image", icon: <CopyIcon />, label: t("note.menu.copyImage"), onSelect: () => void copyImage(image, t) }]
          : []),
      ]);
    }
    if (editing) {
      groups.push([
        ...(selected
          ? [
              {
                key: "cut",
                icon: <CutIcon />,
                label: t("note.menu.cut"),
                onSelect: () =>
                  void copyText().then((ok) => {
                    const view = getView();
                    if (ok && view) view.dispatch({ ...view.state.replaceSelection(""), userEvent: "delete.cut" });
                  }),
              },
              { key: "copy", icon: <CopyIcon />, label: t("note.menu.copy"), onSelect: () => void copyText() },
            ]
          : []),
        ...(canPasteFromMenu()
          ? [{
              key: "paste",
              icon: <PasteIcon />,
              label: t("note.menu.paste"),
              onSelect: () => {
                const view = getView();
                if (!view) return;
                void pasteFromClipboard(view).then((result) => {
                  if (result === "denied") emitToast("error", t("note.menu.pasteDenied"));
                  else if (result === "empty") emitToast("info", t("note.menu.pasteEmpty"));
                });
              },
            }]
          : []),
        {
          key: "select-all",
          icon: <SelectAllIcon />,
          label: t("note.menu.selectAll"),
          onSelect: () => {
            const view = getView();
            if (!view) return;
            view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
            view.focus();
          },
        },
      ]);
      groups.push([
        ...(selected
          ? [{ key: "text", icon: <BoldIcon />, label: t("note.menu.textStyle"), keepOpen: true, onSelect: () => setPage("text") }]
          : []),
        { key: "block", icon: <ChevronRightIcon />, label: t("note.menu.blockType"), keepOpen: true, onSelect: () => setPage("block") },
        { key: "wikilink", icon: <DocumentIcon />, label: t("note.menu.wikilink"), onSelect: () => format("wikilink") },
        { key: "link", icon: <LinkIcon />, label: t("note.menu.link"), onSelect: () => format("link") },
      ]);
    } else {
      groups.push([
        ...(selected ? [{ key: "copy", icon: <CopyIcon />, label: t("note.menu.copy"), onSelect: () => void copyReading() }] : []),
        ...(article
          ? [{
              key: "select-all",
              icon: <SelectAllIcon />,
              label: t("note.menu.selectAll"),
              onSelect: () => {
                const all = document.createRange();
                all.selectNodeContents(article);
                select(all);
              },
            }]
          : []),
      ]);
      if (!readOnly) {
        groups.push([{ key: "edit", icon: <PencilIcon />, label: t("note.menu.edit"), onSelect: startEditing }]);
      }
    }
  }

  const items = groups
    .filter((g) => g.length > 0)
    .flatMap((g, gi) => g.map((item, i) => (gi > 0 && i === 0 ? { ...item, separatorBefore: true } : item)));
  if (items.length === 0) return { onContextMenu, menu: null };

  // Keyed by page, so a page that opens takes focus on its own first item.
  return { onContextMenu, menu: <PopupMenu key={page} label={t("note.menu")} items={items} onClose={close} /> };
}
