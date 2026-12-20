// Helpers for pushing files dropped onto the file tree into the workspace repo.
//
// A drop can carry a mix of files; only two kinds are ever committed, matching
// the workspace's write policy (see app/api/github/upload and the batch route):
//   • raster images  → committed as attachments via /api/github/upload
//   • Markdown files  → committed as notes via the batch API
// Everything else is reported back as unsupported and left untouched.

import {
  hasUploadImageExtension,
  IMAGE_UPLOAD_EXTENSIONS,
} from "@/lib/workspace/image-bytes";
import { isMarkdown, sanitizeAttachmentName } from "@/lib/workspace/path";

// The raster image extensions this app writes, under the name this module has
// always exported them by. The list itself lives in lib/workspace/image-bytes,
// with the upload route and the MCP tool reading the same one — SVG is
// excluded there, so script-capable markup cannot be written through a drop.
export const UPLOAD_IMAGE_EXTENSIONS = IMAGE_UPLOAD_EXTENSIONS;

export type DropPartition = {
  /** Raster images to commit via the upload endpoint. */
  images: File[];
  /** Markdown files to commit as notes via the batch API. */
  markdown: File[];
  /** Files whose type the workspace won't write (reported, never committed). */
  unsupported: File[];
};

/**
 * Splits a dropped file list into the kinds the workspace can commit. A file's
 * extension decides its bucket (browsers don't set a reliable MIME type for
 * every image), so `photo.PNG` and `Note.md` land in `images` / `markdown`
 * regardless of `File.type`.
 */
export function partitionDropFiles(files: File[]): DropPartition {
  const images: File[] = [];
  const markdown: File[] = [];
  const unsupported: File[] = [];
  for (const file of files) {
    if (hasUploadImageExtension(file.name)) images.push(file);
    else if (isMarkdown(file.name)) markdown.push(file);
    else unsupported.push(file);
  }
  return { images, markdown, unsupported };
}

/**
 * The single safe path segment a dropped file should be committed under: its
 * own name, sanitized. Returns "" when nothing usable is left (e.g. a nameless
 * blob), so the caller can skip it rather than write a broken path.
 */
export function dropFilename(file: File): string {
  return sanitizeAttachmentName(file.name ?? "");
}

/**
 * Reads a file as raw Base64 (the GitHub Contents API's native format),
 * stripping the `data:<type>;base64,` prefix FileReader.readAsDataURL prepends.
 *
 * A Blob rather than a File, because not everything uploaded was picked as
 * one: a wallpaper is re-encoded in the page before it is sent.
 */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.replace(/^data:[^,]*,/, ""));
    };
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}
