"use client";

// Settings → Plugins: the workspace's plugins, and whether each runs here.
//
// Off until turned on, per device, and turned off again by any change to the
// plugin's files (components/plugins.tsx, lib/plugins/plugin-consent.ts) —
// which is why "changed" is said plainly next to the switch rather than left
// for the reader to notice that a block stopped drawing.

import { useEffect } from "react";
import type { Translate } from "@/components/i18n";
import { usePlugins, type PluginEntry } from "@/components/plugins";
import { SettingRow, SettingSection } from "@/components/settings-row";
import { Toggle } from "@/components/toggle";
import { PLUGIN_DIR } from "@/lib/plugins/plugin";

export function PluginSettings({ t }: { t: Translate }) {
  const ctx = usePlugins();
  const reload = ctx?.reload;
  // Opening the panel reads the files again: it is where someone checks
  // whether the plugin they just committed has arrived.
  useEffect(() => {
    reload?.();
  }, [reload]);

  const plugins = ctx?.plugins ?? null;
  return (
    <>
      <p className="px-2 pb-2 text-sm text-ink-muted">
        {t("settings.plugins.description", { dir: `${PLUGIN_DIR}/<id>/` })}{" "}
        <a href="/docs/plugins" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline dark:text-blue-400">
          {t("settings.plugins.docs")}
        </a>
      </p>
      <SettingSection label={t("settings.plugins.installed")} />
      {plugins === null ? (
        <p aria-busy="true" className="px-2 py-3 text-sm text-ink-faint">
          {t("settings.plugins.loading")}
        </p>
      ) : plugins.length === 0 ? (
        <p className="px-2 py-3 text-sm text-ink-faint">{t("settings.plugins.none")}</p>
      ) : (
        plugins.map((p) => (
          <PluginRow key={p.id} t={t} entry={p} onToggle={(on) => ctx?.setEnabled(p.id, on)} />
        ))
      )}
    </>
  );
}

function PluginRow({
  t,
  entry,
  onToggle,
}: {
  t: Translate;
  entry: PluginEntry;
  onToggle: (on: boolean) => void;
}) {
  const m = entry.manifest;
  const offers = m
    ? [
        ...m.codeBlocks.map((lang) => `\`\`\`${lang}`),
        ...m.commands.map((c) => t("settings.plugins.command", { title: c.title })),
      ].join(" · ")
    : "";
  return (
    <SettingRow
      title={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span>{m?.name ?? entry.id}</span>
          {m?.version && <span className="text-xs text-ink-faint">v{m.version}</span>}
          {entry.status === "changed" && (
            <span className="rounded-full bg-amber-500/15 px-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              {t("settings.plugins.changed")}
            </span>
          )}
        </span>
      }
      description={
        <span className="flex flex-col gap-0.5" data-plugin-row={entry.id}>
          {m?.description && <span>{m.description}</span>}
          {offers && <span className="font-mono text-[11px]">{offers}</span>}
          {entry.status === "changed" && <span>{t("settings.plugins.changedHint")}</span>}
          {entry.error && (
            <span className="text-red-600 dark:text-red-400">
              {t("settings.plugins.invalid", { error: entry.error })}
            </span>
          )}
        </span>
      }
    >
      <Toggle
        checked={entry.status === "enabled"}
        disabled={entry.status === "invalid"}
        onChange={onToggle}
        label={m?.name ?? entry.id}
      />
    </SettingRow>
  );
}
