"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { BottomSheet } from "@/components/bottom-sheet";
import { ModalOverlay } from "@/components/modal";
import { emitToast } from "@/components/toast";
import { useIsPhone } from "@/components/use-is-phone";
import { importUrlToNote } from "@/lib/workspace/import-url-run";
import { baseName } from "@/lib/workspace/path";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { workspaceWasWritten } from "@/lib/workspace/tree-settle";

// Clip a web page straight into the workspace: paste an address, and the article
// arrives as a new note in the folder you were in.
//
// Reached from the + button, which asks which kind of note you want. The same
// import is available mid-note by pasting a URL into the editor (the paste
// menu's 取り込み); this is the way in when there is no note open yet, which is
// when clipping usually starts.
//
// Everything is one step from the reader's side: fetch, name, save, open. It is
// deliberately not a draft you then have to name and save yourself — a clipping
// that needs three more taps is a clipping you stop making.
//
// On a phone it is a bottom sheet — the same one the note's "⋯" opens, which a
// thumb reaches and a finger can pull away — and a centred card everywhere
// wider.

/** How long the sheet takes to slide away (components/bottom-sheet.tsx). */
const SHEET_EXIT_MS = 320;

export function UrlImportDialog({
  owner,
  repo,
  branch,
  /** Folder the note lands in — the one the open note lives in, "" for the root. */
  dir,
  /** Every existing file path, so the new note's name doesn't collide. */
  existingPaths,
  onClose,
}: {
  owner: string;
  repo: string;
  branch: string;
  dir: string;
  existingPaths: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const phone = useIsPhone();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  // The sheet slides away before the parent unmounts it.
  const [sheetOpen, setSheetOpen] = useState(true);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (sheetOpen) return;
    const timer = window.setTimeout(() => onCloseRef.current(), SHEET_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [sheetOpen]);
  const close = useCallback(() => {
    if (phone) setSheetOpen(false);
    else onClose();
  }, [phone, onClose]);

  const submit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const target = url.trim();
      if (!target || busy) return;
      setBusy(true);
      const result = await importUrlToNote({ owner, repo, branch, dir, url: target, existingPaths });
      if (!result.ok) {
        emitToast("error", result.message);
        setBusy(false);
        return;
      }
      close();
      emitToast("success", `「${baseName(result.path)}」を取り込みました`);
      router.push(noteHref(owner, repo, result.path));
      workspaceWasWritten();
      router.refresh();
    },
    [url, busy, dir, existingPaths, owner, repo, branch, close, router],
  );

  const form = (
    <form
      onSubmit={submit}
      className={
        phone
          ? "flex flex-col gap-3 px-5 pb-[calc(1rem+var(--wsd-safe-bottom))] pt-1"
          : "flex flex-col gap-3"
      }
    >
      <div>
        <h2
          className={`${phone ? "text-base" : "text-sm"} font-semibold text-ink`}
        >
          URL から取り込み
        </h2>
        <p className="mt-1 text-xs text-ink-muted">
          ページの本文を Markdown に変換して、
          {dir ? `${dir} に` : "ワークスペース直下に"}新しいノートを作成します。
        </p>
      </div>
      <input
        type="url"
        inputMode="url"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={busy}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://example.com/article"
        aria-label="取り込む URL"
        // On a phone the keyboard comes up with the sheet: pasting the
        // address is the whole point of opening it.
        autoFocus={phone}
        className={`w-full border border-line bg-surface px-3 text-ink outline-none focus:border-blue-400 disabled:opacity-60 ${
          phone ? "rounded-xl py-3 text-base" : "rounded-md py-2 text-sm"
        }`}
      />
      <div
        className={phone ? "grid grid-cols-2 gap-2" : "flex justify-end gap-2"}
      >
        <button
          type="button"
          onClick={close}
          disabled={busy}
          className={`text-ink-detail hover:bg-fill disabled:opacity-60 ${
            phone
              ? "rounded-xl bg-fill-soft px-3 py-3 text-base"
              : "rounded-md px-3 py-2 text-sm"
          }`}
        >
          キャンセル
        </button>
        <button
          type="submit"
          disabled={busy || url.trim() === ""}
          className={`bg-blue-600 font-medium text-white hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400 ${
            phone
              ? "rounded-xl px-3 py-3 text-base"
              : "rounded-md px-3 py-2 text-sm"
          }`}
        >
          {busy ? "取り込み中…" : "取り込む"}
        </button>
      </div>
    </form>
  );

  if (phone) {
    return (
      <BottomSheet
        open={sheetOpen}
        onClose={busy ? () => {} : close}
        label="URL から取り込み"
        size="fit"
      >
        {form}
      </BottomSheet>
    );
  }
  return (
    <ModalOverlay onClose={busy ? () => {} : onClose} label="URL から取り込み">
      {form}
    </ModalOverlay>
  );
}
