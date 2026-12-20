"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";

import { useT } from "@/components/i18n";
import { useHeaderSlot } from "@/components/header-slot-context";
import { emitToast } from "@/components/toast";
import { cacheCustomThemeCss } from "@/components/use-custom-themes";
import { emit } from "@/lib/workspace/events";
import {
  DEFAULT_PALETTE,
  THEME_COLOR_KEYS,
  contrastRatio,
  customThemePaths,
  customThemeSlug,
  generateManifest,
  generateThemeCss,
  normalizeHex,
  parseThemeCss,
  themeStylesheet,
  themeVariables,
  validThemeName,
  type CustomThemeRef,
  type ThemeColorKey,
  type ThemeColors,
  type ThemeMode,
  type ThemePalette,
} from "@/lib/workspace/custom-theme";
import { loadCustomTheme, saveCustomTheme } from "@/lib/workspace/custom-theme-api";
import type { MessageKey } from "@/lib/i18n/locale";
import { workspaceWasWritten } from "@/lib/workspace/tree-settle";
import { capabilitiesFor } from "@/lib/workspace/backend";

// ─── Reading the theme in use ──────────────────────────────────────────────

const CURRENT_SOURCES: Record<ThemeColorKey, string> = {
  background: "var(--background)",
  foreground: "var(--foreground)",
  primary: "var(--color-blue-500)",
  link: "var(--wsd-link)",
  heading: "var(--wsd-heading)",
  accent: "var(--wsd-accent)",
  border: "var(--wsd-border)",
  muted: "var(--wsd-muted)",
  codeBg: "var(--wsd-code-bg)",
  danger: "var(--color-red-500)",
  warning: "var(--color-amber-500)",
  success: "var(--color-emerald-500)",
};

/**
 * A CSS colour as `#rrggbb`, laid over `ground` first so a translucent one
 * comes out as the colour it looks like. Drawn rather than parsed: the
 * computed value may be `oklch()`, `rgba()` or `color-mix()`, and a canvas
 * already knows how to read every one of them.
 */
function flatten(ctx: CanvasRenderingContext2D, color: string, ground: string): string | null {
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "#ffffff";
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return normalizeHex(`#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`);
}

/**
 * The base colours of whatever theme is on the page, in both variants. The
 * other variant is read by switching `.dark` on and straight back off within
 * the same task, so nothing is painted in between.
 */
function readCurrentPalette(): ThemePalette | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  const probe = document.createElement("div");
  probe.style.display = "none";
  document.body.appendChild(probe);
  const read = (mode: ThemeMode): ThemeColors => {
    root.classList.toggle("dark", mode === "dark");
    const computed = {} as Record<ThemeColorKey, string>;
    for (const key of THEME_COLOR_KEYS) {
      probe.style.color = CURRENT_SOURCES[key];
      computed[key] = getComputedStyle(probe).color;
    }
    const ground = flatten(ctx, computed.background, "#ffffff") ?? DEFAULT_PALETTE[mode].background;
    const out = {} as ThemeColors;
    for (const key of THEME_COLOR_KEYS) {
      out[key] = flatten(ctx, computed[key], ground) ?? DEFAULT_PALETTE[mode][key];
    }
    return out;
  };
  try {
    return { light: read("light"), dark: read("dark") };
  } finally {
    root.classList.toggle("dark", wasDark);
    probe.remove();
  }
}

// ─── The page ──────────────────────────────────────────────────────────────

const NEW = "";

function clonePalette(p: ThemePalette): ThemePalette {
  return { light: { ...p.light }, dark: { ...p.dark } };
}

/**
 * The custom-theme page: pick the colours, see them on a miniature of the
 * app in both variants, and save them to the vault's config directory
 * (`.workspace-md/themes/<Name>/`) as `theme.css` and `manifest.json`.
 */
export function ThemeStudio({
  owner,
  repo,
  gitRef,
  themes,
  readOnly = false,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  /** The vault's custom themes when the page opened. */
  themes: CustomThemeRef[];
  readOnly?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const headerSlot = useHeaderSlot();
  const [editing, setEditing] = useState<string>(NEW);
  const [name, setName] = useState("");
  const [palette, setPalette] = useState<ThemePalette>(() => clonePalette(DEFAULT_PALETTE));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const known = useMemo(() => {
    const dirs = new Set(themes.map((th) => th.dir));
    for (const dir of saved) dirs.add(dir);
    return [...dirs].sort((a, b) => a.localeCompare(b));
  }, [themes, saved]);

  const validName = validThemeName(name);
  const slug = validName ? customThemeSlug(validName) : null;
  const inUse = slug !== null && headerSlot?.cssTheme === slug;
  const isSaved = validName !== null && known.includes(validName);

  // Opening an existing theme: its colours, from the vault.
  useEffect(() => {
    if (editing === NEW) return;
    let alive = true;
    void loadCustomTheme(owner, repo, gitRef, editing).then((theme) => {
      if (!alive) return;
      setLoading(false);
      if (!theme) {
        emitToast("error", t("themeStudio.loadFailed"));
        return;
      }
      setPalette(clonePalette(theme.palette));
    });
    return () => {
      alive = false;
    };
  }, [editing, owner, repo, gitRef, t]);

  function pickTheme(dir: string) {
    setEditing(dir);
    setName(dir);
    if (dir === NEW) setPalette(clonePalette(DEFAULT_PALETTE));
    else setLoading(true);
  }

  function setColor(mode: ThemeMode, key: ThemeColorKey, value: string) {
    setPalette((prev) => ({ ...prev, [mode]: { ...prev[mode], [key]: value } }));
  }

  async function save() {
    if (!validName || readOnly) return;
    setSaving(true);
    try {
      await saveCustomTheme(owner, repo, gitRef, validName, palette);
      const themeSlug = customThemeSlug(validName);
      // The stylesheet the app will build from these files, kept now, so
      // choosing the theme shows it at once.
      const css = generateThemeCss(validName, palette);
      cacheCustomThemeCss(owner, repo, themeSlug, themeStylesheet(themeSlug, parseThemeCss(css, themeSlug)));
      emit("custom-theme-saved", { name: validName, slug: themeSlug });
      setSaved((prev) => (prev.includes(validName) ? prev : [...prev, validName]));
      setEditing(validName);
      emitToast("success", t("themeStudio.saved", { name: validName }));
      // The settings picker lists themes from the tree; a backend whose tree
      // comes from the server render has to be asked to read it again.
      if (!capabilitiesFor(owner, repo).offline) {
        workspaceWasWritten();
        router.refresh();
      }
    } catch (error) {
      emitToast("error", error instanceof Error && error.message ? error.message : t("themeStudio.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const files = useMemo(() => {
    const label = validName ?? (name.trim() || "Name");
    const paths = customThemePaths(label);
    return [
      { path: paths.css, content: generateThemeCss(label, palette) },
      { path: paths.manifest, content: generateManifest(label, palette) },
    ];
  }, [validName, name, palette]);

  const nameError = name.trim() !== "" && !validName;
  // Which variant the preview shows; starts on the one the app is in.
  const [previewTab, setPreviewTab] = useState<PreviewTab>("light");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page's mode is known only in the browser
    if (document.documentElement.classList.contains("dark")) setPreviewTab("dark");
  }, []);

  const tab = previewTab;
  const tabButton = (id: PreviewTab, label: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setPreviewTab(id)}
      className={`rounded-md px-2.5 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
        tab === id ? "bg-fill-strong text-ink-strong" : "text-ink-muted hover:text-ink-soft"
      }`}
    >
      {label}
    </button>
  );

  // On a desktop the page is one screen — controls along the top, colours at
  // the left, the preview filling the rest — and does not scroll: what is
  // being changed and what it looks like are always both in view. The
  // preview shows one variant at a time (light, dark, or the files that will
  // be written) rather than stacking all three below the fold. A phone has
  // no room for that, so there it is the same parts in one column.
  return (
    <main className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col px-4 pb-24 pt-[var(--wsd-page-top)] md:px-8 lg:h-full lg:pb-6 lg:pt-[calc(var(--wsd-top-inset)+4rem)]">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="mr-auto min-w-0">
            <h1 className="text-xl font-semibold text-ink-strong">{t("themeStudio.title")}</h1>
            {readOnly && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t("themeStudio.readOnly")}</p>
            )}
          </div>
          {/* What is being edited, and what to do with it. */}
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("themeStudio.theme")}>
              <select
                value={editing}
                onChange={(e) => pickTheme(e.target.value)}
                className="h-9 rounded-md border border-line bg-surface px-2 text-sm text-zinc-800 dark:text-zinc-100"
              >
                <option value={NEW}>{t("themeStudio.new")}</option>
                {known.map((dir) => (
                  <option key={dir} value={dir}>
                    {dir}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("themeStudio.name")} error={nameError ? t("themeStudio.nameInvalid") : undefined}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("themeStudio.namePlaceholder")}
                aria-invalid={nameError}
                maxLength={40}
                className="h-9 w-44 rounded-md border border-line bg-surface px-2 text-sm text-zinc-800 outline-none focus:border-blue-400 dark:text-zinc-100"
              />
            </Field>
            {isSaved && slug && (
              <button
                type="button"
                disabled={inUse}
                onClick={() => headerSlot?.chooseCssTheme(slug)}
                className="h-9 rounded-md border border-line px-3 text-sm text-ink-label hover:bg-fill disabled:opacity-60"
              >
                {inUse ? t("themeStudio.inUse") : t("themeStudio.use")}
              </button>
            )}
            <button
              type="button"
              disabled={!validName || saving || readOnly || loading}
              onClick={() => void save()}
              className="h-9 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              {saving ? t("themeStudio.saving") : t("themeStudio.save")}
            </button>
          </div>
        </div>

        <div className="mt-5 grid min-h-0 flex-1 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <section aria-labelledby="theme-colors" className="flex min-h-0 flex-col">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="theme-colors" className="text-sm font-semibold text-ink-strong">
                {t("themeStudio.colors")}
              </h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const current = readCurrentPalette();
                    if (current) setPalette(current);
                  }}
                  className="rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-fill hover:text-ink-soft"
                >
                  {t("themeStudio.fromCurrent")}
                </button>
                <button
                  type="button"
                  onClick={() => setPalette(clonePalette(DEFAULT_PALETTE))}
                  className="rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-fill hover:text-ink-soft"
                >
                  {t("themeStudio.fromDefault")}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1.5 text-sm">
              <span />
              <span className="text-xs font-medium text-ink-muted">{t("themeStudio.light")}</span>
              <span className="text-xs font-medium text-ink-muted">{t("themeStudio.dark")}</span>
              {THEME_COLOR_KEYS.map((key) => (
                <ColorRow
                  key={key}
                  label={t(`themeStudio.color.${key}` as MessageKey)}
                  lightLabel={t("themeStudio.light")}
                  darkLabel={t("themeStudio.dark")}
                  light={palette.light[key]}
                  dark={palette.dark[key]}
                  onChange={(mode, value) => setColor(mode, key, value)}
                />
              ))}
            </div>
            <ul className="mt-3 space-y-0.5 text-xs text-ink-muted">
              {(["light", "dark"] as const).map((mode) => {
                const ratio = contrastRatio(palette[mode].foreground, palette[mode].background);
                const text = ratio.toFixed(1);
                return (
                  <li key={mode} className={ratio < 4.5 ? "text-amber-700 dark:text-amber-300" : undefined}>
                    {t(mode === "light" ? "themeStudio.light" : "themeStudio.dark")}:{" "}
                    {t(ratio < 4.5 ? "themeStudio.contrastLow" : "themeStudio.contrast", { ratio: text })}
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="theme-preview" className="flex min-h-0 min-w-0 flex-col">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="theme-preview" className="text-sm font-semibold text-ink-strong">
                {t("themeStudio.preview")}
              </h2>
              <div role="tablist" aria-labelledby="theme-preview" className="flex gap-0.5 rounded-lg bg-fill-soft p-0.5">
                {tabButton("light", t("themeStudio.light"))}
                {tabButton("dark", t("themeStudio.dark"))}
                {tabButton("files", t("themeStudio.files"))}
              </div>
            </div>
            <div role="tabpanel" className="min-h-0 flex-1">
              {tab === "files" ? (
                <div className="flex h-full min-h-0 flex-col gap-2">
                  {files.map((file) => (
                    <div key={file.path} className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line-subtle">
                      <p className="border-b border-line-subtle px-3 py-1.5 font-mono text-xs text-ink-soft">{file.path}</p>
                      <pre className="min-h-0 flex-1 overflow-auto bg-zinc-50 p-3 font-mono text-[11px] leading-relaxed text-ink-soft dark:bg-zinc-900">
                        {file.content}
                      </pre>
                    </div>
                  ))}
                </div>
              ) : (
                <ThemePreview
                  mode={tab}
                  colors={tab === "light" ? palette.light : palette.dark}
                  label={t(tab === "light" ? "themeStudio.light" : "themeStudio.dark")}
                />
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

type PreviewTab = "light" | "dark" | "files";

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      {children}
      {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </label>
  );
}

function ColorRow({
  label,
  lightLabel,
  darkLabel,
  light,
  dark,
  onChange,
}: {
  label: string;
  lightLabel: string;
  darkLabel: string;
  light: string;
  dark: string;
  onChange: (mode: ThemeMode, value: string) => void;
}) {
  return (
    <>
      <span className="truncate text-ink-label">{label}</span>
      <ColorInput label={`${label} (${lightLabel})`} value={light} onChange={(v) => onChange("light", v)} />
      <ColorInput label={`${label} (${darkLabel})`} value={dark} onChange={(v) => onChange("dark", v)} />
    </>
  );
}

/** A swatch to pick with, and the hex beside it to type. */
function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // A new value from outside (a picked swatch, a loaded theme) replaces what
  // is typed; adjusted during render rather than in an effect.
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  return (
    <span className="flex items-center gap-1.5">
      <input
        type="color"
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent p-0 lg:h-6 lg:w-6"
      />
      <input
        value={text}
        aria-label={`${label} #`}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          const hex = normalizeHex(e.target.value);
          if (hex) onChange(hex);
        }}
        onBlur={() => setText(value)}
        className="w-[5.5rem] rounded border border-line bg-surface px-1.5 py-1 font-mono text-xs text-ink-label outline-none focus:border-blue-400 lg:py-0.5"
      />
    </span>
  );
}

/**
 * A miniature of the app in one variant: a strip of sidebar, a note, the
 * controls and the notices. Its colours are the theme's variables set on this
 * box alone, so the page around it stays in the theme in use. Classes are
 * chosen per variant rather than through `dark:`, which answers to the page's
 * mode, not to this box's.
 */
function ThemePreview({ mode, colors, label }: { mode: ThemeMode; colors: ThemeColors; label: string }) {
  const t = useT();
  const vars = themeVariables(colors, mode) as CSSProperties;
  const d = mode === "dark";
  const pick = (light: string, dark: string) => (d ? dark : light);
  const body = t("themeStudio.sample.body");
  const [beforeLink, afterLink] = body.split("{link}");
  const [beforeCode, afterCode] = (afterLink ?? "").split("{code}");
  const [beforeStrong, afterStrong] = (afterCode ?? "").split("{strong}");
  return (
    <figure
      aria-label={label}
      className={`${d ? "dark " : ""}flex h-full min-h-[22rem] flex-col overflow-hidden rounded-xl border`}
      style={{ ...vars, background: "var(--background)", color: "var(--foreground)", borderColor: "var(--wsd-border)" }}
    >
      <figcaption
        className={`border-b px-3 py-1.5 text-[11px] font-medium ${pick("text-ink-dim", "text-ink-quiet")}`}
        style={{ borderColor: "var(--wsd-border)" }}
      >
        {label}
      </figcaption>
      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        <div
          className={`hidden w-32 shrink-0 flex-col gap-0.5 border-r p-2 text-xs sm:flex ${pick("bg-zinc-50", "bg-zinc-950")}`}
          style={{ borderColor: "var(--wsd-border)" }}
        >
          {["Inbox", "Projects", "Journal"].map((f, i) => (
            <span
              key={f}
              className={`truncate rounded px-2 py-1 ${
                i === 1
                  ? pick("bg-blue-50 text-blue-700", "bg-blue-950 text-blue-300")
                  : pick("text-zinc-600", "text-ink-quiet")
              }`}
            >
              {f}
            </span>
          ))}
        </div>
        {/* Note */}
        <div className="min-w-0 flex-1 p-4">
          {/* At four fifths: the note's own type scale is set for a page, and
              this is a miniature of one. */}
          <div className="websidian-prose text-sm" style={{ zoom: 0.8 }}>
            <h1>{t("themeStudio.sample.note")}</h1>
            <p>
              {beforeLink}
              <a href="#" onClick={(e) => e.preventDefault()}>
                {t("themeStudio.sample.link")}
              </a>
              {beforeCode}
              <code>{t("themeStudio.sample.code")}</code>
              {beforeStrong}
              <strong>{t("themeStudio.sample.strong")}</strong>
              {afterStrong}
            </p>
            <h2>{t("themeStudio.sample.heading")}</h2>
            <blockquote>
              <p>{t("themeStudio.sample.quote")}</p>
            </blockquote>
            <pre>
              <code>{"const theme = \"custom\";"}</code>
            </pre>
          </div>
          <p className="mt-2 text-xs" style={{ color: "var(--wsd-muted)" }}>
            2026-12-06 · 3 min
          </p>
          {/* Controls */}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-md px-3 py-1.5 font-medium text-white ${pick("bg-blue-600", "bg-blue-500")}`}>
              {t("themeStudio.sample.primary")}
            </span>
            <span
              className={`rounded-md border px-3 py-1.5 ${pick("border-zinc-200 text-zinc-700", "border-zinc-700 text-zinc-200")}`}
            >
              {t("themeStudio.sample.secondary")}
            </span>
            <span className={`px-1 ${pick("text-red-600", "text-red-400")}`}>{t("themeStudio.sample.delete")}</span>
            <span
              className={`rounded-full px-2 py-0.5 ${pick("bg-amber-50 text-amber-700", "bg-amber-950 text-amber-300")}`}
            >
              {t("themeStudio.sample.warning")}
            </span>
          </div>
          {/* Notices */}
          <div className="mt-4 flex flex-col gap-1.5 text-xs">
            <span className="rounded-md bg-emerald-600 px-3 py-1.5 text-white">{t("themeStudio.sample.success")}</span>
            <span className="rounded-md bg-red-600 px-3 py-1.5 text-white">{t("themeStudio.sample.error")}</span>
          </div>
        </div>
      </div>
    </figure>
  );
}
