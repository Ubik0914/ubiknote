"use client";

import {
  DRAFT_RECOVERY_ENABLED,
  useBrowserLayoutEffect,
  PILL_GAP,
  PILL_CHROME,
  PILL_FAB_ROOM,
} from "@/components/note-view/layout";
import { NoteReadPane } from "@/components/note-view/read-pane";
import { NoteEditPane } from "@/components/note-view/edit-pane";
import { useNoteContextMenu } from "@/components/note-context-menu";
import { NoteMobileBar } from "@/components/note-view/mobile-bar";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { buildHref } from "@/components/command-palette";
import { useT } from "@/components/i18n";
import { type MarkdownEditorHandle } from "@/components/markdown-editor";
import { MarkdownView } from "@/components/markdown-view";
import { useAttachFiles } from "@/components/use-attach-files";
import { PrintOptionsDialog } from "@/components/print-options-dialog";
import { ColorPalette, ColorSwatch } from "@/components/color-picker";
import { parseFrontmatter } from "@/lib/markdown/frontmatter";
import {
  nearestBlockAtOrBefore,
  resolveConflict,
  saveTarget,
  shouldAutosave,
} from "@/components/note-view-helpers";
import { useDebouncedAutosave } from "@/components/use-debounced-autosave";
import { useFilePickerOpen } from "@/components/use-file-picker-open";
import {
  BookIcon,
  FloppyDiskIcon,
  MoreDotsIcon,
  PenIcon,
  PropertiesIcon,
  SpinnerIcon,
  XIcon,
} from "@/components/note-view-icons";
import { GraphIcon, HomeIcon, SearchIcon } from "@/components/workspace-icons";
import { NoteOptionsSheet } from "@/components/note-options-sheet";
import { usePullToRefresh } from "@/components/use-pull-to-refresh";
import { useExclusiveOverlay } from "@/components/use-exclusive-overlay";
import { useNoteFreshness } from "@/components/use-note-freshness";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { aliasesByPath, aliasMap } from "@/lib/workspace/aliases";
import { type NoteEmbedScope } from "@/components/note-embed";
import { usePresence } from "@/components/use-presence";
import { usePaneAwake } from "@/components/use-pane-awake";
import { useCollab } from "@/components/use-collab";
import {
  ConflictPrompt,
  DiscardPrompt,
  DraftRestorePrompt,
  NamePrompt,
} from "@/components/note-view-prompts";
import { emitToast, useToast } from "@/components/toast";
import { useBottomEdgeBounce } from "@/components/use-edge-bounce";
import { useHideOnScroll } from "@/components/use-hide-on-scroll";
import { useHeaderSlot } from "@/components/header-slot-context";
import type { ToolbarItem } from "@/components/toolbar-items-context";
import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import { isBodyDirty } from "@/lib/markdown/dirty";
import { reconcileBase, type NoteBase } from "@/lib/workspace/note-base";
import { rememberTabScroll, tabScroll } from "@/lib/workspace/note-tabs";
import { onPaneWake, paneHost, paneOf, setNoteLeaver } from "@/lib/workspace/pane-window";
import { MAX_COMMITTED_TEXT, type CommittedInfo } from "@/lib/workspace/collab";
import { saveChord } from "@/lib/workspace/save-chord";
import { updateIndexedNote } from "@/lib/workspace/search-index";
import type { PathCommit } from "@/lib/github/types";
import { noteColor, type NoteColor } from "@/lib/markdown/note-color";
import { setFrontmatterKey } from "@/lib/markdown/frontmatter-key";
import { noteIcon, setNoteIcon } from "@/lib/markdown/note-icon";
import { strippedLineCount, transformWikiSyntax } from "@/lib/markdown/transform";
import { toggleTaskLine } from "@/lib/markdown/task-toggle";
import { collectTagCounts } from "@/lib/workspace/tags";
import type { UpdateNoteArgs } from "@/lib/workspace/backend-types";
import { downloadText, exportFileName } from "@/lib/workspace/export";
import { printPageCss, type PrintOptions } from "@/lib/workspace/print-css";
import { readRecentNotes } from "@/lib/workspace/recent-notes";
import { recordView } from "@/lib/workspace/home-store";
import { untitledNoteName } from "@/lib/workspace/untitled-name";
import { clearLiveDoc, setLiveDoc } from "@/lib/workspace/live-doc";
import { baseName, dirName } from "@/lib/workspace/path";
import { workspaceWasWritten } from "@/lib/workspace/tree-settle";
import { commitMessage } from "@/lib/workspace/commit-message";
import { expandTemplate } from "@/lib/workspace/template-vars";
import { templateChoices } from "@/lib/workspace/templates";
import { apiReadFile, apiReadVersion } from "@/lib/workspace/file-api";
import { registerAliases, resolveNoteTarget } from "@/lib/workspace/resolve";
import { backendFor, capabilitiesFor } from "@/lib/workspace/backend";
import { useWorkspaceEvent } from "@/lib/workspace/events";
import { absoluteNoteUrl, noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";
import { writeClipboard } from "@/lib/workspace/clipboard";
import { buildOutline } from "@/lib/markdown/outline";
import { fragmentCandidates } from "@/lib/markdown/slug";
import { saveDraft, updateNote, renameNote, type SaveNoteError } from "@/lib/workspace/save-note";
import { storageKey } from "@/lib/branding";

type Props = {
  owner: string;
  repo: string;
  path: string;
  branch: string;
  /** Blob SHA the note was loaded at; lets saves detect concurrent edits. */
  sha?: string;
  /**
   * The commit this note's content came from. A save carries it back so the
   * server can check the path's history since then — see lib/github/history.ts.
   */
  commitSha?: string;
  rawBody: string;
  renderedBody: string;
  allPaths: string[];
  /** Unsaved new note — nothing exists on the remote yet; save commits a single PUT. */
  isDraft?: boolean;
  /**
   * Inbox quick-note: the draft already has its final (timestamped) path, so it
   * skips the name prompt and autosaves like a normal note — the first autosave
   * creates the file and navigates to it.
   */
  inbox?: boolean;
  /** The path is already final — today's note. Never renamed on save. */
  fixedName?: boolean;
};

/** A save of one note, minus the message (written when it is sent). */
type UpdateTarget = Omit<UpdateNoteArgs, "message" | "keepalive">;

export function NoteView({
  owner,
  repo,
  path: routePath,
  branch,
  sha,
  commitSha,
  rawBody,
  allPaths,
  isDraft = false,
  inbox = false,
  fixedName = false,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toastCtx = useToast();
  const t = useT();
  const headerSlotCtx = useHeaderSlot();
  // A public read-only viewer (no write access): force read mode and hide edit
  // affordances. The server rejects writes regardless; this is the UX side.
  const readOnly = headerSlotCtx?.readOnly ?? false;
  // Autosave commit interval from Settings → Files (defaults to 5s if the
  // context isn't ready yet, matching the app default).
  const autosaveDelayMs = headerSlotCtx?.autosaveDelayMs ?? 5000;
  const commitMessageFormat = headerSlotCtx?.commitMessageFormat ?? "";
  // Pressing Save says "I am finished", so by default it also puts the note
  // back into read mode. Off, the editor stays open.
  const readAfterSave = headerSlotCtx?.readAfterSave ?? true;
  // The workspace's settings.json `disabledMarkdownFeatures`, for both the
  // read view and the editor (lib/markdown/registry.tsx).
  const disabledFeatures = headerSlotCtx?.disabledMarkdownFeatures;
  // Search sort from Settings → Files, so the editor's `[[`/`@` note
  // suggestions come back in the same order the search palette uses.
  const searchSort = headerSlotCtx?.searchSort ?? "name";
  // What names a note saved with a blank title (Settings → Files).
  const untitledName = headerSlotCtx?.untitledName ?? "first-line";
  // Where an attachment is committed (Settings → Files). Empty — the default —
  // means beside the note, which is where they have always gone.
  const attachmentFolder = headerSlotCtx?.attachmentFolder ?? "";
  // Legacy `?new=1` flag from earlier "create Untitled then rename" flow is
  // still treated as a draft, in case any old link lingers.
  const routeDraft = isDraft || searchParams.get("new") === "1";
  // A draft stops being one the moment its first save lands — not when the
  // route catches up with it. Between the two, the props still describe the
  // draft, and every save sent from here would try to create the note again
  // and collide with the one it just made ("already exists"). So from that
  // save on, this view is the created note: its path, and a save is an update.
  // Keyed on the draft's own route path, so a navigation anywhere else (the
  // created note's page included) leaves the props in charge again.
  const [created, setCreated] = useState<{ from: string; to: string } | null>(null);
  const createdPath = routeDraft && created?.from === routePath ? created.to : null;
  const path = createdPath ?? routePath;
  const draftMode = routeDraft && !createdPath;

  // Opened before anybody asked for it (components/note-panes.tsx).
  const awake = usePaneAwake();
  const [openedAsleep] = useState(!awake);
  useEffect(() => {
    const pane = paneOf();
    if (pane !== null) paneHost()?.ready(pane);
  }, [path]);

  // The home's "recently viewed" and "past notes" (components/home): when this
  // note was last opened on this device. A draft is not a note yet.
  useEffect(() => {
    if (!draftMode && awake) recordView(owner, repo, path);
  }, [owner, repo, path, draftMode, awake]);
  // The note is always an editable surface (Notion-like): there is no separate
  // read-only view mode. Existing notes autosave; new notes (drafts) still take
  // an explicit name-and-save.
  // A new note's starting text is either empty or a template's, so this is
  // where a template's `{{date}}` becomes a date — as the draft opens, on the
  // clock the person is looking at. An existing note is never touched: braces
  // typed into one are text like any other.
  //
  // Two moments need it, not one. The draft may open on a template (the + menu
  // links straight to `?template=`), and it may be *handed* one later, when a
  // template is picked from the blank draft itself — that re-enters this same
  // route, so the body arrives as a new `rawBody` prop rather than a remount.
  const seedDraft = useCallback(
    (body: string) =>
      isDraft ? expandTemplate(body, { folder: dirName(path) }) : body,
    [isDraft, path],
  );
  const [draft, setDraft] = useState(() => seedDraft(rawBody));
  // The live buffer, for the few places that must read it without depending on
  // it — the remote-change reconciler below being the one that matters: it
  // runs when the *remote* moves, and re-running it on every keystroke would
  // be both wasteful and wrong.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // Set the moment a rename is sent, cleared when the route settles on the new
  // path (or the view remounts). Between those two points `path` still names a
  // file the rename has already deleted, so any save aimed at it would
  // resurrect the old note and leave the body edits the rename carried
  // stranded on a path nothing links to. A ref rather than state because it is
  // only ever read at the instant a save fires, never rendered.
  const renamedAwayRef = useRef(false);
  // Inline title (Obsidian-style): the note's name, edited in place at the top
  // of the note. For an unnamed draft this is where the note gets its name; for
  // an existing note, committing a change renames it. Seeded from the filename
  // and kept in sync as we navigate between notes (NoteView stays mounted).
  // A quick-capture (inbox) draft starts blank too, even though it already has
  // a real, timestamped path: nothing's been typed yet to name it from, and
  // showing that timestamp as a title would suggest it's the final name. See
  // the autosave `fire` below, which adopts the body's first line once it
  // settles.
  // A fixed-name draft is the exception: its filename is the whole point, so
  // it shows as the title from the first frame rather than starting blank.
  const [titleDraft, setTitleDraft] = useState(() =>
    draftMode && !fixedName ? "" : baseName(path),
  );
  // Re-seed the inline title from the filename when we navigate to a different
  // note (NoteView is reused across notes). Adjusting state during render on a
  // prop change — per React's guidance — instead of in an effect, so it doesn't
  // cascade an extra render. A folder draft still awaiting a name is left alone:
  // its title isn't backed by a path yet.
  const [titleSyncedPath, setTitleSyncedPath] = useState(path);
  if (path !== titleSyncedPath && !(draftMode && !inbox && !fixedName)) {
    setTitleSyncedPath(path);
    setTitleDraft(baseName(path));
    // The route caught up with the rename: saves may target `path` again.
    renamedAwayRef.current = false;
  }
  const [saving, setSaving] = useState(false);
  // An in-place save is optimistic: the note reads as saved the moment it is
  // asked for (see commitSave). This says the save under way is one of those,
  // so nothing on screen waits for it — no spinner, no disabled Save button.
  const [savingInPlace, setSavingInPlace] = useState(false);
  // What the screen should treat as a save in progress: only the ones it has
  // to wait for — creating a note, renaming it.
  const busy = saving && !savingInPlace;
  // An optimistic save is on its way. Props that arrive meanwhile describe the
  // note from before it, and must not be adopted over the text being saved.
  const saveInFlightRef = useRef(false);
  // Another save asked for while one is on its way: run once it lands, so it
  // goes out guarded by the blob the first one created rather than racing it.
  const resaveRef = useRef<{ autosave: boolean } | null>(null);
  // Autosave status for the in-place "just keep writing" flow. The draft is
  // committed to GitHub on a debounce while editing, so the manual Save button
  // is only a "save now" — the header shows this state instead.
  const [autosaveState, setAutosaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  // An autosave that landed says so in a toast, briefly — every notice is
  // one. One that failed has raised its own error toast (commitSave), and
  // one in flight says nothing: it resolves itself in a moment.
  useEffect(() => {
    if (autosaveState !== "saved") return;
    toastCtx?.toast("success", t("note.autosaved"), { duration: 1800 });
  }, [autosaveState, toastCtx, t]);
  // Lock mode (E to edit, Escape to read): read-only so the note can be read without risk of stray
  // edits. Live-preview blocks still render; you just can't type until unlocked.
  // Existing notes open locked (read mode) by default; drafts and notes we just
  // created/renamed (`?edit=1`) open editable so you can keep writing.
  const [locked, setLocked] = useState(
    readOnly || (!draftMode && searchParams.get("edit") !== "1"),
  );
  // Read view (MarkdownView) and the editor (CodeMirror) use different scroll
  // containers, so toggling lock would otherwise jump to the top. We capture
  // the scroll ratio before the swap and restore it after.
  const readScrollRef = useRef<HTMLDivElement | null>(null);
  // The same element as state, for the link previews, which listen on it.
  // Picked up after each switch between reading and editing, which is when
  // it comes and goes.
  const [readScrollEl, setReadScrollEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    setReadScrollEl(readScrollRef.current);
  }, [locked]);
  // The edit column scrolls as one: the title, then the editor, which grows
  // to the note's height rather than scrolling inside itself. Reading has
  // always worked this way; the title used to stay pinned while editing.
  const editScrollRef = useRef<HTMLDivElement | null>(null);
  // A note with a tab opens where it was left (lib/workspace/note-tabs.ts),
  // unless the address names a place in it.
  const [openedAt] = useState(() =>
    draftMode || searchParams.get("line") || (typeof window !== "undefined" && window.location.hash)
      ? 0
      : tabScroll(owner, repo, path),
  );
  const scrollRatioRef = useRef(openedAt);
  // Inbox drafts already have a final path, so they don't need naming.
  const [needsName, setNeedsName] = useState(draftMode && !inbox && !fixedName);
  // The frontmatter Properties panel is edit-only and collapsed by default;
  // a toolbar toggle opens it (see the edit header below).
  const [propsOpen, setPropsOpen] = useState(false);
  // The colour palette opened from the desktop's top-right cluster (see the
  // note's actions below); the title row's own picker keeps its own state.
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [namePromptOpen, setNamePromptOpen] = useState(false);
  const [pendingName, setPendingName] = useState("");
  // Pending "discard unsaved changes?" prompt; `href` is set when the prompt
  // was triggered by an in-app link click that we intercepted.
  const [discardPrompt, setDiscardPrompt] = useState<{ href?: string } | null>(
    null,
  );
  // Save hit a 409 — the note changed on the remote since it was loaded.
  const [conflictOpen, setConflictOpen] = useState(false);
  // What the server said had been committed to this note since the version in
  // the editor. Comes from the `stale-base` 409 (lib/github/history.ts), so
  // the dialog can name the change instead of asking about "someone else".
  const [conflictCommits, setConflictCommits] = useState<PathCommit[]>([]);
  // Custom commit message (#81)
  const [commitMsg, setCommitMsg] = useState("");
  // localStorage draft recovery (#80)
  const draftStorageKey = storageKey(`draft:${owner}/${repo}:${path}`);
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  // True while a prior-session draft is waiting on the user's Restore/Discard
  // choice. Until they decide, the persistence effect must not touch the stored
  // key (removing it would lose the draft on a reload without interaction).
  const restorePendingRef = useRef(false);
  // The version this buffer is based on: what `dirty` is measured against,
  // the blob SHA a save is guarded by, and the commit the server's integrity
  // check is anchored to. See lib/workspace/note-base.ts for why this cannot
  // be the props.
  //
  // It also absorbs what an optimistic snapshot used to do. GitHub's
  // contents/tree reads are only eventually consistent, so the router.refresh()
  // right after a commit can return the *pre-save* version; the base holds
  // what we committed, and `reconcileBase` takes the newer identity when the
  // refetch finally catches up.
  const [noteBase, setNoteBase] = useState<NoteBase & { path: string }>(() => ({
    path,
    body: rawBody,
    blobSha: sha,
    commitSha,
  }));
  // Same reason as `draftRef`: the reconciler needs the current base without
  // depending on it, so the decision can be made outside `setNoteBase`'s
  // updater. It has to be outside, because the decision also changes what is
  // on screen, and an updater that sets other state is not a pure function of
  // its argument — React is free to run it twice.
  const noteBaseRef = useRef(noteBase);
  noteBaseRef.current = noteBase;
  // The last commit made from this note's co-editing room, when co-editing
  // (set below, once the room is known). A remote version that is that commit
  // is a collaborator's save of the very document in this buffer, not news
  // to hold the buffer back for.
  const roomCommitRef = useRef<() => string | null>(() => null);
  // Somebody else wrote to this note while there were unsaved edits in front
  // of it, so their version could not be taken automatically. Drives the
  // refresh offer; cleared the moment the buffer and the remote are level
  // again, however that happens.
  const [remoteMoved, setRemoteMoved] = useState(false);
  // Every notice is a toast. "Updated elsewhere" carries its Reload, and
  // stays up a while: unlike a save, nothing resolves it on its own.
  const remoteToastedRef = useRef(false);
  useEffect(() => {
    if (!remoteMoved) {
      remoteToastedRef.current = false;
      return;
    }
    if (remoteToastedRef.current) return;
    remoteToastedRef.current = true;
    toastCtx?.toast("info", t("note.remoteMoved"), {
      action: { label: t("note.remoteMoved.reload"), onClick: () => reloadRemoteFromOfferRef.current() },
      duration: 30_000,
    });
  }, [remoteMoved, toastCtx, t]);

  // Tracks the commit our own most recent *autosave* created for this note, so
  // the next autosave can amend it (lib/github/amend.ts) instead of stacking a
  // fresh commit — coalescing consecutive silent saves into one. Cleared after
  // a manual Save (a deliberate checkpoint must stay its own permanent commit;
  // the next autosave, if any, starts a fresh chain from there) and on any save
  // error (when in doubt, fall back to the always-safe append-only path). Not
  // reactive state on purpose — the value is only ever read at the moment a
  // save fires, never rendered.
  // Whether this note has already said its saves are being kept on the
  // device rather than committed (see handleSaveSuccess).
  const queuedNoticeShownRef = useRef(false);
  const autosaveChainRef = useRef<{ path: string; commitSha: string } | null>(
    null,
  );

  // A navigation to a different note makes the old base meaningless, and the
  // props are the only thing that knows about it. Derived during render rather
  // than reset in an effect, so a save can never fire against the note we just
  // left.
  const base: NoteBase =
    noteBase.path === path
      ? noteBase
      : { body: rawBody, blobSha: sha, commitSha };

  const effectiveRawBody = base.body;
  const effectiveSha = base.blobSha;

  // Props arriving from a `router.refresh()` are news about the remote, not
  // the new truth — what they mean depends on whether this buffer has anything
  // to lose. The rules, and the incident behind them, are in
  // lib/workspace/note-base.ts.
  useEffect(() => {
    if (saveInFlightRef.current) return;
    // Still the draft's props, not news about the note it became.
    if (createdPath) return;
    const incoming: NoteBase = { body: rawBody, blobSha: sha, commitSha };
    const current = noteBaseRef.current;
    if (current.path !== path) {
      setRemoteMoved(false);
      setNoteBase({ path, ...incoming });
      return;
    }
    const decision = reconcileBase({ base: current, incoming, draft: draftRef.current });
    // Somebody else's words arrived and the buffer has edits, so they cannot be
    // shown without throwing those edits away. That decision belongs to the
    // reader, so this is the one case where the note does not quietly come
    // forward: it says so and waits.
    if (decision.action === "hold") {
      // Co-editing: a collaborator committed the shared document. The buffer
      // already holds it (and maybe more); only the base moves.
      if (incoming.blobSha && incoming.blobSha === roomCommitRef.current()) {
        setRemoteMoved(false);
        setNoteBase({ path, ...incoming });
        return;
      }
      setRemoteMoved(true);
      return;
    }
    // Every other outcome leaves the buffer level with the remote — it adopted
    // it, advanced onto it, or there was nothing to report in the first place.
    setRemoteMoved(false);
    if (decision.action === "keep") return;
    if (decision.action === "adopt") {
      // Nothing local to lose, so this simply is the note now — including for
      // a note being read, which otherwise sits showing a version that no
      // longer exists.
      setDraft(seedDraft(decision.base.body));
    }
    setNoteBase({ path, ...decision.base });
    // The buffer is read through a ref rather than listed here: this runs when
    // the *remote* changes, and re-running it on every keystroke would be both
    // wasteful and wrong.
  }, [path, rawBody, sha, commitSha, seedDraft, createdPath]);

  // Dirty is a body diff, not an editor-activity flag: the note is dirty only
  // when the current buffer differs from the last-saved body. Line endings are
  // normalized because the editor loads CRLF files as LF — that representational
  // difference is not an edit, and must not trip the leave/discard prompt.
  const dirty = isBodyDirty(draft, effectiveRawBody);
  // A rename typed into the inline title but not yet committed (still focused,
  // no blur yet). Left uncommitted, it silently vanishes on navigation/unload
  // — see the leave-safety effects below and `beginLeave`, which fire the
  // rename the same way they fire a body autosave.
  const titleDirty =
    !needsName && titleDraft.trim() !== "" && titleDraft.trim() !== baseName(path);
  const editingDirty = dirty || titleDirty;
  // Whether the current buffer can be committed in place without asking
  // anything: an existing note, and only that. Drives both the debounced
  // autosave and the save-on-leave path — a draft has never been written, so
  // creating it is the user's call and leaving routes through the discard
  // prompt instead.
  const autosaveEligible = shouldAutosave({
    needsName,
    dirty,
    draftMode,
    delayMs: autosaveDelayMs,
  });
  // The image picker is an OS window over the page, and the page keeps running
  // underneath it — see useFilePickerOpen. Hold the autosave off while it is up
  // so the debounce can't expire mid-pick and commit the note by itself, a
  // moment before the picked image lands and adds its embed.
  const imagePicker = useFilePickerOpen();

  // A task box ticked in the read view (toggleTask below) changes the buffer
  // at once — optimistically, so the box responds under the finger — but is
  // not committed on the autosave debounce. It waits for the reader to leave:
  // another note, the home, a hidden tab, a closed one. Ticking off a list is
  // several clicks in a row, and committing each would be a commit per click;
  // held until the reader moves on, they go out as one. Cleared the moment the
  // buffer is level with the remote again, however that happens.
  const [taskCommitDeferred, setTaskCommitDeferred] = useState(false);
  if (taskCommitDeferred && !dirty) setTaskCommitDeferred(false);
  // Pending ticks that leaving should commit — whether or not autosave is on:
  // a box the reader ticked is an edit they made, not one they may discard.
  const taskCommitPending = taskCommitDeferred && dirty && !draftMode && !needsName;

  // Who else has this note open (lib/workspace/presence.ts). Their faces go
  // beside the title; their versions feed the same check the poll above makes,
  // only sooner: when another tab is on a version this one is not, the remote
  // is asked now, and a move found there is the usual soft refresh. Never for
  // a draft, the local workspace or a read-only viewer — nobody to meet there.
  const presenceLogin = headerSlotCtx?.githubLogin ?? null;
  // Who a comment is from (#866): the GitHub account, or "local" in a
  // workspace that only ever has the one person.
  const commentAuthor = capabilitiesFor(owner, repo).sharing ? presenceLogin : "local";
  const effectiveShaRef = useRef(effectiveSha);
  effectiveShaRef.current = effectiveSha;
  const { collaborators, editedElsewhere } = usePresence({
    owner,
    repo,
    path,
    state: locked ? "viewing" : "editing",
    sha: effectiveSha ?? null,
    login: presenceLogin,
    enabled:
      awake && !draftMode && !readOnly && !!presenceLogin && capabilitiesFor(owner, repo).sharing,
    onVersionNews: () => {
      if (saveInFlightRef.current) return;
      const mine = effectiveShaRef.current;
      void apiReadVersion(owner, repo, branch, path)
        .then((remote) => {
          if (remote && remote !== mine && !saveInFlightRef.current) router.refresh();
        })
        .catch(() => {});
    },
  });
  // Live co-editing (#869, components/use-collab.ts). On while this tab is
  // editing, or somebody else is — then a reader watches the words arrive.
  // Joining waits for a buffer with nothing unsaved, so the room's document
  // can become the buffer without anything being lost; once in, the room is
  // where the buffer lives. While several tabs share it one of them commits
  // (the leader); the others leave the saving to it and adopt its commits as
  // their own base (adoptRoomCommit). Off for drafts, read-only viewers and
  // the local workspace, and if the server says no.
  const collab = useCollab({
    owner,
    repo,
    path,
    sha: effectiveSha ?? null,
    login: presenceLogin,
    editing: !locked,
    enabled:
      awake &&
      !draftMode &&
      !readOnly &&
      !!presenceLogin &&
      capabilitiesFor(owner, repo).sharing &&
      (!locked || editedElsewhere),
    canJoin: !dirty && !saving,
    text: draft,
    onText: (next) => setDraft(next),
    onCommitted: (info) => adoptRoomCommitRef.current(info),
  });
  // Another tab committed the room's document: that commit is this tab's base
  // too, so its next save is guarded by the right blob and "unsaved" means
  // what has changed since. The amend chain is somebody else's now.
  const adoptRoomCommitRef = useRef<(info: CommittedInfo) => void>(() => {});
  adoptRoomCommitRef.current = (info) => {
    const current = noteBaseRef.current;
    if (current.path !== path || current.blobSha === info.sha) return;
    autosaveChainRef.current = null;
    setNoteBase({
      path,
      body: info.body ?? current.body,
      blobSha: info.sha,
      commitSha: info.commitSha ?? current.commitSha,
    });
  };
  // This tab leaves the committing to another in the room.
  const collabDefers = !collab.amLeader;
  roomCommitRef.current = () => (collab.status === "live" ? collab.lastCommittedSha() : null);

  // Debounced autosave (timers + offline/in-flight guards live in the hook).
  // Only in-place updates of a note with a real path autosave — the
  // `shouldAutosave` predicate gates drafts/renames out; `commitSave` is
  // hoisted, so referencing it here is fine. The debounce fires `autosaveDelayMs`
  // after the last keystroke (each edit reschedules it, and Settings → Files →
  // "Commit interval" controls the delay), so a save lands once editing
  // settles rather than mid-sentence.
  const autosave = useDebouncedAutosave({
    content: draft,
    // Not while ticks from the read view are waiting for the reader to leave
    // (taskCommitDeferred). Switching to edit mode lifts it: from there the
    // buffer is being edited, and edits autosave as they always have.
    enabled:
      autosaveEligible && !imagePicker.open && !(locked && taskCommitDeferred) && !collabDefers,
    saving,
    delayMs: autosaveDelayMs,
    fire: () => {
      if (renamedAwayRef.current) return;
      // Always an in-place update: `shouldAutosave` gates every draft out, so
      // by the time this runs the note exists and its path is settled.
      // Naming a new note happens in `save`, not here.
      void commitSave(path, { autosave: true });
    },
  });

  // A note open in front of somebody is not a note nobody is looking at, and
  // until this nothing asked the remote anything while it sat there. The
  // answer goes nowhere special: it triggers the same soft refresh every other
  // trigger uses, and the props that arrive are reconciled above like any
  // other news. So a clean buffer comes forward on its own and only a buffer
  // with edits ends up offering the choice.
  //
  // Not for a draft (no remote version yet), not for the local workspace (one
  // writer, nothing to race with), and held off while a save is in flight so
  // our own write is never reported back to us as somebody else's.
  useNoteFreshness({
    readVersion: () => apiReadVersion(owner, repo, branch, path),
    currentVersion: effectiveSha ?? null,
    onMoved: () => router.refresh(),
    enabled: awake && !draftMode && capabilitiesFor(owner, repo).sharing,
    paused: saving,
    atOnce: openedAsleep,
  });

  // Starting to edit a note somebody else is already editing says so first.
  // Not a dialog: nothing is wrong yet, and the saves stay guarded either way.
  // It is the moment to agree on who takes which part.
  const editorsRef = useRef<string[]>([]);
  editorsRef.current = collaborators.filter((c) => c.editing).map((c) => c.login);
  const wasLockedRef = useRef(locked);
  useEffect(() => {
    const startedEditing = wasLockedRef.current && !locked;
    wasLockedRef.current = locked;
    if (!startedEditing || editorsRef.current.length === 0) return;
    toastCtx?.toast("info", t("presence.editingNow", { names: editorsRef.current.join(", @") }), {
      duration: 8000,
    });
  }, [locked, toastCtx, t]);

  // E in read mode starts editing — one key, the way a reader does, rather
  // than a chord — and Escape (below) goes back to reading. Only a bare E, and
  // only when it is not being typed into something: a field, the title, a
  // dialog's input, or partway through an IME composition.
  useEffect(() => {
    if (!locked) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "e" && e.key !== "E") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing) return;
      if (e.defaultPrevented || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"))
      ) {
        return;
      }
      // A sheet or dialog over the note has the keyboard, not the note.
      if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
      e.preventDefault();
      toggleLockRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked]);

  // Fire a save when the user leaves with uncommitted edits. Returns true when
  // it kicked off a save (the caller then lets the navigation proceed) and
  // false when the note can't be silently saved — any draft, which has never
  // been written and whose creation is the user's call, so leaving it routes
  // through the discard prompt / unload warning instead. The commit is deliberately not awaited:
  // per product intent, leaving is allowed the moment the save request is sent,
  // even before its response returns. `keepalive` lets the request outlive a
  // real page unload (tab close / reload); it's a no-op for client navigation.
  const leavingSaveRef = useRef<Promise<void> | null>(null);
  function beginLeave(keepalive = false): boolean {
    // A pending rename takes priority: commitSave always sends the current
    // draft body too, so this also covers a simultaneous body edit.
    // Not a draft's, though: a draft's first save — the one that creates it —
    // is only ever the Save the person presses, never an automatic one.
    if (titleDirty && !draftMode) {
      leavingSaveRef.current = commitSave(pathForName(titleDraft.trim()), { autosave: true, keepalive });
      return true;
    }
    if ((!autosaveEligible && !taskCommitPending) || renamedAwayRef.current) return false;
    // Co-editing with another tab that commits: the edits are in the room
    // already, and it will commit them.
    if (collabDefers) return true;
    leavingSaveRef.current = commitSave(path, { autosave: true, keepalive });
    return true;
  }
  // Refreshed every render (like `saveRef`) so the leave listeners below — whose
  // effects re-bind only when `editingDirty` flips, not on every keystroke —
  // always commit the latest draft rather than a stale closure.
  const beginLeaveRef = useRef(beginLeave);
  useEffect(() => {
    beginLeaveRef.current = beginLeave;
  });

  // A task box ticked in the read view. The line is the rendered one; the
  // read view drops the frontmatter, so it is shifted back onto the note's own
  // lines here, and toggleTaskLine refuses anything that is not a task item —
  // a wrong line is a click that does nothing, never an edit elsewhere.
  const toggleTask = useCallback(
    (line: number, checked: boolean) => {
      if (readOnly) return;
      setDraft((d) => toggleTaskLine(d, line + strippedLineCount(d), checked) ?? d);
      // Set even when the line turned out not to be a task: an unchanged
      // buffer is not dirty, and that clears this again on the next render.
      setTaskCommitDeferred(true);
    },
    [readOnly],
  );

  // Leaving by hiding the tab — switching apps on a phone, closing a laptop
  // lid — gets no beforeunload and may never come back, so the ticks go now.
  // Only the read view's held ticks: edits in the editor have their own
  // debounce, which this does not hurry.
  const taskCommitPendingRef = useRef(taskCommitPending);
  taskCommitPendingRef.current = taskCommitPending;
  useEffect(() => {
    if (!taskCommitPending) return;
    function onHide() {
      if (document.visibilityState !== "hidden") return;
      if (!taskCommitPendingRef.current || saveInFlightRef.current) return;
      beginLeaveRef.current(true);
    }
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [taskCommitPending]);

  // Where a save costs no commit — the local workspace — ticks are written as
  // they are made (a moment after the last one), not held for leaving: a
  // write started while the page unloads can be cut off before it lands.
  const writesAreFree = !capabilitiesFor(owner, repo).commitHistory;
  useEffect(() => {
    if (!taskCommitPending || !writesAreFree) return;
    const timer = setTimeout(() => {
      if (taskCommitPendingRef.current && !saveInFlightRef.current) beginLeaveRef.current(false);
    }, 400);
    return () => clearTimeout(timer);
  }, [taskCommitPending, writesAreFree, draft]);

  // Leaving to another note or out of the note altogether. NoteView stays
  // mounted across notes, and a navigation made with router.push (the file
  // tree's buttons, the palette) passes no link click for the capture above
  // to catch. So whatever the route did, the moment `path` changes — or the
  // view goes away — the ticks still held for the note just left are
  // committed to *that* note, from a snapshot of it taken on the last render
  // it was on screen. Guarded by the version it was based on, like any save:
  // if somebody else wrote it meanwhile the commit is refused, never forced.
  const heldTicksRef = useRef<UpdateTarget | null>(null);
  useEffect(() => {
    return () => {
      const held = heldTicksRef.current;
      heldTicksRef.current = null;
      if (!held || saveInFlightRef.current) return;
      void updateNote({
        ...held,
        message: commitMessage(commitMessageFormatRef.current, { action: "Update", path: held.path }),
        keepalive: true,
      }).catch(() => {
        toastCtx?.toast("error", t("note.taskCommitFailed", { name: baseName(held.path) }));
      });
    };
    // Re-armed per note: the cleanup is what runs when `path` moves on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  const commitMessageFormatRef = useRef(commitMessageFormat);
  useEffect(() => {
    commitMessageFormatRef.current = commitMessageFormat;
    heldTicksRef.current =
      taskCommitPending && locked
        ? {
            owner,
            repo,
            branch,
            path,
            content: draft,
            expectedSha: effectiveSha,
            baseCommitSha: base.commitSha,
          }
        : null;
  });

  // Drawn again in a pane (components/note-panes.tsx), or in another one: what
  // is written is saved first, and waited for, since it is read back there.
  const leaveStateRef = useRef({ unsaved: false, editing: false });
  const rememberScrollRef = useRef(() => {});
  useEffect(() => {
    leaveStateRef.current = { unsaved: editingDirty || taskCommitPending, editing: !locked && !draftMode };
  });
  useEffect(() => {
    setNoteLeaver(async () => {
      rememberScrollRef.current();
      const { unsaved, editing } = leaveStateRef.current;
      if (unsaved) {
        leavingSaveRef.current = null;
        if (!beginLeaveRef.current()) return { ok: false, editing };
        await leavingSaveRef.current;
      }
      return { ok: true, editing };
    });
    // A pane can be closed from outside it, which no unload event announces
    // in time. Attention going to another one is when it is saved.
    const onBlur = () => {
      if (paneOf() !== null && leaveStateRef.current.unsaved) beginLeaveRef.current();
    };
    window.addEventListener("blur", onBlur);
    return () => {
      setNoteLeaver(null);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // On tab close / reload with uncommitted edits, best-effort save on the way
  // out (keepalive, so the request survives the unload) and let the page go.
  // An unnamed draft can't be saved without a name, so it still warns.
  useEffect(() => {
    if (!editingDirty) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!beginLeaveRef.current(true)) e.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editingDirty]);

  // Check localStorage for an unsaved draft on mount (#80).
  useEffect(() => {
    if (!DRAFT_RECOVERY_ENABLED) return;
    if (draftMode) return;
    try {
      const saved = localStorage.getItem(draftStorageKey);
      // Only offer to restore when the stored draft is a real content change —
      // a normalized (line-ending-insensitive) diff, so a CRLF note doesn't
      // pop the restore prompt against its own unchanged body.
      if (saved !== null && isBodyDirty(saved, effectiveRawBody)) {
        restorePendingRef.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only hydration
        setPendingRestore(saved);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced localStorage save while editing (#80). Persist the buffer only
  // while it's genuinely dirty, and drop the key once it's clean — otherwise
  // merely opening a note (draft === body) would store a "draft" that later
  // pops the restore prompt whenever the note's body has since moved on (edited
  // elsewhere, wiki-links rewritten by a rename, or a save that this write
  // raced). While a prior-session draft is still awaiting a decision, leave the
  // stored key untouched.
  useEffect(() => {
    if (!DRAFT_RECOVERY_ENABLED) return;
    if (restorePendingRef.current) return;
    if (!dirty) {
      try { localStorage.removeItem(draftStorageKey); } catch {}
      return;
    }
    const id = setTimeout(() => {
      try { localStorage.setItem(draftStorageKey, draft); } catch {}
    }, 1500);
    return () => clearTimeout(id);
  }, [draft, dirty, draftStorageKey]);

  // Intercept in-app link clicks (file tree, wiki links, breadcrumbs) while
  // edits are uncommitted. A savable note is committed on the way out and the
  // navigation proceeds immediately (the save isn't awaited); an unnamed draft
  // — which can't be silently saved — still routes through the discard prompt.
  useEffect(() => {
    if (!editingDirty) return;
    function onClickCapture(e: MouseEvent) {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const target = e.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/")) return;
      if (anchor.getAttribute("target") === "_blank") return;
      e.preventDefault();
      e.stopPropagation();
      if (beginLeaveRef.current()) {
        // Save fired; go now. NoteView remounts for the target note, so the
        // in-flight commit finishing after we've left is harmless.
        router.push(href);
      } else {
        setDiscardPrompt({ href });
      }
    }
    document.addEventListener("click", onClickCapture, true);
    return () => document.removeEventListener("click", onClickCapture, true);
  }, [editingDirty, router]);

  // Abandon the current edits. A draft (unsaved new note) has nothing on the
  // remote, so leaving navigates back to the workspace root; an existing note just
  // reverts the editor to its last-saved body. NoteView stays mounted across
  // note navigations, so state must be reset before following an intercepted
  // link or the next note would open with this note's draft.
  function abandonEdits() {
    setAutosaveState("idle");
    if (draftMode) {
      router.push(workspaceRootHref(owner, repo), { transitionTypes: ["nav-back"] });
      return;
    }
    setDraft(effectiveRawBody);
  }

  function requestCancel() {
    if (dirty) {
      setDiscardPrompt({});
      return;
    }
    abandonEdits();
  }

  function confirmDiscard() {
    const href = discardPrompt?.href;
    setDiscardPrompt(null);
    if (href) {
      setDraft(effectiveRawBody);
      router.push(href);
      return;
    }
    abandonEdits();
  }

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  // The title field, so the editor can hand focus back up to it.
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Pasted/dropped/picked attachments (components/use-attach-files.ts).
  const insertAtCursor = useCallback(
    (text: string) => editorRef.current?.insertText(text),
    [],
  );
  const attachImages = useAttachFiles({
    owner,
    repo,
    branch,
    attachmentFolder,
    noteDir: dirName(path),
    knownPaths: allPaths,
    insert: insertAtCursor,
    disabled: locked,
  });

  // Toggle lock while preserving scroll position. Read view and editor have
  // different scroll containers, so we record the current scroll ratio and
  // reapply it to the new container after the swap (see the effect below).
  function activeScroller(): HTMLElement | null {
    return locked ? readScrollRef.current : editScrollRef.current;
  }
  function toggleLock() {
    if (readOnly) return; // read-only viewers can't enter edit mode
    const el = activeScroller();
    const max = el ? el.scrollHeight - el.clientHeight : 0;
    scrollRatioRef.current = el && max > 0 ? el.scrollTop / max : 0;
    setLocked((v) => !v);
  }
  const toggleLockRef = useRef(toggleLock);
  toggleLockRef.current = toggleLock;

  // Export the note — Markdown straight to disk, PDF via the print dialog.
  // See lib/workspace/export.ts for why PDF goes through printing.
  const [exportOpen, setExportOpen] = useState(false);

  const exportMarkdown = useCallback(() => {
    setExportOpen(false);
    // `draft`, not the last-saved body: what you export is what you are
    // looking at, including edits the autosave debounce hasn't committed yet.
    downloadText(exportFileName(path, "md"), draft, "text/markdown;charset=utf-8");
  }, [path, draft]);

  // "Export PDF" asks first. The browser's own dialog covers paper and
  // orientation, but a page cannot read its answers, so anything that has to
  // be decided in CSS — page breaks at headings, above all — has to be decided
  // before it opens. See components/print-options-dialog.tsx.
  const [printOpen, setPrintOpen] = useState(false);
  // The options sheet and the print dialog are pop-ups of their own: one
  // opening closes whatever else is open (components/use-exclusive-overlay.ts).
  useExclusiveOverlay(exportOpen, () => setExportOpen(false));
  useExclusiveOverlay(printOpen, () => setPrintOpen(false));

  const printWith = useCallback(
    (options: PrintOptions) => {
      setPrintOpen(false);
      // The options as a stylesheet, in for one print and out again. `@page`
      // cannot be reached by a class selector, which is why this is injected
      // rather than toggled (lib/workspace/print-css.ts).
      const style = document.createElement("style");
      style.id = "wsd-print-page";
      style.textContent = printPageCss(options);
      document.getElementById("wsd-print-page")?.remove();
      document.head.appendChild(style);
      const clean = () => style.remove();
      window.addEventListener("afterprint", clean, { once: true });
      // Belt and braces: `afterprint` does not fire everywhere, and a
      // stylesheet left behind would quietly change the next print.
      setTimeout(clean, 60_000);

      // CodeMirror only keeps the lines near the viewport in the DOM, so
      // printing from the editor would print a screenful and call it a note.
      // Read mode holds the whole thing — switch there first, and let it paint
      // before the print dialog freezes the page.
      if (locked) {
        window.print();
        return;
      }
      toggleLockRef.current();
      setTimeout(() => window.print(), 150);
    },
    [locked],
  );

  const exportPdf = useCallback(() => {
    setExportOpen(false);
    setPrintOpen(true);
  }, []);

  /**
   * The other way a note leaves this screen: as a reference rather than as a
   * file. A link to paste where someone can open it, or the vault-relative
   * path to paste into a `[[link]]`, a commit message, or a tool talking to
   * this workspace.
   *
   * The link is absolute, because the point of copying it is to use it
   * somewhere that is not this page.
   */
  const copyReference = useCallback(
    (what: "url" | "path") => {
      setExportOpen(false);
      const text =
        what === "url"
          ? absoluteNoteUrl(window.location.origin, owner, repo, path)
          : path;
      void writeClipboard(text).then((ok) => {
        toastCtx?.toast(
          ok ? "success" : "error",
          ok ? t(`copy.${what}.done`) : t("copy.failed"),
        );
      });
    },
    [owner, repo, path, toastCtx, t],
  );

  // Go back to a past version (the options sheet's history): its text becomes
  // the note's newest version, committed like any save — nothing in the
  // history is lost, and the version before the restore is one step back in
  // it. The note returns to reading first, so what is shown is what is
  // committed, and the save itself runs once the restored text is the draft.
  const restoreRef = useRef<string | null>(null);
  function restoreVersion(content: string, sha: string) {
    setExportOpen(false);
    if (!locked) relockToReadRef.current();
    setCommitMsg(`Restore ${path} to ${sha.slice(0, 7)}`);
    restoreRef.current = content;
    setDraft(content);
    toastCtx?.toast("success", t("history.restored", { sha: sha.slice(0, 7) }));
  }
  // One passage of a version put back (#886): the rest of the note is the
  // note as it is now, so the history stays open to put back another.
  function restorePart(content: string, sha: string) {
    setCommitMsg(`Restore part of ${path} from ${sha.slice(0, 7)}`);
    restoreRef.current = content;
    setDraft(content);
    toastCtx?.toast("success", t("history.restoredPart", { sha: sha.slice(0, 7) }));
  }
  useEffect(() => {
    if (restoreRef.current === null || restoreRef.current !== draft) return;
    restoreRef.current = null;
    const timer = window.setTimeout(() => saveRef.current(), 0);
    return () => window.clearTimeout(timer);
  }, [draft]);

  // Leave editing → read mode (Escape), keeping the scroll position.
  function relockToRead() {
    if (locked) return;
    const el = editScrollRef.current;
    const max = el ? el.scrollHeight - el.clientHeight : 0;
    scrollRatioRef.current = el && max > 0 ? el.scrollTop / max : 0;
    setLocked(true);
  }
  const relockToReadRef = useRef(relockToRead);
  relockToReadRef.current = relockToRead;

  // Browser Back exits edit mode instead of leaving the page. Entering edit on
  // an existing note pushes a dummy history entry; Back pops it (→ read), and
  // any other exit (Esc/lock/click) pops it programmatically so history stays
  // clean. Drafts are left alone — Back should just leave a new note.
  const editHistoryPushedRef = useRef(false);
  const exitFromPopRef = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  // Leaving: a layout effect, whose cleanup still finds the scroller mounted.
  useLayoutEffect(() => {
    const remember = () => {
      const el = lockedRef.current ? readScrollRef.current : editScrollRef.current;
      const max = el ? el.scrollHeight - el.clientHeight : 0;
      if (el) rememberTabScroll(owner, repo, path, max > 0 ? el.scrollTop / max : 0);
    };
    rememberScrollRef.current = remember;
    return remember;
  }, [owner, repo, path]);
  // Shown after all: where it was being read, in the size it has now.
  useEffect(
    () =>
      onPaneWake(() => {
        const ratio = tabScroll(owner, repo, path);
        scrollRatioRef.current = ratio;
        const scroll = () => {
          const el = lockedRef.current ? readScrollRef.current : editScrollRef.current;
          if (el) el.scrollTop = ratio * (el.scrollHeight - el.clientHeight);
        };
        scroll();
        requestAnimationFrame(() => {
          scroll();
          if (!lockedRef.current) editorRef.current?.focus();
        });
      }),
    [owner, repo, path],
  );
  const needsNameRef = useRef(needsName);
  needsNameRef.current = needsName;

  // Publish the live editor buffer so workspace-wide search can find unsaved edits
  // in the open note. This is a plain ref write (no subscribers) — it never
  // re-renders anything and never affects dirty state.
  useEffect(() => {
    setLiveDoc(path, draft);
  }, [path, draft]);
  useEffect(() => () => clearLiveDoc(), []);

  // Scroll to (and briefly flash) a 1-based source line — used when a search
  // result targets this note. In edit mode we place the cursor there; in read
  // mode we scroll to the rendered block for that line. No navigation, so no
  // dirty prompt for a same-file jump.
  const revealLine = useCallback((line: number) => {
    if (!Number.isFinite(line) || line < 1) return;
    if (!lockedRef.current) {
      const view = editorRef.current?.getView();
      if (view && line <= view.state.doc.lines) {
        const pos = view.state.doc.line(line).from;
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
        view.focus();
      }
      return;
    }
    const container = readScrollRef.current;
    if (!container) return;
    const el =
      (container.querySelector(`[data-line="${line}"]`) as HTMLElement | null) ??
      nearestBlockAtOrBefore(container, line);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.add("wsd-line-flash");
    window.setTimeout(() => el.classList.remove("wsd-line-flash"), 1400);
  }, []);

  // Same-file search-result clicks arrive as an app event (no route change).
  useWorkspaceEvent(
    "reveal-line",
    useCallback(
      (detail: { path: string; line: number }) => {
        if (!detail || detail.path !== path) return;
        // Wait a frame so a mode/scroll swap has settled before jumping.
        requestAnimationFrame(() => revealLine(detail.line));
      },
      [path, revealLine],
    ),
  );

  // Cross-file search-result clicks land here with `?line=N`; jump once loaded.
  const lineParam = searchParams.get("line");
  useEffect(() => {
    if (!lineParam) return;
    const line = Number(lineParam);
    if (!Number.isFinite(line)) return;
    const id = requestAnimationFrame(() => revealLine(line));
    return () => cancelAnimationFrame(id);
    // Re-run when the target note or line changes.
  }, [lineParam, path, revealLine]);

  /**
   * Go to a section of this note by its `#fragment`; false when nothing here
   * answers to it, so the caller can leave the link to the browser (a
   * footnote's `#user-content-fn-1` is an id, not a heading).
   *
   * Read mode looks in the rendered note: the id first, in every spelling a
   * person might have written it (fragmentCandidates), then the heading's own
   * words. Edit mode has no rendered headings, so it asks the outline of the
   * text being edited for the heading's line and puts the caret there — the
   * same move the outline panel makes.
   */
  const jumpToSection = useCallback(
    (fragment: string): boolean => {
      const candidates = fragmentCandidates(fragment);
      if (candidates.length === 0) return false;
      const words = (candidates[1] ?? candidates[0]).toLowerCase();

      if (lockedRef.current) {
        const container = readScrollRef.current;
        if (!container) return false;
        let el: HTMLElement | null = null;
        for (const id of candidates) {
          el = container.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
          if (el) break;
        }
        el ??=
          Array.from(container.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")).find(
            (h) =>
              (h.textContent ?? "").trim().toLowerCase() === words,
          ) ?? null;
        if (!el) return false;
        el.scrollIntoView({ block: "start" });
        // Washed for the three seconds an address arrived at is (`:target`
        // in globals.css). Taken off and put back, with a reflow between, so
        // following the same link twice runs it again.
        el.classList.remove("wsd-arrived");
        void el.offsetWidth;
        el.classList.add("wsd-arrived");
        window.setTimeout(() => el.classList.remove("wsd-arrived"), 3000);
        return true;
      }

      // The editor holds the frontmatter too; the outline is of the body, so
      // its lines are moved down by however many lines the block takes.
      const fm = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(draftRef.current);
      const offset = fm ? fm[0].split("\n").length - 1 : 0;
      // A block reference (`#^id`, lib/markdown/block-refs.ts): the line that
      // ends with that marker.
      const blockId = candidates.find((c) => c.startsWith("^"));
      if (blockId) {
        const re = new RegExp(`(?:^|\\s)\\${blockId.replace(/[^\w^-]/g, "")}\\s*$`);
        const at = draftRef.current.split("\n").findIndex((l) => re.test(l));
        if (at === -1) return false;
        revealLine(at + 1);
        return true;
      }
      const body = fm ? draftRef.current.slice(fm[0].length) : draftRef.current;
      const item = buildOutline(body).find(
        (h) => candidates.includes(h.slug) || h.text.toLowerCase() === words,
      );
      if (!item) return false;
      revealLine(item.line + offset);
      return true;
    },
    [revealLine],
  );

  /** Put `#id` on the address without adding a history entry or a reload. */
  const showSectionInUrl = useCallback((fragment: string) => {
    const url = new URL(window.location.href);
    url.hash = fragment.replace(/^#/, "");
    // The router's own state rides along, so Next still recognises the entry.
    window.history.replaceState(window.history.state, "", url);
  }, []);

  // Arriving with `#section` on the address — a copied section link, or a
  // `[[Note#Heading]]` from another note — and the hash being changed by hand
  // or by Back. Two frames, so the note has rendered before it is searched.
  useEffect(() => {
    const go = () => {
      const hash = window.location.hash;
      if (hash.length < 2) return;
      requestAnimationFrame(() => requestAnimationFrame(() => jumpToSection(hash)));
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, [path, jumpToSection]);

  useEffect(() => {
    // Nor in a pane: Back there is the whole window's, and taking this entry
    // off could take another pane's page with it.
    if (draftMode || paneOf() !== null) return;
    if (!locked && !editHistoryPushedRef.current) {
      editHistoryPushedRef.current = true;
      window.history.pushState({ wsdEdit: Date.now() }, "");
      return;
    }
    if (locked && editHistoryPushedRef.current) {
      editHistoryPushedRef.current = false;
      if (exitFromPopRef.current) {
        // Back already popped our dummy entry — don't pop again.
        exitFromPopRef.current = false;
      } else {
        window.history.back();
      }
    }
  }, [locked, draftMode]);
  useEffect(() => {
    if (paneOf() !== null) return;
    function onPopState(e: PopStateEvent) {
      if (lockedRef.current) return; // not editing → allow the navigation
      // Something stacked on top of edit mode was dismissed, not edit mode
      // itself. The settings dialog (workspace-shell.tsx) pushes its own entries
      // *over* this one and spreads the state forward, so our marker still
      // being here means our entry has not been popped — going back to read
      // mode now would throw the reader out of the editor for someone who only
      // closed a dialog.
      if ((e.state as { wsdEdit?: number } | null)?.wsdEdit) return;
      exitFromPopRef.current = true;
      relockToReadRef.current();
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Escape returns to read mode regardless of where focus is (the editor, the
  // toolbar, …). When an autocomplete/search popup is open, let CodeMirror's
  // own Escape close that first.
  useEffect(() => {
    if (locked) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      // Something closer to the keystroke already dealt with it — CodeMirror
      // calls preventDefault for any binding that claims the key, which is how
      // an editor popup (the link-paste menu, …) gets to close itself without
      // also throwing the reader out of edit mode. Checking the flag rather
      // than looking for specific popups means a popup that closes itself
      // synchronously — and is therefore already gone from the DOM by the time
      // this listener runs — is still honoured.
      if (e.defaultPrevented) return;
      if (
        document.querySelector(".cm-tooltip-autocomplete, .cm-panel.cm-search")
      ) {
        return;
      }
      e.preventDefault();
      relockToReadRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked]);

  // After a lock swap, restore the scroll position so a mode toggle doesn't
  // jump to the top. This used to also drop the cursor on the block a
  // read-view double-click landed on; that gesture is gone, and nothing else
  // ever named a line, so only the scroll half remains.
  useEffect(() => {
    const ratio = scrollRatioRef.current;
    const id = requestAnimationFrame(() => {
      if (!locked) {
        const scroller = editScrollRef.current;
        if (scroller) {
          const max = scroller.scrollHeight - scroller.clientHeight;
          if (max > 0) scroller.scrollTop = ratio * max;
        }
        // Edit mode opens ready to type. It used to open with nothing
        // focused at all, so the first thing anyone did after pressing the
        // pen was click the note to tell it they had meant it.
        //
        // After the scroll is restored, not before: CodeMirror's `focus()`
        // asks the browser not to scroll to the caret, but the order still
        // matters — the caret is at the top of a note you may have been
        // reading the middle of, and anything that did scroll would undo the
        // line above. A draft that still needs a name is the exception: the
        // title has the focus there, which is the field that is actually
        // blocking the save.
        if (!needsNameRef.current) editorRef.current?.focus();
        return;
      }
      const el = readScrollRef.current;
      if (el) {
        const max = el.scrollHeight - el.clientHeight;
        if (max > 0) el.scrollTop = ratio * max;
      }
    });
    return () => cancelAnimationFrame(id);
    // Keyed on the mode alone. `needsName` is read through a ref because it
    // flips the moment a draft is named, and re-running this then would
    // re-apply a stale scroll ratio to a note the person is already in.
  }, [locked]);

  // Other names notes answer to (frontmatter `aliases`, lib/workspace/aliases.ts).
  // Read from the same workspace notes the home and the backlinks use, and
  // attached to a copy of the path list, so every link this view resolves —
  // the read view's, the editor's ⌘-click — knows them.
  const workspaceNotes = useWorkspaceNotes(owner, repo, branch, undefined, { refreshOnFocus: false });
  const aliasInfo = useMemo(() => {
    const notes = workspaceNotes.notes ?? [];
    return { map: aliasMap(notes), byPath: aliasesByPath(notes) };
  }, [workspaceNotes.notes]);
  // The workspace's tags, most used first, for the properties' tag box.
  // From the same notes, so asking costs nothing more.
  const workspaceTags = useMemo(
    () => collectTagCounts(workspaceNotes.notes ?? []).map((c) => c.tag),
    [workspaceNotes.notes],
  );
  const linkPaths = useMemo(
    () => registerAliases([...allPaths], aliasInfo.map),
    [allPaths, aliasInfo.map],
  );

  // Markdown note paths for `[[`/`@` link suggestions in the editor.
  const notePaths = useMemo(
    () => allPaths.filter((p) => /\.md$/i.test(p)),
    [allPaths],
  );
  // Re-read per note rather than once per mount: the list changes as you move
  // around the workspace, and this view stays mounted while you do. `path` is the
  // point of the dependency — it is what marks "we moved" — not an input.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recentPaths = useMemo(() => readRecentNotes(), [path]);

  // Read mode renders the live draft with the full Markdown pipeline
  // (react-markdown + GFM, wiki links/embeds resolved) so every element —
  // lists, quotes, images, task lists, etc. — renders, not just the blocks the
  // editor's live preview covers.
  const readRendered = useMemo(
    () => transformWikiSyntax(draft, { owner, repo, ref: branch, allPaths: linkPaths }),
    [draft, owner, repo, branch, linkPaths],
  );

  // `![[Note]]` embeds in the read view (components/note-embed.tsx): where
  // they read from, and how an embedded note is drawn — the same renderer,
  // without this note's own interactions (ticking, heading links).
  const embedScope = useMemo<NoteEmbedScope>(
    () => ({
      owner,
      repo,
      gitRef: branch,
      allPaths: linkPaths,
      chain: [path],
      render: (markdown: string) => (
        <MarkdownView content={markdown} disabledFeatures={disabledFeatures} />
      ),
    }),
    [owner, repo, branch, linkPaths, path, disabledFeatures],
  );

  // Page icon from frontmatter (`icon: 📝`), Notion-style. Derived from the
  // live draft so editing the frontmatter updates the icon without a reload.
  const icon = useMemo(() => noteIcon(draft), [draft]);
  // Number of frontmatter properties, for the edit toolbar's Properties toggle.
  const propCount = useMemo(() => parseFrontmatter(draft).fields.length, [draft]);
  // Picking an icon rewrites the note's frontmatter in-place; the draft change
  // flows to the editor and autosave like any other edit.
  const changeIcon = useCallback((next: string | null) => {
    setDraft((d) => setNoteIcon(d, next));
  }, []);

  // The note's colour, the other half of the same bargain: a value the notes
  // board reads, picked rather than typed. Written through the generic
  // frontmatter writer so it leaves every other line of the block alone.
  const color = useMemo(() => noteColor(draft), [draft]);
  const changeColor = useCallback((next: NoteColor | null) => {
    setDraft((d) => setFrontmatterKey(d, "color", next));
  }, []);

  // Single click in the read view only follows links — a stray tap shouldn't
  // drop you into editing. Internal links SPA-navigate; external open normally.
  function onReadClick(e: React.MouseEvent) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.button !== 0) return;
    const anchor =
      e.target instanceof Element ? e.target.closest("a[href]") : null;
    const href = anchor?.getAttribute("href");
    if (href && followSectionLink(href, anchor?.hasAttribute("data-heading-link") === true)) {
      e.preventDefault();
      return;
    }
    if (href && href.startsWith("/")) {
      e.preventDefault();
      router.push(href);
      return;
    }
    // A heading's link icon is out of sight until the heading is clicked:
    // the click shows it on that heading (and puts away any other), a click
    // anywhere else puts it away. Not when the click ended a text selection —
    // that was someone selecting the words, not asking for the link.
    if (anchor) return;
    if (!window.getSelection()?.isCollapsed) return;
    const root = e.currentTarget as HTMLElement;
    const heading =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>(":is(h1, h2, h3, h4, h5, h6)[id]")
        : null;
    const wasShown = heading?.hasAttribute("data-link-shown") ?? false;
    for (const el of root.querySelectorAll("[data-link-shown]")) el.removeAttribute("data-link-shown");
    if (heading && root.contains(heading) && !wasShown) heading.setAttribute("data-link-shown", "");
  }

  // Reading no longer has a gesture that starts editing. Double-click used to,
  // but double-clicking a word is how you select it, so reading and quoting a
  // note kept throwing the reader into the editor. Editing is entered
  // deliberately now: the header's toggle, or E.

  /**
   * A link to a section of *this* note — `#heading`, or this note's own
   * address with one on the end — handled here rather than navigated: true
   * when it was. A heading's own "#" mark (`copy`) also copies the section's
   * address, which is what it is there for.
   */
  function followSectionLink(href: string, copy = false): boolean {
    let fragment: string;
    if (href.startsWith("#")) {
      fragment = href;
    } else {
      const hash = href.indexOf("#");
      if (hash < 0 || !href.startsWith("/")) return false;
      const target = new URL(href, window.location.origin);
      if (target.pathname !== window.location.pathname) return false;
      fragment = href.slice(hash);
    }
    if (fragment.length < 2 || !jumpToSection(fragment)) return false;
    showSectionInUrl(fragment);
    if (copy) {
      const url = `${absoluteNoteUrl(window.location.origin, owner, repo, path)}${fragment}`;
      void writeClipboard(url).then((ok) => {
        toastCtx?.toast(
          ok ? "success" : "error",
          ok ? t("copy.section.done") : t("copy.failed"),
        );
      });
    }
    return true;
  }

  // Follow a link clicked in the editor: [[wikilinks]] resolve to a note,
  // [text](url) go to an internal route or open externally. A section — of
  // this note or another — goes to its heading.
  function followLink(link: { wiki?: string; url?: string }) {
    if (link.wiki) {
      const hash = link.wiki.indexOf("#");
      const notePart = (hash < 0 ? link.wiki : link.wiki.slice(0, hash)).trim();
      const section = hash < 0 ? "" : link.wiki.slice(hash + 1).trim();
      if (!notePart) {
        if (section && jumpToSection(section)) showSectionInUrl(`#${encodeURIComponent(section)}`);
        return;
      }
      const target = resolveNoteTarget(notePart, linkPaths);
      if (target) {
        router.push(
          `${buildHref(owner, repo, target)}${section ? `#${encodeURIComponent(section)}` : ""}`,
        );
      }
      return;
    }
    const url = link.url;
    if (!url) return;
    if (followSectionLink(url)) return;
    if (url.startsWith("/")) router.push(url);
    else if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener");
  }
  const followLinkRef = useRef(followLink);
  followLinkRef.current = followLink;

  // Right-click in the note's text, in either mode.
  const contextMenu = useNoteContextMenu({
    t,
    locked,
    readOnly,
    getView: () => editorRef.current?.getView() ?? null,
    followLink,
    wikiUrl: (wiki) => {
      const hash = wiki.indexOf("#");
      const name = hash < 0 ? wiki : wiki.slice(0, hash);
      const section = hash < 0 ? "" : wiki.slice(hash + 1);
      const target = name.trim() ? resolveNoteTarget(name.trim(), linkPaths) : path;
      if (!target) return null;
      const url = absoluteNoteUrl(window.location.origin, owner, repo, target);
      return section ? `${url}#${encodeURIComponent(section.trim())}` : url;
    },
    startEditing: () => toggleLockRef.current(),
  });

  // New notes open ready to type — ⌘N → focused empty editor, no extra click.
  // An unnamed folder draft instead focuses the inline title first (name, then
  // body), so the editor auto-focus is skipped in that case.
  useEffect(() => {
    if (!draftMode || needsName) return;
    const id = requestAnimationFrame(() => editorRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [draftMode, needsName]);

  // Turn a derived-or-typed note name into a full path in the draft's folder.
  function pathForName(name: string): string {
    const dir = path.includes("/")
      ? path.split("/").slice(0, -1).join("/")
      : "";
    const filename = name.toLowerCase().endsWith(".md") ? name : `${name}.md`;
    return dir ? `${dir}/${filename}` : filename;
  }

  function save() {
    if (needsName) {
      // The inline title names the note. Left blank, the name comes from
      // whichever source Settings → Files names — the body's first line, or the
      // date. Only when that yields nothing (an empty note under "first line")
      // do we ask via the prompt; the date always answers.
      const name = titleDraft.trim() || untitledNoteName(untitledName, draft);
      if (name) {
        void commitSave(pathForName(name));
        return;
      }
      setPendingName("");
      setNamePromptOpen(true);
      return;
    }
    // A pending inline-title edit rides along: same rule as beginLeave, so a
    // manual Save never silently drops an uncommitted rename.
    if (titleDirty) {
      void commitSave(pathForName(titleDraft.trim()));
      return;
    }
    // Otherwise this may be a quick-capture draft's very first save — the one
    // that creates it — so it is also where its name is decided, from the
    // body's first line. `saveTarget` leaves an existing note's path alone.
    const target = saveTarget({
      draftMode,
      inbox,
      fixedName,
      titleDirty,
      titleDraft,
      draft,
      path,
      pathForName,
    });
    if (target.derivedTitle) setTitleDraft(target.derivedTitle);
    void commitSave(target.path);
  }

  // What the workspace has to start from, and how to start from one. Both are
  // only ever used by a draft; an existing note has nothing to seed.
  const draftTemplates = useMemo(
    () => (draftMode ? templateChoices(allPaths) : []),
    [draftMode, allPaths],
  );

  function startFromTemplate(templatePath: string) {
    const params = new URLSearchParams();
    const folder = dirName(path);
    if (folder) params.set("folder", folder);
    params.set("template", templatePath);
    if (inbox) params.set("inbox", "1");
    // `replace`, not `push`: this is still the same new note, so Back should
    // leave the draft rather than step through the templates tried on the way.
    router.replace(`${workspaceRootHref(owner, repo)}/new?${params.toString()}`);
  }

  // Commit an inline-title edit. A folder draft applies its title at save time
  // (nothing to do on blur); an existing note renames when the title actually
  // changed — an empty or unchanged title just reverts to the filename.
  function commitTitle() {
    if (needsName) return;
    // A draft keeps its new title until it is saved: leaving the title field
    // is not a reason to create the note. Its first save is the Save button's
    // (or ⌘S), which takes the title with it (see `save`).
    if (draftMode) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === baseName(path)) {
      setTitleDraft(baseName(path));
      return;
    }
    // A rename made by leaving the title field is an automatic save, not the
    // reader's Save: it stays in the editor (`autosave`), rather than taking
    // "return to reading after a save" as if the button had been pressed.
    void commitSave(pathForName(trimmed), { autosave: true });
  }

  function cancelTitle() {
    setTitleDraft(needsName ? "" : baseName(path));
  }

  // The Save button is registered into the shared header slot via an effect that
  // deliberately omits `draft` from its deps (re-running it on every keystroke
  // would re-render the whole shell as you type). Without this ref the button's
  // onClick would close over the `draft` from whenever that effect last ran —
  // i.e. the moment `dirty` first flipped true — so anything typed or pasted
  // afterwards wouldn't be committed. Routing the click through a ref that's
  // refreshed each render keeps saves on the latest draft without widening deps.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  // ⌘S belongs to the note, wherever the focus happens to be.
  //
  // The editor's keymap and the title row take it already, and both
  // `preventDefault` — which is how this catch-all knows to stay out of their
  // way rather than saving twice. What it covers is everywhere else: the
  // margin you just clicked, the toolbar button that still holds focus, a note
  // opened in read mode. There the key reached the browser, whose answer is
  // "Save Page As…" — the one dialog a notes app must never produce.
  //
  // Only ⌘S. ⌘⏎ means "send this" inside a palette or a dialog, and a
  // window-wide handler would be taking it out of their hands.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      if (saveChord(e) !== "s") return;
      // Swallowed whether or not there is anything to save: the browser's
      // dialog is the wrong answer in every one of these cases.
      e.preventDefault();
      // A dialog on top is its own context — settings, the name prompt, the
      // palette. Committing the note behind it unasked would be a surprise.
      if (document.querySelector('[role="dialog"]')) return;
      if (readOnly || busy) return;
      // The same condition the Save button is enabled on: nothing to commit,
      // nothing to do.
      if (!dirty && !titleDirty && !needsName) return;
      saveRef.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readOnly, busy, dirty, titleDirty, needsName]);

  async function commitSave(
    targetPath: string,
    opts?: {
      overwriteRemote?: boolean;
      autosave?: boolean;
      keepalive?: boolean;
      /**
       * Save against this blob SHA instead of the one we have in state. Set by
       * conflict reconciliation, which has just read the remote and wants to
       * retry against what it actually found — still guarded, so a change that
       * lands in that gap is still caught.
       */
      expectedShaOverride?: string;
      /**
       * This save *is* the reconciliation retry. A second 409 means the remote
       * moved again while we were deciding, so ask instead of looping.
       */
      reconciled?: boolean;
    },
  ) {
    const isAutosave = opts?.autosave === true;
    const keepalive = opts?.keepalive === true;
    // Saving an existing note under its own name is optimistic: the note reads
    // as saved straight away — the buffer becomes the base, so nothing is
    // dirty, and a manual Save returns to reading at once — while the commit
    // goes out behind it. If it fails, the base goes back to what it was, so
    // the edits are unsaved again, the editor reopens, and the error says why.
    // Renaming is optimistic too: the note takes its new name at once — the
    // address, the tab's title, no spinner — while the rename goes out (the
    // file tree shows it moved already, lib/workspace/optimistic-tree.ts). If
    // it fails, the old name and address come back and the error says why.
    // Only creating still waits: until the server answers there is no note.
    const inPlace = !draftMode && targetPath === path;
    const renamingNow = !draftMode && targetPath !== path;
    if (inPlace && saveInFlightRef.current) {
      // One at a time, so each is guarded by the blob the last one made. A
      // manual Save asked for in the meantime keeps its manual-ness.
      resaveRef.current = { autosave: isAutosave && (resaveRef.current?.autosave ?? true) };
      return;
    }
    const priorBase = noteBaseRef.current;
    const savedText = draft;
    let relocked = false;
    setSaving(true);
    setSavingInPlace(inPlace || renamingNow);
    // The address the note had, to go back to if the rename is refused.
    const priorHref = renamingNow ? window.location.pathname + window.location.search : null;
    if (renamingNow) {
      // The address bar and the tab say the new name now. Not a navigation:
      // the note is not at the new path until the rename lands, so the route
      // moves there only then (handleSaveSuccess).
      const nextHref = noteHref(owner, repo, targetPath);
      window.history.replaceState(window.history.state, "", nextHref);
      headerSlot?.setTitle([...dirName(targetPath).split("/").filter(Boolean), baseName(targetPath)].join(" / "));
      if (!isAutosave && readAfterSave && !locked) {
        relockToReadRef.current();
        relocked = true;
      }
    }
    if (inPlace) {
      saveInFlightRef.current = true;
      setNoteBase({ ...priorBase, body: savedText });
      if (isAutosave) {
        setAutosaveState("saved");
      } else if (readAfterSave && !locked) {
        relockToReadRef.current();
        relocked = true;
      }
    } else if (isAutosave) {
      setAutosaveState("saving");
    }
    try {
      // Three cases: draft → single PUT, rename → rename endpoint, same path → single PUT
      const renaming = !draftMode && targetPath !== path;
      const defaultMsg =
        draftMode || renaming
          ? commitMessage(commitMessageFormat, { action: "Create", path: targetPath })
          : commitMessage(commitMessageFormat, { action: "Update", path });
      const message = commitMsg.trim() || defaultMsg;

      // Chain onto our own previous commit for this exact note. Autosaves do
      // it to coalesce, and a rename does it too: renaming a note you were
      // just editing should land at the same granularity as the body edits it
      // carries — one commit, not a body commit plus a rename commit beside
      // it. A manual Save is the exception: it is a deliberate checkpoint and
      // appends fresh (see handleSaveSuccess).
      const chainable = isAutosave || renaming;
      const parentCommitSha =
        chainable && autosaveChainRef.current?.path === path
          ? autosaveChainRef.current.commitSha
          : undefined;

      // From here on, a save aimed at the old path must not go out.
      if (renaming) renamedAwayRef.current = true;

      const apiCall = draftMode
        ? saveDraft({ owner, repo, path: targetPath, branch, content: draft, message, keepalive })
        : renaming
          ? renameNote({ owner, repo, branch, oldPath: path, newPath: targetPath, content: draft, message, keepalive, parentCommitSha })
          : updateNote({
            owner, repo, path, branch, content: draft, message,
            expectedSha: opts?.overwriteRemote
              ? undefined
              : (opts?.expectedShaOverride ?? effectiveSha),
            // The commit this buffer's text came from. Sent alongside the blob
            // SHA rather than instead of it: the blob catches the tight race,
            // this catches the slow one where our SHA is current and our words
            // are not. Dropped when the user has explicitly chosen to
            // overwrite, and on the reconciliation retry, which has just read
            // the remote and is guarding against what it found.
            baseCommitSha:
              opts?.overwriteRemote || opts?.expectedShaOverride
                ? undefined
                : base.commitSha,
            keepalive, parentCommitSha,
          });

      const data = await apiCall;
      saveInFlightRef.current = false;
      handleSaveSuccess(data, targetPath, renaming, isAutosave);
    } catch (e) {
      if (inPlace) {
        saveInFlightRef.current = false;
        resaveRef.current = null;
        // Back to what was actually saved — unless something else has moved
        // the base since, in which case that is the newer truth.
        setNoteBase((b) =>
          b.path === priorBase.path && b.body === savedText && b.blobSha === priorBase.blobSha
            ? priorBase
            : b,
        );
        if (relocked) setLocked(false);
      }
      if (renamingNow) {
        // Refused: back to the name and the address it had. The file tree
        // undoes its own move (optimistic-tree.ts).
        if (priorHref) window.history.replaceState(window.history.state, "", priorHref);
        setTitleDraft(baseName(path));
        renamedAwayRef.current = false;
        if (relocked) setLocked(false);
      }
      handleSaveError(e as SaveNoteError | Error, targetPath, isAutosave, opts?.reconciled === true);
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
      setSavingInPlace(false);
      const again = resaveRef.current;
      resaveRef.current = null;
      // After the render that records this save's blob, so the next one is
      // guarded by it.
      if (again) window.setTimeout(() => commitSaveRef.current(path, again), 0);
    }
  }
  const commitSaveRef = useRef(commitSave);
  useEffect(() => {
    commitSaveRef.current = commitSave;
  });

  function handleSaveSuccess(data: { sha?: string; updatedLinks?: number; commitSha?: string; queued?: boolean }, targetPath: string, renaming: boolean, isAutosave: boolean) {
    if (renaming) {
      const n = data.updatedLinks ?? 0;
      if (n > 0) {
        emitToast(
          "info",
          n === 1
            ? "Updated wiki links in 1 note"
            : `Updated wiki links in ${n} notes`,
        );
      }
    }

    setNeedsName(false);
    setNamePromptOpen(false);
    try { localStorage.removeItem(draftStorageKey); } catch {}
    const savedName = baseName(targetPath);

    if (!isAutosave) setCommitMsg("");
    // Every create and rename reports itself, autosaved or not: a note
    // appearing or changing its name is an event worth a line, however it was
    // set off. An explicit Save reports itself too. The one thing that does
    // not is an autosave of the body — that fires on every pause in typing,
    // and a toast each time would bury the ones that matter; the inline
    // status beside the note says "Saved" for those instead, and a failure
    // still raises a toast (handleSaveError).
    if (draftMode) {
      emitToast("success", `Created "${savedName}"`);
    } else if (renaming) {
      emitToast(
        "success",
        `Renamed "${baseName(path)}" to "${savedName}"`,
      );
    } else if (data.queued) {
      // No network: kept on this device (lib/workspace/outbox.ts). Said once
      // per note, autosave or not — this is the moment it stops being true
      // that saved means committed, and it should not go unnoticed.
      if (!isAutosave || !queuedNoticeShownRef.current) {
        emitToast("info", t("note.savedOnDevice"));
      }
      queuedNoticeShownRef.current = true;
    } else if (!isAutosave) {
      emitToast("success", `Saved "${savedName}"`);
    }

    if (draftMode || renaming) {
      // A draft's route is still the draft's until the navigation below
      // lands; from now on this view is the note it became (see `created`).
      if (routeDraft) setCreated({ from: routePath, to: targetPath });
      // The buffer we just committed is now the saved state — at the *new*
      // path. Recording it matters for more than the optimistic read: without
      // it `dirty` stays true, so the debounce keeps firing and lands an
      // autosave on the old path in the window before the route change
      // settles, which resurrects the file the rename just deleted and loses
      // the body edits the rename carried. It also covers GitHub's
      // eventually-consistent read the same way an in-place save does.
      setNoteBase({
        path: targetPath,
        body: draft,
        blobSha: typeof data.sha === "string" ? data.sha : undefined,
        commitSha: typeof data.commitSha === "string" ? data.commitSha : undefined,
      });
      // Keep the chain pointed at the note's new path so editing straight
      // after a rename keeps coalescing into the same commit instead of
      // trying to amend one that no longer describes this file.
      autosaveChainRef.current =
        typeof data.commitSha === "string"
          ? { path: targetPath, commitSha: data.commitSha }
          : null;
      // Staying in edit mode is what `?edit=1` is for. When this save is also
      // the way out, navigate without it rather than entering edit mode and
      // immediately relocking, which would flash the editor.
      router.replace(
        !isAutosave && readAfterSave
          ? noteHref(owner, repo, targetPath)
          : `${noteHref(owner, repo, targetPath)}?edit=1`,
      );
      // The sidebar reads the tree, which can still be the pre-save one; the
      // shell waits for it rather than leaving a new note missing from it —
      // re-reading the page until the tree has the note, so there is no
      // refresh to send here too. One sent now, while the navigation above is
      // still on its way, reloads the page being left (`/new`) instead; with
      // another save going out in the gap, it was the reload that won, and
      // the address stayed on the draft for good.
      workspaceWasWritten();
    } else {
      // Fold the saved text straight into the search index. Without this a
      // note stays stale in search until the next manifest check, which is a
      // strange thing to be wrong about when we are the ones who changed it.
      // Not a queued save, though: that text is not on GitHub yet, and filed
      // under the old blob's SHA it would outlive a send that ends up as a
      // copy. Offline reading takes queued text from the queue itself.
      if (!data.queued) updateIndexedNote(
        owner,
        repo,
        branch,
        path,
        draft,
        typeof data.sha === "string" ? data.sha : undefined,
      );
      // What we just committed is what the buffer is now based on — body,
      // blob and commit together, so the next save is guarded by this write
      // rather than by whatever a later refetch happens to report.
      setNoteBase({
        path,
        body: draft,
        blobSha: typeof data.sha === "string" ? data.sha : undefined,
        commitSha: typeof data.commitSha === "string" ? data.commitSha : undefined,
      });
      // Co-editing: the room hears of it, and the other tabs take it as their base.
      if (!data.queued && typeof data.sha === "string") {
        collab.reportCommitted({
          sha: data.sha,
          ...(typeof data.commitSha === "string" ? { commitSha: data.commitSha } : {}),
          ...(draft.length <= MAX_COMMITTED_TEXT ? { body: draft } : {}),
        });
      }
      // Chain future autosaves onto this commit — but only when this save was
      // itself an autosave. A manual Save is a deliberate checkpoint that must
      // stay its own permanent commit, so it clears the chain instead: the
      // next autosave (if any) starts fresh from here rather than amending the
      // checkpoint away.
      autosaveChainRef.current =
        isAutosave && typeof data.commitSha === "string"
          ? { path, commitSha: data.commitSha }
          : null;
      if (isAutosave) {
        setAutosaveState("saved");
        autosave.resetStatusAfter(() => setAutosaveState("idle"), 2000);
      } else {
        // Only after the write has actually landed: a save that failed leaves
        // you in the editor with your text, which is where you want to be.
        if (readAfterSave) relockToReadRef.current();
        // No router.refresh() here. Overwriting a note in place changes
        // nothing this page reads from the server: the file tree is the same,
        // read mode renders the live draft rather than the server's HTML, and
        // the blob and commit SHAs the next save is guarded by have just been
        // set above, straight from the write's own response.
        //
        // What a refresh did instead was re-run the layout and the page — the
        // tree, the note, its history — and then hand this component props
        // from reads GitHub only promises *eventually*, so the answer could be
        // the version from before the save. That is the race
        // lib/workspace/note-base.ts exists to arbitrate; not starting it is
        // better than winning it. A rename or a new note still refreshes,
        // below, because those do change the tree.
      }
    }
  }

  function handleSaveError(
    error: SaveNoteError | Error,
    targetPath: string,
    isAutosave: boolean,
    reconciled = false,
  ) {
    const apiError = error as SaveNoteError;
    // Whatever history this refusal came with, so if it ends in the dialog the
    // dialog can say what actually landed. Replaced rather than merged: a list
    // from an older conflict would be describing a different situation.
    setConflictCommits(apiError.commits ?? []);

    // Any failure means we're no longer sure what's on the branch — drop the
    // amend chain so the next autosave falls back to a normal, always-safe
    // commit instead of risking amending onto a stale/wrong base.
    autosaveChainRef.current = null;

    if (apiError.status === 401) {
      redirectToLoginExpired();
      return;
    }

    if (apiError.status === 409) {
      if (!draftMode && targetPath === path) {
        // Conflict on in-place update. A moved SHA is not by itself a reason
        // to interrupt — read the remote and find out whether anything we'd
        // overwrite actually says something different.
        if (reconciled) {
          if (isAutosave) setAutosaveState("error");
          setConflictOpen(true);
          return;
        }
        void reconcileConflict(isAutosave);
        return;
      }

      // Name collision while creating or renaming
      const msg = `A note named "${baseName(targetPath)}" already exists — choose a different name.`;
      emitToast("error", draftMode ? `Couldn't create the note: ${msg}` : `Couldn't rename the note: ${msg}`);
      if (isAutosave) setAutosaveState("error");
      return;
    }

    // Generic error
    const msg = error instanceof Error ? error.message : (apiError.error ?? `Save failed (${apiError.status})`);
    // A toast for autosaves as well: the inline status is easy to miss, and
    // an edit that silently did not land is the one outcome somebody must not
    // find out about later.
    emitToast("error", `Couldn't save "${baseName(targetPath)}": ${msg}`);
    if (isAutosave) setAutosaveState("error");
  }

  // GitHub rejected the save because the blob SHA we guarded with is no longer
  // the branch's. That is a statement about SHAs, not about words: an amended
  // commit, a write that left the body identical, a save from our own second
  // tab, and GitHub's eventually-consistent reads all move the SHA without
  // anyone having rewritten the note — and a dialog asking whether to
  // overwrite work that doesn't exist is pure noise. So read what's actually
  // on the remote and let the text decide. The dialog now only appears when
  // saving really would delete somebody else's sentences.
  async function reconcileConflict(isAutosave: boolean) {
    let remote: { content: string; sha?: string; commitSha?: string };
    try {
      remote = await apiReadFile(owner, repo, branch, path);
    } catch {
      // We couldn't find out what's out there, so we don't get to assume.
      if (isAutosave) setAutosaveState("error");
      setConflictOpen(true);
      return;
    }

    // Co-editing: the remote is a collaborator's commit of the shared
    // document, which this buffer contains. Save through on top of it.
    if (remote.sha && remote.sha === roomCommitRef.current()) {
      await commitSave(path, {
        autosave: isAutosave,
        expectedShaOverride: remote.sha,
        reconciled: true,
      });
      return;
    }

    const verdict = resolveConflict({
      remote: remote.content,
      base: effectiveRawBody,
      draft,
    });

    if (verdict === "ask") {
      if (isAutosave) setAutosaveState("error");
      setConflictOpen(true);
      return;
    }

    if (verdict === "settled") {
      // The remote already holds exactly what we were about to write — someone
      // (our own other tab, most likely) got there first with the same text.
      // Nothing to commit; adopt its SHA so the next edit saves guarded again.
      setNoteBase({ path, body: draft, blobSha: remote.sha, commitSha: remote.commitSha });
      if (isAutosave) {
        setAutosaveState("saved");
        autosave.resetStatusAfter(() => setAutosaveState("idle"), 2000);
      }
      return;
    }

    // The remote's text is still the text we started from. Save through —
    // against the SHA we just read, so this stays guarded and a change landing
    // in the meantime still gets the dialog. The retry commits the buffer as
    // of when the save fired, not any keystrokes typed during the read; those
    // leave the note dirty, so the next autosave picks them up.
    await commitSave(path, {
      autosave: isAutosave,
      overwriteRemote: remote.sha === undefined,
      expectedShaOverride: remote.sha,
      reconciled: true,
    });
  }

  // Conflict resolution: commit again without the SHA guard…
  function overwriteRemote() {
    setConflictOpen(false);
    void commitSave(path, { overwriteRemote: true });
  }

  // …or drop the local draft and reload the remote version.
  function reloadRemote() {
    setConflictOpen(false);
    // Take the remote version as the new base, buffer and all: the whole point
    // of this branch is that the local draft is being given up.
    setNoteBase({ path, body: rawBody, blobSha: sha, commitSha });
    setDraft(rawBody);
    setRemoteMoved(false);
    setAutosaveState("idle");
    router.refresh();
  }

  /**
   * Reload from the refresh offer, which is reachable while the buffer has
   * unsaved edits — so it throws work away, and is the one caller that has to
   * hand it back.
   *
   * No confirmation in front of it. A prompt here would interrupt the typing
   * the pill was careful not to interrupt, and it asks the question at the
   * worst moment: before the reader has seen what arrived. Pressing it shows
   * the other version and offers Undo, which is the same trade the rest of the
   * app makes for destructive actions — the delete flow runs and reports
   * rather than asking first (#504).
   *
   * The draft is also still in `localStorage` under this note's key, so even a
   * missed toast is not the only copy.
   */
  // For the toast above, which is raised before this is declared.
  const reloadRemoteFromOfferRef = useRef<() => void>(() => {});
  useEffect(() => {
    reloadRemoteFromOfferRef.current = reloadRemoteFromOffer;
  });
  function reloadRemoteFromOffer() {
    const givingUp = draftRef.current;
    reloadRemote();
    emitToast("info", t("note.remoteMoved.reloaded"), {
      action: {
        label: t("note.remoteMoved.undo"),
        onClick: () => {
          // Put the words back without touching the base: the version that
          // arrived is still the one the remote holds, so the buffer is dirty
          // against it again and the next save is guarded against it again —
          // which is exactly the state Undo should restore.
          setDraft(givingUp);
          setRemoteMoved(true);
        },
      },
    });
  }

  function submitName() {
    const raw = pendingName.trim();
    if (!raw) return;
    void commitSave(pathForName(raw));
  }

  const headerSlot = useHeaderSlot();
  // What the pill carries besides the note's own controls: the way back to
  // the home, and page search — find
  // a note by its name and go to it, the bottom sheet the shell opens for ⌘K.
  // Outside a workspace shell (the docs site renders notes without one) there
  // is nothing to search, so the row is empty. The graph is not on the row:
  // it lives in the "⋯" sheet, so the pill stays short at the bottom.
  const pillItems: ToolbarItem[] = headerSlot
    ? [
        ...(headerSlot.openHome
          ? [
              {
                id: "notes",
                icon: <HomeIcon />,
                label: t("home.title"),
                onSelect: headerSlot.openHome,
              },
            ]
          : []),
        {
          id: "search",
          icon: <SearchIcon />,
          label: t("shell.search"),
          onSelect: () => headerSlot.openSearch(),
        },
      ]
    : [];
  const pillMenuOnly: ToolbarItem[] = headerSlot?.openGraph
    ? [
        {
          id: "graph",
          icon: <GraphIcon />,
          label: t("graph.title"),
          onSelect: headerSlot.openGraph,
        },
      ]
    : [];
  // How many of them the pill has room for, and what has to fold into its own
  // menu instead. The row used to be three buttons and the width was a
  // constant; now the reader decides what is on it, so the number has to be
  // measured. Every button in this row is one size, so one of them plus the
  // room the row has in it is the whole calculation — no second, hidden copy
  // of the row to measure, the way the sidebar's needs (its buttons differ).
  const pillRoomRef = useRef<HTMLDivElement>(null);
  const [pillFits, setPillFits] = useState(Number.POSITIVE_INFINITY);
  // Measured again whenever the room changes size, not just on render: coming
  // back from writing, the room is still sliding open from the left-edge
  // square when `locked` flips, and a fit taken then folded half the row into
  // the menu for good.
  useBrowserLayoutEffect(() => {
    const room = pillRoomRef.current;
    if (!room || !locked) return;
    const measure = () => {
      const button = room.querySelector<HTMLElement>("button");
      if (!button) return;
      const pitch = button.offsetWidth + PILL_GAP;
      // How many buttons fit between the screen's edges without reaching the
      // FAB, rim and padding included; then two off for the new-note button
      // and the "⋯" at the end, which are always there and never fold.
      const slots = Math.floor(
        (room.clientWidth - PILL_FAB_ROOM - PILL_CHROME + PILL_GAP) / pitch,
      );
      setPillFits(Math.max(0, slots - 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    return () => observer.disconnect();
  }, [locked]);
  const pillOverflows = pillItems.length > pillFits;
  // What does not fit goes into the options sheet behind the "⋯", which is
  // always there and already counted in the fitting above.
  const pillInline = pillOverflows ? pillItems.slice(0, Math.max(0, pillFits)) : pillItems;
  const pillFolded = pillOverflows
    ? pillItems.filter((item) => !pillInline.includes(item))
    : [];

  // Pull-to-refresh at the top of the read view: the note is read again from
  // the server (a refresh of this page, which brings the newest version if
  // there is one — NoteView adopts it when nothing local is unsaved). It used
  // to be pull-to-search here; search is a button away now.
  const ptrContentRef = useRef<HTMLDivElement>(null);
  const ptrBadgeRef = useRef<HTMLDivElement>(null);
  const [refreshPending, startRefresh] = useTransition();
  const refreshDoneRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (refreshPending || !refreshDoneRef.current) return;
    refreshDoneRef.current();
    refreshDoneRef.current = null;
  }, [refreshPending]);
  const pullRefresh = useCallback(
    () =>
      new Promise<void>((resolve) => {
        refreshDoneRef.current = resolve;
        startRefresh(() => router.refresh());
        // A refresh that never reports back must not hold the note down.
        window.setTimeout(resolve, 6000);
      }),
    [router],
  );
  const ptr = usePullToRefresh(
    { scroller: readScrollRef, content: ptrContentRef, badge: ptrBadgeRef },
    pullRefresh,
    locked && !draftMode,
  );

  // Rubber-band bounce at the bottom of the read view only — the top is
  // pull-to-refresh's, just above.
  const {
    onTouchStart: onBounceStart,
    onTouchMove: onBounceMove,
    onTouchEnd: onBounceEnd,
    contentStyle: bounceStyle,
  } = useBottomEdgeBounce();

  // Scroll direction for everything that floats over the note: the mobile
  // bottom toolbar and FAB, and the desktop control cluster. Hides on scroll
  // down, shows on scroll up or near the top.
  const toolbarVisible = useHideOnScroll(activeScroller);
  const hasBottomToolbar = !readOnly && !needsName;
  useEffect(() => {
    headerSlot?.setContentToolbarPresent(hasBottomToolbar);
    return () => headerSlot?.setContentToolbarPresent(false);
  }, [headerSlot, hasBottomToolbar]);
  // Reported whether or not this note has a bottom toolbar. It used to be
  // gated on that, because the only things reading it were the two mobile
  // controls that move with the toolbar — but the desktop cluster hides on the
  // same signal now, and it is there on a read-only note and an unnamed draft
  // too, where `hasBottomToolbar` is false.
  useEffect(() => {
    headerSlot?.setContentToolbarVisible(toolbarVisible);
    return () => headerSlot?.setContentToolbarVisible(true);
  }, [headerSlot, toolbarVisible]);

  // The FAB, while a note is open: its read/edit switch. The thing you do to
  // the note in front of you goes under the thumb; "compose a new note" moves
  // into the pill, where the pen was. Like the pen before it, the icon shows
  // what pressing it does (pen = start writing, book = back to reading), and
  // it is tinted while editing.
  //
  // A new note that has not been written yet has nothing to read: its first
  // press is Save, which creates it. Once it exists the switch is back.
  const fabSaves = draftMode && !locked;
  useEffect(() => {
    if (readOnly) return;
    headerSlot?.setFabAction(
      fabSaves
        ? {
            icon: busy ? <SpinnerIcon /> : <FloppyDiskIcon />,
            label: busy ? t("note.saving") : t("note.saveNow"),
            onClick: () => saveRef.current(),
            disabled: busy,
            active: true,
          }
        : {
            icon: locked ? <PenIcon /> : <BookIcon />,
            label: locked ? t("note.toEdit") : t("note.toRead"),
            onClick: () => toggleLockRef.current(),
            active: !locked,
          },
    );
    return () => headerSlot?.setFabAction(null);
  }, [headerSlot, locked, readOnly, t, fabSaves, busy]);

  const dirSegments = useMemo(() => {
    if (!path || !path.includes("/")) return [] as string[];
    return path.split("/").slice(0, -1);
  }, [path]);

  // Trailing crumb: the note's own filename *with* its extension, so a file
  // (`todo.md`) reads distinctly from a folder crumb (`todo`) beside it.
  const fileLabel = useMemo(() => path.split("/").pop() ?? "", [path]);

  // Surface the note's path as the browser tab title ("breadcrumb"), joining
  // the directory segments and filename the way the old breadcrumb bar read.
  useEffect(() => {
    if (!headerSlot) return;
    if (!fileLabel) {
      headerSlot.setTitle(null);
      return () => headerSlot.setTitle(null);
    }
    headerSlot.setTitle([...dirSegments, fileLabel].join(" / "));
    return () => headerSlot.setTitle(null);
  }, [headerSlot, dirSegments, fileLabel]);

  useEffect(() => {
    if (!headerSlot) return;
    // The note's own controls, as data: the shell draws them with the same
    // component as the arranged row beside them (components/sidebar-toolbar.tsx)
    // rather than with markup written here, so the two rows cannot come to
    // look like two rows.
    //
    // A folder draft still needs an explicit name-and-save, so it shows
    // Cancel + Save. Every other note carries a Save too (re-added after #3
    // "remove the save button"): for a quick-capture draft it is the one that
    // creates the note, and for a saved note it forces a checkpoint instead of
    // waiting on the debounce.
    // Properties and the note's colour, while editing: the desktop's place
    // for them is here, with Save, where nothing ever lands on top of them.
    // The title row keeps them on a phone, which has no such cluster.
    const editTools: ToolbarItem[] =
      readOnly || locked
        ? []
        : [
            {
              id: "properties",
              icon: <PropertiesIcon />,
              label: propsOpen ? t("note.properties.close") : t("note.properties.open"),
              text: propCount > 0 ? String(propCount) : undefined,
              tone: propsOpen ? ("on" as const) : undefined,
              onSelect: () => setPropsOpen((v) => !v),
            },
            {
              id: "color",
              icon: <ColorSwatch color={color} />,
              label: t("note.color"),
              tone: colorMenuOpen ? ("on" as const) : undefined,
              onSelect: () => setColorMenuOpen((v) => !v),
            },
          ];
    headerSlot.setActions(
      readOnly
        ? [
            // Says a state rather than offering an action, which is what the
            // words are for; nothing happens when it is pressed.
            {
              id: "read-only",
              icon: <BookIcon />,
              text: t("note.readOnly"),
              label: t("note.readOnly.title"),
              disabled: true,
              onSelect: () => {},
            },
            {
              id: "more",
              icon: <MoreDotsIcon />,
              label: t("note.moreActions"),
              onSelect: () => setExportOpen(true),
            },
          ]
        : needsName
          ? [
              ...editTools,
              {
                id: "cancel",
                icon: <XIcon />,
                label: t("note.cancel"),
                // Red only when leaving would discard edits; cancelling a
                // clean note throws nothing away.
                tone: dirty ? ("danger" as const) : undefined,
                onSelect: requestCancel,
                disabled: saving,
              },
              {
                id: "save",
                icon: busy ? <SpinnerIcon /> : <FloppyDiskIcon />,
                label: busy ? t("note.saving") : t("note.save"),
                // Filled: for a draft this is the button that writes the note,
                // and nothing exists until it is pressed.
                tone: "primary" as const,
                disabled: busy || (!dirty && !needsName),
                onSelect: () => saveRef.current(),
              },
            ]
          : [
              ...editTools,
              // Autosave status is not here: a variable-width label
              // ("Saving…" ⇄ "Saved") shifted the buttons as it changed. It
              // is a toast (see the autosave effect).
              {
                id: "save",
                icon: busy ? <SpinnerIcon /> : <FloppyDiskIcon />,
                label: busy ? t("note.saving") : t("note.save"),
                disabled: busy || (!dirty && !titleDirty),
                onSelect: () => saveRef.current(),
              },
              // Last: everything else that can be done to the note — export,
              // its version history, a link to it — in the options sheet.
              {
                id: "more",
                icon: <MoreDotsIcon />,
                label: t("note.moreActions"),
                hint: null,
                onSelect: () => setExportOpen(true),
              },
              // No read/edit switch here: the FAB at the bottom right is that
              // switch on every screen size (see the FAB effect above), and a
              // second one up here only duplicated it.
            ],
    );
    return () => {
      headerSlot.setActions(null);
    };
    // Handlers are recreated each render but only referenced via closure; deps
    // cover the meaningful state. `t` is in here so the labels follow a
    // language change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headerSlot, busy, dirty, titleDirty, needsName, locked, readOnly, t, propsOpen, propCount, color, colorMenuOpen]);

  // The cluster's colour palette closes on a pick, Escape, a click anywhere
  // else, or leaving edit mode. A click on its own button is left to that
  // button, which toggles it — closing here first would only reopen it.
  useEffect(() => {
    if (!colorMenuOpen) return;
    const label = t("note.color");
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest("[data-note-color-menu]")) return;
      if (target.closest(`[aria-label="${CSS.escape(label)}"]`)) return;
      setColorMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setColorMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [colorMenuOpen, t]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* The note's colour, opened from the desktop cluster: hung under its
          right end, where the button is. Desktop only, as that cluster is. */}
      {colorMenuOpen && !locked && !readOnly && (
        <div
          data-note-color-menu
          className="fixed right-4 z-[56] hidden md:block"
          style={{ top: "calc(var(--wsd-top-inset) + 0.75rem + 2.25rem + 0.5rem)" }}
        >
          <ColorPalette
            color={color}
            label={t("note.color")}
            clearLabel={t("note.color.none")}
            onPick={(c) => {
              changeColor(c);
              setColorMenuOpen(false);
            }}
          />
        </div>
      )}
      {/* Commit message is only exposed for the draft that already asks you
          for a name. Everything else hides it — a quick-capture draft is
          created by its Save button too, but putting a git-flavoured field in
          front of that would reintroduce save-awareness (#3). Collapsed by
          default. */}
      {needsName && (
        <details className="group shrink-0 border-b border-zinc-100 bg-zinc-50/50 dark:border-zinc-800/50 dark:bg-zinc-900/30">
          <summary className="wsd-note-frame flex cursor-pointer list-none items-center gap-1.5 py-1.5 text-xs text-ink-quiet hover:text-ink-detail [&::-webkit-details-marker]:hidden">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3 w-3 shrink-0 transition-transform group-open:rotate-90"
              aria-hidden="true"
            >
              <polyline points="9 6 15 12 9 18" />
            </svg>
            <span className="shrink-0">{t("settings.commitMessage")}</span>
            {commitMsg.trim() && (
              <span className="min-w-0 truncate text-ink-muted group-open:hidden">
                — {commitMsg.trim()}
              </span>
            )}
          </summary>
          <div className="wsd-note-frame pb-2">
            <input
              id="note-commit-msg"
              type="text"
              aria-label={t("settings.commitMessage")}
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              placeholder={
                needsName
                  ? commitMessage(commitMessageFormat, {
                      action: "Create",
                      path: "<note name>.md",
                    })
                  : commitMessage(commitMessageFormat, {
                      action: draftMode ? "Create" : "Update",
                      path,
                    })
              }
              className="w-full rounded-md border border-line bg-white/70 px-2 py-1 text-xs text-ink-detail outline-none placeholder:text-ink-quiet focus:border-blue-400 dark:bg-zinc-900/50"
            />
          </div>
        </details>
      )}

      {locked ? (
        <NoteReadPane
          owner={owner}
          repo={repo}
          branch={branch}
          t={t}
          headerSlotCtx={headerSlotCtx}
          readOnly={readOnly}
          disabledFeatures={disabledFeatures}
          path={path}
          draftMode={draftMode}
          titleDraft={titleDraft}
          setTitleDraft={setTitleDraft}
          readScrollRef={readScrollRef}
          readScrollEl={readScrollEl}
          commentAuthor={commentAuthor}
          collaborators={collaborators}
          toggleTask={toggleTask}
          linkPaths={linkPaths}
          readRendered={readRendered}
          embedScope={embedScope}
          icon={icon}
          changeIcon={changeIcon}
          onReadClick={onReadClick}
          onContextMenu={contextMenu.onContextMenu}
          commitTitle={commitTitle}
          cancelTitle={cancelTitle}
          ptrContentRef={ptrContentRef}
          ptrBadgeRef={ptrBadgeRef}
          ptr={ptr}
          onBounceStart={onBounceStart}
          onBounceMove={onBounceMove}
          onBounceEnd={onBounceEnd}
          bounceStyle={bounceStyle}
          draft={draft}
          setDraft={setDraft}
          propsOpen={propsOpen}
          setPropsOpen={setPropsOpen}
          workspaceTags={workspaceTags}
        />
      ) : (
        <NoteEditPane
          owner={owner}
          repo={repo}
          t={t}
          onContextMenu={contextMenu.onContextMenu}
          headerSlotCtx={headerSlotCtx}
          readOnly={readOnly}
          disabledFeatures={disabledFeatures}
          searchSort={searchSort}
          path={path}
          draftMode={draftMode}
          draft={draft}
          setDraft={setDraft}
          titleDraft={titleDraft}
          setTitleDraft={setTitleDraft}
          locked={locked}
          editScrollRef={editScrollRef}
          needsName={needsName}
          propsOpen={propsOpen}
          setPropsOpen={setPropsOpen}
          imagePicker={imagePicker}
          collaborators={collaborators}
          collab={collab}
          editorRef={editorRef}
          titleInputRef={titleInputRef}
          imageInputRef={imageInputRef}
          attachImages={attachImages}
          relockToReadRef={relockToReadRef}
          aliasInfo={aliasInfo}
          linkPaths={linkPaths}
          notePaths={notePaths}
          recentPaths={recentPaths}
          icon={icon}
          propCount={propCount}
          workspaceTags={workspaceTags}
          changeIcon={changeIcon}
          color={color}
          changeColor={changeColor}
          followLinkRef={followLinkRef}
          draftTemplates={draftTemplates}
          startFromTemplate={startFromTemplate}
          commitTitle={commitTitle}
          cancelTitle={cancelTitle}
          saveRef={saveRef}
          toolbarVisible={toolbarVisible}
          hasBottomToolbar={hasBottomToolbar}
        />
      )}

      <NoteMobileBar
        t={t}
        readOnly={readOnly}
        busy={busy}
        locked={locked}
        needsName={needsName}
        dirty={dirty}
        titleDirty={titleDirty}
        setExportOpen={setExportOpen}
        saveRef={saveRef}
        headerSlot={headerSlot}
        pillRoomRef={pillRoomRef}
        pillInline={pillInline}
        toolbarVisible={toolbarVisible}
      />

      {contextMenu.menu}

      {printOpen && (
        <PrintOptionsDialog onClose={() => setPrintOpen(false)} onPrint={printWith} />
      )}

      <NoteOptionsSheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        name={baseName(path).replace(/\.md$/i, "")}
        path={path}
        owner={owner}
        repo={repo}
        branch={branch}
        hasHistory={!draftMode && capabilitiesFor(owner, repo).commitHistory}
        githubUrl={backendFor(owner, repo).webUrl(owner, repo, branch, path)}
        folded={pillFolded}
        navigate={pillMenuOnly}
        historyLayout={headerSlot?.historyLayout ?? "vertical"}
        onHistoryLayoutChange={(layout) => headerSlot?.setHistoryLayout(layout)}
        onExportMarkdown={exportMarkdown}
        onExportPdf={exportPdf}
        onCopy={copyReference}
        onRestore={restoreVersion}
        currentText={draft}
        onRestorePart={restorePart}
        canPublish={!draftMode && !readOnly && capabilitiesFor(owner, repo).sharing}
        commentAuthor={draftMode ? null : commentAuthor}
        canComment={!readOnly}
        dirty={dirty}
      />

      {namePromptOpen && (
        <NamePrompt
          value={pendingName}
          saving={saving}
          onChange={setPendingName}
          onSubmit={submitName}
          onCancel={() => setNamePromptOpen(false)}
        />
      )}

      {discardPrompt && (
        <DiscardPrompt
          onDiscard={confirmDiscard}
          onKeepEditing={() => setDiscardPrompt(null)}
        />
      )}

      {conflictOpen && (
        <ConflictPrompt
          saving={saving}
          commits={conflictCommits}
          onKeepEditing={() => setConflictOpen(false)}
          onReloadRemote={reloadRemote}
          onOverwrite={overwriteRemote}
        />
      )}

      {pendingRestore && (
        <DraftRestorePrompt
          onRestore={() => {
            restorePendingRef.current = false;
            setDraft(pendingRestore);
            setPendingRestore(null);
          }}
          onDiscard={() => {
            restorePendingRef.current = false;
            try { localStorage.removeItem(draftStorageKey); } catch {}
            setPendingRestore(null);
          }}
        />
      )}

    </div>
  );
}

// Finds the rendered block whose source line is the closest at-or-before
// `line`, so a search hit on a line with no block of its own (e.g. inside a
// paragraph) still scrolls to the right place.
