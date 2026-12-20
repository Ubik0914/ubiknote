// Settings → New note: the default template, and the templates themselves.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow, SettingSection } from "@/components/settings-row";
import { FilePlusIcon } from "@/components/workspace-icons";
import type { TemplateChoice } from "@/lib/workspace/templates";

type Props = {
  t: Translate;
  defaultTemplate: string;
  changeDefaultTemplate: (path: string) => void;
  composeTemplates: readonly TemplateChoice[];
  readOnly: boolean;
  onOpenTemplate: (path: string) => void;
  onNewTemplate: () => void;
};

export function NewNoteSettings({
  t,
  defaultTemplate,
  changeDefaultTemplate,
  composeTemplates,
  readOnly,
  onOpenTemplate,
  onNewTemplate,
}: Props) {
  return (
    <>
        <SettingRow
          title={t("settings.defaultTemplate")}
          description={t("settings.defaultTemplate.description")}
          block
        >
          <select
            value={defaultTemplate}
            onChange={(e) => changeDefaultTemplate(e.target.value)}
            aria-label={t("settings.defaultTemplate")}
            className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-sm text-ink-soft md:w-72"
          >
            <option value="">{t("settings.defaultTemplate.none")}</option>
            {composeTemplates.map((template) => (
              <option key={template.path} value={template.path}>
                {template.label}
              </option>
            ))}
          </select>
        </SettingRow>

        {/* Templates: the + menu offers them, this is where they
            come from. The MCP connector writes the same folder,
            so an agent can make one too — a template is an
            ordinary note in `.workspace-md/template/`, not a record
            in anything. */}
        <SettingSection label={t("settings.section.templates")} />
        {composeTemplates.length === 0 ? (
          <p className="px-1 py-2 text-xs text-ink-faint">
            {t("settings.templates.empty")}
          </p>
        ) : (
          <ul className="mb-1 flex flex-col">
            {composeTemplates.map((template) => (
              <li key={template.path}>
                <button
                  type="button"
                  onClick={() => onOpenTemplate(template.path)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-2 text-left text-sm text-ink-soft hover:bg-fill/70"
                >
                  <span className="truncate">{template.label}</span>
                  <span className="shrink-0 text-xs text-ink-faint">
                    {t("settings.templates.edit")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!readOnly && (
          <button
            type="button"
            onClick={onNewTemplate}
            className="mb-2 flex items-center gap-1.5 rounded-md px-1 py-2 text-sm text-blue-600 hover:bg-blue-500/10 dark:text-blue-400"
          >
            <FilePlusIcon />
            {t("shell.composeTemplate")}
          </button>
        )}
    </>
  );
}
