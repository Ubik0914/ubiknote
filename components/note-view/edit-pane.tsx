"use client";

import { useState } from "react";

import { BOTTOM_BAR_HEIGHT } from "@/components/note-view/layout";
import { InlineTitle } from "@/components/inline-title";
import { NoteBreadcrumbs } from "@/components/note-breadcrumbs";
import { MarkdownEditor, type MarkdownEditorHandle } from "@/components/markdown-editor";
import { ATTACH_ACCEPT } from "@/components/use-attach-files";
import { ColorPicker } from "@/components/color-picker";
import { NoteProperties, PropertiesAccordion } from "@/components/note-properties";
import { PropertiesIcon } from "@/components/note-view-icons";
import { NotePresence } from "@/components/note-presence";
import { type CommittedInfo } from "@/lib/workspace/collab";
import { saveChord } from "@/lib/workspace/save-chord";
import { type NoteColor } from "@/lib/markdown/note-color";
import { IconPicker } from "@/components/icon-picker";
import { baseName } from "@/lib/workspace/path";
import { resolveNoteTarget } from "@/lib/workspace/resolve";

export type NoteEditPaneProps = {
  owner: string;
  repo: string;
  t: import("@/components/i18n").Translate;
  /** Right-click in the note (components/note-context-menu.tsx). */
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => void;
  headerSlotCtx: import("@/components/header-slot-context").HeaderSlotContextValue | null;
  readOnly: boolean;
  disabledFeatures: readonly string[] | undefined;
  searchSort: import("@/lib/workspace/settings-types").SearchSort;
  path: string;
  draftMode: boolean;
  draft: string;
  setDraft: import("react").Dispatch<import("react").SetStateAction<string>>;
  titleDraft: string;
  setTitleDraft: import("react").Dispatch<import("react").SetStateAction<string>>;
  locked: boolean;
  editScrollRef: import("react").RefObject<HTMLDivElement | null>;
  needsName: boolean;
  propsOpen: boolean;
  setPropsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  imagePicker: { open: boolean; markOpened: () => void; markClosed: () => void; };
  collaborators: import("@/lib/workspace/presence").Collaborator[];
  collab: { status: "off" | "joining" | "live" | "unavailable"; extension: import("@codemirror/state").Extension | null; peers: import("@/lib/workspace/collab").CollabPeer[]; othersEditing: boolean; amLeader: boolean; lastCommittedSha: () => string | null; reportCommitted: (info: CommittedInfo) => void; };
  editorRef: import("react").RefObject<MarkdownEditorHandle | null>;
  titleInputRef: import("react").RefObject<HTMLInputElement | null>;
  imageInputRef: import("react").RefObject<HTMLInputElement | null>;
  attachImages: (files: File[]) => Promise<void>;
  relockToReadRef: import("react").RefObject<() => void>;
  aliasInfo: { map: Map<string, string>; byPath: Map<string, string[]>; };
  linkPaths: string[];
  notePaths: string[];
  recentPaths: string[];
  icon: string | null;
  propCount: number;
  /** The workspace's tags, most used first, for the properties' tag box. */
  workspaceTags: readonly string[];
  changeIcon: (next: string | null) => void;
  color: "red" | "orange" | "yellow" | "green" | "teal" | "blue" | "purple" | "pink" | "brown" | "gray" | null;
  changeColor: (next: NoteColor | null) => void;
  followLinkRef: import("react").RefObject<(link: { wiki?: string; url?: string; }) => void>;
  draftTemplates: import("@/lib/workspace/templates").TemplateChoice[];
  startFromTemplate: (templatePath: string) => void;
  commitTitle: () => void;
  cancelTitle: () => void;
  saveRef: import("react").RefObject<() => void>;
  toolbarVisible: boolean;
  hasBottomToolbar: boolean;
};

export function NoteEditPane(props: NoteEditPaneProps) {
  const {
    t,
    headerSlotCtx,
    readOnly,
    disabledFeatures,
    searchSort,
    path,
    draftMode,
    draft,
    setDraft,
    titleDraft,
    setTitleDraft,
    locked,
    editScrollRef,
    needsName,
    propsOpen,
    setPropsOpen,
    imagePicker,
    collaborators,
    collab,
    editorRef,
    titleInputRef,
    imageInputRef,
    attachImages,
    relockToReadRef,
    aliasInfo,
    owner,
    repo,
    linkPaths,
    notePaths,
    recentPaths,
    icon,
    propCount,
    workspaceTags,
    changeIcon,
    color,
    changeColor,
    followLinkRef,
    draftTemplates,
    startFromTemplate,
    commitTitle,
    cancelTitle,
    saveRef,
    toolbarVisible,
    hasBottomToolbar,
    onContextMenu,
  } = props;
  // The element at the column's foot that the editor mounts its bottom
  // panels into (see `bottomPanelContainer`). State, not a ref, so the editor
  // hears when it appears.
  const [panelBar, setPanelBar] = useState<HTMLDivElement | null>(null);
  return (
        // The title takes the same centred frame the read view uses. The editor
        // below it spans the pane, exactly as the read view's scroller does, and
        // reproduces the frame inside .cm-scroller — the block-handle rail
        // (lib/markdown/block-gutter.ts) standing in for the left page padding,
        // .cm-content carrying the cap and the right. The rail is a gutter
        // pinned to the scroller's left edge, so it has to travel with the
        // text; centring the two together is what allows the scroller itself to
        // reach the pane's edge and put its scrollbar there.
        <div className="flex min-h-0 flex-1 flex-col md:pb-2">
          {/* One scroller for the title and the note under it, which is what
              reading has always been. The title used to sit outside it, above
              an editor that scrolled inside itself — pinned, so on a phone it
              took a sixth of the screen for as long as you were typing, and on
              any screen it was the one part of the note you could not scroll
              out of the way. */}
          <div
            ref={editScrollRef}
            // The space under the last line is part of the note.
            //
            // A short note leaves most of the pane empty, and clicking it did
            // nothing at all — the one place a person reaches for when they
            // want to carry on writing. A mousedown that lands on this
            // element and not on a child is a click on exactly that space:
            // the title row and the editor are both children, so anything
            // they own never reaches here, and no geometry has to be measured
            // to tell the difference.
            //
            // `cursor-text` so it says so before it is clicked.
            onMouseDown={(e) => {
              if (readOnly) return;
              if (e.target !== e.currentTarget) return;
              // Stop the browser dropping focus on the div itself; the editor
              // is about to take it.
              e.preventDefault();
              editorRef.current?.openLineAtEnd();
            }}
            onContextMenu={onContextMenu}
            className="min-h-0 flex-1 cursor-text overflow-y-auto"
          >
            {/* Same mobile-only extra top clearance as read mode's title, for
                the floating hamburger. It scrolls away under it, as the read
                view's does. */}
            <div
              // ⌘S and ⌘⏎ are the editor's bindings, so they did nothing while
              // the caret was in the title — which is exactly where it is when
              // you have just named a new note and want to keep it. The same
              // keys, on the row that holds the title, reaching the same save.
              // A bare Enter is left alone: in the title it arms the rename.
              onKeyDown={(e) => {
                if (!saveChord(e)) return;
                e.preventDefault();
                saveRef.current();
              }}
              className="wsd-note-frame group w-full pt-[var(--wsd-page-top)]"
            >
              {/* The page icon above the title, as in reading; with none,
                  "Add icon" shows above the title on hover (icon-picker.tsx). */}
              {!draftMode && (
                // "Add icon" has the right of the line while there is none.
                <div className={icon ? undefined : "pr-28"}>
                  <NoteBreadcrumbs owner={owner} repo={repo} path={path} allPaths={linkPaths} />
                </div>
              )}
              <div className="relative">
              <IconPicker
                icon={icon}
                editable
                onChange={changeIcon}
                // The folders have the left of that line.
                addOnRight={!draftMode && path.includes("/")}
              />
              <div className="flex items-center">
                <InlineTitle
                  value={titleDraft}
                  editable
                  inputRef={titleInputRef}
                  onLeaveDown={() => editorRef.current?.focusBodyStart()}
                  autoFocus={needsName}
                  onChange={setTitleDraft}
                  onCommit={commitTitle}
                  onCancel={cancelTitle}
                  // Pressing the title to rename the note also opens its
                  // properties below it; it does not close them, since a
                  // second press is someone placing the caret.
                  onPress={() => setPropsOpen(true)}
                  className="flex-1"
                />
                <NotePresence collaborators={collaborators} />
                {/* The controls that follow the title keep their own spacing,
                    now that the row has no `gap` to give them. */}
                {/* Phone only. On a desktop these two are in the top-right
                    cluster with the note's other buttons (see the actions
                    effect): out here, at the end of the title row, they sat
                    exactly where a toast comes down, and were covered by it. */}
                <div className="ml-2 flex shrink-0 items-center gap-2 md:hidden">
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setPropsOpen((v) => !v)}
                      aria-expanded={propsOpen}
                      title={propsOpen ? t("note.properties.close") : t("note.properties.open")}
                      aria-label="Properties"
                      className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${
                        propsOpen
                          ? "bg-blue-500/15 text-blue-600 dark:text-blue-300"
                          : "text-ink-quiet hover:bg-fill/60 hover:text-ink-detail"
                      }`}
                    >
                      <PropertiesIcon />
                      {propCount > 0 && <span className="tabular-nums">{propCount}</span>}
                    </button>
                  )}
                  <ColorPicker
                    color={color}
                    onChange={changeColor}
                    label={t("note.color")}
                    clearLabel={t("note.color.none")}
                  />
                </div>
              </div>
              </div>
              {/* Templates, while the note is still empty.
                  Starting from one used to mean knowing about the + menu
                  before you pressed anything — and once you were on a blank
                  draft there was no way back to them short of starting over.
                  They belong here too: this is the moment you are deciding
                  what the note is. The list doubles as the only place that
                  simply shows what the workspace has.

                  Picking one re-enters the same draft route with `?template=`,
                  which is the path the + menu already takes — the server reads
                  the file and seeds the body, and `{{date}}` and the rest are
                  filled in as the draft opens. */}
              {draftMode && !readOnly && draftTemplates.length > 0 && draft.trim() === "" && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-ink-faint">
                    {t("note.startFromTemplate")}
                  </span>
                  {draftTemplates.map((template) => (
                    <button
                      key={template.path}
                      type="button"
                      onClick={() => startFromTemplate(template.path)}
                      className="rounded-full border border-line px-2.5 py-1 text-xs text-ink-detail transition-colors hover:border-blue-400 hover:text-blue-600 dark:hover:border-blue-400 dark:hover:text-blue-400"
                    >
                      {template.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Frontmatter Properties: collapsed by default, opened by
                  pressing the title or by the Properties toggle. */}
              <PropertiesAccordion open={propsOpen}>
                <NoteProperties
                  raw={draft}
                  onChange={readOnly ? undefined : setDraft}
                  keys={headerSlotCtx?.propertyKeys}
                  tags={workspaceTags}
                />
              </PropertiesAccordion>
            </div>
            <MarkdownEditor
              ref={editorRef}
              disabledFeatures={disabledFeatures}
              value={draft}
              onChange={setDraft}
              notePaths={notePaths}
              noteName={
                resolveNoteTarget(baseName(path), linkPaths) === path ? baseName(path) : path.replace(/\.md$/i, "")
              }
              noteAliases={aliasInfo.byPath}
              dailyNoteFormat={headerSlotCtx?.dailyNotePath ?? ""}
              searchSort={searchSort}
              recentPaths={recentPaths}
              editable={!locked}
              onFollowLink={(link) => followLinkRef.current(link)}
              onExit={() => relockToReadRef.current()}
              // Up on the note's first line. The caret goes to the end of
              // the title rather than the start: you arrived from below, and
              // the end is where the text you were just looking at is.
              onLeaveTop={() => {
                const el = titleInputRef.current;
                if (!el) return;
                el.focus();
                const end = el.value.length;
                el.setSelectionRange(end, end);
              }}
              // ⌘S from inside the editor. Through a ref because `save` is
              // redefined on every render and the editor only reads its
              // callbacks once, when it builds its keymap.
              onSave={() => saveRef.current()}
              onImageFiles={attachImages}
              collab={collab.extension}
              onImagePick={() => {
                imagePicker.markOpened();
                imageInputRef.current?.click();
              }}
              // The bar hides on scroll; the toolbar rides down with it rather
              // than leaving a gap where it used to be.
              // With the bar gone, the toolbar still keeps its buttons off the
              // home indicator, and fills the strip under them.
              bottomInset={
                hasBottomToolbar && toolbarVisible ? BOTTOM_BAR_HEIGHT : "var(--wsd-safe-bottom)"
              }
              bottomFill={
                hasBottomToolbar && toolbarVisible ? "0px" : "var(--wsd-safe-bottom)"
              }
              // `h-full` is gone with the scrolling: the editor is as tall as
              // the note now, and a full-height box inside a scroller would
              // be a screenful of nothing under a short one.
              className="flex text-ink"
              bottomPanelContainer={panelBar}
            />
          </div>
          {/* The foot of the column, outside the scroller: the editor mounts
              its bottom panels here (Vim's mode line), so they sit on the
              screen's bottom edge however long the note is. Empty — and so
              not laid out at all — while there is no panel (`!` because
              CodeMirror copies its theme classes onto this element, and one
              of them sets `display: flex`). The negative
              margin takes back the column's own bottom padding on desktop,
              which would otherwise leave the line floating 8px above the
              edge. */}
          <div ref={setPanelBar} className="shrink-0 empty:hidden! md:-mb-2" />
            <input
              ref={imageInputRef}
              type="file"
              accept={ATTACH_ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                imagePicker.markClosed();
                const files = Array.from(e.target.files ?? []);
                e.target.value = ""; // allow re-picking the same file
                if (files.length > 0) void attachImages(files);
              }}
            />
        </div>
  );
}
