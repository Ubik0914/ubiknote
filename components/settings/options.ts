// The choices the settings dialog offers, as data (#168: moved out of
// components/workspace-shell.tsx with the categories that show them).

import { FONT_CATALOG, FONT_VALUES, type FontGroup } from "@/lib/workspace/font-catalog";
import type { MessageKey } from "@/lib/i18n/messages";
import { DEFAULT_FOLDERS, type NoteFolders } from "@/lib/workspace/folders";
import type {
  FolderIconStyle,
  NoteFont,
  SearchSort,
  UntitledNameSource,
} from "@/lib/workspace/settings-types";

/**
 * The four save-path settings, in the order they are shown. Kept as data so
 * the rows are one loop rather than four near-identical blocks.
 */
export const FOLDER_SETTINGS: {
  kind: keyof NoteFolders;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  placeholder: string;
}[] = [
  {
    kind: "note",
    titleKey: "settings.folder.note",
    descriptionKey: "settings.folder.note.description",
    placeholder: "",
  },
  {
    kind: "import",
    titleKey: "settings.folder.import",
    descriptionKey: "settings.folder.import.description",
    placeholder: "",
  },
  {
    kind: "capture",
    titleKey: "settings.folder.capture",
    descriptionKey: "settings.folder.capture.description",
    placeholder: DEFAULT_FOLDERS.capture,
  },
  {
    kind: "archive",
    titleKey: "settings.folder.archive",
    descriptionKey: "settings.folder.archive.description",
    placeholder: DEFAULT_FOLDERS.archive,
  },
  {
    kind: "attachment",
    titleKey: "settings.folder.attachment",
    descriptionKey: "settings.folder.attachment.description",
    placeholder: "",
  },
];

export const UNTITLED_NAME_OPTIONS: { value: UntitledNameSource; labelKey: MessageKey }[] = [
  { value: "first-line", labelKey: "settings.untitledName.firstLine" },
  { value: "date", labelKey: "settings.untitledName.date" },
];
export const FOLDER_ICON_OPTIONS: { value: FolderIconStyle; labelKey: MessageKey }[] = [
  { value: "folder", labelKey: "settings.folderIcon.folder" },
  { value: "chevron", labelKey: "settings.folderIcon.chevron" },
];

export const SEARCH_SORT_OPTIONS: { value: SearchSort; label: string }[] = [
  { value: "name", label: "Name (A-Z)" },
  { value: "name-desc", label: "Name (Z-A)" },
  { value: "recent", label: "Recently opened" },
  { value: "recent-commit", label: "Recently updated" },
];

export const SEARCH_SORT_VALUES: SearchSort[] = [
  "name",
  "name-desc",
  "recent",
  "recent-commit",
];

/** The picker's options, in the catalog's order (lib/workspace/font-catalog.ts). */
export const NOTE_FONT_OPTIONS: { value: NoteFont; label: string; group: FontGroup }[] = FONT_CATALOG.map(
  (f) => ({ value: f.value, label: f.label, group: f.group }),
);

export const NOTE_FONT_VALUES: readonly NoteFont[] = FONT_VALUES;
