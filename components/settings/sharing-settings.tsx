// Settings → Sharing & backup: the public read-only opt-in and the GitLab copy. Repository-level, so only on a backend others can reach and only for someone who can write.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow, SettingSection } from "@/components/settings-row";
import { Toggle } from "@/components/toggle";
import { GitlabBackupSetting } from "@/components/gitlab-backup-setting";
import { GitlabIcon } from "@/components/workspace-icons";

type Props = {
  t: Translate;
  canShare: boolean;
  repoPrivate: boolean;
  publicReadonly: boolean;
  togglePublicReadonly: (on: boolean) => void;
  owner: string;
  repo: string;
};

export function SharingSettings({
  t,
  canShare,
  repoPrivate,
  publicReadonly,
  togglePublicReadonly,
  owner,
  repo,
}: Props) {
  return (
    <>
        {/* Sharing: a repo-level access policy, so it only means
            something on a backend someone else can reach, and only
            for a read-write owner. When on and the repo is public,
            any signed-in user can open it read-only (enforced
            server-side). Disabled for private repos — GitHub
            visibility is the prerequisite. */}
        {canShare && (
          <>
            <SettingSection label={t("settings.section.sharing")} />
            <SettingRow
              title={t("settings.publicReadonly")}
              description={
                repoPrivate
                  ? t("settings.publicReadonly.private")
                  : t("settings.publicReadonly.public")
              }
            >
              <Toggle
                checked={publicReadonly && !repoPrivate}
                onChange={togglePublicReadonly}
                disabled={repoPrivate}
              />
            </SettingRow>
          </>
        )}

        {/* GitLab 退避コピー: a one-way copy for the day GitHub
            stops answering. Same gate as Sharing above — it is a
            repository-level setting on a GitHub workspace you can
            write to. Documented at /docs/gitlab-backup.

            GitHub stays the only 正本. Nothing is ever read back
            from GitLab, so there is no promotion and no second
            writable side. */}
        {canShare && (
          <>
            {/* Not a SettingRow: that lays the label beside the
                control, which on a desktop squeezes a four-line
                explanation into a narrow left column next to a
                form. This one stacks, like the Agent key does. */}
            <SettingSection
              label={t("gitlabBackup.section")}
              icon={<GitlabIcon />}
            />
            <GitlabBackupSetting owner={owner} repo={repo} />
          </>
        )}
    </>
  );
}
