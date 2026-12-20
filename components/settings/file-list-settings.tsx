// Settings → Files: how the file list is sorted, and what it shows.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow, SettingSection } from "@/components/settings-row";
import { Toggle } from "@/components/toggle";
import { FOLDER_ICON_OPTIONS, SEARCH_SORT_OPTIONS } from "@/components/settings/options";
import type {
  FolderIconStyle,
  SearchSort,
} from "@/lib/workspace/settings-types";

type Props = {
  t: Translate;
  searchSort: SearchSort;
  changeSearchSort: (sort: SearchSort) => void;
  folderIcon: FolderIconStyle;
  changeFolderIcon: (style: FolderIconStyle) => void;
  showDotDirs: boolean;
  toggleDotDirs: (on: boolean) => void;
  showClaudeMd: boolean;
  toggleClaudeMd: (on: boolean) => void;
  showImages: boolean;
  toggleImages: (on: boolean) => void;
  showHtml: boolean;
  toggleHtml: (on: boolean) => void;
};

export function FileListSettings({
  t,
  searchSort,
  changeSearchSort,
  folderIcon,
  changeFolderIcon,
  showDotDirs,
  toggleDotDirs,
  showClaudeMd,
  toggleClaudeMd,
  showImages,
  toggleImages,
  showHtml,
  toggleHtml,
}: Props) {
  return (
    <>
        <SettingRow title={t("settings.searchSort")} block>
          <select
            value={searchSort}
            onChange={(e) =>
              changeSearchSort(e.target.value as SearchSort)
            }
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft"
            aria-label="Default search sort"
          >
            {SEARCH_SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </SettingRow>

        <SettingSection label={t("settings.section.fileTree")} />
        <SettingRow
          title={t("settings.folderIcon")}
          description={t("settings.folderIcon.description")}
          block
        >
          <select
            value={folderIcon}
            onChange={(e) =>
              changeFolderIcon(e.target.value as FolderIconStyle)
            }
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft"
            aria-label={t("settings.folderIcon")}
          >
            {FOLDER_ICON_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.labelKey)}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow
          title={t("settings.showDotFolders", { name: ".folders" })}
        >
          <Toggle checked={showDotDirs} onChange={toggleDotDirs} />
        </SettingRow>
        <SettingRow
          title={t("settings.showClaudeMd", { name: "CLAUDE.md" })}
        >
          <Toggle checked={showClaudeMd} onChange={toggleClaudeMd} />
        </SettingRow>
        <SettingRow
          title={t("settings.showImages", { name: "(.png)" })}
        >
          <Toggle checked={showImages} onChange={toggleImages} />
        </SettingRow>
        <SettingRow
          title={t("settings.showHtml")}
          description={t("settings.showHtml.description")}
        >
          <Toggle checked={showHtml} onChange={toggleHtml} />
        </SettingRow>
    </>
  );
}
