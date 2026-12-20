// Settings → Save folders: where each kind of new note is put.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow } from "@/components/settings-row";
import { FOLDER_SETTINGS } from "@/components/settings/options";
import { normalizeFolder, type NoteFolders } from "@/lib/workspace/folders";

type Props = {
  t: Translate;
  existingFolders: readonly string[];
  folders: NoteFolders;
  changeFolder: (kind: keyof NoteFolders, value: string) => void;
};

export function FolderSettings({
  t,
  existingFolders,
  folders,
  changeFolder,
}: Props) {
  return (
    <>
        <datalist id="wsd-folder-suggestions">
          {existingFolders.map((path) => (
            <option key={path} value={path} />
          ))}
        </datalist>
        {FOLDER_SETTINGS.map((f) => {
          // Typed but unusable (traversal, or a protected
          // dot-directory): the text stays so it can be fixed,
          // and this says why nothing is happening.
          const raw = folders[f.kind].trim();
          const refused = raw !== "" && normalizeFolder(raw, "") === "";
          return (
            <SettingRow
              key={f.kind}
              title={t(f.titleKey)}
              description={t(f.descriptionKey)}
              block
            >
              <div className="flex w-full flex-col items-end gap-1 md:w-44">
                <input
                  type="text"
                  value={folders[f.kind]}
                  onChange={(e) => changeFolder(f.kind, e.target.value)}
                  placeholder={f.placeholder}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoComplete="off"
                  aria-label={t(f.titleKey)}
                  aria-invalid={refused || undefined}
                  // Free typing and suggestions at once: the list
                  // offers the folders that exist, and anything
                  // else typed is still accepted (naming a folder
                  // that isn't there yet is how you make one).
                  list="wsd-folder-suggestions"
                  className={`w-full rounded-md border bg-surface px-2.5 py-1.5 text-sm text-ink-soft ${
                    refused
                      ? "border-red-400 dark:border-red-500"
                      : "border-line"
                  }`}
                />
                {refused && (
                  <p className="w-full text-left text-[11px] text-red-600 dark:text-red-400">
                    {t("settings.folder.refused")}
                  </p>
                )}
              </div>
            </SettingRow>
          );
        })}
    </>
  );
}
