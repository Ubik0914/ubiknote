"use client";

// Attaching files to the text being written — a note, or a quick capture on
// the home. Pasted, dropped or picked images, audio, video and PDFs are each
// written into the attachment folder (`.media/` unless Settings → Folders
// says otherwise), then an `![[name]]` embed for each goes in at the cursor.
// Each file is its own create-only write under a name that is free; the embed
// text is saved with the note as usual. Kept sequential so names picked in
// one batch don't collide and the write order is stable.

import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { useToast } from "@/components/toast";
import { backendFor } from "@/lib/workspace/backend";
import { fileToBase64 } from "@/lib/workspace/drop-upload";
import { apiUploadAsset, BatchApiError } from "@/lib/workspace/file-api";
import { normalizeFolder, resolveFolder } from "@/lib/workspace/folders";
import {
  MEDIA_EXTENSIONS,
  extensionForMime,
  isAttachable,
  mediaExtension,
  mediaKind,
} from "@/lib/workspace/media";
import { sanitizeAttachmentName, uniqueAttachmentName } from "@/lib/workspace/path";
import { workspaceWasWritten } from "@/lib/workspace/tree-settle";

/** A name already taken that the path list didn't know about: try the next. */
const NAME_ATTEMPTS = 5;

// What an attach button's picker offers: every attachment type, by
// extension and by MIME type (lib/workspace/media.ts).
export const ATTACH_ACCEPT = [
  ...MEDIA_EXTENSIONS,
  "image/*",
  "audio/*",
  "video/*",
  "application/pdf",
].join(",");

export function useAttachFiles({
  owner,
  repo,
  branch,
  attachmentFolder,
  noteDir,
  knownPaths,
  insert,
  disabled = false,
}: {
  owner: string;
  repo: string;
  branch: string;
  /** The raw Settings → Files value; "" means beside the note. */
  attachmentFolder: string;
  /** The folder the note is (or will be) in. */
  noteDir: string;
  /** Paths already in the workspace, so the first name tried is a free one. */
  knownPaths: readonly string[];
  /** Puts the embeds in at the cursor. */
  insert: (text: string) => void;
  disabled?: boolean;
}): (files: File[]) => Promise<void> {
  const router = useRouter();
  const toastCtx = useToast();

  return useCallback(
    async (files: File[]) => {
      if (disabled) return;
      const attachable = files.filter(isAttachable);
      if (attachable.length === 0) return;

      const backend = backendFor(owner, repo);
      // A backend with no asset store can't take an embed. Fail
      // loudly-but-gently rather than firing an upload that would fail (#467).
      if (!backend.capabilities.assets) {
        toastCtx?.toast("info", "Attachments aren't supported in this workspace yet.");
        return;
      }
      const limit = backend.maxAttachmentBytes;
      const tooBig = attachable.filter((f) => f.size > limit);
      const uploads = attachable.filter((f) => f.size <= limit);
      if (tooBig.length > 0) {
        const mb = Math.floor(limit / (1024 * 1024));
        toastCtx?.toast(
          "error",
          tooBig.length === 1
            ? `"${tooBig[0].name || "The file"}" is larger than ${mb} MB and was not attached.`
            : `${tooBig.length} files are larger than ${mb} MB and were not attached.`,
        );
      }
      if (uploads.length === 0) return;

      const dir = resolveFolder(normalizeFolder(attachmentFolder, ""), noteDir);
      // Track names picked this batch too, so two files pasted at once don't
      // collide before the tree refresh lands.
      const known = [...knownPaths];
      const embeds: string[] = [];
      let failures = 0;

      toastCtx?.toast(
        "info",
        uploads.length > 1 ? `Attaching ${uploads.length} files…` : "Attaching…",
      );

      for (const file of uploads) {
        try {
          const desired = attachmentFilename(file);
          const contentBase64 = await fileToBase64(file);
          let name = "";
          for (let attempt = 1; ; attempt++) {
            name = uniqueAttachmentName(dir, desired, known);
            const target = dir ? `${dir}/${name}` : name;
            try {
              await apiUploadAsset(owner, repo, branch, target, contentBase64);
              known.push(target);
              break;
            } catch (error) {
              // Taken by a file the path list didn't have (the home only
              // knows notes): count it as taken and try the next name.
              if (
                error instanceof BatchApiError &&
                error.status === 409 &&
                attempt < NAME_ATTEMPTS
              ) {
                known.push(target);
                continue;
              }
              throw error;
            }
          }
          embeds.push(`![[${name}]]`);
        } catch (error) {
          // Signed out: the browser is already on its way to sign in again.
          if (error instanceof BatchApiError && error.status === 401) return;
          failures += 1;
        }
      }

      if (embeds.length > 0) {
        insert(`${embeds.join("\n")}\n`);
        toastCtx?.toast(
          "success",
          embeds.length === 1 ? "Attached 1 file" : `Attached ${embeds.length} files`,
        );
        // Refresh so the freshly written files enter the path list and the
        // embeds resolve in the read view (GitHub's tree read lags a commit,
        // so the wiki-embed resolver needs the updated path list — and the
        // shell keeps asking until it stops lagging).
        workspaceWasWritten();
        router.refresh();
      }
      if (failures > 0) {
        toastCtx?.toast(
          "error",
          failures === uploads.length
            ? "Failed to attach the file"
            : `Failed to attach ${failures} of ${uploads.length} files`,
        );
      }
    },
    [disabled, owner, repo, branch, attachmentFolder, noteDir, knownPaths, insert, toastCtx, router],
  );
}

// Picks a filename for an attachment. A named file (drag/drop or the picker)
// keeps its sanitized name; a bare clipboard file — which browsers hand over
// nameless or as a generic "image.png" — gets an Obsidian-style timestamped
// name so successive pastes don't all fight over one filename. The extension
// is the one the file's type says, so what is written is named for what it is.
export function attachmentFilename(file: File): string {
  const ext =
    extensionForMime(file.type) ??
    (mediaExtension(file.name ?? "") || ".bin");
  const raw = (file.name ?? "").trim();
  const generic = !raw || /^(image|audio|video|file|blob)\.\w+$/i.test(raw);
  if (!generic) {
    const clean = sanitizeAttachmentName(raw);
    if (clean) return clean;
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const kind = mediaKind(`x${ext}`);
  const word = kind === "image" ? "image" : kind === "audio" ? "audio" : kind === "video" ? "video" : "file";
  return `Pasted ${word} ${stamp}${ext}`;
}
