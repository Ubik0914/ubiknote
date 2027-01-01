"use client";

import { useId } from "react";

import { InlineTitle } from "@/components/inline-title";
import { NoteBreadcrumbs } from "@/components/note-breadcrumbs";
import { NoteProperties, PropertiesAccordion } from "@/components/note-properties";
import { MarkdownView } from "@/components/markdown-view";
import { DataviewProvider } from "@/components/dataview-block";
import { CommentLayer } from "@/components/comment-layer";
import { NotePresence } from "@/components/note-presence";
import { NoteEmbedProvider, type NoteEmbedScope } from "@/components/note-embed";
import { LinkPreview } from "@/components/link-preview";
import { IconPicker } from "@/components/icon-picker";

export type NoteReadPaneProps = {
  owner: string;
  repo: string;
  branch: string;
  t: import("@/components/i18n").Translate;
  /** Right-click in the note (components/note-context-menu.tsx). */
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => void;
  headerSlotCtx: import("@/components/header-slot-context").HeaderSlotContextValue | null;
  readOnly: boolean;
  disabledFeatures: readonly string[] | undefined;
  path: string;
  draftMode: boolean;
  titleDraft: string;
  setTitleDraft: import("react").Dispatch<import("react").SetStateAction<string>>;
  readScrollRef: import("react").RefObject<HTMLDivElement | null>;
  readScrollEl: HTMLDivElement | null;
  commentAuthor: string | null;
  collaborators: import("@/lib/workspace/presence").Collaborator[];
  toggleTask: (line: number, checked: boolean) => void;
  linkPaths: string[];
  readRendered: string;
  embedScope: NoteEmbedScope;
  icon: string | null;
  changeIcon: (next: string | null) => void;
  onReadClick: (e: React.MouseEvent) => void;
  commitTitle: () => void;
  cancelTitle: () => void;
  ptrContentRef: import("react").RefObject<HTMLDivElement | null>;
  ptrBadgeRef: import("react").RefObject<HTMLDivElement | null>;
  ptr: { onTouchStart: (e: import("react").TouchEvent) => void; onTouchMove: (e: import("react").TouchEvent) => void; onTouchEnd: () => void; onTouchCancel: () => void; };
  onBounceStart: (e: import("react").TouchEvent<HTMLElement>) => void;
  onBounceMove: (e: import("react").TouchEvent<HTMLElement>) => void;
  onBounceEnd: () => void;
  bounceStyle: { transform: string | undefined; transition: string | undefined; };
  /** The note's full source, for its properties. */
  draft: string;
  setDraft: import("react").Dispatch<import("react").SetStateAction<string>>;
  propsOpen: boolean;
  setPropsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  /** The workspace's tags, most used first, for the properties' tag box. */
  workspaceTags: readonly string[];
};

export function NoteReadPane(props: NoteReadPaneProps) {
  const {
    owner,
    repo,
    branch,
    t,
    headerSlotCtx,
    readOnly,
    disabledFeatures,
    path,
    draftMode,
    titleDraft,
    setTitleDraft,
    readScrollRef,
    readScrollEl,
    commentAuthor,
    collaborators,
    toggleTask,
    linkPaths,
    readRendered,
    embedScope,
    icon,
    changeIcon,
    onReadClick,
    commitTitle,
    cancelTitle,
    ptrContentRef,
    ptrBadgeRef,
    ptr,
    onBounceStart,
    onBounceMove,
    onBounceEnd,
    bounceStyle,
    draft,
    setDraft,
    propsOpen,
    setPropsOpen,
    workspaceTags,
    onContextMenu,
  } = props;
  const propsId = useId();
  return (
        // The whole pane scrolls, so the scrollbar sits at its outer edge —
        // and the wheel works wherever the pointer is, including the margin
        // beside a narrowed column. The note's own measure comes from
        // .wsd-note-frame *inside* the scroller, which is the same unit the
        // editor centres inside .cm-scroller, so both modes put the scrollbar
        // in the same place and the text in the same column.
        <div
          ref={(el) => {
            readScrollRef.current = el;
          }}
          // Clearance for the floating toolbar above the note. It is not a
          // round number for its own sake: the desktop cluster occupies 12-54px
          // and the phone's hamburger 12-56px below the safe area, and the
          // title's own leading adds ~20px, so these leave a little under 50px
          // of clear air under the chrome. At the previous 3.75rem/4rem that
          // was 26px, and a large note title sat right against the pill.
          // Extra on mobile: there's no header bar
          // reserving space above the note anymore (see workspace-shell's
          // floating hamburger), so the title would otherwise start right
          // under that circular button. Living on this scrollable element
          // rather than a non-scrolling ancestor means it scrolls away with
          // the rest of the content instead of leaving a permanent gap.
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain pb-[var(--wsd-note-tail)] pt-[var(--wsd-page-top)]"
          onClick={onReadClick}
          onContextMenu={onContextMenu}
          onTouchStart={(e) => {
            ptr.onTouchStart(e);
            onBounceStart(e);
          }}
          onTouchMove={(e) => {
            ptr.onTouchMove(e);
            onBounceMove(e);
          }}
          onTouchEnd={() => {
            ptr.onTouchEnd();
            onBounceEnd();
          }}
          onTouchCancel={() => {
            ptr.onTouchCancel();
            onBounceEnd();
          }}
        >
          <div ref={ptrBadgeRef} className="wsd-ptr md:hidden" data-state="idle" aria-hidden="true">
            <div className="wsd-ptr-badge">
              <svg viewBox="0 0 40 40" className="wsd-ptr-svg" aria-hidden="true">
                <circle className="wsd-ptr-track" cx="20" cy="20" r="15" />
                <circle className="wsd-ptr-ring" cx="20" cy="20" r="15" />
                <g className="wsd-ptr-arrow">
                  <path d="M20 13v14M14.5 21.5 20 27l5.5-5.5" />
                </g>
                <path className="wsd-ptr-check" d="M13.5 20.5 18 25l8.5-9" />
              </svg>
            </div>
            <span className="wsd-ptr-label">
              <span data-for="pull">{t("ptr.pull")}</span>
              <span data-for="armed">{t("ptr.release")}</span>
              <span data-for="refreshing">{t("ptr.refreshing")}</span>
              <span data-for="done">{t("ptr.done")}</span>
            </span>
          </div>
          <div ref={ptrContentRef}>
          <div style={bounceStyle}>
          {/* The print/PDF export prints this subtree and nothing else —
              see the @media print rules in globals.css. */}
          <div className="wsd-note-frame">
          <div className="wsd-print-root min-w-0">
            {/* No `gap`: the icon carries its own right margin, so a note
                without one puts the title hard against the frame's edge in
                both modes. See the note in icon-picker.tsx. */}
            <div className="relative mb-[var(--wsd-note-title-gap)]">
              {!draftMode && <NoteBreadcrumbs owner={owner} repo={repo} path={path} allPaths={linkPaths} />}
              {/* The page icon, large and above the title, as Notion lays it
                  out. No colour control while reading: it is set in the
                  editor, and the note's colour is already what the board
                  paints its card with. */}
              <IconPicker icon={icon} editable={false} onChange={changeIcon} />
            <div className="flex items-center">
              <InlineTitle
                value={titleDraft}
                editable={false}
                onChange={setTitleDraft}
                onCommit={commitTitle}
                onCancel={cancelTitle}
                // A press opens the note's properties under the title, and a
                // second one closes them.
                onPress={() => setPropsOpen((v) => !v)}
                expanded={propsOpen}
                controls={propsId}
                pressLabel={propsOpen ? t("note.properties.close") : t("note.properties.open")}
                className="flex-1"
              />
              <NotePresence collaborators={collaborators} />
            </div>
            {/* Editable from here too, unless the note is read-only for this
                reader: a value changed here is saved like any other edit. */}
            <PropertiesAccordion open={propsOpen} id={propsId}>
              <NoteProperties
                raw={draft}
                onChange={readOnly ? undefined : setDraft}
                keys={headerSlotCtx?.propertyKeys}
                tags={workspaceTags}
              />
            </PropertiesAccordion>
            </div>
            {/* Read (locked) mode is view-only: no table +row/+column bars or
                block drag handles. Structural edits are made after unlocking
                (E), where Tab/Enter drive table cells. The properties above
                are the one exception: they are edited in place. */}
            {/* ```dataview blocks run over the workspace's notes from here
                (components/dataview-block.tsx), while beta is on. */}
            <DataviewProvider
              scope={{ owner, repo, gitRef: branch, path, enabled: !!headerSlotCtx?.beta, readOnly }}
            >
              {commentAuthor && !draftMode && (
                <CommentLayer
                  container={readScrollEl}
                  owner={owner}
                  repo={repo}
                  gitRef={branch}
                  path={path}
                  author={commentAuthor}
                  canComment={!readOnly}
                  content={readRendered}
                />
              )}
              <LinkPreview
                container={readScrollEl}
                owner={owner}
                repo={repo}
                gitRef={branch}
                allPaths={linkPaths}
                render={embedScope.render}
              />
              <NoteEmbedProvider scope={embedScope}>
                <MarkdownView
                  content={readRendered}
                  headingLinks
                  foldKey={`${owner}/${repo}/${path}`}
                  disabledFeatures={disabledFeatures}
                  onTaskToggle={readOnly ? undefined : toggleTask}
                />
              </NoteEmbedProvider>
            </DataviewProvider>
          </div>
          </div>
          </div>
          </div>
        </div>
  );
}
