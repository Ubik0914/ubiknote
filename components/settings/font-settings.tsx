// Settings → Font: the three typefaces, each with a live preview, and the note's size, line height (the body's and code blocks') and width.
//
// One of the settings dialog's categories, moved out of
// components/workspace-shell.tsx (#168). The shell owns the state; this draws
// it and reports changes back.

import { useRef, useState } from "react";

import type { Translate } from "@/components/i18n";
import { FontPicker, type FontOption } from "@/components/font-picker";
import { SettingRow } from "@/components/settings-row";
import { NOTE_FONT_OPTIONS } from "@/components/settings/options";
import {
  FONT_FILE_EXTENSIONS,
  workspaceFontStack,
  workspaceFontValue,
} from "@/lib/workspace/workspace-fonts";
import {
  CODE_LINE_HEIGHT_MAX,
  CODE_LINE_HEIGHT_MIN,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  NOTE_LINE_HEIGHT_MAX,
  NOTE_LINE_HEIGHT_MIN,
  NOTE_WIDTH_MAX,
  NOTE_WIDTH_MIN,
} from "@/lib/axisnote/settings-schema";
import type {
  NoteFont,
} from "@/lib/workspace/settings-types";

type Props = {
  t: Translate;
  interfaceFont: NoteFont;
  noteFont: NoteFont;
  codeFont: NoteFont;
  noteFontSize: number;
  noteLineHeight: number;
  /** Code blocks' own line height, or null to follow the body's. */
  codeLineHeight: number | null;
  noteWidth: number;
  changeInterfaceFont: (font: NoteFont) => void;
  changeNoteFont: (font: NoteFont) => void;
  changeCodeFont: (font: NoteFont) => void;
  changeNoteFontSize: (size: number) => void;
  changeNoteLineHeight: (lineHeight: number) => void;
  changeCodeLineHeight: (lineHeight: number | null) => void;
  changeNoteWidth: (width: number) => void;
  /** The workspace's own font files, by name (`.workspace-md/fonts/`). */
  workspaceFonts: string[];
  canAddFont: boolean;
  /** Commits a picked font file; rejects with a message to show. */
  addWorkspaceFont: (file: File) => Promise<void>;
};

export function FontSettings({
  t,
  interfaceFont,
  noteFont,
  codeFont,
  noteFontSize,
  noteLineHeight,
  codeLineHeight,
  noteWidth,
  changeInterfaceFont,
  changeNoteFont,
  changeCodeFont,
  changeNoteFontSize,
  changeNoteLineHeight,
  changeCodeLineHeight,
  changeNoteWidth,
  workspaceFonts,
  canAddFont,
  addWorkspaceFont,
}: Props) {
  // The workspace's font files first, then the catalog.
  const fontOptions: FontOption[] = [
    ...workspaceFonts.map((name) => ({
      value: workspaceFontValue(name),
      label: name.replace(/\.[^.]+$/, ""),
      group: "file" as const,
      stack: workspaceFontStack(name),
    })),
    ...NOTE_FONT_OPTIONS,
  ];
  const fontFileRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const addFont = async (file: File) => {
    setAddError(null);
    setAdding(true);
    try {
      await addWorkspaceFont(file);
    } catch (e) {
      setAddError(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
      if (fontFileRef.current) fontFileRef.current.value = "";
    }
  };
  // The font being browsed in each picker, shown in that row's preview box
  // until it is kept or put back; null shows the committed one.
  const [uiLook, setUiLook] = useState<NoteFont | null>(null);
  const [noteLook, setNoteLook] = useState<NoteFont | null>(null);
  const [codeLook, setCodeLook] = useState<NoteFont | null>(null);
  const uiShown = uiLook ?? interfaceFont;
  const noteShown = noteLook ?? noteFont;
  const codeShown_ = codeLook ?? codeFont;
  const NOTE_PREVIEW = "Preview — The quick brown fox / 素早い茶色の狐";
  const CODE_PREVIEW = 'const preview = "code block";';
  // Unset, the slider sits where code blocks are now: at the body's value.
  const codeShown = Math.min(
    CODE_LINE_HEIGHT_MAX,
    Math.max(CODE_LINE_HEIGHT_MIN, codeLineHeight ?? noteLineHeight),
  );
  return (
    <>
        {/* Each font row carries its own live preview: the dialog
            covers the note underneath, so this is the only place
            to see a choice without closing it. The preview boxes
            are self-contained (each carries its own
            wsd-{ui,font,code}-* class) rather than relying on
            <html>'s, so they update from the first change — the
            workspace save only runs when Save is clicked. */}
        <SettingRow
          title={t("settings.interfaceFont")}
          block
          footer={
            <div
              className={`wsd-ui-preview wsd-ui-${uiShown} rounded-md border border-line bg-zinc-50 px-3 py-2 text-sm text-ink-detail dark:bg-zinc-800/50`}
            >
              {t("settings.interfaceFont.preview")}
            </div>
          }
        >
          <FontPicker
            options={fontOptions}
            value={interfaceFont}
            label={t("settings.interfaceFont")}
            previewText={t("settings.interfaceFont.preview")}
            onPreview={setUiLook}
            onCommit={changeInterfaceFont}
          />
        </SettingRow>
        <SettingRow
          title={t("settings.textFont")}
          block
          footer={
            <div
              className={`wsd-font-preview wsd-font-${noteShown} rounded-md border border-line bg-zinc-50 px-3 py-2 text-sm text-ink-detail dark:bg-zinc-800/50`}
            >
              {NOTE_PREVIEW}
            </div>
          }
        >
          <FontPicker
            options={fontOptions}
            value={noteFont}
            label="Note font"
            previewText={NOTE_PREVIEW}
            onPreview={setNoteLook}
            onCommit={changeNoteFont}
          />
        </SettingRow>
        <SettingRow
          title={t("settings.monoFont")}
          block
          footer={
            <div
              className={`wsd-code-preview wsd-code-${codeShown_} rounded-md border border-line bg-zinc-50 px-3 py-2 text-sm text-ink-detail dark:bg-zinc-800/50`}
            >
              {CODE_PREVIEW}
            </div>
          }
        >
          <FontPicker
            options={fontOptions}
            value={codeFont}
            label="Monospace font"
            previewText={CODE_PREVIEW}
            onPreview={setCodeLook}
            onCommit={changeCodeFont}
          />
        </SettingRow>
        <p className="px-2 pb-2 text-xs text-ink-faint">{t("settings.font.webNote")}</p>
        {canAddFont && (
          <SettingRow
            title={t("settings.font.add")}
            description={t("settings.font.add.description")}
            block
            footer={
              addError ? (
                <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                  {addError}
                </p>
              ) : undefined
            }
          >
            <input
              ref={fontFileRef}
              type="file"
              accept={FONT_FILE_EXTENSIONS.join(",")}
              className="hidden"
              aria-label={t("settings.font.add")}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void addFont(file);
              }}
            />
            <button
              type="button"
              disabled={adding}
              onClick={() => fontFileRef.current?.click()}
              className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft transition-colors hover:bg-fill disabled:opacity-60"
            >
              {adding ? t("settings.font.add.busy") : t("settings.font.add")}
            </button>
          </SettingRow>
        )}
        <SettingRow
          title={t("settings.fontSize")}
          description={t("settings.fontSize.description")}
          block
        >
          <div className="flex w-full items-center gap-2 md:w-auto">
            <input
              type="range"
              min={NOTE_FONT_SIZE_MIN}
              max={NOTE_FONT_SIZE_MAX}
              step={1}
              value={noteFontSize}
              onChange={(e) => changeNoteFontSize(Number(e.target.value))}
              aria-label="Note font size"
              className="h-1.5 w-full accent-blue-600 md:w-24"
            />
            <span className="w-7 shrink-0 text-right text-xs tabular-nums text-ink-muted">
              {noteFontSize}
            </span>
          </div>
        </SettingRow>
        <SettingRow
          title={t("settings.lineHeight")}
          description={t("settings.lineHeight.description")}
          block
        >
          <div className="flex w-full items-center gap-2 md:w-auto">
            <input
              type="range"
              min={NOTE_LINE_HEIGHT_MIN}
              max={NOTE_LINE_HEIGHT_MAX}
              step={5}
              value={noteLineHeight}
              onChange={(e) => changeNoteLineHeight(Number(e.target.value))}
              aria-label={t("settings.lineHeight")}
              className="h-1.5 w-full accent-blue-600 md:w-24"
            />
            <span className="w-7 shrink-0 text-right text-xs tabular-nums text-ink-muted">
              {(noteLineHeight / 100).toFixed(2)}
            </span>
          </div>
        </SettingRow>
        <SettingRow
          title={t("settings.codeLineHeight")}
          description={t("settings.codeLineHeight.description")}
          block
        >
          <div className="flex w-full items-center gap-2 md:w-auto">
            {codeLineHeight !== null && (
              <button
                type="button"
                onClick={() => changeCodeLineHeight(null)}
                className="shrink-0 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-fill hover:text-ink"
              >
                {t("settings.codeLineHeight.sameAsBody")}
              </button>
            )}
            <input
              type="range"
              min={CODE_LINE_HEIGHT_MIN}
              max={CODE_LINE_HEIGHT_MAX}
              step={5}
              value={codeShown}
              onChange={(e) => changeCodeLineHeight(Number(e.target.value))}
              aria-label={t("settings.codeLineHeight")}
              className="h-1.5 w-full accent-blue-600 md:w-24"
            />
            <span className="w-7 shrink-0 text-right text-xs tabular-nums text-ink-muted">
              {(codeShown / 100).toFixed(2)}
            </span>
          </div>
        </SettingRow>
        {/* Desktop-only: below md the sidebar is an overlay
            rather than pinned open, so the note always uses
            the full screen and this control has nothing to
            do (see the @media guard on .wsd-note-frame). */}
        <SettingRow title={t("settings.noteWidth")} className="hidden md:block">
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={NOTE_WIDTH_MIN}
              max={NOTE_WIDTH_MAX}
              step={5}
              value={noteWidth}
              onChange={(e) => changeNoteWidth(Number(e.target.value))}
              aria-label={t("settings.noteWidth")}
              className="h-1.5 w-24 accent-blue-600"
            />
            <span className="w-9 text-right text-xs tabular-nums text-ink-muted">
              {noteWidth}%
            </span>
          </div>
        </SettingRow>
    </>
  );
}
