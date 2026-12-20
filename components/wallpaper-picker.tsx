"use client";

import { useRef, useState } from "react";

import { useT } from "@/components/i18n";
import {
  WALLPAPER_DIR,
  WALLPAPER_MAX_EDGE,
  WALLPAPER_QUALITY,
  fitWithin,
  wallpaperFileName,
} from "@/lib/workspace/background";
import { emitToast } from "@/components/toast";

/**
 * Choosing the background, and adding one.
 *
 * The list is the wallpaper folder's contents, and the button beside it is
 * what puts something in there: a picture off this device, converted to WebP
 * and committed to `.workspace-md/wallpaper/`. Converting here rather than on
 * the server is not an optimisation — the server never sees the original at
 * all, so a 12MB photograph is never carried over the wire, never held in a
 * request body, and never lands in a commit.
 */
export function WallpaperPicker({
  value,
  names,
  disabled,
  emptyLabel,
  onPick,
  onUpload,
}: {
  /** The chosen file's name, or "" for none. */
  value: string;
  /** What is in the wallpaper folder now. */
  names: string[];
  disabled?: boolean;
  /** What the "none" entry says when there is nothing to choose yet. */
  emptyLabel: string;
  onPick: (name: string) => void;
  /**
   * Commit these bytes as `name` and then select it. Resolves when the
   * workspace has it; rejects with a message to show.
   */
  onUpload: (name: string, webp: Blob) => Promise<void>;
}) {
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(file: File) {
    setError(null);
    setBusy(true);
    try {
      const webp = await toWebp(file);
      const name = wallpaperFileName(file.name, names);
      await onUpload(name, webp);
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("settings.background.addFailed");
      setError(msg);
      emitToast("error", msg);
    } finally {
      setBusy(false);
      // So picking the same file twice in a row still fires a change.
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full items-center gap-2">
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onPick(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft disabled:opacity-50"
          aria-label={t("settings.background")}
        >
          <option value="">
            {names.length === 0 ? emptyLabel : t("settings.background.none")}
          </option>
          {/* A name that is set but no longer in the folder stays listed, so the
              setting shows what it holds rather than reading as "None". */}
          {(value && !names.includes(value) ? [value, ...names] : names).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => fileRef.current?.click()}
          className="shrink-0 rounded-md border border-line bg-zinc-50 px-2.5 py-1.5 text-sm text-ink-detail transition hover:bg-fill disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-900"
        >
          {busy ? t("settings.background.adding") : t("settings.background.add")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void add(file);
          }}
        />
      </div>
      <p className="text-xs text-ink-faint">
        {error ?? t("settings.background.storedAt", { dir: WALLPAPER_DIR })}
      </p>
    </div>
  );
}

/**
 * A picked file as WebP, no larger than a screen needs.
 *
 * `createImageBitmap` rather than an `<img>` and a load event: it decodes off
 * the main thread, and it is the one path that does not need the file to be
 * given a URL first. A browser that cannot write WebP returns null from
 * `toBlob`, which is reported rather than silently committing a PNG under a
 * `.webp` name.
 */
async function toWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, WALLPAPER_MAX_EDGE);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw the image");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", WALLPAPER_QUALITY),
  );
  if (!blob || blob.type !== "image/webp") {
    throw new Error("This browser cannot write WebP");
  }
  return blob;
}
