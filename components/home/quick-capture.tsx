"use client";

// A note written straight from the home, without leaving it: the same editor
// a note has (Markdown shortcuts, live preview, the formatting bar), in a
// panel of its own. The title is optional — left empty, the note is named
// from its first line, the rule an untitled inbox draft follows, and that
// name shows faintly where the title goes. It lands in the quick-capture
// folder (Settings → Folders), and the panel clears for the next one.
// ⌘/Ctrl+Enter or ⌘/Ctrl+S saves. Images, audio, video and PDFs pasted,
// dropped or picked with the paper clip are attached the way a note attaches
// them (components/use-attach-files.ts): written to the attachment folder at
// once, with an `![[name]]` embed in the capture.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FileIcon } from "@/components/file-tree-icons";
import { useHeaderSlot } from "@/components/header-slot-context";
import { useT } from "@/components/i18n";
import {
  MarkdownEditor,
  applyToolbarAction,
  type MarkdownEditorHandle,
} from "@/components/markdown-editor";
import { MarkdownToolbar } from "@/components/markdown-toolbar";
import { useToast } from "@/components/toast";
import { ATTACH_ACCEPT, useAttachFiles } from "@/components/use-attach-files";
import { commitMessage } from "@/lib/workspace/commit-message";
import { deriveNoteName } from "@/lib/workspace/path";
import { saveDraft, type SaveNoteError } from "@/lib/workspace/save-note";
import { updateIndexedNote } from "@/lib/workspace/search-index";
import {
  addPendingCapture,
  confirmPendingCapture,
  movePendingCapture,
  removePendingCapture,
} from "@/components/home/pending-captures";
import { workspaceWasWritten } from "@/lib/workspace/tree-settle";
import { timestampName } from "@/lib/workspace/untitled-name";

const MAX_NAME = 80;
const ATTEMPTS = 6;

/** A title as a file name: path separators and reserved characters dropped. */
function cleanName(title: string): string {
  return deriveNoteName(title);
}

export function QuickCapture({
  owner,
  repo,
  gitRef,
  folder,
  commitMessageFormat,
  onSaved,
  takenPaths,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  folder: string;
  commitMessageFormat: string;
  onSaved: () => void;
  /**
   * The workspace's note paths, lowercased, so the first name tried is one
   * that is free — the note is listed under it at once, before the write.
   */
  takenPaths?: ReadonlySet<string>;
}) {
  const t = useT();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const dir = folder.replace(/^\/+|\/+$/g, "");
  const derived = deriveNoteName(text);
  const hasContent = text.trim() !== "" || title.trim() !== "";

  // Attachments go where the note's would: the attachment folder, resolved
  // against the folder the capture is saved in.
  const slot = useHeaderSlot();
  const knownPaths = useMemo(() => [...(takenPaths ?? [])], [takenPaths]);
  const insertAtCursor = useCallback(
    (snippet: string) => editorRef.current?.insertText(snippet),
    [],
  );
  const attachFiles = useAttachFiles({
    owner,
    repo,
    branch: gitRef,
    attachmentFolder: slot?.attachmentFolder ?? "",
    noteDir: dir,
    knownPaths,
    insert: insertAtCursor,
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The panel's current text, for a failed save deciding whether it can put
  // its own text back without overwriting something typed since.
  const latest = useRef({ title, text });
  useEffect(() => {
    latest.current = { title, text };
  });

  // Optimistic: the panel empties and the note shows in the inbox and the
  // counts at once (pending-captures.ts), and the write goes on behind. Saves
  // do not wait for one another — a second capture can be written while the
  // first is still in flight. If the write fails, the note leaves the lists
  // again and its text comes back to the panel when the panel is empty;
  // otherwise the error says so and offers to put it back.
  const save = () => {
    if (!hasContent) return;
    const snapshot = { title, text };
    const name = (cleanName(title) || derived || timestampName())
      .slice(0, MAX_NAME)
      .trim();
    const body = text.trim() ? `${text.replace(/\s+$/, "")}\n` : "";
    const pathFor = (attempt: number) => {
      const file = attempt === 1 ? `${name}.md` : `${name} ${attempt}.md`;
      return { file, path: dir ? `${dir}/${file}` : file };
    };
    // The first name that is free as far as the home knows; the server still
    // has the last word (409 → the next one).
    let first = 1;
    while (first < ATTEMPTS && takenPaths?.has(pathFor(first).path.toLowerCase())) first += 1;
    const id = addPendingCapture(owner, repo, pathFor(first).path, body);
    setTitle("");
    setText("");
    editorRef.current?.focus();

    const restore = () => {
      setTitle(snapshot.title);
      setText(snapshot.text);
    };
    void (async () => {
      try {
        // A name already taken gets " 2", " 3", … — never an overwrite.
        for (let attempt = first; attempt <= ATTEMPTS; attempt++) {
          const { file, path } = pathFor(attempt);
          if (attempt > first) movePendingCapture(id, path);
          try {
            const res = await saveDraft({
              owner,
              repo,
              branch: gitRef,
              path,
              content: body,
              message: commitMessage(commitMessageFormat, {
                action: "Create",
                path,
              }),
            });
            updateIndexedNote(owner, repo, gitRef, path, body, res.sha);
            workspaceWasWritten();
            confirmPendingCapture(id);
            toast?.toast(
              "success",
              t("home.capture.saved", { name: file.replace(/\.md$/, "") }),
            );
            onSaved();
            return;
          } catch (error) {
            if ((error as SaveNoteError)?.status === 409 && attempt < ATTEMPTS)
              continue;
            throw error;
          }
        }
      } catch {
        removePendingCapture(id);
        const now = latest.current;
        if (!now.title.trim() && !now.text.trim()) {
          restore();
          toast?.toast("error", t("home.capture.failed"));
        } else {
          toast?.toast("error", t("home.capture.failed"), {
            action: { label: t("home.capture.restore"), onClick: restore },
          });
        }
      }
    })();
  };

  // Open while anything in the panel has focus, and while there is something
  // in it: a half-written capture never folds away under the reader. Empty and
  // unfocused, it is one quiet line.
  const [focused, setFocused] = useState(false);
  const open = focused || hasContent;
  const panelRef = useRef<HTMLDivElement>(null);

  // Opening moves the caret into the body — what a capture is typed into —
  // once the panel has rendered open; before then the body is inert.
  const [focusBody, setFocusBody] = useState(false);
  useEffect(() => {
    if (!open || !focusBody) return;
    editorRef.current?.focus();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-shot request, cleared once served
    setFocusBody(false);
  }, [open, focusBody]);
  const expand = () => {
    setFocused(true);
    setFocusBody(true);
  };

  // Enter anywhere on the home that is not already taking keys — no field,
  // button or link focused, no dialog or menu open — starts a capture, the
  // way the hint at the end of the folded bar says.
  const expandRef = useRef(expand);
  useEffect(() => {
    expandRef.current = expand;
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.defaultPrevented || e.isComposing) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (takesEnter(e.target)) return;
      if (panelRef.current?.contains(document.activeElement)) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      expandRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div
      ref={panelRef}
      data-open={open || undefined}
      className="wsd-capture relative border border-line-subtle bg-fill-soft"
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        // Leaving for somewhere outside the panel, not moving within it.
        if (!panelRef.current?.contains(e.relatedTarget as Node | null))
          setFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !hasContent) {
          (document.activeElement as HTMLElement | null)?.blur();
          setFocused(false);
        }
      }}
      onMouseDown={(e) => {
        // A click anywhere on the folded bar, the title line included, opens
        // it into the body rather than putting the caret in the title.
        if (!open) {
          e.preventDefault();
          expand();
        }
      }}
    >
      {/* The note's own icon, the one the file tree gives a Markdown note:
          before anything is typed it is what says this line is something to
          click, and what clicking it makes. */}
      <div className="flex min-w-0 items-center gap-2.5">
        <FileIcon className="wsd-capture-icon shrink-0 text-ink-muted" />
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => {
            // Reached with Tab while folded.
            if (!open) expand();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.metaKey || e.ctrlKey) save();
              else editorRef.current?.focus();
            }
          }}
          placeholder={
            open
              ? derived || t("home.capture.title")
              : t("home.section.capture")
          }
          aria-label={t("home.capture.title")}
          aria-keyshortcuts="Enter"
          spellCheck={false}
          className="wsd-capture-title block w-full min-w-0 bg-transparent text-left text-ink outline-none placeholder:text-ink-faint"
        />
        {/* Enter opens it (see the listener above). Folded only, and not on a
            touch screen, which has no Enter key to press. */}
        <EnterIcon className="wsd-capture-enter shrink-0 text-ink-muted touch:hidden" />
      </div>
      <div
        className="wsd-capture-fold"
        aria-hidden={!open || undefined}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="wsd-capture-body wsd-capture-editor mt-3 max-h-[40vh] min-h-16 overflow-y-auto">
            <MarkdownEditor
              ref={editorRef}
              value={text}
              onChange={setText}
              showToolbar={false}
              onSave={() => save()}
              onImageFiles={(files) => void attachFiles(files)}
              onImagePick={() => fileInputRef.current?.click()}
            />
          </div>
          <div className="mt-3 flex min-w-0 items-center justify-center gap-2 pb-0.5">
            <MarkdownToolbar
              onAction={(action) => {
                const view = editorRef.current?.getView();
                if (!view) return;
                applyToolbarAction(view, action);
                view.focus();
              }}
              onImagePick={() => fileInputRef.current?.click()}
              className="wsd-capture-tools min-w-0 max-w-full flex-1 rounded-full border border-line-subtle !py-1 sm:flex-none"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept={ATTACH_ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = ""; // allow picking the same file again
                if (files.length > 0) void attachFiles(files);
              }}
            />
            {hasContent && (
              <button
                type="button"
                onClick={() => save()}
                aria-keyshortcuts="Meta+Enter Control+Enter"
                title={dir ? `${dir}/` : undefined}
                className="wsd-capture-save shrink-0 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white outline-none hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:opacity-60"
              >
                {t("home.capture.save")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** An element that does something of its own with Enter. */
function takesEnter(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest(
    'input, textarea, select, button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="treeitem"], [role="tab"], [role="switch"], [role="checkbox"], [tabindex]:not([tabindex="-1"])',
  ) !== null;
}

/** The Return key: a line down and back to the left. */
function EnterIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M20 5v6a4 4 0 0 1-4 4H5" />
      <path d="m9 10.5-4.5 4.5L9 19.5" />
    </svg>
  );
}
