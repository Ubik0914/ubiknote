// Settings → Beta: the opt-in, the daily note it brings, and the way back out.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow, SettingSection } from "@/components/settings-row";
import { Toggle } from "@/components/toggle";
import type { TemplateChoice } from "@/lib/workspace/templates";

type Props = {
  t: Translate;
  beta: boolean;
  toggleBeta: (on: boolean) => void;
  dailyNotePath: string;
  changeDailyNotePath: (value: string) => void;
  dailyNoteTemplate: string;
  changeDailyNoteTemplate: (value: string) => void;
  composeTemplates: readonly TemplateChoice[];
  showRelock: boolean;
  relockBeta: () => void;
};

export function BetaSettings({
  t,
  beta,
  toggleBeta,
  dailyNotePath,
  changeDailyNotePath,
  dailyNoteTemplate,
  changeDailyNoteTemplate,
  composeTemplates,
  showRelock,
  relockBeta,
}: Props) {
  return (
    <>
        <SettingRow
          title={t("settings.beta")}
          description={t("settings.beta.description")}
        >
          <Toggle checked={beta} onChange={toggleBeta} />
        </SettingRow>
        {beta && (
          <>
            <SettingSection label={t("settings.dailyNotePath")} />
        {/* The daily note: a path format and what it starts
            from. Shown only with beta on, like the note itself. */}
        <SettingRow
          title={t("settings.dailyNotePath")}
          description={t("settings.dailyNotePath.description")}
          block
        >
          <input
            type="text"
            value={dailyNotePath}
            onChange={(e) => changeDailyNotePath(e.target.value)}
            placeholder="Journal/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label={t("settings.dailyNotePath")}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft md:w-72"
          />
        </SettingRow>
        <SettingRow
          title={t("settings.dailyNoteTemplate")}
          description={t("settings.dailyNoteTemplate.description")}
          block
        >
          <select
            value={dailyNoteTemplate}
            onChange={(e) => changeDailyNoteTemplate(e.target.value)}
            aria-label={t("settings.dailyNoteTemplate")}
            className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft md:w-72"
          >
            <option value="">{t("settings.dailyNoteTemplate.none")}</option>
            {composeTemplates.map((template) => (
              <option key={template.path} value={template.path}>
                {template.label}
              </option>
            ))}
          </select>
        </SettingRow>
          </>
        )}

        {/* The way back out. Only with beta off — see canRelock:
            while beta is on the category stays regardless, so
            this button would look broken. */}
        {showRelock && (
          <SettingRow
            title={t("settings.beta.hide")}
            description={t("settings.beta.hide.description")}
          >
            <button
              type="button"
              onClick={relockBeta}
              className="shrink-0 rounded-md border border-line bg-zinc-50 px-3 py-1.5 text-xs font-medium text-ink-detail transition hover:bg-fill dark:bg-zinc-900"
            >
              {t("settings.beta.hide")}
            </button>
          </SettingRow>
        )}
    </>
  );
}
