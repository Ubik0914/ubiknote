// Settings → Editing and saving: what happens to a note while and after it is written — when it is committed, what the commit says, what an unnamed one is called, and where the screen goes after a save.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import { useState } from "react";
import type { Translate } from "@/components/i18n";
import { SettingRow } from "@/components/settings-row";
import { Toggle } from "@/components/toggle";
import { HistoryLayoutSwitch } from "@/components/history-layout-switch";
import { UNTITLED_NAME_OPTIONS } from "@/components/settings/options";
import {
  AUTOSAVE_DELAY_MS_MAX,
} from "@/lib/axisnote/settings-schema";
import { DEFAULT_COMMIT_MESSAGE } from "@/lib/workspace/commit-message";
import { readVimMode, writeVimMode } from "@/lib/markdown/vim-mode";
import type {
  HistoryLayout,
  UntitledNameSource,
} from "@/lib/workspace/settings-types";

type Props = {
  t: Translate;
  autosaveDelayMs: number;
  changeAutosaveDelayMs: (ms: number) => void;
  readAfterSave: boolean;
  toggleReadAfterSave: (on: boolean) => void;
  historyLayout: HistoryLayout;
  changeHistoryLayout: (layout: HistoryLayout) => void;
  untitledName: UntitledNameSource;
  changeUntitledName: (source: UntitledNameSource) => void;
  commitMessageFormat: string;
  changeCommitMessageFormat: (format: string) => void;
};

export function EditingSettings({
  t,
  autosaveDelayMs,
  changeAutosaveDelayMs,
  readAfterSave,
  toggleReadAfterSave,
  historyLayout,
  changeHistoryLayout,
  untitledName,
  changeUntitledName,
  commitMessageFormat,
  changeCommitMessageFormat,
}: Props) {
  return (
    <>
        <SettingRow
          title={t("settings.commitInterval")}
          description={t("settings.commitInterval.description")}
          block
        >
          <div className="flex w-full items-center gap-2 md:w-auto">
            <input
              type="range"
              // Starts at 0 — "off" — so turning autosave off is
              // one drag rather than a thing you cannot say.
              min={0}
              max={AUTOSAVE_DELAY_MS_MAX / 1000}
              step={1}
              value={Math.round(autosaveDelayMs / 1000)}
              onChange={(e) =>
                changeAutosaveDelayMs(Number(e.target.value) * 1000)
              }
              aria-label={t("settings.commitInterval")}
              aria-valuetext={
                autosaveDelayMs === 0
                  ? t("settings.commitInterval.off")
                  : `${Math.round(autosaveDelayMs / 1000)}s`
              }
              className="h-1.5 w-full accent-blue-600 md:w-24"
            />
            <span className="w-9 shrink-0 text-right text-xs tabular-nums text-ink-muted">
              {autosaveDelayMs === 0
                ? t("settings.commitInterval.off")
                : `${Math.round(autosaveDelayMs / 1000)}s`}
            </span>
          </div>
        </SettingRow>
        <SettingRow
          title={t("settings.readAfterSave")}
          description={t("settings.readAfterSave.description")}
        >
          <Toggle checked={readAfterSave} onChange={toggleReadAfterSave} />
        </SettingRow>
        <SettingRow
          title={t("settings.historyLayout")}
          description={t("settings.historyLayout.description")}
        >
          <HistoryLayoutSwitch value={historyLayout} onChange={changeHistoryLayout} />
        </SettingRow>

        <SettingRow
          title={t("settings.untitledName")}
          description={t("settings.untitledName.description")}
          block
        >
          <select
            value={untitledName}
            onChange={(e) =>
              changeUntitledName(e.target.value as UntitledNameSource)
            }
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft"
            aria-label={t("settings.untitledName")}
          >
            {UNTITLED_NAME_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.labelKey)}
              </option>
            ))}
          </select>
        </SettingRow>

        <SettingRow
          title={t("settings.commitMessage")}
          description={t("settings.commitMessage.description")}
          block
        >
          <input
            type="text"
            value={commitMessageFormat}
            onChange={(e) => changeCommitMessageFormat(e.target.value)}
            placeholder={DEFAULT_COMMIT_MESSAGE}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label={t("settings.commitMessage")}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft md:w-72"
          />
        </SettingRow>
        <VimModeRow t={t} />
    </>
  );
}

/** Vim key bindings: kept on this device (lib/markdown/vim-mode.ts). */
function VimModeRow({ t }: { t: Translate }) {
  const [on, setOn] = useState(() => (typeof window === "undefined" ? false : readVimMode()));
  return (
    <SettingRow title={t("settings.vimMode")} description={t("settings.vimMode.description")}>
      <Toggle
        checked={on}
        onChange={(next) => {
          setOn(next);
          writeVimMode(next);
        }}
      />
    </SettingRow>
  );
}
