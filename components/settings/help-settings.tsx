// Settings → Requests (要望・リクエスト): the request form first, then the
// documentation.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingSection } from "@/components/settings-row";
import Link from "next/link";
import { ContactForm } from "@/components/contact-form";

type Props = {
  t: Translate;
  onClose: () => void;
};

export function HelpSettings({
  t,
  onClose,
}: Props) {
  return (
    <>
        <SettingSection label={t("settings.help.contact")} />
        <div className="px-2 pb-4">
          <p className="mb-3 text-sm text-ink-detail">
            {t("settings.help.contact.lead")}
          </p>
          <ContactForm compact />
        </div>
        <SettingSection label={t("settings.help.docs")} />
        <div className="px-2 pb-2">
          <p className="text-sm text-ink-detail">
            {t("settings.help.docs.description")}
          </p>
          <Link
            href="/docs"
            onClick={onClose}
            className="mt-2 inline-block text-sm text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
          >
            {t("settings.help.docs.open")}
          </Link>
        </div>
    </>
  );
}
