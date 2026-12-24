"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { ShortcutsSettings } from "@/components/shortcuts-settings";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { BetaSettings } from "@/components/settings/beta-settings";
import { PluginSettings } from "@/components/settings/plugin-settings";
import { GeneralSettings } from "@/components/settings/general-settings";
import { HelpSettings } from "@/components/settings/help-settings";
import { HomeSettings } from "@/components/settings/home-settings";
import { SharingSettings } from "@/components/settings/sharing-settings";
import { EditingSettings } from "@/components/settings/editing-settings";
import { FileListSettings } from "@/components/settings/file-list-settings";
import { FolderSettings } from "@/components/settings/folder-settings";
import { FontSettings } from "@/components/settings/font-settings";
import { NewNoteSettings } from "@/components/settings/new-note-settings";
import { signOutAction } from "@/lib/auth/actions";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DocumentIcon,
  SignOutIcon,
} from "@/components/workspace-icons";
import type {
  FolderIconStyle,
  HistoryLayout,
  HtmlBlocks,
  NoteFont,
  SearchSort,
  ThemeOption,
  UntitledNameSource,
} from "@/lib/workspace/settings-types";
import { canRelock } from "@/lib/workspace/dev-unlock";
import { type Translate } from "@/components/i18n";
import { type Language } from "@/lib/i18n/locale";
import { type NoteFolders } from "@/lib/workspace/folders";
import { TEMPLATE_DIR } from "@/lib/workspace/templates";
import { noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";
import {
  type KeybindingActionId,
  type AppKeybindings,
  isMacPlatform,
} from "@/lib/axisnote/keybindings";
import {
  BETA_SHORTCUTS,
  buildLabel,
  NO_HIDDEN_SHORTCUTS,
  settingsActionClass,
  type SaveState,
  type SettingsCategory,
} from "@/components/settings/settings-meta";
import type { MessageKey } from "@/lib/i18n/messages";
import type { PropertyKeySpec } from "@/lib/markdown/meta-keys";
import { PropertySettings } from "@/components/settings/property-settings";

// The settings dialog (#168): split out of workspace-shell.tsx. The shell owns
// every setting and its handler; this draws them and calls back.

export type SettingsDialogProps = {
  owner: string;
  repo: string;
  readOnly: boolean;
  repoPrivate: boolean;
  cssThemeOptions: ThemeOption[];
  themeSlugs: string[];
  router: import("next/dist/shared/lib/app-router-context.shared-runtime").AppRouterInstance;
  beta: boolean;
  devUnlocked: boolean;
  showDotDirs: boolean;
  showClaudeMd: boolean;
  showImages: boolean;
  showHtml: boolean;
  backgroundImage: string;
  backgroundVeil: number;
  isDark: boolean;
  cssTheme: string;
  searchSort: SearchSort;
  language: "auto" | "en" | "ja";
  folderIcon: FolderIconStyle;
  commitMessageFormat: string;
  dateFormat: string;
  defaultTemplate: string;
  dailyNotePath: string;
  dailyNoteTemplate: string;
  untitledName: UntitledNameSource;
  folders: NoteFolders;
  publicReadonly: boolean;
  noteFont: NoteFont;
  interfaceFont: NoteFont;
  codeFont: NoteFont;
  noteFontSize: number;
  noteLineHeight: number;
  codeLineHeight: number | null;
  noteWidth: number;
  autosaveDelayMs: number;
  readAfterSave: boolean;
  historyLayout: HistoryLayout;
  htmlBlocks: HtmlBlocks;
  keybindings: AppKeybindings;
  saveState: SaveState;
  settingsCategory: SettingsCategory;
  settingsDrilled: boolean;
  settingsClosing: boolean;
  settingsCategoryKey: MessageKey | null | undefined;
  closeSettings: () => void;
  settingsNavRef: import("react").RefObject<HTMLElement | null>;
  activeSettingsCat: import("react").RefObject<SettingsCategory>;
  moveSettingsCategory: (delta: number) => void;
  drillSettings: (key: SettingsCategory) => void;
  newNoteRef: import("react").RefObject<((templatePath?: string, intoDir?: string) => void) | null>;
  capabilities: import("@/lib/workspace/backend").WorkspaceCapabilities;
  local: boolean;
  settingsBodyRef: import("react").RefObject<HTMLDivElement | null>;
  settingsPull: { pull: number; releasing: boolean; armed: boolean; onPullStart: (e: import("react").TouchEvent) => void; onPullMove: (e: import("react").TouchEvent) => void; onPullEnd: () => void; };
  settingsSwipeBack: { onTouchStart: (e: import("react").TouchEvent) => void; onTouchEnd: (e: import("react").TouchEvent) => void; };
  existingFolders: string[];
  composeTemplates: import("@/lib/workspace/templates").TemplateChoice[];
  settingsDirty: boolean;
  saveSettingsToWorkspace: () => Promise<void>;
  toggleTheme: () => void;
  changeCssTheme: (name: string) => void;
  changeSearchSort: (value: SearchSort) => void;
  changeUntitledName: (value: UntitledNameSource) => void;
  changeFolder: (kind: keyof NoteFolders, value: string) => void;
  changeDateFormat: (value: string) => void;
  changeCommitMessageFormat: (value: string) => void;
  changeDefaultTemplate: (value: string) => void;
  changeDailyNotePath: (value: string) => void;
  changeDailyNoteTemplate: (value: string) => void;
  changeFolderIcon: (value: FolderIconStyle) => void;
  changeLanguage: (value: Language) => void;
  changeNoteFont: (value: NoteFont) => void;
  changeInterfaceFont: (value: NoteFont) => void;
  changeCodeFont: (value: NoteFont) => void;
  changeNoteFontSize: (value: number) => void;
  changeNoteLineHeight: (value: number) => void;
  changeCodeLineHeight: (value: number | null) => void;
  changeNoteWidth: (value: number) => void;
  changeAutosaveDelayMs: (value: number) => void;
  changeHistoryLayout: (value: HistoryLayout) => void;
  changeHtmlBlocks: (value: HtmlBlocks) => void;
  toggleReadAfterSave: (val: boolean) => void;
  toggleDotDirs: (val: boolean) => void;
  toggleClaudeMd: (val: boolean) => void;
  toggleImages: (val: boolean) => void;
  toggleHtml: (val: boolean) => void;
  backgroundChoices: string[];
  uploadWallpaper: (name: string, webp: Blob) => Promise<void>;
  workspaceFonts: string[];
  canAddFont: boolean;
  addWorkspaceFont: (file: File) => Promise<void>;
  changeBackgroundImage: (path: string) => void;
  changeBackgroundVeil: (percent: number) => void;
  settingsCategories: { key: SettingsCategory; labelKey: MessageKey; icon: ReactNode; }[];
  tapBuildNumber: () => void;
  relockBeta: () => void;
  toggleBeta: (val: boolean) => void;
  togglePublicReadonly: (val: boolean) => void;
  propertyKeys: PropertyKeySpec[];
  changePropertyKeys: (next: PropertyKeySpec[]) => void;
  changeKeybinding: (action: KeybindingActionId, chords: string[]) => void;
  resetKeybindings: () => void;
  t: Translate;
};

export function SettingsDialog(props: SettingsDialogProps) {
  const {
    owner,
    repo,
    readOnly,
    repoPrivate,
    cssThemeOptions,
    themeSlugs,
    router,
    beta,
    devUnlocked,
    showDotDirs,
    showClaudeMd,
    showImages,
    showHtml,
    backgroundImage,
    backgroundVeil,
    isDark,
    cssTheme,
    searchSort,
    language,
    folderIcon,
    commitMessageFormat,
    dateFormat,
    defaultTemplate,
    dailyNotePath,
    dailyNoteTemplate,
    untitledName,
    folders,
    publicReadonly,
    noteFont,
    interfaceFont,
    codeFont,
    noteFontSize,
    noteLineHeight,
    codeLineHeight,
    noteWidth,
    autosaveDelayMs,
    readAfterSave,
    historyLayout,
    htmlBlocks,
    keybindings,
    saveState,
    settingsCategory,
    settingsDrilled,
    settingsClosing,
    settingsCategoryKey,
    closeSettings,
    settingsNavRef,
    activeSettingsCat,
    moveSettingsCategory,
    drillSettings,
    newNoteRef,
    capabilities,
    local,
    settingsBodyRef,
    settingsPull,
    settingsSwipeBack,
    existingFolders,
    composeTemplates,
    settingsDirty,
    saveSettingsToWorkspace,
    toggleTheme,
    changeCssTheme,
    changeSearchSort,
    changeUntitledName,
    changeFolder,
    changeDateFormat,
    changeCommitMessageFormat,
    changeDefaultTemplate,
    changeDailyNotePath,
    changeDailyNoteTemplate,
    changeFolderIcon,
    changeLanguage,
    changeNoteFont,
    changeInterfaceFont,
    changeCodeFont,
    changeNoteFontSize,
    changeNoteLineHeight,
    changeCodeLineHeight,
    changeNoteWidth,
    changeAutosaveDelayMs,
    changeHistoryLayout,
    changeHtmlBlocks,
    toggleReadAfterSave,
    toggleDotDirs,
    toggleClaudeMd,
    toggleImages,
    toggleHtml,
    backgroundChoices,
    uploadWallpaper,
    workspaceFonts,
    canAddFont,
    addWorkspaceFont,
    changeBackgroundImage,
    changeBackgroundVeil,
    settingsCategories,
    tapBuildNumber,
    relockBeta,
    toggleBeta,
    togglePublicReadonly,
    propertyKeys,
    changePropertyKeys,
    changeKeybinding,
    resetKeybindings,
    t,
  } = props;
  return (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
        >
          <button
            type="button"
            aria-label={t("settings.closeDialog")}
            onClick={closeSettings}
            className={`wsd-glass-scrim absolute inset-0 hidden md:block ${
              settingsClosing ? "wsd-fade-out" : "wsd-fade-in"
            }`}
          />
          {/* The drag lives on this wrapper, never on the glass inside it: a
              transform on the same element cancels backdrop-filter, and on an
              ancestor it makes that ancestor the backdrop root. No transform at
              all at rest — `undefined`, not an identity one. */}
          <div
            className="relative z-10 flex h-full w-full md:h-auto md:w-auto"
            style={{
              transform: settingsPull.pull > 0 ? `translateY(${settingsPull.pull}px)` : undefined,
              transition: settingsPull.releasing
                ? "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)"
                : undefined,
            }}
            onTouchStart={(e) => {
              settingsPull.onPullStart(e);
              settingsSwipeBack.onTouchStart(e);
            }}
            onTouchMove={settingsPull.onPullMove}
            onTouchEnd={(e) => {
              settingsPull.onPullEnd();
              settingsSwipeBack.onTouchEnd(e);
            }}
          >
          <div
            // A width, not a maximum. `max-w-3xl` let the dialog shrink to
            // whatever the open category happened to need, so Font — whose
            // rows are a label and a short <select> — came out 572px wide
            // against Files' 768, and switching tabs resized the window you
            // were reading. 48rem is what `max-w-3xl` was.
            //
            // Rounded at the top on a phone, where it is a sheet rising from
            // the bottom edge rather than a card in the middle of the screen —
            // the same corner the account footer and the search sheet have.
            className={`wsd-glass wsd-glass-thick wsd-glass-lift flex h-full w-full flex-col overflow-hidden rounded-t-2xl pt-[var(--wsd-safe-top)] pb-[var(--wsd-safe-bottom)] md:pt-0 md:pb-0 md:h-[min(40rem,86vh)] md:w-[48rem] md:max-w-[calc(100vw-2rem)] md:rounded-xl md:border ${
              settingsClosing ? "wsd-sheet-out" : "wsd-sheet-in"
            }`}
          >
            {/* The grabber, phone only — on a desktop there is a backdrop to
                click and an Escape key, and nothing to drag. */}
            <div className="flex shrink-0 justify-center pb-1 pt-2 md:hidden">
              <span
                aria-hidden="true"
                className={`h-1 w-9 rounded-full transition-colors ${
                  settingsPull.armed ? "bg-blue-500/80" : "bg-zinc-400/50 dark:bg-zinc-500/50"
                }`}
              />
            </div>
            <div className="flex shrink-0 items-center gap-1 border-b border-line-subtle/70 px-4 py-3">
              {/* No close button: the backdrop and Escape close the dialog on
                  a desktop, and on a phone the sheet is pulled down by its
                  grabber or swiped back, like every other sheet here. */}
              {/* Drilled into a category on a phone: the header becomes that
                  screen's, with the way back to the list. Both panes are on
                  screen from md up, so there is nothing to go back to. It keeps
                  its own slot rather than replacing close — one tap out of the
                  sub-screen and one tap out of settings are different things,
                  and a phone has no Escape key to fall back on. */}
              {settingsDrilled && (
                <button
                  type="button"
                  onClick={() => window.history.back()}
                  aria-label={t("settings.back")}
                  className="rounded-md p-1.5 text-ink-quiet hover:bg-fill/60 hover:text-ink-soft md:hidden [&_svg]:h-4 [&_svg]:w-4"
                >
                  <ChevronLeftIcon />
                </button>
              )}
              <h2 className="flex-1 truncate text-sm font-semibold text-ink">
                {settingsDrilled ? (
                  <>
                    <span className="md:hidden">{settingsCategoryKey ? t(settingsCategoryKey) : t("settings.title")}</span>
                    <span className="hidden md:inline">{t("settings.title")}</span>
                  </>
                ) : (
                  t("settings.title")
                )}
              </h2>
            </div>
            <div className="flex min-h-0 flex-1">
              {/* Below md this is the whole screen — a plain list of rows you
                  tap into, so a setting gets the full width instead of the
                  two-thirds left over beside a nav rail, which wrapped labels
                  one word per line. From md up it is the rail again, sitting
                  next to the settings rather than in front of them. */}
              <nav
                key={settingsDrilled ? "nav-hidden" : "nav-list"}
                ref={settingsNavRef}
                onKeyDown={(e) => {
                  // Arrows walk the categories. The terms link at the foot of
                  // the rail isn't one, so when focus is there the arrows stay
                  // out of it rather than yanking focus back up the list —
                  // Tab is how you reach and leave it.
                  if (!(e.target as HTMLElement).closest("[data-cat]")) return;
                  if (e.key === "ArrowDown") moveSettingsCategory(1);
                  else if (e.key === "ArrowUp") moveSettingsCategory(-1);
                  else if (e.key === "ArrowRight") {
                    drillSettings(activeSettingsCat.current);
                  } else if (e.key === "ArrowLeft") {
                    if (settingsDrilled) window.history.back();
                  } else return;
                  e.preventDefault();
                }}
                // 208px, which is the longest label plus room to spare —
                // 「キーボードショートカット」needs 176 of a row's 191 here.
                // The width follows the words, not the other way round: a rail
                // is a list of names, every one of them on its own single
                // line, and there is nothing beside it that 48px buys. (Each
                // label is still cut with an ellipsis rather than allowed to
                // wrap, so a longer one in some future language degrades to
                // "shortened" instead of "two lines tall".)
                className={`wsd-drill-back w-full shrink-0 flex-col overflow-y-auto p-2 md:flex md:w-52 md:gap-0.5 md:border-r md:border-zinc-200/70 md:bg-zinc-50/60 md:dark:border-zinc-800/70 md:dark:bg-zinc-950/40 ${
                  settingsDrilled ? "hidden" : "flex"
                }`}
              >
                {settingsCategories.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    data-cat={cat.key}
                    onClick={() => drillSettings(cat.key)}
                    className={`flex items-center gap-3 border-b border-zinc-100 px-2.5 py-3.5 text-left text-sm text-ink-label transition focus:bg-fill focus:outline-none md:gap-2 md:rounded-md md:border-0 md:py-1.5 md:text-xs dark:border-zinc-800/70 [&_svg]:h-3.5 [&_svg]:w-3.5 ${
                      settingsCategory === cat.key
                        ? "md:bg-white md:text-zinc-900 md:shadow-sm md:dark:bg-zinc-800 md:dark:text-zinc-100"
                        : "md:text-ink-dim md:hover:bg-white/60 md:hover:text-zinc-700 md:dark:text-zinc-400 md:dark:hover:bg-zinc-800/60 md:dark:hover:text-zinc-300"
                    }`}
                  >
                    <span className="flex w-3.5 shrink-0 items-center justify-center">
                      {cat.icon}
                    </span>
                    <span className="min-w-0 truncate">{t(cat.labelKey)}</span>
                    <span className="ml-auto text-zinc-300 md:hidden dark:text-zinc-600">
                      <ChevronRightIcon />
                    </span>
                  </button>
                ))}
                {/* The foot of the rail: three rows that are not categories,
                    kept together at the bottom. None of them opens a panel to
                    the right — this one ends your session, the next two are a
                    destination and a version stamp — so sitting directly under
                    the categories made it look like one more of them.

                    `mt-auto` is what pins the group, and it belongs to
                    whichever row starts it: this one normally, the terms below
                    when a local workspace has nobody to sign out. */}
                {!local && (
                  <form action={signOutAction} className="md:mt-auto">
                    <button
                      type="submit"
                      className={`${settingsActionClass} text-red-600 hover:text-red-600 dark:text-red-400 md:hover:text-red-600 md:dark:hover:text-red-400`}
                    >
                      <span className="flex w-3.5 shrink-0 items-center justify-center">
                        <SignOutIcon />
                      </span>
                      <span className="min-w-0 truncate">{t("shell.signOut")}</span>
                    </button>
                  </form>
                )}

                {/* The terms, where a settings screen keeps its legal links.
                    A destination, not a category: it opens in its own tab so
                    reading it never costs you the note you were editing, and
                    it never takes the selected-category styling. It carries
                    the group's `mt-auto` only when it is the first row of the
                    group — see the sign-out above. Either way that is md and
                    up, where the rail is a short column with room below it; on
                    a phone the list scrolls and the row simply follows. */}
                <Link
                  href="/docs/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${settingsActionClass} ${local ? "md:mt-auto" : ""}`}
                >
                  <span className="flex w-3.5 shrink-0 items-center justify-center">
                    <DocumentIcon />
                  </span>
                  <span className="min-w-0 truncate">{t("shell.terms")}</span>
                </Link>
                {/* The build number, and the way to the beta settings.
                    Tapping it seven times shows them — Android's gesture.
                    It is a real version stamp either way, worth having when
                    someone reports a bug. Not a category: no data-cat, so
                    the arrow keys skip it. */}
                <button
                  type="button"
                  onClick={tapBuildNumber}
                  className="flex select-none items-center gap-3 px-2.5 py-2 text-left text-[11px] text-ink-hint transition focus:outline-none md:gap-2 md:rounded-md md:py-1"
                >
                  <span className="w-3.5 shrink-0" aria-hidden />
                  <span className="font-mono tabular-nums">{buildLabel()}</span>
                </button>
              </nav>
              <div
                key={settingsCategory}
                // The gesture reads this: a pull only starts once the settings
                // are already scrolled to the top, so scrolling back up through
                // them never turns into a close.
                ref={settingsBodyRef}
                className={`wsd-drill-in min-w-0 flex-1 overflow-y-auto p-3 md:block ${
                  settingsDrilled ? "block" : "hidden"
                }`}
              >
                <div className="md:space-y-0.5">
                  {/* The app itself: what language it speaks, and how it
                      writes a date — which follows that language unless it
                      is told otherwise. Neither is about how the app looks
                      or what it does with files, which is why they were
                      both in the wrong place. */}
                  {settingsCategory === "general" && (
                    <GeneralSettings
                      t={t}
                      language={language}
                      changeLanguage={changeLanguage}
                      dateFormat={dateFormat}
                      changeDateFormat={changeDateFormat}
                    />
                  )}

                  {settingsCategory === "appearance" && (
                    <AppearanceSettings
                      t={t}
                      isDark={isDark}
                      toggleTheme={toggleTheme}
                      cssThemeOptions={cssThemeOptions}
                      cssTheme={cssTheme}
                      themeSlugs={themeSlugs}
                      changeCssTheme={changeCssTheme}
                      readOnly={readOnly}
                      onCreateTheme={() => {
                        closeSettings();
                        router.push(`${workspaceRootHref(owner, repo)}/themes`);
                      }}
                      assetsSupported={capabilities.assets}
                      backgroundImage={backgroundImage}
                      backgroundChoices={backgroundChoices}
                      changeBackgroundImage={changeBackgroundImage}
                      uploadWallpaper={uploadWallpaper}
                      backgroundVeil={backgroundVeil}
                      changeBackgroundVeil={changeBackgroundVeil}
                    />
                  )}

                  {settingsCategory === "font" && (
                    <FontSettings
                      t={t}
                      interfaceFont={interfaceFont}
                      noteFont={noteFont}
                      codeFont={codeFont}
                      noteFontSize={noteFontSize}
                      noteLineHeight={noteLineHeight}
                      codeLineHeight={codeLineHeight}
                      noteWidth={noteWidth}
                      changeInterfaceFont={changeInterfaceFont}
                      changeNoteFont={changeNoteFont}
                      changeCodeFont={changeCodeFont}
                      changeNoteFontSize={changeNoteFontSize}
                      changeNoteLineHeight={changeNoteLineHeight}
                      changeCodeLineHeight={changeCodeLineHeight}
                      changeNoteWidth={changeNoteWidth}
                      workspaceFonts={workspaceFonts}
                      canAddFont={canAddFont}
                      addWorkspaceFont={addWorkspaceFont}
                    />
                  )}

                  {/* What happens to a note while and after it is written: when it is committed, what the commit says, what an unnamed one is called, and where the screen goes after a save. */}
                  {settingsCategory === "editing" && (
                    <EditingSettings
                      t={t}
                      autosaveDelayMs={autosaveDelayMs}
                      changeAutosaveDelayMs={changeAutosaveDelayMs}
                      readAfterSave={readAfterSave}
                      toggleReadAfterSave={toggleReadAfterSave}
                      historyLayout={historyLayout}
                      changeHistoryLayout={changeHistoryLayout}
                      htmlBlocks={htmlBlocks}
                      changeHtmlBlocks={changeHtmlBlocks}
                      untitledName={untitledName}
                      changeUntitledName={changeUntitledName}
                      commitMessageFormat={commitMessageFormat}
                      changeCommitMessageFormat={changeCommitMessageFormat}
                    />
                  )}

                  {/* What a new note starts from: the default template, today's note, and the templates themselves. */}
                  {settingsCategory === "notes" && (
                    <NewNoteSettings
                      t={t}
                      defaultTemplate={defaultTemplate}
                      changeDefaultTemplate={changeDefaultTemplate}
                      composeTemplates={composeTemplates}
                      readOnly={readOnly}
                      onOpenTemplate={(path) => {
                        closeSettings();
                        router.push(noteHref(owner, repo, path), {
                          transitionTypes: ["nav-forward"],
                        });
                      }}
                      onNewTemplate={() => {
                        closeSettings();
                        newNoteRef.current?.(undefined, TEMPLATE_DIR);
                      }}
                    />
                  )}

                  {/* Where each kind of new note is put. */}
                  {settingsCategory === "folders" && (
                    <FolderSettings
                      t={t}
                      existingFolders={existingFolders}
                      folders={folders}
                      changeFolder={changeFolder}
                    />
                  )}

                  {/* How the file list is sorted, and what it shows. */}
                  {settingsCategory === "files" && (
                    <FileListSettings
                      t={t}
                      searchSort={searchSort}
                      changeSearchSort={changeSearchSort}
                      folderIcon={folderIcon}
                      changeFolderIcon={changeFolderIcon}
                      showDotDirs={showDotDirs}
                      toggleDotDirs={toggleDotDirs}
                      showClaudeMd={showClaudeMd}
                      toggleClaudeMd={toggleClaudeMd}
                      showImages={showImages}
                      toggleImages={toggleImages}
                      showHtml={showHtml}
                      toggleHtml={toggleHtml}
                    />
                  )}

                  {/* Repository-level policies: who else may read it, and the copy kept on GitLab. Listed only where they mean something (see the category filter). */}
                  {settingsCategory === "sharing" && (
                    <SharingSettings
                      t={t}
                      canShare={capabilities.sharing && !readOnly}
                      repoPrivate={repoPrivate}
                      publicReadonly={publicReadonly}
                      togglePublicReadonly={togglePublicReadonly}
                      owner={owner}
                      repo={repo}
                    />
                  )}

                  {/* The shortcut list, and the rebinding that goes with it.
                      It used to be a modal — which, once it was reachable from
                      here, meant a dialog over a dialog to read something that
                      is a setting like any other. */}
                  {settingsCategory === "help" && (
                    <HelpSettings
                      t={t}
                      onClose={closeSettings}
                    />
                  )}
                  {settingsCategory === "shortcuts" && (
                    <ShortcutsSettings
                      keybindings={keybindings}
                      onChangeBinding={changeKeybinding}
                      onResetBindings={resetKeybindings}
                      hidden={beta ? NO_HIDDEN_SHORTCUTS : BETA_SHORTCUTS}
                    />
                  )}

                  {settingsCategory === "home" && <HomeSettings t={t} />}

                  {settingsCategory === "properties" && (
                    <PropertySettings
                      t={t}
                      readOnly={readOnly}
                      propertyKeys={propertyKeys}
                      changePropertyKeys={changePropertyKeys}
                    />
                  )}

                  {settingsCategory === "plugins" && <PluginSettings t={t} />}
                  {settingsCategory === "beta" && (
                    <BetaSettings
                      t={t}
                      beta={beta}
                      toggleBeta={toggleBeta}
                      dailyNotePath={dailyNotePath}
                      changeDailyNotePath={changeDailyNotePath}
                      dailyNoteTemplate={dailyNoteTemplate}
                      changeDailyNoteTemplate={changeDailyNoteTemplate}
                      composeTemplates={composeTemplates}
                      showRelock={canRelock({ unlocked: devUnlocked, betaOn: beta })}
                      relockBeta={relockBeta}
                    />
                  )}

                </div>
              </div>
            </div>
            {/* The save bar. Settings changed here apply at once on this
                device, but reach the workspace only when saved — so while
                there is something to save, the bar says so in the accent
                colour and its button is the one filled button in the dialog;
                ⌘S / Ctrl+S saves too. */}
            <div
              data-save-state={readOnly ? "readonly" : saveState === "idle" && settingsDirty ? "dirty" : saveState}
              className={`wsd-settings-savebar flex shrink-0 items-center justify-between gap-3 border-t px-3 pt-2.5 pb-[calc(0.625rem+var(--wsd-safe-bottom))] transition-colors md:pb-2.5 ${
                readOnly
                  ? "border-line-subtle/70"
                  : saveState === "error"
                    ? "border-red-500/40 bg-red-500/10"
                    : settingsDirty || saveState === "saving"
                      ? "border-[color-mix(in_srgb,var(--wsd-accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--wsd-accent)_12%,transparent)]"
                      : "border-line-subtle/70"
              }`}
            >
              {readOnly ? (
                // Read-only viewers can't write to the workspace; appearance tweaks
                // still apply locally (per-device via localStorage), so there's
                // no workspace Save.
                <span className="text-xs text-ink-faint">
                  {t("settings.save.readOnly")}
                </span>
              ) : (
                <>
                  <span
                    role="status"
                    className={`flex min-w-0 items-center gap-2 text-sm md:text-xs ${
                      saveState === "error"
                        ? "font-medium text-red-600 dark:text-red-400"
                        : settingsDirty || saveState === "saving"
                          ? "font-medium text-ink"
                          : "text-ink-faint"
                    }`}
                  >
                    {!settingsDirty && saveState === "idle" ? null : saveState === "saved" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-emerald-500">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    ) : saveState === "error" ? null : (
                      <span aria-hidden="true" className={`wsd-savebar-dot h-2 w-2 shrink-0 rounded-full bg-[var(--wsd-accent)] ${saveState === "saving" ? "wsd-savebar-dot-busy" : ""}`} />
                    )}
                    <span className="truncate">
                      {saveState === "saving"
                        ? t("settings.save.saving")
                        : saveState === "saved"
                          ? t("settings.save.saved")
                          : saveState === "error"
                            ? t("settings.save.failed")
                            : settingsDirty
                              ? t("settings.save.dirty")
                              : null}
                    </span>
                  </span>
                  {/* Explicit save: in-dialog settings are committed to the workspace
                      only when the user clicks Save. Disabled while a save is in
                      flight or when there's nothing to save; on error it stays
                      enabled so the same button doubles as Retry. */}
                  <button
                    type="button"
                    onClick={saveSettingsToWorkspace}
                    disabled={saveState === "saving" || (!settingsDirty && saveState !== "error")}
                    className={`flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-[background-color,color,scale,opacity] active:scale-95 disabled:cursor-not-allowed ${
                      saveState === "error"
                        ? "bg-red-600 text-white hover:bg-red-700"
                        : settingsDirty || saveState === "saving"
                          ? "bg-[var(--wsd-accent)] text-white shadow-sm hover:brightness-110 disabled:opacity-70"
                          : "border border-line bg-transparent text-ink-faint"
                    }`}
                  >
                    {saveState === "error" ? t("settings.save.retry") : t("settings.save")}
                    {settingsDirty && saveState !== "saving" && (
                      <kbd className="hidden rounded border border-white/40 px-1 font-sans text-[10px] font-medium text-white/85 md:inline">
                        {isMacPlatform() ? "⌘S" : "Ctrl+S"}
                      </kbd>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
          </div>
        </div>
  );
}
