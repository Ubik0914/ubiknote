/**
 * The schema for the workspace's `settings.json`: one record per setting, naming its
 * default and how to coerce whatever the JSON actually contains.
 *
 * Deliberately **not** server-only. `lib/axisnote/config.ts` reads the file
 * from disk and must stay server-side, but the *facts* about a setting — its
 * default, its valid values, its clamp range — are needed in the browser too,
 * by the settings dialog and by the code that applies a value to the DOM.
 * Because those facts used to live inside the server-only loader, the client
 * copied them: `workspace-shell.tsx` carried its own NOTE_FONT_SIZE_MIN/MAX,
 * NOTE_WIDTH_MIN/MAX and AUTOSAVE_DELAY_MS_MIN/MAX (with comments saying so),
 * and both it and `lib/workspace/settings-sync.ts` kept their own copy of the
 * font value list. Three copies of the same list, free to drift.
 *
 * Adding a setting is meant to be one record here plus its UI, rather than an
 * edit in the parser, the defaults object, the type, and the API route (#469).
 *
 * Parsing stays deliberately tolerant, as it was: an absent or malformed value
 * falls back to the default rather than throwing, so a hand-edited config never
 * bricks a workspace.
 */

import { isLanguage, type Language } from "@/lib/i18n/locale";
import { DEFAULT_FOLDERS, normalizeFolder } from "@/lib/workspace/folders";
import { DEFAULT_PROPERTY_KEYS, parsePropertyKeys } from "@/lib/markdown/meta-keys";
import { FONT_VALUES, isFontValue } from "@/lib/workspace/font-catalog";

/** Light/dark preference baked into the workspace's appearance defaults. */
export type BaseColorScheme = "auto" | "light" | "dark";

/** Where an untitled note's filename comes from. */
export const VALID_UNTITLED_NAMES = ["first-line", "date"] as const;
export type SettingsUntitledName = (typeof VALID_UNTITLED_NAMES)[number];

/** How a folder row in the file tree is marked. */
export const VALID_FOLDER_ICONS = ["folder", "chevron"] as const;
export type SettingsFolderIcon = (typeof VALID_FOLDER_ICONS)[number];

/**
 * How a note's version history lays out its two parts — the list of versions
 * and the version being looked at: one above the other, or side by side.
 */
export const VALID_HISTORY_LAYOUTS = ["vertical", "split"] as const;
export type SettingsHistoryLayout = (typeof VALID_HISTORY_LAYOUTS)[number];

/**
 * How a ```html code block is shown while reading: as the page it describes,
 * in a sandboxed frame (lib/markdown/html-sandbox.ts), or as its source.
 */
export const VALID_HTML_BLOCKS = ["render", "text"] as const;
export type SettingsHtmlBlocks = (typeof VALID_HTML_BLOCKS)[number];

/** Valid values for the search sort preference. */
export const VALID_SEARCH_SORTS = [
  "name",
  "name-desc",
  "recent",
  "recent-commit",
] as const;
export type SettingsSearchSort = (typeof VALID_SEARCH_SORTS)[number];

/**
 * Valid values for the note, interface and code fonts: every font in
 * lib/workspace/font-catalog.ts, system stacks and web fonts alike.
 */
export const VALID_NOTE_FONTS: readonly string[] = FONT_VALUES;
export type SettingsNoteFont = string;

/**
 * The non-"system" font values, as the CSS class suffixes that
 * `settings-sync.ts` adds and removes. Derived from the list above so the two
 * cannot drift.
 */
export const NOTE_FONT_CLASS_VALUES: readonly string[] = VALID_NOTE_FONTS.filter(
  (v) => v !== "system",
);

/** Clamp range for the note font-size slider, in pixels. */
export const NOTE_FONT_SIZE_MIN = 13;
export const NOTE_FONT_SIZE_MAX = 22;

/**
 * Clamp range for the line-height slider, as a percentage of the font size —
 * an integer so it stores and clamps like every other number here, divided by
 * 100 where it reaches CSS. 170 is what the note body has always used.
 */
export const NOTE_LINE_HEIGHT_MIN = 120;
export const NOTE_LINE_HEIGHT_MAX = 220;

/**
 * Clamp range for code blocks' own line height, as a percentage. Lower than
 * the body's floor: code is often read tighter than prose. Per-device and
 * unset by default, in which case code blocks follow the body's line height.
 */
export const CODE_LINE_HEIGHT_MIN = 100;
export const CODE_LINE_HEIGHT_MAX = 220;

/**
 * Clamp range for the note-width slider, as a percentage of the viewport
 * width. Only takes effect once the sidebar is pinned open (desktop widths;
 * see the `@media` guard around `.wsd-note-col` in globals.css) — on mobile,
 * where the sidebar is an overlay instead, the note always uses the full
 * width regardless of this setting.
 */
export const NOTE_WIDTH_MIN = 40;
export const NOTE_WIDTH_MAX = 100;

/** How much of the page's own colour may be laid over a background photo. */
export const BACKGROUND_VEIL_MIN = 0;
export const BACKGROUND_VEIL_MAX = 100;
/**
 * The strength a photo arrives at.
 *
 * Chosen to be readable rather than pretty: at this much veil a mid-contrast
 * photograph still reads as a photograph through the app's glass, and body
 * text on it stays comfortable. Someone who wants the picture louder can say
 * so; a default that has to be fixed before the app is usable is not one.
 */
export const BACKGROUND_VEIL_DEFAULT = 72;

/**
 * Clamp range (ms) for the autosave commit interval: how long the editor
 * waits after the last keystroke before committing the note to GitHub. See
 * `useDebouncedAutosave` (components/use-debounced-autosave.ts).
 */
export const AUTOSAVE_DELAY_MS_MIN = 1000;
export const AUTOSAVE_DELAY_MS_MAX = 60_000;

// ─── parsers ─────────────────────────────────────────────────────────────────
// Each takes the raw JSON value and the setting's default, and returns a value
// of the setting's type. They never throw.

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Accepts only one of `values`; anything else falls back. */
function oneOf<T extends string>(values: readonly T[]) {
  return (value: unknown, fallback: T): T =>
    (values as readonly string[]).includes(value as string) ? (value as T) : fallback;
}

/** A font from the catalog, or one of the workspace's own font files. */
function fontChoice(value: unknown, fallback: string): string {
  return isFontValue(value) ? value : fallback;
}

/** A finite number, rounded and clamped into `[min, max]`. */
function clampedInt(min: number, max: number) {
  return (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback;
}

/** A list of short names, deduplicated; anything that is not one is dropped. */
function nameList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const names = value.filter(
    (v): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v),
  );
  return [...new Set(names)].slice(0, 50);
}

/** A save-path folder. An empty string is meaningful: "the folder you're in". */
function folder(value: unknown, fallback: string): string {
  return normalizeFolder(value, fallback);
}

/** Like {@link folder}, but for a setting that must never end up empty. */
function requiredFolder(value: unknown, fallback: string): string {
  return normalizeFolder(value, fallback) || fallback;
}

/**
 * The autosave interval: 0 (off), or a delay clamped into the usable range.
 *
 * Exported because three places decide this and they have to agree — the
 * settings file, the stored per-browser value read on mount, and the slider.
 * They did not: the slider could reach 0 while the mount-time read required
 * `>= MIN`, so turning autosave off worked until the page was reloaded and
 * then quietly became five seconds again.
 */
export function parseAutosaveDelayMs(value: unknown, fallback: number): number {
  // Strict about what counts as a number, because `Number(null)` and
  // `Number([])` are both 0 and 0 now *means* something — a malformed setting
  // would silently turn autosave off rather than fall back to the default.
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded <= 0) return 0;
  return Math.min(AUTOSAVE_DELAY_MS_MAX, Math.max(AUTOSAVE_DELAY_MS_MIN, rounded));
}

/** A free-text setting: a string, trimmed, or the fallback when it is not one. */
function trimmedString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function language(value: unknown, fallback: Language): Language {
  return isLanguage(value) ? value : fallback;
}

// ─── the schema ──────────────────────────────────────────────────────────────

export type SettingDef<T> = {
  /** The value used when the file is absent, malformed, or missing this key. */
  default: T;
  /** Coerces the raw JSON value, falling back when it isn't usable. */
  parse: (value: unknown, fallback: T) => T;
};

/** Identity helper: keeps `T` inferred from `default` instead of widening. */
function def<T>(d: SettingDef<T>): SettingDef<T> {
  return d;
}

/**
 * Every setting in `settings.json`, in the order the file is written.
 *
 * The `AppSettings` type and `DEFAULT_SETTINGS` are both derived from
 * this, so a setting cannot exist in one and not the other.
 */
export const SETTINGS_SCHEMA = {
  /** Opt-in to in-progress features (currently the Tasks sidebar tab). */
  betaFeatures: def({ default: false, parse: bool }),
  /** Show hidden (dot-prefixed) directories in the file tree. */
  showDotDirs: def({ default: false, parse: bool }),
  /** Show `CLAUDE.md` files in the file tree / search (hidden by default). */
  showClaudeMd: def({ default: false, parse: bool }),
  /** Show image files (png/jpg/…) in the file tree (hidden by default). */
  showImages: def({ default: false, parse: bool }),
  /**
   * How the sidebar's top row and the note's floating toolbar are arranged:
   * one line of ids each, in order, a leading `-` meaning hidden
   * (lib/workspace/toolbar-layout.ts). Empty means "as it comes", which is
   * also what an unreadable value falls back to.
   */
  sidebarRow: def({ default: "", parse: trimmedString }),
  noteToolbar: def({ default: "", parse: trimmedString }),
  /**
   * Show `.html` files in the file tree. On by default, unlike the toggles
   * around it: the app writes image attachments itself and a vault can fill
   * with them, but it never creates an `.html` file — one is there because
   * somebody put it there, and it opens in a sandboxed viewer.
   */
  showHtml: def({ default: true, parse: bool }),
  /** Default sort for the command-palette / file search. */
  searchSort: def({
    default: "name" as SettingsSearchSort,
    parse: oneOf(VALID_SEARCH_SORTS),
  }),
  /** UI language — the app's own chrome, never the notes. `auto` follows the browser. */
  language: def({ default: "auto" as Language, parse: language }),
  /** Whether a file-tree folder shows a folder glyph or a disclosure chevron. */
  folderIcon: def({
    default: "folder" as SettingsFolderIcon,
    parse: oneOf(VALID_FOLDER_ICONS),
  }),
  /** What names a note whose title was left blank: its first line, or the date. */
  untitledName: def({
    default: "first-line" as SettingsUntitledName,
    parse: oneOf(VALID_UNTITLED_NAMES),
  }),
  /**
   * Where each kind of new note is filed (see lib/workspace/folders.ts). An
   * empty string means "the folder you are in"; the archive one is never empty.
   */
  noteFolder: def({ default: DEFAULT_FOLDERS.note, parse: folder }),
  importFolder: def({ default: DEFAULT_FOLDERS.import, parse: folder }),
  archiveFolder: def({ default: DEFAULT_FOLDERS.archive, parse: requiredFolder }),
  captureFolder: def({ default: DEFAULT_FOLDERS.capture, parse: folder }),
  /** Where an image attachment is committed. Empty: beside the note. */
  attachmentFolder: def({ default: DEFAULT_FOLDERS.attachment, parse: folder }),
  /**
   * How a date is written on screen, as a `{{date:…}}`-style format — e.g.
   * `YYYY-MM-DD`. Empty uses the reader's locale, which is what it always
   * did. Separate from `language` on purpose: reading a Japanese vault with
   * an English interface is a reason to want `2026-10-19` and not `Oct 19,
   * 2026`, and the two questions have different answers.
   */
  dateFormat: def({ default: "", parse: trimmedString }),
  /**
   * What a note's save says in the git log, as a `{{…}}` format. Empty keeps
   * `Create <path>` / `Update <path>`. See lib/workspace/commit-message.ts.
   */
  commitMessageFormat: def({ default: "", parse: trimmedString }),
  /**
   * The template a new note starts from when no other was chosen, by its path
   * under the template folder. Empty starts blank, which is the default — a
   * workspace that wants every note to begin the same way says so, and one
   * that does not is not made to pick.
   */
  defaultTemplate: def({ default: "", parse: trimmedString }),
  /**
   * Where today's note lives, as a `{{date:…}}` format — e.g.
   * `日次/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md`. Empty turns the feature off,
   * which is the default: a daily note is a habit, not something to be handed
   * one. See lib/workspace/daily-note.ts.
   */
  dailyNotePath: def({ default: "", parse: trimmedString }),
  /**
   * The template a daily note starts from, by its path under the template
   * folder. Empty starts blank.
   */
  dailyNoteTemplate: def({ default: "", parse: trimmedString }),
  /** Font used for note titles/body in the read view and editor. */
  noteFont: def({ default: "system" as SettingsNoteFont, parse: fontChoice }),
  /** Font used for the app's own UI chrome (sidebar, menus, buttons). */
  interfaceFont: def({
    default: "system" as SettingsNoteFont,
    parse: fontChoice,
  }),
  /** Font used for code blocks/inline code and frontmatter. */
  codeFont: def({ default: "system" as SettingsNoteFont, parse: fontChoice }),
  /** Base size (px) for note body text in the read view and editor. */
  noteFontSize: def({
    default: 16,
    parse: clampedInt(NOTE_FONT_SIZE_MIN, NOTE_FONT_SIZE_MAX),
  }),
  /** Line height of note body text, as a percentage of its font size. */
  noteLineHeight: def({
    default: 170,
    parse: clampedInt(NOTE_LINE_HEIGHT_MIN, NOTE_LINE_HEIGHT_MAX),
  }),
  /**
   * Max width of the note column as a percentage of the viewport, applied
   * only when the sidebar is pinned open (desktop). 100 matches the
   * historical uncapped behavior.
   */
  noteWidth: def({ default: 100, parse: clampedInt(NOTE_WIDTH_MIN, NOTE_WIDTH_MAX) }),
  /**
   * A photograph behind the whole app: a path to one of the vault's own images,
   * empty for the plain page. It is a vault path rather than a URL so the
   * background follows the vault to every device, like everything else here
   * (lib/workspace/background.ts).
   */
  backgroundImage: def({ default: "", parse: trimmedString }),
  /**
   * How much of the page's own colour is laid over that photograph, as a
   * percentage. 0 is the bare picture, 100 hides it entirely.
   */
  backgroundVeil: def({
    default: BACKGROUND_VEIL_DEFAULT,
    parse: clampedInt(BACKGROUND_VEIL_MIN, BACKGROUND_VEIL_MAX),
  }),
  /**
   * Access policy (not a display preference): when true AND the repo is
   * public, any signed-in user may open the workspace read-only even without
   * the GitHub App installed. Enforced server-side in `resolveRepoAccess`; only
   * a read-write owner can set it (the settings PUT requires write access).
   */
  publicReadonly: def({ default: false, parse: bool }),
  /**
   * How long (ms) the editor waits after the last keystroke before
   * autosaving a note as a git commit — see `useDebouncedAutosave`.
   */
  /**
   * How long after the last keystroke an edit is committed. **0 turns autosave
   * off** — the only commits are then the ones asked for. Anything else is
   * clamped into [MIN, MAX]: a 200ms autosave is a commit per word.
   */
  autosaveDelayMs: def({ default: 5000, parse: parseAutosaveDelayMs }),
  /**
   * Whether an explicit Save (the button, or ⌘S) also leaves edit mode.
   *
   * On by default: pressing Save is how you say you are finished, and being
   * left in the editor afterwards means every save ends with a second gesture
   * to get back to reading. Autosaves never do this — they happen while you
   * are still typing, and throwing you out mid-sentence would be absurd.
   */
  readAfterSave: def({ default: true, parse: bool }),
  /**
   * How the note's version history is laid out (components/note-history.tsx):
   * the list above the version (vertical) or beside it (split). Also switched
   * from the history itself; this is the default it opens in.
   */
  historyLayout: def({
    default: "vertical" as SettingsHistoryLayout,
    parse: oneOf(VALID_HISTORY_LAYOUTS),
  }),
  /**
   * A ```html block while reading: drawn as the page, in a frame that can do
   * nothing to the app ("render"), or left as its highlighted source
   * ("text"). The editor always shows the source.
   */
  htmlBlocks: def({
    default: "render" as SettingsHtmlBlocks,
    parse: oneOf(VALID_HTML_BLOCKS),
  }),
  /**
   * Markdown features this workspace switches off, by id — "mermaid",
   * "math", "live-preview", … (lib/markdown/registry.tsx and
   * lib/markdown/editor-registry.ts list them). Written in settings.json by
   * hand; there is no screen for it, and a save from the app carries it
   * through unchanged.
   */
  disabledMarkdownFeatures: def({ default: [] as string[], parse: nameList }),
  /**
   * The keys a note's properties panel offers when a property is added, each
   * with the kind of value it takes (lib/markdown/meta-keys.ts). Edited under
   * Settings → Properties; the default is the keys the app reads itself.
   */
  propertyKeys: def({ default: DEFAULT_PROPERTY_KEYS, parse: parsePropertyKeys }),
} as const;

/** `settings.json` — non-appearance app behavior. Derived from the schema. */
export type AppSettings = {
  -readonly [K in keyof typeof SETTINGS_SCHEMA]: (typeof SETTINGS_SCHEMA)[K]["default"];
};

export type SettingKey = keyof AppSettings;

/** Every setting key, in file order. */
export const SETTING_KEYS = Object.keys(SETTINGS_SCHEMA) as SettingKey[];

/** The defaults, derived so they cannot disagree with the schema. */
export const DEFAULT_SETTINGS: AppSettings = Object.fromEntries(
  SETTING_KEYS.map((key) => [key, SETTINGS_SCHEMA[key].default]),
) as AppSettings;

/**
 * Coerces an arbitrary object (a parsed `settings.json`, or the body of a
 * settings PUT) into a complete, valid settings object. Unknown keys are
 * dropped; missing or invalid ones take their default.
 *
 * The per-key casts are the price of iterating a heterogeneous record: each
 * `parse` is correct for its own key, but TypeScript can't follow that through
 * the loop.
 */
export function parseSettingsObject(obj: Record<string, unknown>): AppSettings {
  const out = {} as Record<string, unknown>;
  for (const key of SETTING_KEYS) {
    const schema = SETTINGS_SCHEMA[key] as SettingDef<unknown>;
    out[key] = schema.parse(obj[key], schema.default);
  }
  return out as AppSettings;
}
