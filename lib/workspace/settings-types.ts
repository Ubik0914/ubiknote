// The vocabulary of the workspace's user settings: the union types that name
// what a setting can be.
//
// These used to live inside `components/workspace-shell.tsx`, which meant a
// component wanting one type — the theme picker wanting `ThemeOption`, the
// command palette wanting `SearchSort` — had to import the 2,700-line shell
// module to get it. That put the dependency arrow the wrong way round (leaf
// depends on root) and made the parts impossible to lift out on their own.
// Nothing here has a runtime cost or a React dependency; it is the shared
// vocabulary, and it belongs beside the settings loader that produces it
// (`lib/axisnote/config.ts`) rather than inside the UI that renders it (#468).

/**
 * A selectable CSS theme. The catalog is loaded from `.websidian/themes` by
 * `lib/axisnote/config.ts` and passed into the shell as a prop, so dropping a
 * theme directory in is enough to make it appear in the picker. "default" is
 * the synthetic built-in look (no `theme-*` class).
 */
export type ThemeOption = { value: string; label: string };

/** How search results and note suggestions are ordered (Settings → Files). */
export type SearchSort = "name" | "name-desc" | "recent" | "recent-commit";

/** How a note's version history is laid out: list above, or list beside. */
export type HistoryLayout = "vertical" | "split";
/** How a ```html block is shown while reading (settings-schema.ts `htmlBlocks`). */
export type HtmlBlocks = "render" | "text";

/** How a folder row in the file tree is marked (Settings → Appearance). */
export type FolderIconStyle = "folder" | "chevron";

/** Where an untitled note's filename comes from (Settings → Files). */
export type UntitledNameSource = "first-line" | "date";

/**
 * A font for the note, the interface or code blocks (Settings → Text): a
 * `value` from lib/workspace/font-catalog.ts. The read view, editor and inline
 * title read the `--wsd-note-font` token it maps to (see applyNoteFont).
 */
export type NoteFont = string;
