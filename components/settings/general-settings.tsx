// Settings → General: the interface language and the date format.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow } from "@/components/settings-row";
import { VALID_LANGUAGES, type Language } from "@/lib/i18n/locale";
import type { MessageKey } from "@/lib/i18n/messages";

type Props = {
  t: Translate;
  language: Language;
  changeLanguage: (value: Language) => void;
  dateFormat: string;
  changeDateFormat: (value: string) => void;
};

export function GeneralSettings({
  t,
  language,
  changeLanguage,
  dateFormat,
  changeDateFormat,
}: Props) {
  return (
    <>
        <SettingRow
          title={t("settings.language")}
          description={t("settings.language.description")}
          block
        >
          <select
            value={language}
            onChange={(e) =>
              changeLanguage(e.target.value as Language)
            }
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft"
            aria-label={t("settings.language")}
          >
            {VALID_LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {t(`settings.language.${code}` as MessageKey)}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow
          title={t("settings.dateFormat")}
          description={t("settings.dateFormat.description")}
          block
        >
          <input
            type="text"
            value={dateFormat}
            onChange={(e) => changeDateFormat(e.target.value)}
            placeholder={t("settings.dateFormat.auto")}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label={t("settings.dateFormat")}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft md:w-72"
          />
        </SettingRow>
    </>
  );
}
