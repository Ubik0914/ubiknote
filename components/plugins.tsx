"use client";

// Workspace plugins in the app (#873): which ones a workspace has, which are
// enabled here, and the frames they draw in. What a plugin is, and why it can
// do so little, is in lib/plugins/plugin.ts.
//
// The provider sits in the workspace shell. Outside it — the docs site, a
// shared page — there are no plugins, and a fence a plugin would have drawn is
// the ordinary code block it always was.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { HtmlSandbox } from "@/components/html-sandbox";
import { ModalOverlay } from "@/components/modal";
import { MARKDOWN_FEATURES } from "@/lib/markdown/registry";
import { readConsent, writeConsent } from "@/lib/plugins/plugin-consent";
import {
  PLUGIN_CSP,
  buildPluginHtml,
  parsePluginManifest,
  pluginFingerprint,
  pluginIdsFromPaths,
  pluginPaths,
  pluginScriptTooLarge,
  type PluginCall,
  type PluginCommand,
  type PluginManifest,
} from "@/lib/plugins/plugin";
import { backendFor } from "@/lib/workspace/backend";
import { subscribe } from "@/lib/workspace/events";
import { getLiveDoc } from "@/lib/workspace/live-doc";

/** Fence languages the app draws itself; no plugin may take one over. */
const RESERVED_LANGS: ReadonlySet<string> = new Set(
  MARKDOWN_FEATURES.flatMap((f) => (f.fences ?? []).flatMap((fence) => fence.languages)),
);

export type PluginStatus =
  /** Enabled on this device, for these exact files. */
  | "enabled"
  | "disabled"
  /** Enabled once, but its files have changed since. */
  | "changed"
  /** Its files could not be read or its manifest is wrong. */
  | "invalid";

export type PluginEntry = {
  id: string;
  manifest: PluginManifest | null;
  error: string | null;
  main: string | null;
  fingerprint: string | null;
  status: PluginStatus;
};

/** A palette command a plugin adds. */
export type PluginPaletteCommand = {
  key: string;
  title: string;
  pluginName: string;
  run: () => void;
};

type Loaded = Omit<PluginEntry, "status">;

type PluginsValue = {
  /** Every plugin the workspace has; null while they are read. */
  plugins: PluginEntry[] | null;
  setEnabled: (id: string, on: boolean) => void;
  reload: () => void;
  /** The enabled plugin that draws ```lang, if any. */
  fenceOwner: (lang: string) => PluginEntry | null;
  commands: PluginPaletteCommand[];
};

const PluginsContext = createContext<PluginsValue | null>(null);

export function usePlugins(): PluginsValue | null {
  return useContext(PluginsContext);
}

async function loadPlugin(
  owner: string,
  repo: string,
  branch: string,
  id: string,
): Promise<Loaded> {
  const backend = backendFor(owner, repo);
  const target = { owner, repo, branch };
  const paths = pluginPaths(id);
  const fail = (error: string): Loaded => ({ id, manifest: null, error, main: null, fingerprint: null });
  let manifestText: string;
  let main: string;
  try {
    [manifestText, main] = await Promise.all([
      backend.readFile(target, paths.manifest).then((f) => f.content),
      backend.readFile(target, paths.main).then((f) => f.content),
    ]);
  } catch {
    return fail("could not read the plugin's files");
  }
  if (pluginScriptTooLarge(main)) return fail("main.js is larger than 256 KB");
  const parsed = parsePluginManifest(manifestText, id, RESERVED_LANGS);
  if (!parsed.ok) return fail(parsed.error);
  return {
    id,
    manifest: parsed.manifest,
    error: null,
    main,
    fingerprint: await pluginFingerprint(manifestText, main),
  };
}

export function PluginProvider({
  owner,
  repo,
  gitRef,
  paths,
  children,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  /** Every file path in the workspace, config folder included. */
  paths: readonly string[];
  children: ReactNode;
}) {
  const ids = useMemo(() => pluginIdsFromPaths(paths), [paths]);
  const idsKey = ids.join("\n");
  const [loaded, setLoaded] = useState<{ key: string; list: Loaded[] } | null>(null);
  const [tick, setTick] = useState(0);
  const [consent, setConsent] = useState<Record<string, string>>({});
  const [running, setRunning] = useState<{ entry: PluginEntry; command: PluginCommand; call: PluginCall } | null>(
    null,
  );

  const scope = `${owner}/${repo}@${gitRef}`;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage, read once per workspace
    setConsent(readConsent(owner, repo));
  }, [owner, repo]);

  // A write anywhere may have been to a plugin's files, and the tree alone
  // cannot say so when the set of plugins is the same: read them again.
  useEffect(() => subscribe("store-changed", () => setTick((n) => n + 1)), []);

  useEffect(() => {
    const ids = idsKey ? idsKey.split("\n") : [];
    let alive = true;
    Promise.all(ids.map((id) => loadPlugin(owner, repo, gitRef, id))).then((list) => {
      if (alive) setLoaded({ key: `${scope}:${idsKey}`, list });
    });
    return () => {
      alive = false;
    };
  }, [owner, repo, gitRef, scope, idsKey, tick]);

  // A list read for another workspace or another set of plugins is not this one's.
  const current = loaded && loaded.key === `${scope}:${idsKey}` ? loaded.list : null;

  const plugins = useMemo<PluginEntry[] | null>(
    () =>
      current?.map((p) => ({
        ...p,
        status: !p.manifest
          ? "invalid"
          : !consent[p.id]
            ? "disabled"
            : consent[p.id] === p.fingerprint
              ? "enabled"
              : "changed",
      })) ?? (ids.length === 0 ? [] : null),
    [current, consent, ids.length],
  );

  const setEnabled = useCallback(
    (id: string, on: boolean) => {
      const entry = current?.find((p) => p.id === id);
      setConsent(writeConsent(owner, repo, id, on ? (entry?.fingerprint ?? null) : null));
    },
    [current, owner, repo],
  );

  const fenceOwner = useCallback(
    (lang: string) =>
      plugins?.find((p) => p.status === "enabled" && p.manifest?.codeBlocks.includes(lang)) ?? null,
    [plugins],
  );

  const commands = useMemo<PluginPaletteCommand[]>(
    () =>
      (plugins ?? [])
        .filter((p) => p.status === "enabled" && p.manifest)
        .flatMap((entry) =>
          entry.manifest!.commands.map((command) => ({
            key: `${entry.id}:${command.id}`,
            title: command.title,
            pluginName: entry.manifest!.name,
            run: () => {
              const live = getLiveDoc();
              setRunning({
                entry,
                command,
                call: { kind: "command", id: command.id, note: live ? { path: live.path, text: live.text } : null },
              });
            },
          })),
        ),
    [plugins],
  );

  const reload = useCallback(() => setTick((n) => n + 1), []);

  const value = useMemo<PluginsValue>(
    () => ({ plugins, setEnabled, reload, fenceOwner, commands }),
    [plugins, setEnabled, reload, fenceOwner, commands],
  );

  return (
    <PluginsContext.Provider value={value}>
      {children}
      {running && running.entry.main && (
        <ModalOverlay wide label={running.command.title} onClose={() => setRunning(null)}>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="min-w-0 truncate text-sm font-semibold text-ink">{running.command.title}</h2>
            <span className="shrink-0 text-xs text-ink-muted">{running.entry.manifest?.name}</span>
          </div>
          <div data-testid="plugin-command-frame">
            <HtmlSandbox
              bare
              csp={PLUGIN_CSP}
              title={`${running.entry.manifest?.name}: ${running.command.title}`}
              html={buildPluginHtml(running.entry.main, running.call)}
            />
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => setRunning(null)}
              className="rounded-md px-3 py-1.5 text-sm text-ink-detail hover:bg-fill"
            >
              OK
            </button>
          </div>
        </ModalOverlay>
      )}
    </PluginsContext.Provider>
  );
}

/**
 * A code block a plugin may draw. With no plugin for its language — none
 * installed, none enabled, or no provider at all — it is the code block it
 * was given.
 */
export function PluginFence({
  lang,
  source,
  children,
}: {
  lang: string;
  source: string;
  children: ReactNode;
}) {
  const ctx = useContext(PluginsContext);
  const entry = ctx?.fenceOwner(lang) ?? null;
  const main = entry?.main ?? null;
  const html = useMemo(
    () => (main ? buildPluginHtml(main, { kind: "codeBlock", lang, source }) : null),
    [main, lang, source],
  );
  if (!entry || !html) return <>{children}</>;
  return (
    <div data-plugin={entry.id}>
      <HtmlSandbox csp={PLUGIN_CSP} title={`${entry.manifest?.name ?? entry.id}: ${lang}`} html={html} />
    </div>
  );
}
