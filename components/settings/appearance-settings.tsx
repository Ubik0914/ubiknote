// Settings → Appearance: light or dark, the CSS theme, and the background picture with its veil.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import type { Translate } from "@/components/i18n";
import { SettingRow } from "@/components/settings-row";
import { ThemePicker } from "@/components/theme-picker";
import { WallpaperPicker } from "@/components/wallpaper-picker";
import { MoonIcon, SunIcon } from "@/components/workspace-icons";
import { BACKGROUND_VEIL_MAX, BACKGROUND_VEIL_MIN } from "@/lib/axisnote/settings-schema";
import { applyCssTheme } from "@/lib/workspace/settings-sync";
import type { ThemeOption } from "@/lib/workspace/settings-types";

type Props = {
  t: Translate;
  isDark: boolean;
  toggleTheme: () => void;
  cssThemeOptions: ThemeOption[];
  cssTheme: string;
  themeSlugs: string[];
  changeCssTheme: (name: string) => void;
  readOnly: boolean;
  onCreateTheme: () => void;
  assetsSupported: boolean;
  backgroundImage: string;
  backgroundChoices: string[];
  changeBackgroundImage: (path: string) => void;
  uploadWallpaper: (name: string, webp: Blob) => Promise<void>;
  backgroundVeil: number;
  changeBackgroundVeil: (percent: number) => void;
};

export function AppearanceSettings({
  t,
  isDark,
  toggleTheme,
  cssThemeOptions,
  cssTheme,
  themeSlugs,
  changeCssTheme,
  readOnly,
  onCreateTheme,
  assetsSupported,
  backgroundImage,
  backgroundChoices,
  changeBackgroundImage,
  uploadWallpaper,
  backgroundVeil,
  changeBackgroundVeil,
}: Props) {
  return (
    <>
        <SettingRow title={t("settings.theme")}>
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-md p-1.5 text-ink-dim hover:bg-fill/60"
            aria-label={t("settings.theme.toggle")}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </button>
        </SettingRow>
        <SettingRow title={t("settings.cssTheme")} block>
          <ThemePicker
            options={cssThemeOptions}
            value={cssTheme}
            onPreview={(slug) => applyCssTheme(slug, themeSlugs)}
            onCommit={changeCssTheme}
            onCancel={() => applyCssTheme(cssTheme, themeSlugs)}
          />
          {/* The vault's own themes are made on their own page,
              where there is room for a preview of both variants. */}
          {!readOnly && (
            <button
              type="button"
              onClick={onCreateTheme}
              className="mt-2 text-xs text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
            >
              {t("settings.cssTheme.create")}
            </button>
          )}
        </SettingRow>
        {/* The picture behind everything. A vault path, picked
            from the images the vault has, because a background
            that lives in the repository is one every device
            already has. The veil beside it is not a nicety: the
            app's surfaces are glass, so without it small text
            ends up on somebody's holiday. */}
        <SettingRow
          title={t("settings.background")}
          description={
            assetsSupported
              ? t("settings.background.description")
              : t("settings.background.unsupported")
          }
          stack
        >
          <WallpaperPicker
            value={backgroundImage}
            names={backgroundChoices}
            disabled={!assetsSupported}
            emptyLabel={t("settings.background.empty")}
            onPick={changeBackgroundImage}
            onUpload={uploadWallpaper}
          />
        </SettingRow>
        {backgroundImage !== "" && (
          <SettingRow
            title={t("settings.backgroundVeil")}
            description={t("settings.backgroundVeil.description")}
            block
          >
            <div className="flex w-full items-center gap-2 md:w-auto">
              <input
                type="range"
                min={BACKGROUND_VEIL_MIN}
                max={BACKGROUND_VEIL_MAX}
                step={2}
                value={backgroundVeil}
                onChange={(e) =>
                  changeBackgroundVeil(Number(e.target.value))
                }
                aria-label={t("settings.backgroundVeil")}
                className="h-1.5 w-full accent-blue-600 md:w-24"
              />
              <span className="w-9 shrink-0 text-right text-xs tabular-nums text-ink-muted">
                {backgroundVeil}%
              </span>
            </div>
          </SettingRow>
        )}
    </>
  );
}
