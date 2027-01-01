"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { BRAND, storageKey } from "@/lib/branding";

// useLayoutEffect runs synchronously before the browser paints, preventing
// a flash of light mode even if React hydration temporarily removes the dark class.
const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

import { CommandPalette } from "@/components/command-palette";
import { ProfileSwitcher } from "@/components/profile-switcher";
import { type TreeControls } from "@/components/file-tree";
import { RepositoriesTree, type RepoRow } from "@/components/repositories-tree";
import { ExpandCollapseIcon, FolderPlusIcon, PlusIcon } from "@/components/file-tree-icons";
import { PropertiesIcon } from "@/components/note-view-icons";
import type { PropertyKeySpec } from "@/lib/markdown/meta-keys";
import { GraphScreen } from "@/components/graph/graph-screen";
import { TypesScreen } from "@/components/types-screen";
import { ProtocolsScreen } from "@/components/protocols/protocols-screen";
import { HomeScreen } from "@/components/home/home-screen";
import { useLocalBackendInfo } from "@/components/use-local-backend";
import { loadableUrl } from "@/lib/workspace/local-media";
import { isFontValue } from "@/lib/workspace/font-catalog";
import {
  FONTS_DIR,
  MAX_FONT_BYTES,
  fontBytesMatch,
  fontFileName,
  workspaceFontNames,
  workspaceFontsCss,
} from "@/lib/workspace/workspace-fonts";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import type { SaveState, SettingsCategory, User } from "@/components/settings/settings-meta";
import { NotePanes } from "@/components/note-panes";
import { PaneBridge } from "@/components/pane-bridge";
import { PluginProvider } from "@/components/plugins";
import { ReminderScheduler } from "@/components/reminder-scheduler";
import { SEARCH_SORT_VALUES } from "@/components/settings/options";
import { SidebarAccountMenu } from "@/components/sidebar-account-menu";
import { SidebarToolbar } from "@/components/sidebar-toolbar";
import { SidebarEdgeTab } from "@/components/sidebar-edge-tab";
import { watchWrites as watchHomeWrites } from "@/components/home/use-home-data";
import { serializeCanvas } from "@/lib/canvas/json-canvas";
import { collectFiles } from "@/lib/workspace/tree-utils";
import { saveDraft } from "@/lib/workspace/save-note";
import { usePullToDismiss } from "@/components/use-pull-to-dismiss";
import { useGitlabBackup } from "@/components/use-gitlab-backup";
import { useRefreshOnFocus } from "@/components/use-refresh-on-focus";
import { markWorkspaceReady } from "@/components/cached-workspace-overlay";
import { paneHost, paneOf, reloadPanes } from "@/lib/workspace/pane-window";
import { markdownPaths, writeLastView } from "@/lib/workspace/last-view";
import { useBottomEdgeBounce } from "@/components/use-edge-bounce";
import { useSidebarResize } from "@/components/use-sidebar-resize";
import { useDrawerDrag } from "@/components/use-drawer-drag";
import { useNoteSwipeBack } from "@/components/use-note-swipe-back";
import { useSwipeBack } from "@/components/use-swipe-back";
import { useWorkspaceShortcuts } from "@/components/use-workspace-shortcuts";
import { useWorkspaceTheme } from "@/components/use-workspace-theme";
import { useCustomThemes } from "@/components/use-custom-themes";
import { customThemesFromPaths } from "@/lib/workspace/custom-theme";
import { ensureSearchIndex } from "@/lib/workspace/search-index";
import {
  applyTreeChanges,
  isReflected,
  subscribeTreeChanges,
  treePaths,
  type PendingChange,
} from "@/lib/workspace/optimistic-tree";
import { useOutboxFlush } from "@/components/use-outbox-flush";
import { useExclusiveOverlay } from "@/components/use-exclusive-overlay";
import { useToast } from "@/components/toast";
import { ImagePreviewProvider } from "@/components/image-preview";
import { PopupMenu } from "@/components/popup-menu";
import {
  WALLPAPER_DIR,
  clampVeil,
  wallpaperNames,
  wallpaperPath,
} from "@/lib/workspace/background";
import { fileToBase64 } from "@/lib/workspace/drop-upload";
import { UrlImportDialog } from "@/components/url-import-dialog";
import {
  ChevronLeftIcon,
  DocumentIcon,
  FabPlusIcon,
  FilePlusIcon,
  CanvasIcon,
  FilesIcon,
  CalendarIcon,
  FolderWorkspaceIcon,
  GlobeIcon,
  FlaskIcon,
  PluginIcon,
  TypesIcon,
  ProtocolIcon,
  KeyboardIcon,
  RequestIcon,
  GraphIcon,
  HomeIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
} from "@/components/workspace-icons";
import {
  HeaderSlotContext,
  type FabAction,
  type HeaderSlotContextValue,
} from "@/components/header-slot-context";
import type { ToolbarItem } from "@/components/toolbar-items-context";
import { HandledOperationError, type OperationOptions } from "@/components/workspace-operations";
import type {
  FolderIconStyle,
  HistoryLayout,
  HtmlBlocks,
  NoteFont,
  SearchSort,
  ThemeOption,
  UntitledNameSource,
} from "@/lib/workspace/settings-types";
import { betaSettingsVisible, tap } from "@/lib/workspace/dev-unlock";
import {
  awaitTreeChange,
  awaitedTree,
  onWorkspaceWritten,
  stopAwaitingTree,
  workspaceWasWritten,
  wroteWithin,
} from "@/lib/workspace/tree-settle";
import {
  parseAutosaveDelayMs,
  DEFAULT_SETTINGS,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  NOTE_LINE_HEIGHT_MAX,
  NOTE_LINE_HEIGHT_MIN,
  CODE_LINE_HEIGHT_MAX,
  CODE_LINE_HEIGHT_MIN,
  NOTE_WIDTH_MAX,
  NOTE_WIDTH_MIN,
  type BaseColorScheme,
  type AppSettings,
} from "@/lib/axisnote/settings-schema";
import { I18nProvider, type Translate } from "@/components/i18n";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  browserLanguages,
  resolveLocale,
  translate,
  VALID_LANGUAGES,
  type Language,
} from "@/lib/i18n/locale";
import { writeLastWorkspace } from "@/lib/workspace/last-workspace";
import {
  DEFAULT_FOLDERS,
  folderPaths,
  normalizeFolder,
  resolveFolder,
  type NoteFolders,
} from "@/lib/workspace/folders";
import { blobPaths } from "@/lib/workspace/import-url";
import { templateChoices } from "@/lib/workspace/templates";
import { dailyNoteAction } from "@/lib/workspace/daily-note";
import { backendFor, capabilitiesFor } from "@/lib/workspace/backend";
import { apiSaveWorkspaceSettings, apiUploadAsset, BatchApiError } from "@/lib/workspace/file-api";
import { useWorkspaceEvent } from "@/lib/workspace/events";
import {
  graphHref,
  typesHref,
  protocolsHref,
  noteHref,
  notePathFromHref,
  workspaceRootHref,
} from "@/lib/workspace/workspace-ref";
import {
  applyCodeFont,
  applyInterfaceFont,
  applyNoteFont,
  applyNoteFontSize,
  applyNoteLineHeight,
  applyCodeLineHeight,
  applyLanguage,
  applyBackgroundPhoto,
  applyNoteWidth,
  resolveWorkspaceSynced,
} from "@/lib/workspace/settings-sync";
import type { TreeNode } from "@/lib/workspace/tree";
import {
  DEFAULT_KEYBINDINGS,
  parseKeybindings,
  type KeybindingActionId,
  type AppKeybindings,
} from "@/lib/axisnote/keybindings";

/** How long a landed write is kept over a server tree that does not show it. */
const PENDING_TREE_TTL_MS = 30_000;

// The sidebar hosts VS Code-style views. "search" is the workspace-wide Search
// view (⌘⇧F); it's transient (never persisted as the restored tab).

/**
 * Opening a note from the notes board: the content pane grows out of the card
 * that was tapped instead of swapping for it.
 *
 * Why this is a Web Animations call on the pane and not a view transition:
 * a view transition replaces the whole pane's old picture with its new one,
 * and what this wants to animate is one card growing into the page it opens.
 * The directional slide between pages is a view transition, and lives in
 * components/nav-transition.tsx.
 *
 * Animating the pane rather than its contents has a second advantage that is
 * the whole reason the wait reads as an opening: the note route suspends into
 * its own skeleton first, so the pane's child is replaced mid-flight. The
 * animation is on the parent, so it carries straight through that swap — one
 * continuous expansion, not a card opening into a skeleton that then jumps.
 */
function useOpenFromCard(pathname: string) {
  const paneRef = useRef<HTMLDivElement | null>(null);
  // Set on the click, read on the navigation it causes — and cleared there, so
  // an opening that never happened cannot animate a later arrival.
  const fromRef = useRef<{ x: number; y: number } | null>(null);

  // Converted here, in the click's own tick, while the board is still laid out
  // and the pane still has the box the card was measured against. By the time
  // the effect below runs, the pane holds the note's skeleton instead.
  useWorkspaceEvent(
    "note-open",
    useCallback((point: { x: number; y: number }) => {
      const pane = paneRef.current;
      if (!pane) return;
      const box = pane.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const pct = (v: number) => Math.min(100, Math.max(0, v));
      fromRef.current = {
        x: pct(((point.x - box.left) / box.width) * 100),
        y: pct(((point.y - box.top) / box.height) * 100),
      };
    }, []),
  );

  useEffect(() => {
    const from = fromRef.current;
    fromRef.current = null;
    const pane = paneRef.current;
    if (!from || !pane) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Set before the animation starts, or its first composited frame pivots on
    // the middle of the pane rather than on the card.
    pane.style.transformOrigin = `${from.x}% ${from.y}%`;
    const animation = pane.animate(
      // Starting at 0.55 rather than 0, and at 0.92 rather than smaller: the
      // board unmounts the instant the navigation commits, so a first frame at
      // opacity 0 is a flash of bare background. Beginning part-way up means
      // the note is legible for the whole of the expansion, which is what makes
      // it read as the card opening rather than as a page fading in.
      [
        { opacity: 0.55, transform: "scale(0.92)" },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: 320,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        // Not `both`: a filled `transform: none` still computes to an identity
        // matrix, and this pane is an ancestor of every piece of glass in the
        // note view — an ancestor transform is what cancels backdrop-filter.
        fill: "none",
      },
    );
    animation.finished
      .catch(() => {})
      .finally(() => {
        pane.style.transformOrigin = "";
      });
    return () => animation.cancel();
  }, [pathname]);

  return paneRef;
}

// Tailwind's `md` breakpoint — the sidebar is statically docked at and above it.
function isDesktop() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 768px)").matches
  );
}

const BUILTIN_THEME: ThemeOption = { value: "default", label: "Default" };

// Drives the inline status under the settings panel as changes auto-save.
// How long the settings dialog is kept mounted after it is dismissed, so its
// exit animation can play. Must cover the longest of the .wsd-*-out animations
// in globals.css.
const SETTINGS_ANIM_MS = 290;

const SETTINGS_CATEGORIES: {
  key: SettingsCategory;
  labelKey: MessageKey;
  icon: ReactNode;
}[] = [
  // First, and a gear like every other settings screen puts there: the
  // things that are about the app itself rather than about how it looks or
  // what it does with files.
  { key: "general", labelKey: "settings.category.general", icon: <SettingsIcon /> },
  { key: "appearance", labelKey: "settings.category.appearance", icon: <SunIcon /> },
  {
    key: "font",
    labelKey: "settings.category.font",
    icon: <span className="text-[11px] font-semibold leading-none">Aa</span>,
  },
  { key: "editing", labelKey: "settings.category.editing", icon: <DocumentIcon /> },
  { key: "notes", labelKey: "settings.category.notes", icon: <FilePlusIcon /> },
  { key: "folders", labelKey: "settings.category.folders", icon: <FolderWorkspaceIcon /> },
  { key: "files", labelKey: "settings.category.files", icon: <FilesIcon /> },
  { key: "sharing", labelKey: "settings.category.sharing", icon: <GlobeIcon /> },
  { key: "home", labelKey: "settings.category.home", icon: <HomeIcon /> },
  { key: "properties", labelKey: "settings.category.properties", icon: <PropertiesIcon /> },
  { key: "beta", labelKey: "settings.category.beta", icon: <FlaskIcon /> },
  { key: "plugins", labelKey: "settings.category.plugins", icon: <PluginIcon /> },
  { key: "shortcuts", labelKey: "shell.shortcuts", icon: <KeyboardIcon /> },
  // Last, as Navy keeps it: how to use the app, and a way to say what it is
  // missing.
  { key: "help", labelKey: "settings.category.help", icon: <RequestIcon /> },
];

// The rows in the settings rail that are not categories — shortcuts, signing
// out, the terms. Quieter than a category and never carrying the selected
// styling, because none of them selects anything: they do the thing, or leave.
// One constant so the three stay one kind of row.
// Where the unlock is remembered. Per-device on purpose: it is a property of
// "this person pokes at things on this machine", not of the workspace, and
// syncing it would carry the beta settings onto a phone nobody unlocked.
const DEV_UNLOCK_KEY = storageKey("devUnlocked");

// How long to keep asking after a write whose tree has not come back yet.
// GitHub serves the git data API from replicas, so a read of
// `git/trees/<branch>` taken right after a commit can still answer with the
// tree from before it. One refresh then lands on the old tree and stops, and
// the sidebar sits there wrong until something else happens to refresh it — a
// focus change, a pull, the Refresh action. Which is what "the tree lags" is.
// Backing off rather than hammering: a replica usually catches up in well
// under a second, and these five tries cover about eight and a half before
// giving up. Only a write starts the chain, and only a tree that has not
// moved continues it, so a workspace nobody is editing costs nothing.
const TREE_SETTLE_DELAYS_MS = [300, 600, 1200, 2400, 4000];

/** How long a wait may be resumed for across a remount, start to finish. */
const TREE_SETTLE_BUDGET_MS = TREE_SETTLE_DELAYS_MS.reduce((a, b) => a + b, 0);

type Props = {
  /**
   * The browser's languages as the server saw them (`Accept-Language`). With
   * the language on "auto", the shell's language is worked out from these on
   * the server and in the browser alike, so both draw the same words. Read
   * from `navigator` instead, the server — which has none — drew English and a
   * Japanese browser then redrew it, a hydration mismatch on every page.
   */
  acceptLanguages?: readonly string[];
  nodes: TreeNode[];
  /**
   * The sha of the tree these nodes were built from, or null when the tree
   * could not be read. It changes whenever anything in the workspace changes —
   * a blob's sha is part of it — so it is how the shell tells a refresh that
   * brought the write back from one that did not.
   */
  treeSha: string | null;
  /**
   * The repository is so large that even reading its tree folder by folder
   * stopped short (lib/github/tree.ts, #887): some files are missing from the
   * list, and the sidebar says so.
   */
  treeIncomplete?: boolean;
  owner: string;
  repo: string;
  gitRef: string;
  children: React.ReactNode;
  user?: User;
  /** CSS themes discovered under `.axisnote/themes` (excludes "default"). */
  themes: ThemeOption[];
  /**
   * The workspace's committed settings, straight from `.workspace-md/settings.json`
   * (via `loadWorkspaceAppSettings`). These are the *defaults*: each one
   * seeds a piece of state that the device's own localStorage may then override
   * — see `resolveWorkspaceSynced`.
   *
   * One object rather than twenty `defaultXxx` props. The old shape meant the
   * layout unpacked the settings only for this component to repack them, so
   * adding a setting meant editing a prop type, a destructure, and a call site
   * that were all saying the same thing (#469).
   */
  settings?: AppSettings;
  /** Slug applied when the user hasn't picked a theme (from appearance.json). */
  defaultThemeSlug: string;
  /** Base color scheme from the workspace's appearance.json ("auto"|"light"|"dark"). */
  defaultBaseColorScheme?: BaseColorScheme;
  /** Keyboard shortcuts from the workspace's keybindings.json. */
  defaultKeybindings?: AppKeybindings;
  /**
   * Every repository the user can open, shown as top-level directories in the
   * sidebar (replaces the separate Repositories page). The one in the URL is
   * expanded with the editable tree; the rest lazy-load a browsable tree.
   *
   * A promise, not a list: the workspace needs two GitHub round trips to answer
   * "which other repos are there", and nothing in the first paint depends on
   * the answer. The server starts the reads and streams the result in, so the
   * shell renders with the current repo — the one the user asked for — and the
   * siblings appear a moment later. An empty list is the same fallback as
   * before (the server resolves to one when GitHub can't be read).
   */
  reposPromise?: Promise<RepoRow[]>;
  /**
   * True when the user opened a public, opted-in workspace without write access
   * (see resolveRepoAccess). Drives the read-only UX — creation/edit
   * affordances are hidden. The real guard is server-side; this is presentation.
   */
  readOnly?: boolean;
  /** GitHub repo visibility, for the owner's "public read-only" setting UI. */
  repoPrivate?: boolean;
  /**
   * Drawn by the offline reader (components/offline-workspace.tsx) from what
   * this device holds, with no server behind it. It sends its own queued
   * edits, and reloads into the real workspace once it can.
   */
  offline?: boolean;
};

// Toasts come from the root layout's provider (app/layout.tsx), shared with
// every page outside a workspace too.
export function WorkspaceShell(props: Props) {
  return <WorkspaceShellInner {...props} />;
}

function WorkspaceShellInner({
  acceptLanguages,
  nodes: serverNodes,
  treeSha,
  treeIncomplete = false,
  owner,
  repo,
  gitRef,
  children,
  user,
  themes,
  settings = DEFAULT_SETTINGS,
  defaultThemeSlug,
  defaultBaseColorScheme = "auto",
  defaultKeybindings = DEFAULT_KEYBINDINGS,
  reposPromise,
  readOnly = false,
  repoPrivate = false,
  offline = false,
}: Props) {
  // The tree as it is about to be: the server's, with every write that is
  // still on its way laid over it (lib/workspace/optimistic-tree.ts). A
  // create, rename, move or delete shows the moment it is asked for. A change
  // that failed is dropped at once, so the tree goes back; one that landed is
  // kept until the server's tree shows it too (a read straight after a commit
  // can still answer with the tree from before it), or for half a minute.
  const [pendingTree, setPendingTree] = useState<
    { change: PendingChange; landedAt: number | null }[]
  >([]);
  useEffect(
    () =>
      subscribeTreeChanges({
        begin: (change) => {
          if (change.owner !== owner || change.repo !== repo) return;
          setPendingTree((list) => [...list, { change, landedAt: null }]);
        },
        landed: (id) =>
          setPendingTree((list) =>
            list.map((e) => (e.change.id === id ? { ...e, landedAt: Date.now() } : e)),
          ),
        failed: (id) => setPendingTree((list) => list.filter((e) => e.change.id !== id)),
      }),
    [owner, repo],
  );
  const [seenServerNodes, setSeenServerNodes] = useState(serverNodes);
  if (seenServerNodes !== serverNodes) {
    setSeenServerNodes(serverNodes);
    if (pendingTree.some((e) => e.landedAt !== null && isReflected(serverNodes, e.change.changes))) {
      setPendingTree((list) =>
        list.filter((e) => e.landedAt === null || !isReflected(serverNodes, e.change.changes)),
      );
    }
  }
  const hasLanded = pendingTree.some((e) => e.landedAt !== null);
  useEffect(() => {
    if (!hasLanded) return;
    const timer = window.setTimeout(() => {
      const cutoff = Date.now() - PENDING_TREE_TTL_MS;
      setPendingTree((list) => list.filter((e) => e.landedAt === null || e.landedAt > cutoff));
    }, PENDING_TREE_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [hasLanded, pendingTree]);
  const nodes = useMemo(() => {
    // Landed changes look settled; only the ones still in flight are drawn
    // as on their way.
    const landed = pendingTree.filter((e) => e.landedAt !== null).flatMap((e) => e.change.changes);
    const inFlight = pendingTree.filter((e) => e.landedAt === null).flatMap((e) => e.change.changes);
    return applyTreeChanges(applyTreeChanges(serverNodes, landed, { mark: false }), inFlight);
  }, [serverNodes, pendingTree]);

  // Resolved into state rather than read with `use()`: `use()` here would
  // suspend this component, which is the whole shell, and put the wait back
  // where it was. The two consumers (the sidebar's repository list and the
  // ⌘⇧M switcher) already render an empty list as "just this repo".
  const [repos, setRepos] = useState<RepoRow[]>([]);
  useEffect(() => {
    if (!reposPromise) return;
    let live = true;
    reposPromise.then((rows) => {
      if (live) setRepos(rows);
    });
    return () => {
      live = false;
    };
  }, [reposPromise]);

  // Every file in the vault, for what is looked up by path (custom themes).
  const treeFilePaths = useMemo(() => treePaths(nodes), [nodes]);
  // The vault's own themes, made on the theme page (`.workspace-md/themes`).
  const customThemeRefs = useMemo(() => customThemesFromPaths(treeFilePaths), [treeFilePaths]);
  // "default" first, then the themes discovered under `.axisnote/themes`,
  // then the vault's own.
  const cssThemeOptions = useMemo<ThemeOption[]>(
    () => [
      BUILTIN_THEME,
      ...themes,
      ...customThemeRefs.map((r) => ({ value: r.slug, label: r.label })),
    ],
    [themes, customThemeRefs],
  );
  const themeSlugs = useMemo(
    () => [...themes.map((t) => t.value), ...customThemeRefs.map((r) => r.slug)],
    [themes, customThemeRefs],
  );
  const router = useRouter();
  const toastCtx = useToast();
  const [pending, startTransition] = useTransition();
  // Soft-refresh of the file tree: re-runs the server layout (re-fetching the
  // tree) without a full page reload, so client state (open folders, tabs) is
  // kept. `treeRefreshing` drives the button's spinner.
  // The committed settings, unpacked under the names the rest of this component
  // already uses. Aliasing here rather than renaming ~70 usages keeps the prop
  // change to the interface, which is what was coupled: the layout no longer
  // has to take the settings object apart just to hand the pieces back.
  const {
    betaFeatures: betaDefault,
    showDotDirs: defaultShowDotDirs,
    showClaudeMd: defaultShowClaudeMd,
    showImages: defaultShowImages,
    showHtml: defaultShowHtml,
    searchSort: defaultSearchSort,
    language: defaultLanguage,
    folderIcon: defaultFolderIcon,
    untitledName: defaultUntitledName,
    commitMessageFormat: defaultCommitMessageFormat,
    dateFormat: defaultDateFormat,
    defaultTemplate: defaultNewNoteTemplate,
    dailyNotePath: defaultDailyNotePath,
    dailyNoteTemplate: defaultDailyNoteTemplate,
    noteFont: defaultNoteFont,
    interfaceFont: defaultInterfaceFont,
    codeFont: defaultCodeFont,
    noteFontSize: defaultNoteFontSize,
    noteLineHeight: defaultNoteLineHeight,
    noteWidth: defaultNoteWidth,
    backgroundImage: defaultBackgroundImage,
    backgroundVeil: defaultBackgroundVeil,
    publicReadonly: defaultPublicReadonly,
    autosaveDelayMs: defaultAutosaveDelayMs,
    readAfterSave: defaultReadAfterSave,
    historyLayout: defaultHistoryLayout,
    htmlBlocks: defaultHtmlBlocks,
    disabledMarkdownFeatures,
    propertyKeys: defaultPropertyKeys,
  } = settings;
  // The four save-path settings are read as a group everywhere else.
  const defaultFolders: NoteFolders = useMemo(
    () => ({
      note: settings.noteFolder,
      import: settings.importFolder,
      archive: settings.archiveFolder,
      capture: settings.captureFolder,
      attachment: settings.attachmentFolder,
    }),
    [
      settings.noteFolder,
      settings.importFolder,
      settings.archiveFolder,
      settings.captureFolder,
      settings.attachmentFolder,
    ],
  );

  // The flag the old button's spinner used; refresh is a menu entry now and
  // the menu closes on pick, so there is nothing left to spin.
  const [, startTreeRefresh] = useTransition();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Beta features are opt-in. The daily note ships behind this flag.
  const [beta, setBeta] = useState(betaDefault);
  // ...and the switch itself is behind the build-number tap (lib/workspace/
  // dev-unlock.ts). False until the effect below reads localStorage, so the
  // server and the first client paint agree.
  const [devUnlocked, setDevUnlocked] = useState(false);
  const buildTaps = useRef(0);
  const [showDotDirs, setShowDotDirs] = useState(defaultShowDotDirs);
  const [showClaudeMd, setShowClaudeMd] = useState(defaultShowClaudeMd);
  const [showImages, setShowImages] = useState(defaultShowImages);
  const [showHtml, setShowHtml] = useState(defaultShowHtml);
  const [backgroundImage, setBackgroundImage] = useState(defaultBackgroundImage);
  const [backgroundVeil, setBackgroundVeil] = useState(defaultBackgroundVeil);
  const { isDark, cssTheme, setDark, setCssThemeChoice } = useWorkspaceTheme({
    defaultBaseColorScheme,
    defaultThemeSlug,
    themeSlugs,
  });
  const [searchSort, setSearchSort] = useState<SearchSort>(defaultSearchSort);
  // UI language. `auto` is resolved against the browser at render time rather
  // than stored resolved, so a user who moves between a Japanese and an English
  // browser keeps getting each one's language without touching the setting.
  const [language, setLanguage] = useState<Language>(defaultLanguage);
  const [folderIcon, setFolderIcon] = useState<FolderIconStyle>(defaultFolderIcon);
  const [commitMessageFormat, setCommitMessageFormat] = useState(
    defaultCommitMessageFormat,
  );
  const [dateFormat, setDateFormat] = useState(defaultDateFormat);
  const [defaultTemplate, setDefaultTemplate] = useState(defaultNewNoteTemplate);
  const [dailyNotePath, setDailyNotePath] = useState(defaultDailyNotePath);
  const [dailyNoteTemplate, setDailyNoteTemplate] = useState(defaultDailyNoteTemplate);
  const [untitledName, setUntitledName] =
    useState<UntitledNameSource>(defaultUntitledName);
  // Where each kind of new note goes. One object rather than four states: they
  // are set together, saved together, and always read as a group.
  const [folders, setFolders] = useState<NoteFolders>(defaultFolders);
  // Owner opt-in: let signed-in users open this public repo read-only. Committed
  // to .workspace-md/settings.json; enforced server-side in resolveRepoAccess.
  const [publicReadonly, setPublicReadonly] = useState(defaultPublicReadonly);
  // Workspace-level, like publicReadonly: no per-device copy, the committed
  // settings.json is what loads, and Save in the dialog writes it back.
  const [propertyKeys, setPropertyKeys] = useState(defaultPropertyKeys);
  const [noteFont, setNoteFont] = useState<NoteFont>(defaultNoteFont);
  const [interfaceFont, setInterfaceFont] = useState<NoteFont>(defaultInterfaceFont);
  const [codeFont, setCodeFont] = useState<NoteFont>(defaultCodeFont);
  const [noteFontSize, setNoteFontSizeState] = useState<number>(defaultNoteFontSize);
  const [noteLineHeight, setNoteLineHeightState] = useState<number>(defaultNoteLineHeight);
  // Code blocks' own line height; null follows the body's. Per-device only.
  const [codeLineHeight, setCodeLineHeightState] = useState<number | null>(null);
  const [noteWidth, setNoteWidthState] = useState<number>(defaultNoteWidth);
  // How long autosave waits after the last keystroke before committing (see
  // components/use-debounced-autosave.ts). Workspace-synced like noteWidth.
  const [autosaveDelayMs, setAutosaveDelayMsState] = useState<number>(defaultAutosaveDelayMs);
  // Whether an explicit Save also leaves edit mode. Workspace-synced like the
  // autosave delay beside it.
  const [readAfterSave, setReadAfterSaveState] = useState(defaultReadAfterSave);
  // How the note's version history lays out. Workspace-synced like the rest.
  const [historyLayout, setHistoryLayoutState] = useState<HistoryLayout>(defaultHistoryLayout);
  const [htmlBlocks, setHtmlBlocksState] = useState<HtmlBlocks>(defaultHtmlBlocks);
  // What reading renders: the workspace's hand-written switches, plus ```html
  // when the reader chose to see its source (lib/markdown/registry.tsx).
  const renderDisabledFeatures = useMemo(
    () => (htmlBlocks === "text" ? [...disabledMarkdownFeatures, "html"] : disabledMarkdownFeatures),
    [htmlBlocks, disabledMarkdownFeatures],
  );
  const changeHistoryLayoutRef = useRef<(layout: HistoryLayout) => void>(() => {});
  const changeCssThemeRef = useRef<(slug: string) => void>(() => {});
  const openComposeRef = useRef<() => void>(() => {});
  // Keyboard shortcuts — workspace-synced like the other settings, rebindable
  // from the shortcuts modal. Stored as `action → chord[]` (see
  // lib/axisnote/keybindings.ts).
  const [keybindings, setKeybindings] = useState<AppKeybindings>(defaultKeybindings);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  // Settings used to be a sidebar tab; it now opens as a modal from the
  // account menu (see the footer and the modal near the end of the tree).
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The vault's own themes on the page: the active one, and every one while
  // settings is open, so the picker can preview them.
  useCustomThemes({
    owner,
    repo,
    gitRef,
    paths: treeFilePaths,
    activeSlug: cssTheme,
    loadAll: settingsOpen,
  });
  // Which category the settings dialog's left nav shows. Device-only (not
  // workspace-synced) — this is just where you left the panel, not a preference.
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory>("general");
  // Phones show the categories as a list and drill into one, rather than
  // splitting an already-narrow screen between a nav rail and the settings
  // themselves. This says a category has been opened; the nav rail and the
  // pane are always both on screen from md up, where it has no effect.
  const [settingsDrilled, setSettingsDrilled] = useState(false);
  // Held true while the exit animation plays: the dialog stays mounted for
  // SETTINGS_ANIM_MS after it is dismissed so there is something to animate.
  const [settingsClosing, setSettingsClosing] = useState(false);
  const settingsCloseTimer = useRef<number | null>(null);
  const settingsCategoryKey = SETTINGS_CATEGORIES.find(
    (c) => c.key === settingsCategory,
  )?.labelKey;

  // Settings is a screen on a phone, so the phone's Back button should step out
  // of it rather than leave the workspace. Each level pushes a history entry whose
  // state records the depth — 1 for the category list, 2 for a category — and
  // Back is simply whatever popstate says the depth now is. Dismissing from the
  // UI winds the same entries off with history.go(), so both routes end up in
  // the one place and the history stack never accumulates leftovers.
  //
  // The pushed state *spreads* the existing one, which matters twice over: it
  // keeps Next's router internals intact (the URL never changes, so this is a
  // no-op navigation for the router), and it leaves note-view's own `wsdEdit`
  // marker visible underneath, which is how that handler knows its entry has
  // not been popped yet.
  const settingsDepthRef = useRef(0);

  const pushSettingsEntry = useCallback((depth: number) => {
    settingsDepthRef.current = depth;
    window.history.pushState(
      { ...window.history.state, wsdSettings: depth },
      "",
    );
  }, []);

  const dismissSettings = useCallback(() => {
    setSettingsClosing(true);
    if (settingsCloseTimer.current !== null) {
      clearTimeout(settingsCloseTimer.current);
    }
    settingsCloseTimer.current = window.setTimeout(() => {
      settingsCloseTimer.current = null;
      setSettingsClosing(false);
      setSettingsOpen(false);
      setSettingsDrilled(false);
    }, SETTINGS_ANIM_MS);
  }, []);

  // The X, the backdrop: unwind our history entries and let popstate do the
  // closing, so there is a single path out.
  // Set while the entries are being wound off, so a second close in the same
  // moment (Escape is heard by the dialog and by the shortcuts) does not wind
  // off the page's own entries beneath them too.
  const settingsUnwindingRef = useRef(false);
  const closeSettings = useCallback(() => {
    const depth = settingsDepthRef.current;
    if (depth <= 0) {
      dismissSettings();
      return;
    }
    if (settingsUnwindingRef.current) return;
    settingsUnwindingRef.current = true;
    // Start the exit straight away so the tap feels immediate, then wind the
    // entries off. The traversal lands in onPopState, which is what actually
    // unmounts — the depth is deliberately left alone here so that handler
    // still recognises the pop as ours.
    setSettingsClosing(true);
    window.history.go(-depth);
  }, [dismissSettings]);

  const openSettings = useCallback(() => {
    if (settingsCloseTimer.current !== null) {
      clearTimeout(settingsCloseTimer.current);
      settingsCloseTimer.current = null;
    }
    setSettingsClosing(false);
    // Always open on the category list on phones, the way a native settings
    // screen does, rather than wherever you last were.
    setSettingsDrilled(false);
    setSettingsOpen(true);
    settingsUnwindingRef.current = false;
    pushSettingsEntry(1);
  }, [pushSettingsEntry]);

  // The nav rail is a list you walk, so ↑/↓ move between categories and pick
  // the one they land on (from md up the pane beside them follows immediately;
  // on a phone the highlight moves and → or Enter drills in, ← comes back).
  const settingsNavRef = useRef<HTMLElement | null>(null);
  // Read the current category inside the callback without making it depend on
  // the state (it would be a new function on every category change).
  const activeSettingsCat = useRef(settingsCategory);
  activeSettingsCat.current = settingsCategory;
  // Arrow keys walk what is on screen, so a category hidden here (Sharing,
  // where it means nothing) must not be a stop on the way — the list is read
  // through a ref for the same reason `activeSettingsCat` is.
  const visibleCats = useRef(SETTINGS_CATEGORIES);
  const moveSettingsCategory = useCallback((delta: number) => {
    const cats = visibleCats.current;
    const at = cats.findIndex((c) => c.key === activeSettingsCat.current);
    const next = cats[Math.min(cats.length - 1, Math.max(0, at + delta))];
    if (!next || next.key === activeSettingsCat.current) return;
    setSettingsCategory(next.key);
    settingsNavRef.current
      ?.querySelector<HTMLElement>(`[data-cat="${next.key}"]`)
      ?.focus();
  }, []);

  const drillSettings = useCallback(
    (key: SettingsCategory) => {
      setSettingsCategory(key);
      setSettingsDrilled(true);
      // Only phones have a level to go back to — from md up the rail and the
      // settings are both on screen, so there is no second entry to push.
      if (window.matchMedia("(max-width: 767px)").matches) {
        pushSettingsEntry(2);
      }
    },
    [pushSettingsEntry],
  );

  // ⌘, and Escape open and close settings the way the account menu and ✕ do,
  // through its history entries — set directly, a category opened after ⌘,
  // had no entry under it, and its Back closed settings outright.
  const settingsOpenRef = useRef(settingsOpen);
  useEffect(() => {
    settingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);
  const setSettingsOpenFromKey = useCallback<Dispatch<SetStateAction<boolean>>>(
    (next) => {
      const now = settingsOpenRef.current;
      const want = typeof next === "function" ? next(now) : next;
      if (want === now) return;
      if (want) openSettings();
      else closeSettings();
    },
    [openSettings, closeSettings],
  );

  // `?` — the shortcut list is a settings category now, so the key that used
  // to open a modal opens Settings on it. Already open: walk to the category
  // rather than push a second entry the way out would not wind off.
  const showShortcuts = useCallback(() => {
    if (!settingsOpen) openSettings();
    drillSettings("shortcuts");
  }, [settingsOpen, openSettings, drillSettings]);

  useEffect(() => {
    function onPopState(e: PopStateEvent) {
      if (settingsDepthRef.current === 0) return; // none of the entries are ours
      const depth =
        (e.state as { wsdSettings?: number } | null)?.wsdSettings ?? 0;
      settingsDepthRef.current = depth;
      if (depth === 0) settingsUnwindingRef.current = false;
      if (depth >= 2) setSettingsDrilled(true);
      else if (depth === 1) setSettingsDrilled(false);
      else dismissSettings();
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [dismissSettings]);

  // Opening the dialog puts focus on the category it is showing, so ↑/↓ work
  // without a Tab first, and Escape closes it the way ✕ does. The Escape
  // listener bubbles rather than captures on purpose: a popup *inside* the
  // dialog (the theme list) stops the event during capture, so it closes
  // itself first instead of taking the whole dialog with it.
  useEffect(() => {
    if (!settingsOpen || settingsClosing) return;
    const frame = requestAnimationFrame(() => {
      settingsNavRef.current
        ?.querySelector<HTMLElement>(`[data-cat="${activeSettingsCat.current}"]`)
        ?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSettings();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
    };
  }, [settingsOpen, settingsClosing, closeSettings]);

  useEffect(
    () => () => {
      if (settingsCloseTimer.current !== null) {
        clearTimeout(settingsCloseTimer.current);
      }
    },
    [],
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  // In a pane, the palette and the creation sheet are the window's.
  const pane = paneOf();
  const openPalette = useCallback(() => {
    if (pane === null) setPaletteOpen(true);
    else void paneHost()?.run(pane, "search");
  }, [pane]);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [operationMessage, setOperationMessage] = useState<string | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [headerActions, setHeaderActions] = useState<ToolbarItem[] | null>(null);
  // Mirrors the note's own bottom toolbar so the mobile FAB hides/shows with
  // it, and sits above it. Reset by the note view's own effect cleanup
  // whenever it stops reporting (e.g. navigating back to the workspace
  // root), so the FAB doesn't get stuck hidden or raised.
  const [contentToolbarVisible, setContentToolbarVisible] = useState(true);
  // The desktop cluster's own line. The arranged row inside it has no width of
  // its own, so this is what it measures its fit against (sidebar-toolbar.tsx).
  const clusterRowRef = useRef<HTMLDivElement>(null);
  const [contentToolbarPresent, setContentToolbarPresent] = useState(false);
  // The FAB's compose action, overridden to the note's read/edit switch while
  // a note is open (see FabAction/setFabAction). Reset by the note view's own
  // effect cleanup when it navigates away.
  const [fabAction, setFabAction] = useState<FabAction | null>(null);
  // Which kind of note the compose button is being asked for. Up here because
  // the note's pill opens it too, through the header slot below.
  const [composeMenuOpen, setComposeMenuOpen] = useState(false);
  // The folder the creation sheet makes things in: a folder row's "+" names
  // one; the compose button names none, and the usual places apply (the
  // open note's folder, or the save paths in Settings → Folders).
  const [composeFolder, setComposeFolder] = useState<string | null>(null);
  // The window's title: the page's own (a note's path, "Home", "Graph") and
  // then the workspace's name — what an installed app shows in its title bar,
  // where the app's own name says nothing a window does not already. Both
  // halves in refs: the page sets its half through the slot below, and the
  // name is worked out further down, once there is a translator for "Local
  // workspace". Written only when it changes, so the pages that put their
  // title back when something else replaces it (home-screen.tsx) never chase
  // their own write.
  const pageTitleRef = useRef<string | null>(null);
  const workspaceNameRef = useRef<string>(BRAND.name);
  const applyTitleRef = useRef(() => {});
  useEffect(() => {
    applyTitleRef.current = () => {
      const name = workspaceNameRef.current;
      const next = pageTitleRef.current ? `${pageTitleRef.current} · ${name}` : name;
      if (document.title !== next) document.title = next;
      if (pane !== null) paneHost()?.title(pane, next);
    };
  }, [pane]);

  // Stable identity so consumer effects don't re-run every render and re-set
  // the header nodes, which would otherwise loop indefinitely.
  const headerSlotValue = useMemo<HeaderSlotContextValue>(
    () => ({
      setActions: setHeaderActions,
      // The open note's path is surfaced in the browser tab title rather than
      // an on-screen breadcrumb, followed by the workspace's name.
      setTitle: (title: string | null) => {
        pageTitleRef.current = title;
        applyTitleRef.current();
      },
      setContentToolbarVisible,
      setContentToolbarPresent,
      setFabAction,
      openSearch: openPalette,
      openHome: () => router.push(workspaceRootHref(owner, repo)),
      // A beta feature: with beta off there is no way to the graph.
      openGraph: beta ? () => router.push(graphHref(owner, repo)) : undefined,
      openCompose: () => openComposeRef.current(),
      readOnly,
      autosaveDelayMs,
      commitMessageFormat,
      dateFormat,
      readAfterSave,
      dailyNotePath,
      historyLayout,
      disabledMarkdownFeatures: renderDisabledFeatures,
      propertyKeys,
      // Through a ref, so the context value does not change identity every
      // render (the setter itself is recreated with each one).
      setHistoryLayout: (layout: HistoryLayout) => changeHistoryLayoutRef.current(layout),
      // The same as picking a theme in Settings (the theme page's "use it").
      chooseCssTheme: (slug: string) => changeCssThemeRef.current(slug),
      cssTheme,
      searchSort,
      untitledName,
      // The raw setting rather than the normalised one, which is declared
      // further down: the note view normalises it where it uses it.
      attachmentFolder: folders.attachment,
      // Normalised: the home lists the notes under it, and a folder written
      // with a stray slash should still be the inbox.
      captureFolder: normalizeFolder(folders.capture, ""),
      beta,
      // Whose avatar is "me" when the note shows who else is on it.
      githubLogin: user?.githubLogin ?? null,
      // The file tree's own menu for a note, for the home's lists. Renaming
      // happens in the tree's row, so that item also opens the sidebar.
      noteMenuItems: (path: string) =>
        (treeControlsRef.current?.menuItemsFor?.(path) ?? []).map((item) =>
          item.key === "rename"
            ? {
                ...item,
                onSelect: () => {
                  setSidebarOpen(true);
                  item.onSelect();
                },
              }
            : item,
        ),
    }),
    [
      beta,
      user?.githubLogin,
      cssTheme,
      readOnly,
      autosaveDelayMs,
      commitMessageFormat,
      dateFormat,
      readAfterSave,
      dailyNotePath,
      historyLayout,
      renderDisabledFeatures,
      propertyKeys,
      searchSort,
      untitledName,
      folders.attachment,
      folders.capture,
      owner,
      repo,
      router,
      openPalette,
    ],
  );
  const wasOperating = useRef(false);
  const newNoteRef = useRef<
    ((templatePath?: string, intoDir?: string) => void) | null
  >(null);
  const newFolderRef = useRef<((intoDir?: string) => void) | null>(null);
  const treeControlsRef = useRef<TreeControls | null>(null);
  const [anyDirOpen, setAnyDirOpen] = useState(false);
  const pathname = usePathname();
  // The notes are in panes, and this page draws none (components/note-panes.tsx).
  const [split, setSplit] = useState(false);

  // Sidebar gesture logic lives in dedicated hooks (#168): desktop resize,
  // mobile swipe-to-toggle, and pull-to-search on the file list.
  const { sidebarWidth, resizing, startResize, fitToContent } = useSidebarResize();
  // The sidebar's edge is lit while the resize handle is pointed at or
  // dragged — and the edge tab on it lights with it, so the two read as one
  // edge rather than a line with a tab stuck beside it.
  const [resizeHover, setResizeHover] = useState(false);
  const edgeLit = resizeHover || resizing;
  // The phone's side menu follows the finger (components/use-drawer-drag.ts).
  const drawerPanelRef = useRef<HTMLElement | null>(null);
  const drawerScrimRef = useRef<HTMLDivElement | null>(null);
  const drawerContentsRef = useRef<HTMLDivElement | null>(null);
  const drawerRefs = useMemo(
    () => ({ panel: drawerPanelRef, scrim: drawerScrimRef, contents: drawerContentsRef }),
    [],
  );
  const {
    onTouchStart,
    onTouchMove: onDrawerMove,
    onTouchEnd,
    onTouchCancel: onDrawerCancel,
  } = useDrawerDrag(sidebarOpen, setSidebarOpen, drawerRefs);
  const { onTouchStart: onNoteSwipeStart, onTouchEnd: onNoteSwipeEnd } =
    useNoteSwipeBack(() =>
      router.push(workspaceRootHref(owner, repo), { transitionTypes: ["nav-back"] }),
    );
  const {
    onTouchStart: onTreeBounceStart,
    onTouchMove: onTreeBounceMove,
    onTouchEnd: onTreeBounceEnd,
    contentStyle: treeBounceStyle,
  } = useBottomEdgeBounce();
  // The file list's scroller (the bottom-edge bounce reads it).
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  // Coming back to the tab re-reads the workspace, the same soft refresh the
  // "Refresh" action and the pull gesture ask for: the server re-runs, so the
  // file tree and the open note arrive as they are now rather than as they
  // were when attention left. Nothing is lost by it — an edited buffer
  // reconciles what arrives against itself (lib/workspace/note-base.ts) and
  // keeps its own words.
  useRefreshOnFocus(() => startTreeRefresh(() => router.refresh()));

  // Take the cached paint down. This is the only moment that actually means
  // "the real workspace is on screen"; a timer or the placeholder vanishing
  // would sometimes uncover grey boxes and sometimes sit on top of a working
  // app. Layout effect so it runs before the browser paints this frame,
  // leaving no frame where both are drawn.
  useBrowserLayoutEffect(() => {
    markWorkspaceReady();
  }, []);

  // Keep the snapshot the next cold load paints from. Written here because
  // this is where the real tree arrives, and re-written whenever it changes —
  // a rename, a delete, a refresh that brought somebody else's writes — so
  // what the placeholder draws next time is the tree as it actually was, not
  // as it was the first time this workspace was ever opened.
  //
  // `treeSha` rather than `nodes` as the trigger: it changes exactly when
  // anything in the workspace does (a blob's sha is part of it), so this
  // writes once per real change instead of on every render that rebuilds an
  // equal array.
  useEffect(() => {
    if (!capabilitiesFor(owner, repo).sharing) return;
    writeLastView(owner, repo, { paths: markdownPaths(nodes) });
    // `nodes` is deliberately not a dependency; `treeSha` is what says it
    // changed, and listing both would write on every refresh that answered
    // with the same tree.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, repo, treeSha]);

  // What this workspace's backend supports. Each of these was a check for the
  // local workspace by name, reading as "the local workspace can't do this";
  // as capabilities they say which feature is missing, and a new backend
  // answers them one at a time (#467). `local` survives only where the question
  // really is identity rather than capability — the account menu shows a
  // generic label instead of a GitHub account.
  const capabilities = capabilitiesFor(owner, repo);
  const local = backendFor(owner, repo).id === "local";

  // The day's GitLab 退避コピー, if this workspace has one registered. Fired
  // from here because opening the workspace is the trigger, and because the
  // credential is a cookie on this very request. The server decides whether
  // today's copy is already done; this only reports that a workspace opened.
  useGitlabBackup({ owner, repo, enabled: capabilities.sharing && !readOnly && pane === null });
  const workspaceBase = workspaceRootHref(owner, repo);
  // The workspace root (no note path) opens onto a page-search view rather than a
  // blank canvas. Links are built with encodeURIComponent, so compare encoded.
  // Pull the settings sheet down from its top to put it away, the same gesture
  // the search palette got. The two are the phone's only full-screen sheets, so
  // they should close the same way.
  const settingsBodyRef = useRef<HTMLDivElement | null>(null);
  const settingsPull = usePullToDismiss(closeSettings, settingsBodyRef);
  // A sideways swipe in settings on a phone: out of a category to the list,
  // or out of settings from the list — never the side menu behind it.
  const settingsSwipeBack = useSwipeBack(
    settingsDrilled ? () => window.history.back() : closeSettings,
  );

  const atRoot = pathname === workspaceBase;
  const atGraph = pathname === `${workspaceBase}/graph`;
  const atTypes = pathname === `${workspaceBase}/types`;
  const atProtocols = pathname === `${workspaceBase}/protocols`;
  // The note growing out of the card that was tapped on the notes board.
  const contentPaneRef = useOpenFromCard(pathname);

  // The open note's path, decoded from the URL. Surfaced to the Search view so
  // same-file result clicks can reveal a line in place instead of navigating.
  const activeNotePath = notePathFromHref(owner, repo, pathname);

  // Remember the open workspace (and note, if one is open) so "/" — and the
  // local workspace's own root — can redirect straight back into it next time.
  useEffect(() => {
    if (pane !== null) return;
    writeLastWorkspace(
      { owner, repo, notePath: activeNotePath ?? undefined },
      local ? "local" : "github",
    );
  }, [owner, repo, activeNotePath, local, pane]);

  // The typed settings are kept raw so the fields stay comfortable to edit; what
  // the rest of the app uses is the normalized form, recomputed on every
  // keystroke. Normalizing only on reload would leave a refused path (say
  // `.github`) live for the rest of the session, which the server would then
  // reject one save at a time.
  // The workspace's folders, offered as suggestions beside every folder setting.
  const existingFolders = useMemo(() => folderPaths(nodes), [nodes]);

  const savePaths = useMemo<NoteFolders>(
    () => ({
      note: normalizeFolder(folders.note, ""),
      import: normalizeFolder(folders.import, ""),
      archive: normalizeFolder(folders.archive, "") || DEFAULT_FOLDERS.archive,
      capture: normalizeFolder(folders.capture, ""),
      attachment: normalizeFolder(folders.attachment, ""),
    }),
    [folders],
  );

  // The folder a new note of any kind lands in when the setting says "wherever
  // you are": the one the open note lives in, "" at the workspace root.
  const activeDir = activeNotePath
    ? activeNotePath.split("/").slice(0, -1).join("/")
    : "";

  // The workspace's templates, for the + menu. Read from the tree rather than
  // fetched: `nodes` already holds every path including dot-directories, which
  // the file tree merely hides at render time.
  const composeTemplates = useMemo(
    () => (readOnly ? [] : templateChoices(blobPaths(nodes))),
    [nodes, readOnly],
  );

  // Start a new note in the open note's directory — newNoteRef points at the
  // file tree's "new note in the active folder" trigger, which falls back to the
  // workspace root when no note is open.
  //
  // With a template, the draft route is asked to seed the body from it. The
  // note is still a draft: nothing is written until it is saved, and it is
  // named from its first line like any other, so starting from a template
  // costs nothing if you change your mind.
  function handleCompose(templatePath?: string) {
    newNoteRef.current?.(templatePath, composeFolder ?? undefined);
  }

  // The creation sheet: what can be made, and — from a folder row's "+" —
  // where. One sheet for every way into it (the compose button, a folder's
  // "+"), so a page, a folder and today's note are always chosen in the same
  // place.
  // A new, empty canvas in the folder the sheet is for (or the notes folder),
  // named so as not to collide, then opened (#870).
  async function createCanvas() {
    const folder = (composeFolder ?? defaultFolders.note ?? "").replace(/^\/+|\/+$/g, "");
    const taken = new Set(nodes.flatMap(collectFiles).map((f) => f.path));
    const base = t("canvas.untitled");
    let name = `${base}.canvas`;
    for (let i = 2; taken.has(folder ? `${folder}/${name}` : name); i++) name = `${base} ${i}.canvas`;
    const path = folder ? `${folder}/${name}` : name;
    try {
      await saveDraft({ owner, repo, branch: gitRef, path, content: serializeCanvas({ nodes: [], edges: [] }), message: `Create ${name}` });
      router.push(noteHref(owner, repo, path));
    } catch (e) {
      toastCtx?.toast("error", e instanceof Error ? e.message : t("canvas.saveFailed"));
    }
  }

  function openCompose(folder?: string) {
    setComposeFolder(folder ?? null);
    setComposeTemplatesOpen(false);
    setComposeMenuOpen(true);
  }

  // The + menu shows one "from a template" entry rather than every template
  // beside the two fixed ways to start a note: a workspace with a dozen of them
  // turned the menu into a list of its own templates. Picking it swaps the same
  // menu's contents for the templates, which is a second press rather than a
  // second popup.
  const [composeTemplatesOpen, setComposeTemplatesOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  // One pop-up at a time (components/use-exclusive-overlay.ts): opening any of
  // these closes whichever other one is open — search over the side menu, the
  // compose menu over settings, and so on, are not states anyone means to be
  // in. The side menu counts only on a phone, where it is drawn over the page;
  // from `md` up it is part of the page.
  useExclusiveOverlay(sidebarOpen, () => setSidebarOpen(false), () =>
    window.matchMedia("(max-width: 767.98px)").matches,
  );
  useExclusiveOverlay(paletteOpen, () => setPaletteOpen(false));
  useExclusiveOverlay(profilesOpen, () => setProfilesOpen(false));
  useExclusiveOverlay(composeMenuOpen, () => {
    setComposeMenuOpen(false);
    setComposeTemplatesOpen(false);
  });
  useExclusiveOverlay(importOpen, () => setImportOpen(false));
  useExclusiveOverlay(settingsOpen, () => closeSettings());

  // The home's summaries (counts, recent updates, activity) are read again
  // after any write, wherever in the app it was made.
  useEffect(() => watchHomeWrites(), []);

  // Default: sidebar open on desktop, closed on mobile.
  useEffect(() => {
    if (isDesktop()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- responsive default
      setSidebarOpen(true);
    }
  }, []);

  // Start the search index the moment the workspace is up, rather than the
  // first time somebody opens Search and then waits for it. With a stored
  // index this is a single request that usually changes nothing; without one
  // it is the full build, happening while you are reading rather than while
  // you are waiting.
  //
  // Deferred to idle so it never competes with the first paint, and silent
  // throughout: a warm-up nobody asked for has no business reporting failures
  // or bouncing anyone to a login page.
  // Edits saved while there was no network (lib/workspace/outbox.ts) go to
  // GitHub as soon as this workspace is open online, and again whenever the
  // connection comes back. Reading the page again afterwards is what puts the
  // sent text — or the copy made beside a note that had moved on — on screen.
  useOutboxFlush(
    owner,
    repo,
    pane === null && !readOnly && !offline && !capabilitiesFor(owner, repo).offline,
    () => router.refresh(),
  );

  useEffect(() => {
    if (readOnly || offline || !capabilitiesFor(owner, repo).fullTextSearch) return;
    const start = () => void ensureSearchIndex(owner, repo, gitRef).catch(() => {});
    const idle = window.requestIdleCallback;
    if (typeof idle === "function") {
      const handle = idle(start, { timeout: 3000 });
      return () => window.cancelIdleCallback?.(handle);
    }
    const timer = setTimeout(start, 1200);
    return () => clearTimeout(timer);
  }, [owner, repo, gitRef, readOnly, offline]);

  useEffect(() => {
    // Auto-close only on mobile so desktop keeps the sidebar pinned open.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset transient UI on route change
    if (!isDesktop()) setSidebarOpen(false);
    setNavigating(false);
  }, [pathname]);

  useBrowserLayoutEffect(() => {
    // Workspace-synced settings follow the workspace across devices (see
    // resolveWorkspaceSynced); device-only state (tab) stays in localStorage. Dark
    // mode + CSS theme are hydrated in useWorkspaceTheme; sidebar width in
    // useSidebarResize.
    const dotDirs =
      resolveWorkspaceSynced(storageKey("showDotDirs"), String(defaultShowDotDirs)) ===
      "true";
    const claudeMd =
      resolveWorkspaceSynced(storageKey("showClaudeMd"), String(defaultShowClaudeMd)) ===
      "true";
    const images =
      resolveWorkspaceSynced(storageKey("showImages"), String(defaultShowImages)) ===
      "true";
    const html =
      resolveWorkspaceSynced(storageKey("showHtml"), String(defaultShowHtml)) === "true";
    const bgImage = resolveWorkspaceSynced(
      storageKey("backgroundImage"),
      defaultBackgroundImage,
    );
    const bgVeil = Number(
      resolveWorkspaceSynced(
        storageKey("backgroundVeil"),
        String(defaultBackgroundVeil),
      ),
    );
    const sort = resolveWorkspaceSynced(
      storageKey("searchSort"),
      defaultSearchSort,
    ) as SearchSort;
    const lang = resolveWorkspaceSynced(
      storageKey("language"),
      defaultLanguage,
    ) as Language;
    const folder = resolveWorkspaceSynced(
      storageKey("folderIcon"),
      defaultFolderIcon,
    ) as FolderIconStyle;
    const untitled = resolveWorkspaceSynced(
      storageKey("untitledName"),
      defaultUntitledName,
    ) as UntitledNameSource;
    const dates = resolveWorkspaceSynced(storageKey("dateFormat"), defaultDateFormat);
    const commitFormat = resolveWorkspaceSynced(
      storageKey("commitMessageFormat"),
      defaultCommitMessageFormat,
    );
    const newNoteTemplate = resolveWorkspaceSynced(
      storageKey("defaultTemplate"),
      defaultNewNoteTemplate,
    );
    const daily = resolveWorkspaceSynced(
      storageKey("dailyNotePath"),
      defaultDailyNotePath,
    );
    const dailyTemplate = resolveWorkspaceSynced(
      storageKey("dailyNoteTemplate"),
      defaultDailyNoteTemplate,
    );
    const noteFolders: NoteFolders = {
      note: resolveWorkspaceSynced(storageKey("noteFolder"), defaultFolders.note),
      import: resolveWorkspaceSynced(storageKey("importFolder"), defaultFolders.import),
      archive: resolveWorkspaceSynced(storageKey("archiveFolder"), defaultFolders.archive),
      capture: resolveWorkspaceSynced(storageKey("captureFolder"), defaultFolders.capture),
      attachment: resolveWorkspaceSynced(
        storageKey("attachmentFolder"),
        defaultFolders.attachment,
      ),
    };
    const font = resolveWorkspaceSynced(
      storageKey("noteFont"),
      defaultNoteFont,
    ) as NoteFont;
    const uiFont = resolveWorkspaceSynced(
      storageKey("interfaceFont"),
      defaultInterfaceFont,
    ) as NoteFont;
    const codeFontStored = resolveWorkspaceSynced(
      storageKey("codeFont"),
      defaultCodeFont,
    ) as NoteFont;
    // Font size is a per-device setting (see changeNoteFontSize): read this
    // device's own value from localStorage, falling back to the workspace's stored
    // value only as the initial default for a device that has never set one. It
    // is never adopted from the workspace the way the synced settings above are, so
    // each terminal keeps its own size.
    const storedFontSize = localStorage.getItem(storageKey("noteFontSize"));
    const storedLineHeight = localStorage.getItem(storageKey("noteLineHeight"));
    const lineHeight = Number(storedLineHeight ?? defaultNoteLineHeight);
    const fontSize = Number(storedFontSize ?? defaultNoteFontSize);
    const width = Number(
      resolveWorkspaceSynced(storageKey("noteWidth"), String(defaultNoteWidth)),
    );
    const autosaveDelay = Number(
      resolveWorkspaceSynced(
        storageKey("autosaveDelayMs"),
        String(defaultAutosaveDelayMs),
      ),
    );
    const readAfterSaveOn =
      resolveWorkspaceSynced(
        storageKey("readAfterSave"),
        String(defaultReadAfterSave),
      ) === "true";
    // Keybindings sync as one JSON document; a malformed stored value falls
    // back to the workspace's bindings via the tolerant parser.
    const storedBindings = resolveWorkspaceSynced(
      storageKey("keybindings"),
      JSON.stringify(defaultKeybindings),
    );
    setKeybindings(parseKeybindings(storedBindings, defaultKeybindings));
    setShowDotDirs(dotDirs);
    setShowClaudeMd(claudeMd);
    setShowImages(images);
    setShowHtml(html);
    setBeta(
      resolveWorkspaceSynced(storageKey("beta"), String(betaDefault)) === "true",
    );
    setDevUnlocked(localStorage.getItem(DEV_UNLOCK_KEY) === "true");
    setBackgroundImage(bgImage);
    setBackgroundVeil(clampVeil(bgVeil));
    if (SEARCH_SORT_VALUES.includes(sort)) {
      setSearchSort(sort);
    } else {
      setSearchSort(defaultSearchSort);
    }
    setLanguage(
      (VALID_LANGUAGES as readonly string[]).includes(lang) ? lang : defaultLanguage,
    );
    setFolderIcon(folder === "chevron" || folder === "folder" ? folder : defaultFolderIcon);
    setUntitledName(
      untitled === "date" || untitled === "first-line" ? untitled : defaultUntitledName,
    );
    setCommitMessageFormat(commitFormat);
    setDateFormat(dates);
    setDefaultTemplate(newNoteTemplate);
    setDailyNotePath(daily);
    setDailyNoteTemplate(dailyTemplate);
    // Stored values get the same normalising as ones typed into the settings —
    // localStorage is as editable as the settings file is.
    setFolders({
      note: normalizeFolder(noteFolders.note, defaultFolders.note),
      import: normalizeFolder(noteFolders.import, defaultFolders.import),
      archive:
        normalizeFolder(noteFolders.archive, defaultFolders.archive) ||
        DEFAULT_FOLDERS.archive,
      capture: normalizeFolder(noteFolders.capture, defaultFolders.capture),
      attachment: normalizeFolder(noteFolders.attachment, defaultFolders.attachment),
    });
    const resolvedFont = isFontValue(font) ? font : defaultNoteFont;
    setNoteFont(resolvedFont);
    applyNoteFont(resolvedFont);
    const resolvedUiFont = isFontValue(uiFont) ? uiFont : defaultInterfaceFont;
    setInterfaceFont(resolvedUiFont);
    applyInterfaceFont(resolvedUiFont);
    const resolvedCodeFont = isFontValue(codeFontStored)
      ? codeFontStored
      : defaultCodeFont;
    setCodeFont(resolvedCodeFont);
    applyCodeFont(resolvedCodeFont);
    const resolvedFontSize =
      Number.isFinite(fontSize) &&
      fontSize >= NOTE_FONT_SIZE_MIN &&
      fontSize <= NOTE_FONT_SIZE_MAX
        ? fontSize
        : defaultNoteFontSize;
    setNoteFontSizeState(resolvedFontSize);
    applyNoteFontSize(resolvedFontSize);
    const resolvedLineHeight =
      Number.isFinite(lineHeight) &&
      lineHeight >= NOTE_LINE_HEIGHT_MIN &&
      lineHeight <= NOTE_LINE_HEIGHT_MAX
        ? lineHeight
        : defaultNoteLineHeight;
    setNoteLineHeightState(resolvedLineHeight);
    applyNoteLineHeight(resolvedLineHeight);
    const storedCodeLineHeight = localStorage.getItem(storageKey("codeLineHeight"));
    const codeLh = storedCodeLineHeight === null ? NaN : Number(storedCodeLineHeight);
    const resolvedCodeLineHeight =
      Number.isFinite(codeLh) && codeLh >= CODE_LINE_HEIGHT_MIN && codeLh <= CODE_LINE_HEIGHT_MAX
        ? codeLh
        : null;
    setCodeLineHeightState(resolvedCodeLineHeight);
    applyCodeLineHeight(resolvedCodeLineHeight);
    const resolvedWidth =
      Number.isFinite(width) && width >= NOTE_WIDTH_MIN && width <= NOTE_WIDTH_MAX
        ? width
        : defaultNoteWidth;
    setNoteWidthState(resolvedWidth);
    applyNoteWidth(resolvedWidth);
    // The schema's own rule, so a stored 0 means off here too rather than
    // failing a range check and coming back as five seconds.
    const resolvedAutosaveDelay = parseAutosaveDelayMs(
      autosaveDelay,
      defaultAutosaveDelayMs,
    );
    setAutosaveDelayMsState(resolvedAutosaveDelay);
    setReadAfterSaveState(readAfterSaveOn);
    setHistoryLayoutState(
      resolveWorkspaceSynced(storageKey("historyLayout"), defaultHistoryLayout) === "split"
        ? "split"
        : "vertical",
    );
    setHtmlBlocksState(
      resolveWorkspaceSynced(storageKey("htmlBlocks"), defaultHtmlBlocks) === "text" ? "text" : "render",
    );
    // Stable server-provided values; this runs once to hydrate from storage.
  }, [
    betaDefault,
    defaultShowDotDirs,
    defaultShowClaudeMd,
    defaultShowImages,
    defaultSearchSort,
    defaultLanguage,
    defaultFolderIcon,
    defaultUntitledName,
    defaultNoteFont,
    defaultInterfaceFont,
    defaultCodeFont,
    defaultNoteFontSize,
    defaultNoteLineHeight,
    defaultNoteWidth,
    defaultAutosaveDelayMs,
    defaultReadAfterSave,
    defaultKeybindings,
    defaultBackgroundImage,
    defaultBackgroundVeil,
  ]);

  // Today's note is defined much further down — it needs the file tree and the
  // locale — so the shortcut reads it through a ref rather than the whole
  // listener waiting for it.
  const openDailyNoteRef = useRef<() => void>(() => {});

  useWorkspaceEvent(
    "open-palette",
    useCallback(() => setPaletteOpen(true), []),
  );

  useWorkspaceEvent(
    "reveal-folder",
    useCallback((folderPath: string) => {
      setSidebarOpen(true);
      if (folderPath) treeControlsRef.current?.revealPath?.(folderPath);
    }, []),
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read initial online state from the browser on mount
    setIsOnline(navigator.onLine);
    function onOnline() { setIsOnline(true); }
    function onOffline() { setIsOnline(false); }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const runShortcut = useWorkspaceShortcuts({
    owner,
    repo,
    keybindings,
    setPaletteOpen,
    setSidebarOpen,
    setSettingsOpen: setSettingsOpenFromKey,
    setAccountMenuOpen,
    setProfilesOpen,
    // The workspace-wide Search view is gone; the shortcut finds a page by
    // name instead, the one search the app keeps.
    onSearchInWorkspace: () => setPaletteOpen(true),
    onShowShortcuts: showShortcuts,
    onOpenDailyNote: () => openDailyNoteRef.current(),
    captureFolder: resolveFolder(savePaths.capture, activeDir),
  });

  // Once the router.refresh() transition completes, clear the status pill and
  // fire the success toast (so "Deleted ..." only appears when the tree
  // actually reflects the change).
  const pendingSuccess = useRef<OperationOptions | null>(null);
  // Waiting their turn. Writes still run one at a time — two commits built
  // from the same parent race each other — but a second request is now
  // queued rather than refused. Refusing made sense while a spinner sat there
  // showing what it was waiting for; without one it is a rejection for no
  // visible reason, and the click is simply lost.
  const operationQueue = useRef<Array<() => void>>([]);
  const operationRunning = useRef(false);
  const runNextOperation = useCallback(() => {
    const next = operationQueue.current.shift();
    if (!next) {
      operationRunning.current = false;
      return;
    }
    next();
  }, []);
  // The sha of the tree the shell was showing when the current write started.
  // A refresh that brings back the same one did not bring the write with it.
  // Wait for a write to show up in the tree.
  //
  // Each tick re-reads the sha the shell is currently rendering: if it has
  // moved, the write arrived and the chain stops. If it has not, the replica
  // is still behind, so ask again and queue the next tick. Self-driving on
  // purpose — a refresh that answers with the same tree changes no prop, so
  // nothing would re-run an effect waiting on one.
  const treeShaRef = useRef(treeSha);
  treeShaRef.current = treeSha;
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleFrom = useCallback(
    (expecting: string | null, attempt: number) => {
      // Null means the tree could not be read at all, which asking again does
      // not mend, and the local backend, which is never behind.
      if (expecting === null) return;
      if (attempt >= TREE_SETTLE_DELAYS_MS.length) {
        // Out of patience. The write landed; only this view of it is behind,
        // and the ordinary refresh triggers still apply.
        stopAwaitingTree();
        return;
      }
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => {
        if (treeShaRef.current !== expecting) {
          stopAwaitingTree();
          return;
        }
        startTreeRefresh(() => router.refresh());
        settleFrom(expecting, attempt + 1);
      }, TREE_SETTLE_DELAYS_MS[attempt]);
    },
    [router, startTreeRefresh],
  );

  useEffect(() => {
    const stop = onWorkspaceWritten(() => {
      awaitTreeChange(treeShaRef.current, TREE_SETTLE_BUDGET_MS);
      settleFrom(treeShaRef.current, 0);
    });
    // A write this component was not around for, or was on its way out of. A
    // save navigates, so the shell that heard the announcement can be the one
    // being replaced; without this the write is simply forgotten, which is why
    // the sidebar recovered on one run and not the next from the same delay.
    const resuming = awaitedTree();
    if (resuming !== null && resuming === treeShaRef.current) {
      settleFrom(resuming, 0);
    } else if (wroteWithin(TREE_SETTLE_BUDGET_MS)) {
      awaitTreeChange(treeShaRef.current, TREE_SETTLE_BUDGET_MS);
      settleFrom(treeShaRef.current, 0);
    }
    return () => {
      stop();
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    };
  }, [settleFrom]);

  useEffect(() => {
    if (wasOperating.current && !pending) {
      setOperationMessage(null);
      const opts = pendingSuccess.current;
      pendingSuccess.current = null;
      if (opts?.success) {
        toastCtx?.toast("success", opts.success, {
          action: opts.successAction,
        });
      }

      // The next queued write starts from the freshest view we have.
      runNextOperation();
    }
    wasOperating.current = pending;
  }, [pending, toastCtx, runNextOperation]);

  // Run a GitHub write. Nothing about it is modal: the request goes out, the
  // app stays usable, and the result arrives as a toast when it lands — which
  // for a delete carries its Undo. What it no longer does is hold a spinner in
  // front of you for the whole round trip; the thin bar at the top edge is the
  // only thing that marks one as in flight.
  function performOperation(
    message: string,
    fn: (setMsg: (m: string) => void) => Promise<void>,
    opts: OperationOptions,
  ) {
    const start = () => {
      setOperationMessage(message);
      fn((msg) => setOperationMessage(msg))
        .then(() => {
          wasOperating.current = true;
          pendingSuccess.current = opts ?? null;
          // The tree this write changed may not be the one the refresh below
          // reads back; say so, and the settle loop keeps asking.
          workspaceWasWritten();
          startTransition(() => {
            router.refresh();
          });
        })
        .catch((err) => {
          setOperationMessage(null);
          // A failure ends this operation's turn too, or everything queued
          // behind it would wait on a refresh that is never coming.
          runNextOperation();
          if (err instanceof HandledOperationError) return;
          const msg =
            err instanceof Error ? err.message : "An error occurred";
          toastCtx?.toast("error", msg, {
            action: {
              label: "Retry",
              onClick: () => performOperation(message, fn, opts),
            },
          });
        });
    };

    if (operationRunning.current) {
      operationQueue.current.push(start);
      return;
    }
    operationRunning.current = true;
    start();
  }

  // Auto-save: settings changes are committed to the workspace's `.workspace-md/`
  // directory automatically. saveSettingsToWorkspace reads from latestSettingsRef
  // rather than the render-time closure, so the debounced fire always sends the
  // current values even after a burst of toggles.
  const latestSettingsRef = useRef({
    beta,
    showDotDirs,
    showClaudeMd,
    showImages,
    showHtml,
    searchSort,
    language,
    folderIcon,
    untitledName,
    commitMessageFormat,
    dateFormat,
    defaultTemplate,
    dailyNotePath,
    dailyNoteTemplate,
    savePaths,
    noteFont,
    interfaceFont,
    codeFont,
    noteFontSize,
    noteLineHeight,
    noteWidth,
    backgroundImage,
    backgroundVeil,
    cssTheme,
    isDark,
    keybindings,
    publicReadonly,
    autosaveDelayMs,
    readAfterSave,
    historyLayout,
    htmlBlocks,
    propertyKeys,
  });
  useEffect(() => {
    latestSettingsRef.current = {
      beta,
      showDotDirs,
      showClaudeMd,
      showImages,
      showHtml,
      searchSort,
      language,
      folderIcon,
      untitledName,
      commitMessageFormat,
      dateFormat,
      defaultTemplate,
      dailyNotePath,
      dailyNoteTemplate,
      savePaths,
      noteFont,
      interfaceFont,
      codeFont,
      noteFontSize,
      noteLineHeight,
      noteWidth,
      backgroundImage,
      backgroundVeil,
      cssTheme,
      isDark,
      keybindings,
      publicReadonly,
      autosaveDelayMs,
      readAfterSave,
      historyLayout,
      htmlBlocks,
      propertyKeys,
    };
  }, [
    beta,
    showDotDirs,
    showClaudeMd,
    showImages,
    showHtml,
    searchSort,
    language,
    folderIcon,
    untitledName,
    commitMessageFormat,
    dateFormat,
    defaultTemplate,
    dailyNotePath,
    dailyNoteTemplate,
    savePaths,
    noteFont,
    interfaceFont,
    codeFont,
    noteFontSize,
    noteLineHeight,
    noteWidth,
    backgroundImage,
    backgroundVeil,
    cssTheme,
    isDark,
    keybindings,
    publicReadonly,
    autosaveDelayMs,
    readAfterSave,
    historyLayout,
    htmlBlocks,
    propertyKeys,
  ]);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // In-dialog settings (theme, fonts, note width, the toggles) are pushed to the
  // workspace only when the user clicks Save in the dialog, not on every change.
  // This tracks whether any of them changed since the last save so the Save
  // button can enable itself and show "unsaved changes". (Font size is
  // per-device and never pushed; keybindings save on their own from the
  // shortcuts modal.)
  const [settingsDirty, setSettingsDirty] = useState(false);
  const markSettingsDirty = () => {
    setSettingsDirty(true);
    // A change after a save is unsaved again, not "saved".
    setSaveState((v) => (v === "saved" ? "idle" : v));
  };

  // The panes read the settings as they open: again, once Settings is shut on
  // something saved.
  const settingsSavedRef = useRef(false);
  useEffect(() => {
    if (saveState === "saved") settingsSavedRef.current = true;
    if (settingsOpen || !settingsSavedRef.current) return;
    settingsSavedRef.current = false;
    if (split) reloadPanes();
  }, [saveState, settingsOpen, split]);

  const saveSettingsToWorkspace = async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const s = latestSettingsRef.current;
    setSaveState("saving");
    // What is saved: the same values whichever backend keeps them.
    const settingsPayload: Record<string, unknown> = {
      betaFeatures: s.beta,
      showDotDirs: s.showDotDirs,
      showClaudeMd: s.showClaudeMd,
      showImages: s.showImages,
      showHtml: s.showHtml,
      searchSort: s.searchSort,
      language: s.language,
      folderIcon: s.folderIcon,
      untitledName: s.untitledName,
      commitMessageFormat: s.commitMessageFormat,
      dateFormat: s.dateFormat,
      defaultTemplate: s.defaultTemplate,
      dailyNotePath: s.dailyNotePath,
      dailyNoteTemplate: s.dailyNoteTemplate,
      noteFolder: s.savePaths.note,
      importFolder: s.savePaths.import,
      archiveFolder: s.savePaths.archive,
      captureFolder: s.savePaths.capture,
      attachmentFolder: s.savePaths.attachment,
      noteFont: s.noteFont,
      interfaceFont: s.interfaceFont,
      codeFont: s.codeFont,
      // Font size is per-device and lives only in localStorage. Send the
      // workspace's existing value back unchanged so this save never rewrites
      // it (it still seeds the default for a brand-new device on load).
      noteFontSize: defaultNoteFontSize,
      noteLineHeight: defaultNoteLineHeight,
      noteWidth: s.noteWidth,
      backgroundImage: s.backgroundImage,
      backgroundVeil: s.backgroundVeil,
      publicReadonly: s.publicReadonly,
      autosaveDelayMs: s.autosaveDelayMs,
      readAfterSave: s.readAfterSave,
      historyLayout: s.historyLayout,
      htmlBlocks: s.htmlBlocks,
      // Hand-written in settings.json, with no control here: sent back as it
      // came so a save from the app never drops it.
      disabledMarkdownFeatures,
      propertyKeys: s.propertyKeys,
      cssTheme: s.cssTheme,
      baseColorScheme: s.isDark ? "dark" : "light",
    };
    // Every backend keeps them somewhere of its own: a repository commits the
    // three files, the local workspace writes the same three into its store
    // (lib/workspace/backend-local.ts) — never localStorage alone, which is
    // shared with every other workspace.
    try {
      try {
        await apiSaveWorkspaceSettings(owner, repo, gitRef, settingsPayload, s.keybindings);
      } catch (error) {
        if (!(error instanceof BatchApiError)) throw error;
        // Signed out: the browser is already on its way to sign in again.
        if (error.status === 401) return;
        setSaveState("error");
        toastCtx?.toast("error", error.message);
        return;
      }
      // Record what we just persisted as the synced base so this device's own
      // change isn't mistaken for a remote one on the next load (which would
      // otherwise re-adopt the workspace value and clobber later local edits).
      localStorage.setItem(storageKey("theme:base"), s.isDark ? "dark" : "light");
      localStorage.setItem(storageKey("cssTheme:base"), s.cssTheme);
      localStorage.setItem(storageKey("showDotDirs:base"), String(s.showDotDirs));
      localStorage.setItem(storageKey("showClaudeMd:base"), String(s.showClaudeMd));
      localStorage.setItem(storageKey("showImages:base"), String(s.showImages));
      localStorage.setItem(storageKey("showHtml:base"), String(s.showHtml));
      localStorage.setItem(storageKey("searchSort:base"), s.searchSort);
      localStorage.setItem(storageKey("language:base"), s.language);
      localStorage.setItem(storageKey("folderIcon:base"), s.folderIcon);
      localStorage.setItem(storageKey("untitledName:base"), s.untitledName);
      localStorage.setItem(
        storageKey("commitMessageFormat:base"),
        s.commitMessageFormat,
      );
      localStorage.setItem(storageKey("dateFormat:base"), s.dateFormat);
      localStorage.setItem(storageKey("defaultTemplate:base"), s.defaultTemplate);
      localStorage.setItem(storageKey("dailyNotePath:base"), s.dailyNotePath);
      localStorage.setItem(storageKey("dailyNoteTemplate:base"), s.dailyNoteTemplate);
      localStorage.setItem(storageKey("noteFolder:base"), s.savePaths.note);
      localStorage.setItem(storageKey("importFolder:base"), s.savePaths.import);
      localStorage.setItem(storageKey("archiveFolder:base"), s.savePaths.archive);
      localStorage.setItem(storageKey("captureFolder:base"), s.savePaths.capture);
      localStorage.setItem(storageKey("attachmentFolder:base"), s.savePaths.attachment);
      localStorage.setItem(storageKey("backgroundImage:base"), s.backgroundImage);
      localStorage.setItem(
        storageKey("backgroundVeil:base"),
        String(s.backgroundVeil),
      );
      localStorage.setItem(storageKey("noteFont:base"), s.noteFont);
      localStorage.setItem(storageKey("interfaceFont:base"), s.interfaceFont);
      localStorage.setItem(storageKey("codeFont:base"), s.codeFont);
      // No noteFontSize:base — font size is per-device (localStorage only) and
      // never synced from the workspace, so there's no synced base to track.
      localStorage.setItem(storageKey("noteWidth:base"), String(s.noteWidth));
      localStorage.setItem(storageKey("autosaveDelayMs:base"), String(s.autosaveDelayMs));
      localStorage.setItem(storageKey("readAfterSave:base"), String(s.readAfterSave));
      localStorage.setItem(storageKey("historyLayout:base"), s.historyLayout);
      localStorage.setItem(storageKey("htmlBlocks:base"), s.htmlBlocks);
      localStorage.setItem(storageKey("beta:base"), String(s.beta));
      localStorage.setItem(storageKey("keybindings:base"), JSON.stringify(s.keybindings));
      setSettingsDirty(false);
      setSaveState("saved");
      if (savedResetRef.current) clearTimeout(savedResetRef.current);
      savedResetRef.current = setTimeout(() => setSaveState("idle"), 2500);
    } catch {
      setSaveState("error");
      toastCtx?.toast("error", "Failed to save settings");
    }
  };

  // ⌘S / Ctrl+S in the settings dialog saves the settings, as the save bar's
  // button does — the same chord that saves a note.
  const saveSettingsRef = useRef(saveSettingsToWorkspace);
  saveSettingsRef.current = saveSettingsToWorkspace;
  const settingsSavableRef = useRef(false);
  settingsSavableRef.current = !readOnly && saveState !== "saving" && (settingsDirty || saveState === "error");
  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      e.stopPropagation();
      if (settingsSavableRef.current) void saveSettingsRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [settingsOpen]);

  // Schedule a debounced auto-save after a settings change so a burst of
  // toggles coalesces into a single commit. Skipped while offline — the change
  // stays in localStorage and the next online change (or manual retry) pushes
  // the latest values.
  const scheduleSettingsSave = () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (!isOnline) return;
    saveTimerRef.current = setTimeout(() => {
      void saveSettingsToWorkspace();
    }, 1000);
  };

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (savedResetRef.current) clearTimeout(savedResetRef.current);
    };
  }, []);

  const toggleTheme = () => {
    setDark(!isDark);
    markSettingsDirty();
  };

  const changeCssTheme = (name: string) => {
    setCssThemeChoice(name);
    markSettingsDirty();
  };

  const changeSearchSort = (value: SearchSort) => {
    setSearchSort(value);
    localStorage.setItem(storageKey("searchSort"), value);
    markSettingsDirty();
  };

  const changeUntitledName = (value: UntitledNameSource) => {
    setUntitledName(value);
    localStorage.setItem(storageKey("untitledName"), value);
    markSettingsDirty();
  };

  // Typed one keystroke at a time, so the raw text is what is stored and the
  // normalising happens where the value is *used*. Cleaning as you type would
  // fight the typing — a half-written "Work/" would lose its slash.
  const FOLDER_KEYS: Record<keyof NoteFolders, string> = {
    note: storageKey("noteFolder"),
    import: storageKey("importFolder"),
    archive: storageKey("archiveFolder"),
    capture: storageKey("captureFolder"),
    attachment: storageKey("attachmentFolder"),
  };

  const changeFolder = (kind: keyof NoteFolders, value: string) => {
    setFolders((prev) => ({ ...prev, [kind]: value }));
    localStorage.setItem(FOLDER_KEYS[kind], value);
    markSettingsDirty();
  };

  const changeDateFormat = (value: string) => {
    setDateFormat(value);
    localStorage.setItem(storageKey("dateFormat"), value);
    markSettingsDirty();
  };

  const changeCommitMessageFormat = (value: string) => {
    setCommitMessageFormat(value);
    localStorage.setItem(storageKey("commitMessageFormat"), value);
    markSettingsDirty();
  };

  const changeDefaultTemplate = (value: string) => {
    setDefaultTemplate(value);
    localStorage.setItem(storageKey("defaultTemplate"), value);
    markSettingsDirty();
  };

  const changeDailyNotePath = (value: string) => {
    setDailyNotePath(value);
    localStorage.setItem(storageKey("dailyNotePath"), value);
    markSettingsDirty();
  };

  const changeDailyNoteTemplate = (value: string) => {
    setDailyNoteTemplate(value);
    localStorage.setItem(storageKey("dailyNoteTemplate"), value);
    markSettingsDirty();
  };

  const changeFolderIcon = (value: FolderIconStyle) => {
    setFolderIcon(value);
    localStorage.setItem(storageKey("folderIcon"), value);
    markSettingsDirty();
  };

  const changeLanguage = (value: Language) => {
    setLanguage(value);
    localStorage.setItem(storageKey("language"), value);
    applyLanguage(resolveLocale(value, browserLanguages()));
    markSettingsDirty();
  };

  const changeNoteFont = (value: NoteFont) => {
    setNoteFont(value);
    localStorage.setItem(storageKey("noteFont"), value);
    applyNoteFont(value);
    markSettingsDirty();
  };

  const changeInterfaceFont = (value: NoteFont) => {
    setInterfaceFont(value);
    localStorage.setItem(storageKey("interfaceFont"), value);
    applyInterfaceFont(value);
    markSettingsDirty();
  };

  const changeCodeFont = (value: NoteFont) => {
    setCodeFont(value);
    localStorage.setItem(storageKey("codeFont"), value);
    applyCodeFont(value);
    markSettingsDirty();
  };

  const changeNoteFontSize = (value: number) => {
    const clamped = Math.min(NOTE_FONT_SIZE_MAX, Math.max(NOTE_FONT_SIZE_MIN, value));
    setNoteFontSizeState(clamped);
    // Per-device: persist to this browser's localStorage only and never push it
    // to the workspace, so the size doesn't follow the user to their other devices.
    localStorage.setItem(storageKey("noteFontSize"), String(clamped));
    applyNoteFontSize(clamped);
  };

  const changeNoteLineHeight = (value: number) => {
    const clamped = Math.min(NOTE_LINE_HEIGHT_MAX, Math.max(NOTE_LINE_HEIGHT_MIN, value));
    setNoteLineHeightState(clamped);
    // Per-device, for the same reason the font size is: how much air a screen
    // wants is a property of the screen, not of the vault.
    localStorage.setItem(storageKey("noteLineHeight"), String(clamped));
    applyNoteLineHeight(clamped);
  };

  const changeCodeLineHeight = (value: number | null) => {
    // Per-device, like the body's line height. Null goes back to following it.
    if (value === null) {
      setCodeLineHeightState(null);
      localStorage.removeItem(storageKey("codeLineHeight"));
      applyCodeLineHeight(null);
      return;
    }
    const clamped = Math.min(CODE_LINE_HEIGHT_MAX, Math.max(CODE_LINE_HEIGHT_MIN, value));
    setCodeLineHeightState(clamped);
    localStorage.setItem(storageKey("codeLineHeight"), String(clamped));
    applyCodeLineHeight(clamped);
  };

  const changeNoteWidth = (value: number) => {
    const clamped = Math.min(NOTE_WIDTH_MAX, Math.max(NOTE_WIDTH_MIN, value));
    setNoteWidthState(clamped);
    localStorage.setItem(storageKey("noteWidth"), String(clamped));
    applyNoteWidth(clamped);
    markSettingsDirty();
  };

  const changeAutosaveDelayMs = (value: number) => {
    // 0 is its own answer — autosave off — rather than the bottom of the
    // range. Same rule as the settings file and the mount-time read.
    const clamped = parseAutosaveDelayMs(value, defaultAutosaveDelayMs);
    setAutosaveDelayMsState(clamped);
    localStorage.setItem(storageKey("autosaveDelayMs"), String(clamped));
    markSettingsDirty();
  };

  function changeHistoryLayout(value: HistoryLayout) {
    setHistoryLayoutState(value);
    localStorage.setItem(storageKey("historyLayout"), value);
    markSettingsDirty();
  }

  function changeHtmlBlocks(value: HtmlBlocks) {
    setHtmlBlocksState(value);
    localStorage.setItem(storageKey("htmlBlocks"), value);
    markSettingsDirty();
  }
  useEffect(() => {
    changeHistoryLayoutRef.current = changeHistoryLayout;
    changeCssThemeRef.current = changeCssTheme;
    openComposeRef.current = () =>
      pane === null ? openCompose() : void paneHost()?.compose(pane);
  });

  const toggleReadAfterSave = (val: boolean) => {
    setReadAfterSaveState(val);
    localStorage.setItem(storageKey("readAfterSave"), String(val));
    markSettingsDirty();
  };

  function handleNavigate() {
    // Keep the sidebar pinned on desktop; collapse it on mobile after navigating.
    if (!isDesktop()) setSidebarOpen(false);
    setNavigating(true);
  }

  const toggleDotDirs = (val: boolean) => {
    setShowDotDirs(val);
    localStorage.setItem(storageKey("showDotDirs"), String(val));
    markSettingsDirty();
  };

  const toggleClaudeMd = (val: boolean) => {
    setShowClaudeMd(val);
    localStorage.setItem(storageKey("showClaudeMd"), String(val));
    markSettingsDirty();
  };

  const toggleImages = (val: boolean) => {
    setShowImages(val);
    localStorage.setItem(storageKey("showImages"), String(val));
    markSettingsDirty();
  };

  const toggleHtml = (val: boolean) => {
    setShowHtml(val);
    localStorage.setItem(storageKey("showHtml"), String(val));
    markSettingsDirty();
  };

  // An arrangement changed. Both lines are written out every time, whole: a
  // drag can move a button from one row to the other, so neither line is the
  // whole answer on its own, and a line that only named what moved could not
  // say where the rest went.
  /**
   * What is in the wallpaper folder, for the background picker. Only when this
   * backend can serve an image at all: the local workspace has no asset route,
   * so there is nothing to point `background-image` at and the setting has
   * nothing to offer (the same reason a local note cannot embed one).
   */
  const backgroundChoices = useMemo(
    () => (capabilities.assets ? wallpaperNames(nodes) : []),
    [capabilities.assets, nodes],
  );

  /**
   * Commit a converted wallpaper and choose it.
   *
   * The upload route refuses to overwrite, so the name was made free against
   * the folder's current contents before this was called. The tree is
   * refreshed afterwards for the same reason the picker reads it: it is where
   * the list of wallpapers comes from, and the new one has to be in it.
   */
  const uploadWallpaper = async (name: string, webp: Blob) => {
    const path = `${WALLPAPER_DIR}/${name}`;
    try {
      await apiUploadAsset(owner, repo, gitRef, path, await fileToBase64(webp));
    } catch (error) {
      if (!(error instanceof BatchApiError)) throw error;
      // Signed out: the browser is already on its way to sign in again.
      if (error.status === 401) return;
      throw new Error(error.message || t("settings.background.addFailed"));
    }
    changeBackgroundImage(name);
    startTreeRefresh(() => router.refresh());
    toastCtx?.toast("success", `Added wallpaper "${name}"`);
  };

  // Settings → Text: the workspace's own font files, offered in the pickers.
  const workspaceFonts = useMemo(
    () => (capabilities.assets ? workspaceFontNames(nodes) : []),
    [capabilities.assets, nodes],
  );
  // The list as one string, so the effect below runs when the files change
  // and not every time the tree is read again.
  const workspaceFontsKey = workspaceFonts.join("\n");

  /**
   * Check, commit and list a font file. Checked here first — its size, its
   * extension and that its first bytes are a font — so a wrong file is turned
   * away before it is read into memory and sent; the upload route checks the
   * bytes again, since anything can call it.
   */
  const addWorkspaceFont = async (file: File) => {
    if (file.size > MAX_FONT_BYTES) throw new Error(t("settings.font.add.tooLarge"));
    const name = fontFileName(file.name, workspaceFonts);
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (!name || !fontBytesMatch(head, name)) throw new Error(t("settings.font.add.notFont"));
    try {
      await apiUploadAsset(owner, repo, gitRef, `${FONTS_DIR}/${name}`, await fileToBase64(file));
    } catch (error) {
      if (!(error instanceof BatchApiError)) throw error;
      if (error.status === 401) return;
      throw new Error(error.message || t("settings.font.add.notFont"));
    }
    startTreeRefresh(() => router.refresh());
    toastCtx?.toast("success", t("settings.font.added", { name }));
  };

  /**
   * The workspace's font files, told to the browser: an @font-face for each
   * at its address (a blob URL in the local workspace, whose files are bytes
   * in this browser) and the classes that switch one on, in one <style>.
   * Taken down again when the workspace is left, with the blob URLs.
   */
  useEffect(() => {
    const names = workspaceFontsKey ? workspaceFontsKey.split("\n") : [];
    let alive = true;
    const blobs: string[] = [];
    void Promise.all(
      names.map(async (name) => {
        const raw = backendFor(owner, repo).assetUrl(owner, repo, gitRef, `${FONTS_DIR}/${name}`);
        const url = raw ? await loadableUrl(raw) : null;
        if (url?.startsWith("blob:")) blobs.push(url);
        return url ? { name, url } : null;
      }),
    ).then((files) => {
      if (!alive) return;
      let style = document.getElementById("wsd-workspace-fonts");
      if (!style) {
        style = document.createElement("style");
        style.id = "wsd-workspace-fonts";
        document.head.append(style);
      }
      style.textContent = workspaceFontsCss(files.filter((f): f is { name: string; url: string } => !!f));
    });
    return () => {
      alive = false;
      document.getElementById("wsd-workspace-fonts")?.remove();
      for (const url of blobs) URL.revokeObjectURL(url);
    };
  }, [workspaceFontsKey, owner, repo, gitRef]);

  const changeBackgroundImage = (path: string) => {
    setBackgroundImage(path);
    localStorage.setItem(storageKey("backgroundImage"), path);
    markSettingsDirty();
  };

  const changeBackgroundVeil = (percent: number) => {
    const veil = clampVeil(percent);
    setBackgroundVeil(veil);
    localStorage.setItem(storageKey("backgroundVeil"), String(veil));
    markSettingsDirty();
  };

  /**
   * The photograph onto the page, and off it again when this workspace is
   * left.
   *
   * An effect rather than a line in each setter, because the address depends
   * on the workspace as well as on the setting — a vault path means nothing
   * without knowing which repository and which ref it is a path in. The
   * cleanup is what matters on the way out: the attribute lives on <html>,
   * which outlives this component, so a photo left on would follow the reader
   * to the docs site.
   */
  useEffect(() => {
    const url = backgroundImage
      ? backendFor(owner, repo).assetUrl(
          owner,
          repo,
          gitRef,
          wallpaperPath(backgroundImage),
        )
      : null;
    // A local workspace's photo is bytes in this browser: made a blob URL
    // first (lib/workspace/local-media.ts). Anything else is used as given.
    let alive = true;
    if (url) {
      void loadableUrl(url).then((loadable) => {
        if (alive) applyBackgroundPhoto(loadable, backgroundVeil);
      });
    } else {
      applyBackgroundPhoto(null, backgroundVeil);
    }
    return () => {
      alive = false;
      applyBackgroundPhoto(null, backgroundVeil);
    };
  }, [backgroundImage, backgroundVeil, owner, repo, gitRef]);

  // The beta category only exists in the rail once the build number has been
  // tapped — or if beta is already on, so nobody is left with the features
  // running and no switch (see lib/workspace/dev-unlock.ts).
  const betaVisible = betaSettingsVisible({ unlocked: devUnlocked, betaOn: beta });
  const settingsCategories = useMemo(
    () =>
      SETTINGS_CATEGORIES.filter((c) => {
        if (c.key === "beta") return betaVisible;
        // Both of its settings are about a repository other people can
        // reach, and only its writer may change them; elsewhere the tab
        // would open onto nothing.
        if (c.key === "sharing") return capabilities.sharing && !readOnly;
        return true;
      }),
    [betaVisible, capabilities.sharing, readOnly],
  );
  visibleCats.current = settingsCategories;

  const tapBuildNumber = () => {
    const result = tap(buildTaps.current, devUnlocked);
    buildTaps.current = result.count;
    if (result.unlocked) {
      setDevUnlocked(true);
      localStorage.setItem(DEV_UNLOCK_KEY, "true");
      toastCtx?.toast("success", t("settings.build.unlocked"));
    } else if (result.countdown !== null) {
      toastCtx?.toast(
        "info",
        result.countdown === 1
          ? t("settings.build.countdown.one")
          : t("settings.build.countdown", { n: result.countdown }),
      );
    }
  };

  const relockBeta = () => {
    setDevUnlocked(false);
    buildTaps.current = 0;
    localStorage.removeItem(DEV_UNLOCK_KEY);
    // The category is about to vanish from under the cursor, so step back to
    // the first one rather than leaving the pane rendering nothing.
    setSettingsCategory("general");
    toastCtx?.toast("info", t("settings.beta.hidden"));
  };

  const toggleBeta = (val: boolean) => {
    setBeta(val);
    localStorage.setItem(storageKey("beta"), String(val));
    markSettingsDirty();
  };

  // Repo-level access policy (not per-device): no localStorage mirror — the
  // committed .workspace-md/settings.json value (defaultPublicReadonly) is
  // authoritative on load. Saved to the workspace on the Settings dialog's Save.
  const togglePublicReadonly = (val: boolean) => {
    setPublicReadonly(val);
    markSettingsDirty();
  };

  // Settings → Properties: the keys a note's properties panel offers.
  const changePropertyKeys = (next: PropertyKeySpec[]) => {
    setPropertyKeys(next);
    markSettingsDirty();
  };

  // Rebind one action (from the shortcuts modal) or reset the whole map.
  // Persisted like every other workspace-synced setting: localStorage now, a
  // debounced commit to .workspace-md/keybindings.json shortly after.
  const applyKeybindings = (next: AppKeybindings) => {
    setKeybindings(next);
    localStorage.setItem(storageKey("keybindings"), JSON.stringify(next));
    scheduleSettingsSave();
  };
  const changeKeybinding = (action: KeybindingActionId, chords: string[]) => {
    applyKeybindings({ ...keybindings, [action]: chords });
  };
  const resetKeybindings = () => {
    applyKeybindings({ ...DEFAULT_KEYBINDINGS });
  };

  // `auto` means "whatever the browser asks for", so it is resolved here rather
  // than stored resolved — see the language state above.
  const locale = resolveLocale(language, acceptLanguages ?? browserLanguages());
  useEffect(() => {
    applyLanguage(locale);
  }, [locale]);
  // The provider below is inside this component's own tree, so useT() here
  // would not see it — the settings dialog translates through the locale
  // directly. Everything under the shell uses the hook.
  const t = useMemo<Translate>(
    () => (key, vars) => translate(locale, key, vars),
    [locale],
  );

  // The second half of the window title (see applyTitleRef): the backend's
  // name for the workspace — the repository, a linked folder — or "Local
  // workspace" where it has none. The local store's state is subscribed to
  // so that linking or switching a folder renames the window.
  useLocalBackendInfo();
  const workspaceName = backendFor(owner, repo).workspaceName(owner, repo) ?? t("shell.localWorkspace");
  useEffect(() => {
    workspaceNameRef.current = workspaceName;
    applyTitleRef.current();
  }, [workspaceName]);

  // Going offline and coming back are toasts, like every other notice — not a
  // band across the top of the screen. The first answer the browser gives is
  // only news when it is "offline"; after that, every change is.
  const onlineSeenRef = useRef<boolean | null>(null);
  // Only where saving needs the network. A local workspace saves on the
  // device either way, and "saved once you reconnect" would not be true there.
  const savesOverNetwork = backendFor(owner, repo).capabilities.sharing;
  useEffect(() => {
    if (!savesOverNetwork) return;
    const before = onlineSeenRef.current;
    onlineSeenRef.current = isOnline;
    if (before === null) {
      if (!isOnline) toastCtx?.toast("info", t("shell.offline"), { duration: 10_000 });
      return;
    }
    if (before === isOnline) return;
    if (isOnline) toastCtx?.toast("success", t("shell.online"));
    else toastCtx?.toast("info", t("shell.offline"), { duration: 10_000 });
  }, [isOnline, toastCtx, t, savesOverNetwork]);

  /**
   * Today's note: open it, or start it.
   *
   * The date comes from this browser's clock, not the server's — a daily note
   * decided in UTC is the wrong day for nine hours of every evening in Japan.
   * A note that does not exist yet opens as a draft seeded from the configured
   * template, and is written only when it is saved, like any other new note.
   */
  const openDailyNote = useCallback(() => {
    // A beta feature: with beta off, the shortcut does nothing.
    if (!beta) return;
    const action = dailyNoteAction({
      format: dailyNotePath,
      paths: blobPaths(nodes),
      template: dailyNoteTemplate,
    });
    if (action.kind === "unavailable") {
      toastCtx?.toast("error", t(`dailyNote.problem.${action.problem}` as never));
      // Nothing is configured yet, so the useful thing to do is open the place
      // where it is configured. The other three problems are a format that is
      // set but wrong, which is a correction to make where it already is.
      if (action.problem === "unset") {
        setSettingsCategory("beta");
        setSettingsOpen(true);
      }
      return;
    }
    if (action.kind === "open") {
      router.push(noteHref(owner, repo, action.path));
      return;
    }
    const query = new URLSearchParams({ path: action.path });
    if (action.template) query.set("template", action.template);
    router.push(`${workspaceRootHref(owner, repo)}/new?${query.toString()}`);
  }, [
    beta,
    dailyNotePath,
    dailyNoteTemplate,
    nodes,
    toastCtx,
    t,
    router,
    owner,
    repo,
    setSettingsCategory,
    setSettingsOpen,
  ]);
  useEffect(() => {
    openDailyNoteRef.current = openDailyNote;
  }, [openDailyNote]);

  // The desktop's navigation bar (drawn near the end of the tree): the home,
  // page search — find a page by its name, the one search the app keeps — a
  // new note, and today's note while beta is on. Icons alone; the label is
  // the accessible name and the tooltip.
  const navRow: ToolbarItem[] = [
    {
      id: "notes",
      icon: <HomeIcon />,
      label: t("home.title"),
      pressed: atRoot,
      onSelect: () => router.push(workspaceRootHref(owner, repo)),
    },
    // The graph is a beta feature: its button exists only while beta is on.
    ...(beta
      ? [
          {
            id: "graph",
            icon: <GraphIcon />,
            label: t("graph.title"),
            pressed: atGraph,
            onSelect: () => router.push(graphHref(owner, repo)),
          },
        ]
      : []),
    {
      id: "types",
      icon: <TypesIcon />,
      label: t("types.title"),
      pressed: atTypes,
      onSelect: () => router.push(typesHref(owner, repo)),
    },
    {
      id: "protocols",
      icon: <ProtocolIcon />,
      label: t("protocols.title"),
      pressed: atProtocols,
      onSelect: () => router.push(protocolsHref(owner, repo)),
    },
    {
      id: "search",
      icon: <SearchIcon />,
      label: t("shell.search"),
      hint: "⌘K",
      onSelect: openPalette,
    },
    ...(readOnly
      ? []
      : [
          {
            id: "new-note",
            icon: <PlusIcon />,
            label: t("shell.newNote"),
            onSelect: () => openComposeRef.current(),
          },
        ]),
    ...(beta && !readOnly
      ? [
          {
            id: "daily-note",
            icon: <CalendarIcon />,
            label: t("shell.nav.today"),
            onSelect: openDailyNote,
          },
        ]
      : []),
  ];

  return (
    <I18nProvider locale={locale}>
    <PluginProvider owner={owner} repo={repo} gitRef={gitRef} paths={treeFilePaths}>
    <ImagePreviewProvider>
    <div
      className="flex min-h-0 flex-1 flex-col [--header-h:60px]"
      onTouchStart={onTouchStart}
      onTouchMove={onDrawerMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onDrawerCancel}
    >

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Always there on a phone, faded rather than mounted: a drag paints
            its opacity frame by frame, so it has to exist before the menu is
            open. Hidden (not just transparent) when shut, so its backdrop
            blur is not being worked out behind every frame of the note. */}
        <div
          ref={drawerScrimRef}
          className={`wsd-outside-panes wsd-glass-scrim fixed inset-0 z-40 transition-[opacity,visibility] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] md:hidden ${
            sidebarOpen ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
          }`}
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />

        <aside
          ref={drawerPanelRef}
          style={{ "--sidebar-w": `${sidebarWidth}px` } as React.CSSProperties}
          className={[
            // Mobile: full height from the very top of the screen (there's no
            // header bar to dock under anymore — the floating hamburger, which
            // morphs into the close control, renders after this aside so it
            // paints on top at the same z-index; the wrapper inside pads down
            // to clear it), and 90% wide — nearly the whole screen for the
            // tree, while the remaining strip keeps the backdrop reachable so a
            // tap beside the drawer dismisses it. It slides in and out.
            "wsd-outside-panes",
            "fixed inset-y-0 left-0 z-50 flex w-[90%] flex-col transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
            // Glass, not a flat panel: on a phone this is a drawer over the
            // note, and the blur is what lets it be translucent without the
            // note's words showing through the file names. Its own shadow
            // comes from `shadow-xl` below, only while it is open, so it takes
            // the material without the lift.
            "wsd-glass wsd-glass-thick border-r",
            // Desktop: static and in-flow, so there is nowhere to slide to —
            // it opens and closes by its own width instead, and the note beside
            // it takes up the slack on its own (flex-1). The contents keep a
            // fixed width in the wrapper below so the tree is revealed rather
            // than reflowed on every frame, which needs this to clip them.
            "md:static md:inset-auto md:h-full md:overflow-hidden",
            // Never animate while dragging the resize handle: the width would
            // trail the pointer by the length of the transition.
            // The curve the edge tab rides it on (.wsd-edge-tab-rail), so the two
            // move as one.
            resizing ? "md:select-none md:transition-none" : "md:transition-[width] md:duration-300 md:ease-[cubic-bezier(0.32,0.72,0,1)]",
            // No `translate-x-0` when it is open, and none on desktop where it
            // never slides at all. Tailwind v4 writes these to the standalone
            // `translate` property, and a `translate` of `0px` makes this
            // element a backdrop root exactly as a `transform` would — which
            // left everything glass inside the drawer (the account footer, its
            // menu) blurring an empty backdrop instead of the page. An absent
            // translate still animates: `none` interpolates against the offset.
            sidebarOpen
              ? "shadow-xl md:w-[var(--sidebar-w)]"
              : "-translate-x-full md:w-0 md:translate-none md:border-r-0",
          ].join(" ")}
        >
          {/* Holds the sidebar's own width so the contents don't squash as the
              element around them animates open or shut. */}
          {/* The phone's floating hamburger sits over this column, so the tab
              row below pads down to clear it. Desktop's cluster does not — it
              lives in the content column, beside this one — so there it keeps
              the ordinary top padding. */}
          {/* From `md` up the top padding is the same
              `--wsd-top-inset + 0.75rem` the content column's floating cluster
              uses, so opening the sidebar puts its row of views on exactly the
              line the open page's own controls sit on rather than 4px above
              them. */}
          <div
            ref={drawerContentsRef}
            data-open={sidebarOpen}
            // On a phone the row of views sits on the line the floating
            // hamburger uses (top inset + 0.75rem). The hamburger is under the
            // open menu, not over it: the menu shuts by swiping it left or
            // tapping beside it, so the row has the whole width.
            className="wsd-drawer-contents flex h-full w-full flex-col px-2 pb-2 pt-[calc(var(--wsd-top-inset)+0.75rem)] md:w-[var(--sidebar-w)] md:pt-[calc(var(--wsd-top-inset)+0.75rem)]"
          >

          {/* Tab body — mount the file tree once so its expanded state survives
              tab switches; we just hide it when another tab is active. */}
          <div
            ref={scrollBodyRef}
            onTouchStart={onTreeBounceStart}
            onTouchMove={onTreeBounceMove}
            onTouchEnd={onTreeBounceEnd}
            onTouchCancel={onTreeBounceEnd}
            // `overflow-x-hidden` is not redundant beside `overflow-y-auto`:
            // when one axis is not `visible` the other computes to `auto`, so
            // asking for a vertical scroller silently asks for a horizontal one
            // too. A deep folder or a long name then drags the whole tree
            // sideways — measured at 4px on a phone, and there is nothing to
            // reach out there, because every row already ends in an ellipsis.
            className="wsd-sidebar-body flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain"
          >
            {/* `pb-6`: the room the fade at the scroller's foot takes, so
                the last row can be scrolled clear of it. */}
            <div style={treeBounceStyle} className="pb-6">
            {/* Marked so the resize handle's double-click can measure the
                rows on screen (components/use-sidebar-resize.ts). */}
            <div data-sidebar-tree>
              {treeIncomplete && (
                <p role="status" className="mx-2 mb-2 rounded-lg bg-amber-500/10 px-2.5 py-2 text-xs leading-snug text-amber-800 dark:text-amber-200">
                  {t("tree.incomplete")}
                </p>
              )}
              <RepositoriesTree
                repos={repos}
                currentOwner={owner}
                currentRepo={repo}
                currentGitRef={gitRef}
                currentNodes={nodes}
                showDotDirs={showDotDirs}
                showClaudeMd={showClaudeMd}
                showImages={showImages}
                showHtml={showHtml}
                folderIcon={folderIcon}
                performOperation={performOperation}
                onNavigate={handleNavigate}
                newNoteRef={newNoteRef}
                noteFolder={savePaths.note}
                defaultTemplate={defaultTemplate}
                archiveFolder={savePaths.archive}
                newFolderRef={newFolderRef}
                onCompose={openCompose}
                controlsRef={treeControlsRef}
                onAnyOpenChange={setAnyDirOpen}
                readOnly={readOnly}
              />
            </div>
            </div>
          </div>

          {/* The sidebar's toolbar, at the bottom: directly above the account
              row, outside the tree's scroller, so it stays put however far
              the tree is scrolled — and within a thumb's reach on a phone.
                No rule above it, and no ground of its own: the tree fades out
              into the sidebar just above it (`.wsd-sidebar-body`'s mask), so
              the toolbar stands on the same surface as everything around it.
              A painted fade had to name a colour, and no colour is the glass
              the sidebar is made of. */}
          {/* One control, the full width of the row: opening or shutting
              every folder at once. The way back to the home left for the
              navigation bars (the floating one beside the note, and the
              phone's under it), so this row no longer needs to share. Drawn
              as the sidebar's tile, widened, with its name beside the icon —
              a bar this wide with only a glyph in it would say less than the
              square did. */}
          <div data-toolbar="sidebar" className="shrink-0 px-1 pt-1">
            <button
              type="button"
              onClick={() => treeControlsRef.current?.toggleAll()}
              aria-expanded={anyDirOpen}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-zinc-900/[0.06] bg-zinc-900/[0.03] text-sm text-ink-muted outline-none transition-[background-color,border-color,color,scale] duration-150 ease-out hover:bg-zinc-900/[0.07] hover:text-zinc-800 focus-visible:ring-2 focus-visible:ring-blue-500/60 active:scale-[0.98] md:h-8 md:rounded-lg md:text-xs md:touch:h-10 dark:border-white/[0.07] dark:bg-white/[0.04] dark:hover:bg-white/[0.09] dark:hover:text-zinc-100 [&_svg]:h-[18px] [&_svg]:w-[18px] md:[&_svg]:h-4 md:[&_svg]:w-4"
            >
              <ExpandCollapseIcon />
              {anyDirOpen ? t("shell.collapseAll") : t("shell.expandAll")}
            </button>
          </div>

          {/* Sidebar footer — account / workspace menu. Shown for both the GitHub
              workspace (signed-in account) and the local workspace (generic label), so
              the workspace switch is always reachable.
              A panel rather than a hairline: it is the one part of the sidebar
              that is not the workspace's contents, and the rounded top edge is
              what says so. The menu it opens grows upward out of this same
              shape (see .wsd-rise-open), so the two read as one surface
              unrolling rather than a popup appearing over a rule.
              The same material as that menu, not a flat tint over it. The
              sidebar around it is already glass; a plain translucent wash on
              top of glass is a lighter patch, not a surface — it was the one
              piece of chrome here still only half the material.
              `-mx-2` cancels the column's own padding so the panel reaches the
              sidebar's edges. Inset by eight pixels it read as a card that had
              not quite landed; a footer is the bottom of the thing, so it goes
              to the sides of it. The menu follows, being pinned to this. */}
          {/* No horizontal padding of its own: the trigger inside already has
              some, and without it the menu that opens above shares this
              panel's exact left and right edges — which is the point of the
              two having one rounded top corner between them. */}
          <div
            // The account row stays put here; only the items panel above it
            // animates (see SidebarAccountMenu + SidebarRiseMenu). Side borders
            // in both states (border-x) keep the row's left/right exactly where
            // the panel's are, so nothing shifts on open — and crucially there
            // is no bottom border to nudge the row up. While open it is the
            // bottom of that one surface: it takes the panel's thick glass and
            // drops its top edge/rounding (the panel supplies the rounded top).
            // Closed, it adds the top edge and rounding to stand on its own.
            // `-mb-2` is `-mx-2`'s missing half. The column pads itself by 8px
            // on every side, and cancelling only the horizontal padding left
            // the footer floating 8px above the sidebar's bottom edge — a
            // strip of plain sidebar under a panel that is supposed to be the
            // bottom of the thing, and the more obvious for it once the menu
            // opens and the whole surface runs to the top of the screen.
            //
            // No padding of its own. What spaces the row out is the row's own
            // padding, so the row *is* this panel: hovering anywhere in it
            // lights it up, including the last few pixels against the screen
            // edge, which is exactly where a pointer lands on a control pinned
            // to the bottom. With the padding out here instead, the lit area
            // was 36px of a 53px panel and the rest was dead.
            //
            // `overflow-hidden` is what lets the row be square and still take
            // the panel's rounded top corners when the menu is closed — the
            // corners live here, on the piece that knows whether it is open.
            className={`relative -mx-2 -mb-2 mt-2 flex items-center gap-2 overflow-hidden wsd-glass wsd-glass-thick border-x ${
              accountMenuOpen ? "" : "border-t rounded-t-xl"
            }`}
          >
            <SidebarAccountMenu
              user={user}
              local={local}
              open={accountMenuOpen}
              setOpen={setAccountMenuOpen}
              onOpenSettings={openSettings}
              onSwitchWorkspace={() => setProfilesOpen(true)}
            />
          </div>
          </div>
        </aside>

        {/* Desktop sidebar resize handle */}
        {sidebarOpen && (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              startResize(e.clientX);
            }}
            // Double-click fits the column to the names it is showing, the
            // way a file manager's column divider does.
            onDoubleClick={fitToContent}
            onMouseEnter={() => setResizeHover(true)}
            onMouseLeave={() => setResizeHover(false)}
            role="separator"
            aria-orientation="vertical"
            aria-label={t("shell.resizeSidebar")}
            data-lit={edgeLit || undefined}
            className={`wsd-outside-panes hidden md:block relative -ml-px w-1 shrink-0 cursor-col-resize transition-colors duration-150 ${
              edgeLit ? "bg-blue-400/60" : "bg-transparent"
            }`}
          />
        )}

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Desktop control cluster, in place of the header bar that used
                to run across the top. It lives inside the content column, so
                "outside the sidebar" is structural: it starts where the note
                starts, and it moves when the sidebar opens or closes because
                its container does. Positioning it against the window and
                subtracting the sidebar's width would have to re-derive that
                on every resize drag and every open/close frame.
                  Three pieces. The sidebar toggle keeps a round button of its
                own — it is the desktop's hamburger. Then the arranged row,
                while the sidebar is away. Then the note's own actions in one
                stadium: `headerActions` is whatever the open note registered
                (Export, Save and the read/edit toggle for a saved note;
                Cancel and Save for one still being named), so that stadium is
                absent entirely when nothing registered any.
                  `pointer-events-none` on the row with `auto` on each
                control: the row is wider than the controls, and without this
                its empty half would swallow clicks meant for the note.
                  Search left with the header. ⌘K still opens the palette,
                which is the same search that field only ever opened. */}
            <div
              ref={clusterRowRef}
              // Out of the way while reading down the note, back on the way
              // up — the same scroll signal the phone's toolbar and FAB use.
              // It leaves by lifting and fading, not by scaling: this is a
              // pill, and scaling it collapsed its width, which read as the
              // toolbar being eaten from the right rather than leaving.
              // `aria-hidden` and `disabled` come along so a hidden control is
              // not still in the tab order waiting to be pressed blind.
              aria-hidden={!contentToolbarVisible}
              style={{
                // Same inset the sidebar and the note's first line use, so the
                // whole top edge moves together (see --wsd-top-inset in
                // globals.css).
                top: "calc(var(--wsd-top-inset) + 0.75rem)",
                // `undefined` rather than `translateY(0)` while the cluster is
                // up. Everything in here is glass, and a transform on an
                // ancestor makes it the backdrop root — so an identity one
                // would leave the navigation and the note's own pill translucent but unblurred for as long as
                // they are on screen. The slide still animates: `none`
                // interpolates against the offset as the identity.
                transform: contentToolbarVisible ? undefined : "translateY(-0.75rem)",
                opacity: contentToolbarVisible ? 1 : 0,
              }}
              // `items-start`, not centred: the note's own pill is taller than
            // these buttons, so centring dropped them 3px whenever a page
            // registered one and left them where they were when it didn't —
            // the row's controls then sat on a line that moved from page to
            // page, and never on the sidebar's. Top-aligned they always start
            // at the same inset the sidebar's row does.
            // `right-4` as well as `left-4`: the row is the width of the
            // column, which is what gives the arranged stadium below a real
            // bound to shrink inside. Without one it is sized by its contents
            // and a reader who moves ten buttons onto it runs them off the
            // page instead of folding them into "⋯".
            // `justify-end`: at the top right, clear of the editor's
            // formatting bar, which starts at the column's left. The sidebar's
            // toggle is not in here: it sits on the sidebar's edge (below).
            className="wsd-pane-chrome pointer-events-none absolute inset-x-4 z-30 hidden items-start justify-end gap-2 transition-[transform,opacity] duration-200 ease-out md:flex"
            >
              {/* Where to go — Home, Search, New note, Today — in its own
                  stadium at the head of the cluster, drawn by the same
                  component and at the same size as the note's own controls
                  beside it, icons alone. There whether the sidebar is open or
                  shut: the sidebar's row is down to expanding the tree, so
                  nothing is drawn twice. The first to fold into its "⋯" when
                  the column runs short, never the note's Save. */}
              <nav
                aria-label={t("shell.nav")}
                inert={!contentToolbarVisible}
                className="wsd-glass wsd-glass-lift pointer-events-auto flex h-9 min-w-0 touch:h-11 items-center rounded-full border px-1.5"
              >
                <SidebarToolbar
                  variant="cluster"
                  name="nav"
                  items={navRow}
                  moreLabel={t("shell.moreActions")}
                  roomRef={clusterRowRef}
                />
              </nav>
              {headerActions && headerActions.length > 0 && (
                <div
                  // The controls inside come from the note, so the wrapper is
                  // what stops reaching them while the cluster is faded out —
                  // an invisible element is still a clickable one.
                  inert={!contentToolbarVisible}
                  // The same height as the two circles beside it. Left to its
                  // contents it came to 42px against their 36 — its padding and
                  // its rim on top of a 32px button — and three controls on one
                  // line sat on two different baselines.
                  // `shrink-0`: when the column runs short it is the arranged
                  // row that gives way into its "⋯", never Save.
                  className="wsd-glass wsd-glass-lift pointer-events-auto flex h-9 shrink-0 touch:h-11 items-center rounded-full border px-1.5"
                >
                  {/* The same component as the row beside it, so the note's
                      own controls and the arranged ones are one shape rather
                      than two sets of classes that have to be kept in step. */}
                  <SidebarToolbar
                    variant="cluster"
                    name="note"
                    items={headerActions}
                    moreLabel={t("shell.moreActions")}
                  />
                </div>
              )}
            </div>

          <div
            ref={contentPaneRef}
            className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
            // Edge-swipe back to the file list. Only meaningful once a note
            // pane has replaced the empty state — at root there's nothing to
            // swipe back from.
            onTouchStart={atRoot ? undefined : onNoteSwipeStart}
            onTouchEnd={atRoot ? undefined : onNoteSwipeEnd}
          >
            <HeaderSlotContext.Provider value={headerSlotValue}>
            {/* The arrangeable buttons, in their own provider: this value is a
                new array on every render (a label and what a button does both
                follow the shell's live state) and the header slot above has to
                keep a stable identity for the effects note-view hangs on it. */}
                {/* Content-pane transition: the file list and a note are
                    distinct component trees at this position, so this ternary
                    flipping is a real mount/unmount, not just a prop update —
                    the enter/exit props below get a genuine pair to animate
                    between. Directional slides play only for navigations
                    tagged nav-forward/nav-back (see wsd-nav-* in globals.css);
                    everything else (e.g. plain router.refresh()) is untagged
                    and stays instant via `default: "none"`. */}
                  {/* With beta off, the graph's address shows the home board
                      instead: the graph is a beta feature. */}
                  {split ? null : atRoot || (atGraph && !beta) ? (
                    // The workspace home is the notes list (一覧), the same board
                    // the /notes route renders — not a blank "create a note"
                    // prompt. Rendered the same way /notes renders it (a direct
                    // content child), so its own scroll/FAB wiring behaves
                    // identically. Reopening the last note still bypasses this
                    // (RootRedirect), so the list is the default only when no
                    // note is being resumed.
                    <HomeScreen owner={owner} repo={repo} gitRef={gitRef} />
                  ) : atGraph ? (
                    <GraphScreen owner={owner} repo={repo} gitRef={gitRef} />
                  ) : atTypes ? (
                    <TypesScreen owner={owner} repo={repo} gitRef={gitRef} templates={composeTemplates} />
                  ) : atProtocols ? (
                    // useSearchParams needs a boundary of its own to render
                    // without suspending the whole shell.
                    <Suspense fallback={null}>
                      <ProtocolsScreen owner={owner} repo={repo} gitRef={gitRef} readOnly={readOnly} />
                    </Suspense>
                  ) : (
                    children
                  )}
            </HeaderSlotContext.Provider>
          </div>
          {/* The installed desktop app's tabs and panes. After the sidebar,
              which has the same z-index as the tabs, so they draw over it;
              before every dialog, so they dim with the rest of the page. */}
          <NotePanes
            owner={owner}
            repo={repo}
            // An empty or cut-short list cannot say that a note is gone.
            paths={treeIncomplete || treeFilePaths.length === 0 ? null : treeFilePaths}
            left={sidebarOpen ? sidebarWidth : 0}
            onNavigate={handleNavigate}
            onSplit={setSplit}
            runShortcut={runShortcut}
            onCompose={openCompose}
          />
          <PaneBridge />
        </div>
        {/* The desktop's sidebar toggle: a pull on the sidebar's edge —
            pressed or dragged (components/sidebar-edge-tab.tsx). */}
        <SidebarEdgeTab
          open={sidebarOpen}
          left={sidebarOpen ? sidebarWidth : 0}
          resizing={resizing}
          lit={sidebarOpen && edgeLit}
          onToggle={() => setSidebarOpen((v) => !v)}
          openLabel={t("shell.sidebar.open")}
          closeLabel={t("shell.sidebar.close")}
        />
      </div>

      {/* The phone's way into the drawer: the same pull as the desktop's
          sidebar (components/sidebar-edge-tab.tsx), on the screen's left edge,
          in place of a hamburger. It only opens — the drawer slides out over
          it and shuts by a swipe or a tap beside it — and steps aside with the
          FAB and the rest of the floating chrome while a note is read down. */}
      <SidebarEdgeTab
        placement="mobile"
        open={false}
        left={0}
        resizing={false}
        away={sidebarOpen || (contentToolbarPresent && !contentToolbarVisible)}
        onToggle={() => setSidebarOpen(true)}
        openLabel={t("shell.sidebar.open")}
        closeLabel={t("shell.sidebar.close")}
      />

      {/* Every workspace this browser can open — the local one and each GitHub
          repository — in one list (⌘⇧M). */}
      {profilesOpen && (
        <ProfileSwitcher
          onClose={() => setProfilesOpen(false)}
          owner={owner}
          repo={repo}
          repos={repos}
        />
      )}

      {pane === null && <ReminderScheduler owner={owner} repo={repo} gitRef={gitRef} />}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        nodes={nodes}
        owner={owner}
        repo={repo}
        gitRef={gitRef}
        showDotDirs={showDotDirs}
        showClaudeMd={showClaudeMd}
        defaultSort={searchSort}
      />

      {/* Settings — opened from the account menu (was a sidebar tab). Obsidian-
          style left-nav category switcher: a fixed-height dialog with a nav
          rail on the left and a scrollable content pane on the right, so the
          row count in one category never pushes the others around. */}
      {/* Settings — a full-screen "page" below md (closer to a native screen
          transition than a popover floating over the note), a centered
          floating card at md and up. */}
      {settingsOpen && (
        <SettingsDialog
          owner={owner}
          repo={repo}
          readOnly={readOnly}
          repoPrivate={repoPrivate}
          cssThemeOptions={cssThemeOptions}
          themeSlugs={themeSlugs}
          router={router}
          beta={beta}
          devUnlocked={devUnlocked}
          showDotDirs={showDotDirs}
          showClaudeMd={showClaudeMd}
          showImages={showImages}
          showHtml={showHtml}
          backgroundImage={backgroundImage}
          backgroundVeil={backgroundVeil}
          isDark={isDark}
          cssTheme={cssTheme}
          searchSort={searchSort}
          language={language}
          folderIcon={folderIcon}
          commitMessageFormat={commitMessageFormat}
          dateFormat={dateFormat}
          defaultTemplate={defaultTemplate}
          dailyNotePath={dailyNotePath}
          dailyNoteTemplate={dailyNoteTemplate}
          untitledName={untitledName}
          folders={folders}
          publicReadonly={publicReadonly}
          noteFont={noteFont}
          interfaceFont={interfaceFont}
          codeFont={codeFont}
          noteFontSize={noteFontSize}
          noteLineHeight={noteLineHeight}
          codeLineHeight={codeLineHeight}
          noteWidth={noteWidth}
          autosaveDelayMs={autosaveDelayMs}
          readAfterSave={readAfterSave}
          historyLayout={historyLayout}
          htmlBlocks={htmlBlocks}
          keybindings={keybindings}
          saveState={saveState}
          settingsCategory={settingsCategory}
          settingsDrilled={settingsDrilled}
          settingsClosing={settingsClosing}
          settingsCategoryKey={settingsCategoryKey}
          closeSettings={closeSettings}
          settingsNavRef={settingsNavRef}
          activeSettingsCat={activeSettingsCat}
          moveSettingsCategory={moveSettingsCategory}
          drillSettings={drillSettings}
          newNoteRef={newNoteRef}
          capabilities={capabilities}
          local={local}
          settingsBodyRef={settingsBodyRef}
          settingsPull={settingsPull}
          settingsSwipeBack={settingsSwipeBack}
          existingFolders={existingFolders}
          composeTemplates={composeTemplates}
          settingsDirty={settingsDirty}
          saveSettingsToWorkspace={saveSettingsToWorkspace}
          toggleTheme={toggleTheme}
          changeCssTheme={changeCssTheme}
          changeSearchSort={changeSearchSort}
          changeUntitledName={changeUntitledName}
          changeFolder={changeFolder}
          changeDateFormat={changeDateFormat}
          changeCommitMessageFormat={changeCommitMessageFormat}
          changeDefaultTemplate={changeDefaultTemplate}
          changeDailyNotePath={changeDailyNotePath}
          changeDailyNoteTemplate={changeDailyNoteTemplate}
          changeFolderIcon={changeFolderIcon}
          changeLanguage={changeLanguage}
          changeNoteFont={changeNoteFont}
          changeInterfaceFont={changeInterfaceFont}
          changeCodeFont={changeCodeFont}
          changeNoteFontSize={changeNoteFontSize}
          changeNoteLineHeight={changeNoteLineHeight}
          changeCodeLineHeight={changeCodeLineHeight}
          changeNoteWidth={changeNoteWidth}
          changeAutosaveDelayMs={changeAutosaveDelayMs}
          changeHistoryLayout={changeHistoryLayout}
          changeHtmlBlocks={changeHtmlBlocks}
          toggleReadAfterSave={toggleReadAfterSave}
          toggleDotDirs={toggleDotDirs}
          toggleClaudeMd={toggleClaudeMd}
          toggleImages={toggleImages}
          toggleHtml={toggleHtml}
          backgroundChoices={backgroundChoices}
          uploadWallpaper={uploadWallpaper}
          workspaceFonts={workspaceFonts}
          canAddFont={capabilities.assets && !readOnly}
          addWorkspaceFont={addWorkspaceFont}
          changeBackgroundImage={changeBackgroundImage}
          changeBackgroundVeil={changeBackgroundVeil}
          settingsCategories={settingsCategories}
          tapBuildNumber={tapBuildNumber}
          relockBeta={relockBeta}
          toggleBeta={toggleBeta}
          togglePublicReadonly={togglePublicReadonly}
          propertyKeys={propertyKeys}
          changePropertyKeys={changePropertyKeys}
          changeKeybinding={changeKeybinding}
          resetKeybindings={resetKeybindings}
          t={t}
        />
      )}

      {/* Resize cursor overlay — keeps cursor consistent while dragging */}
      {resizing && (
        <div className="fixed inset-0 z-50 cursor-col-resize select-none" aria-hidden="true" />
      )}

      {/* Thin indeterminate bar at the very top edge, never blocking input.
          Marks a page navigation and, since the spinner pill went, a GitHub
          write in flight as well — one hairline you can ignore, rather than a
          spinner parked in the corner of your eye for the whole round trip. */}
      {(navigating || operationMessage !== null) && (
        <div
          className="wsd-progress fixed inset-x-0 top-[var(--wsd-titlebar-h)] z-[60] h-0.5 overflow-hidden"
          role="progressbar"
          aria-label="Loading page"
        >
          <div className="wsd-progress-bar h-full w-2/5 rounded-full bg-blue-500" />
        </div>
      )}

      {/* The compose button, bottom-right on every size. Normally a tap asks
          which kind of note: an empty one, or a page fetched from a URL (it
          used to start the empty note outright and hide the import behind a
          hold — a gesture nobody finds unless told). While a note is open the
          note view takes this button over as its read/edit switch (see
          fabAction/setFabAction): the thing you do to the note you are looking
          at belongs under the thumb, and compose moves into the note's own
          pill, where the pen used to be.
            It disappears on scroll down and comes back on the way up, the
          same signal the top-left cluster uses — but by scaling rather than
          sliding, because it is not against an edge it could slide out of
          (an earlier version kept it small but visible, which read as a bug).
            Only the phone raises it: `contentToolbarPresent` means the note
          has a bottom toolbar, which is itself `md:hidden`, so the offset
          that clears it has to be undone at `md` or the desktop button floats
          above a bar that isn't there. That is also why the raised value is a
          class and not an inline style — an inline `bottom` would win over
          the breakpoint. */}
      {!readOnly && !split && (
        // The scale lives on this wrapper rather than on the button, because a
        // transform on the same element as a backdrop-filter cancels the
        // filter in Chromium. Moving it to an ancestor does *not* make it
        // harmless, which this comment used to claim: an ancestor transform
        // becomes the backdrop root, so a descendant's backdrop-filter samples
        // that subtree instead of the page and blurs nothing. What makes it
        // harmless is carrying no transform at all while the button is up —
        // hence `undefined` rather than `scale(1)` below.
        <div
          style={{
            // An explicit `transform: scale(...)` rather than Tailwind's
            // standalone `scale-*` utility (a separate, much newer CSS
            // property) — some mobile browsers have been seen to drop a
            // fixed-position element unpredictably instead of just resizing
            // it when that property changes rapidly during momentum scroll.
            // The classic `transform` property doesn't have that failure mode.
            //
            // `undefined`, not `scale(1)`: an identity transform is still a
            // transform, and would leave the glass flat for as long as the
            // button is visible — which is all the time. The transition still
            // runs; `none` interpolates against `scale(0)` as the identity.
            transform:
              contentToolbarPresent && !contentToolbarVisible ? "scale(0)" : undefined,
          }}
          // The note's own tools used to be a bar across the bottom edge and
          // the FAB had to sit above it. They are a floating stadium beside it
          // now, on this same inset, so there is nothing left to clear — only
          // the home indicator, which no button sits on.
          className="wsd-pane-chrome fixed bottom-[calc(1.5rem+var(--wsd-safe-bottom))] right-6 z-40 transition-transform duration-200 ease-out"
        >
          <button
            type="button"
            aria-label={fabAction ? fabAction.label : t("shell.newNote")}
            aria-haspopup={fabAction ? undefined : "menu"}
            aria-hidden={contentToolbarPresent && !contentToolbarVisible}
            disabled={fabAction?.disabled || (contentToolbarPresent && !contentToolbarVisible)}
            onClick={() => (fabAction ? fabAction.onClick() : openCompose())}
            aria-pressed={fabAction?.active === undefined ? undefined : fabAction.active}
            className={`wsd-glass wsd-glass-lift wsd-glass-press flex h-14 w-14 touch-manipulation items-center justify-center rounded-full border select-none disabled:opacity-50 [&_svg]:h-[26px] [&_svg]:w-[26px] ${
              fabAction?.active ? "text-blue-600 dark:text-blue-300" : "text-ink-label"
            }`}
          >
            {fabAction ? fabAction.icon : <FabPlusIcon />}
          </button>
        </div>
      )}

      {composeMenuOpen && (
        <PopupMenu
          label={
            composeFolder === null
              ? t("shell.composeTitle")
              : composeFolder
                ? t("shell.composeIn", { name: composeFolder.split("/").pop() ?? composeFolder })
                : t("shell.composeAtRoot")
          }
          onClose={() => {
            setComposeMenuOpen(false);
            setComposeTemplatesOpen(false);
          }}
          // Named for screen readers only: the choices say what they make,
          // and a heading over them was one more line to read past.
          showLabel={false}
          items={
            composeTemplatesOpen
              ? [
                  // The second press. A way back, because a menu that replaced
                  // itself and left you there would be a dead end.
                  {
                    key: "back",
                    label: t("shell.back"),
                    icon: <ChevronLeftIcon />,
                    keepOpen: true,
                    onSelect: () => setComposeTemplatesOpen(false),
                  },
                  ...composeTemplates.map((template) => ({
                    key: `template:${template.path}`,
                    label: template.label,
                    icon: <FilePlusIcon />,
                    onSelect: () => handleCompose(template.path),
                  })),
                ]
              : [
            {
              key: "note",
              label: t("shell.composeNote"),
              icon: <FilePlusIcon />,
              onSelect: () => handleCompose(),
            },
            // A folder, in the folder the sheet is for (or beside the open
            // note): the tree opens that folder and puts the name field in it.
            {
              key: "folder",
              label: t("shell.composeFolder"),
              icon: <FolderPlusIcon />,
              onSelect: () => {
                setSidebarOpen(true);
                newFolderRef.current?.(composeFolder ?? undefined);
              },
            },
            // Beta only. With no daily-note path set yet, picking it opens
            // the setting that sets one (openDailyNote).
            ...(beta
              ? [
                  {
                    key: "daily",
                    label: t("shell.composeDaily"),
                    icon: <CalendarIcon />,
                    onSelect: openDailyNote,
                  },
                ]
              : []),
            // A JSON Canvas (#870): cards and lines on a plane.
            ...(readOnly
              ? []
              : [
                  {
                    key: "canvas",
                    label: t("canvas.new"),
                    icon: <CanvasIcon />,
                    onSelect: () => void createCanvas(),
                  },
                ]),
            {
              key: "import",
              label: t("shell.composeImport"),
              icon: <GlobeIcon />,
              onSelect: () => setImportOpen(true),
            },
            // One entry, not one per template: a workspace with a dozen of them
            // made this menu a list of its own templates with the ordinary ways
            // to start a note lost at the top. Absent when there are none —
            // templates are made in Settings → Files, or by the connector.
            ...(composeTemplates.length === 0
              ? []
              : [
                  {
                    key: "from-template",
                    label: t("shell.composeFromTemplate"),
                    icon: <FilePlusIcon />,
                    separatorBefore: true,
                    keepOpen: true,
                    onSelect: () => setComposeTemplatesOpen(true),
                  },
                ]),
              ]
          }
        />
      )}

      {importOpen && (
        <UrlImportDialog
          owner={owner}
          repo={repo}
          branch={gitRef}
          dir={composeFolder ?? resolveFolder(savePaths.import, activeDir)}
          existingPaths={blobPaths(nodes)}
          onClose={() => setImportOpen(false)}
        />
      )}

    </div>
    </ImagePreviewProvider>
    </PluginProvider>
    </I18nProvider>
  );
}
