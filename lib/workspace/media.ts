/**
 * Media a note can carry: images, audio, video and PDFs, attached by pasting,
 * dropping or picking, and kept together in one folder — `.media/` at the
 * root of the workspace — rather than strewn beside each note.
 *
 * One list for everything that may be written as an attachment, because three
 * places decide it: the editor (what a paste or a drop is taken as), the
 * upload route (what it will commit), and the renderer (what an `![[embed]]`
 * of it draws). The bytes are checked as well as the name: a browser upload
 * comes from someone who picked the file, but the server writes it under a
 * trusted-looking name, so what arrives has to be what the name says. Every
 * format here announces itself in its first bytes.
 *
 * SVG is deliberately absent: it is script-capable markup. One already in a
 * workspace still displays as an image; nothing here creates one.
 *
 * No DOM, no network: pure functions over names and bytes.
 */

/** Where attachments are kept: one hidden folder at the workspace root. */
export const MEDIA_DIR = ".media";

export type MediaKind = "image" | "audio" | "video" | "pdf";

/** Every extension an attachment may have, with its kind and type. */
const MEDIA: Record<string, { kind: MediaKind; mime: string }> = {
  ".png": { kind: "image", mime: "image/png" },
  ".jpg": { kind: "image", mime: "image/jpeg" },
  ".jpeg": { kind: "image", mime: "image/jpeg" },
  ".gif": { kind: "image", mime: "image/gif" },
  ".webp": { kind: "image", mime: "image/webp" },
  ".avif": { kind: "image", mime: "image/avif" },
  ".bmp": { kind: "image", mime: "image/bmp" },
  ".mp3": { kind: "audio", mime: "audio/mpeg" },
  ".m4a": { kind: "audio", mime: "audio/mp4" },
  ".aac": { kind: "audio", mime: "audio/aac" },
  ".wav": { kind: "audio", mime: "audio/wav" },
  ".ogg": { kind: "audio", mime: "audio/ogg" },
  ".oga": { kind: "audio", mime: "audio/ogg" },
  ".flac": { kind: "audio", mime: "audio/flac" },
  ".mp4": { kind: "video", mime: "video/mp4" },
  ".m4v": { kind: "video", mime: "video/mp4" },
  ".mov": { kind: "video", mime: "video/quicktime" },
  ".webm": { kind: "video", mime: "video/webm" },
  ".pdf": { kind: "pdf", mime: "application/pdf" },
};

/** The extensions an attachment may have, for a file picker's `accept`. */
export const MEDIA_EXTENSIONS = Object.keys(MEDIA);

/** The extension of a name, lowercased, or "" when it has none. */
export function mediaExtension(name: string): string {
  const file = name.split(/[/\\]/).pop() ?? name;
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(dot).toLowerCase() : "";
}

/** What kind of media a path is, by its extension; null for anything else. */
export function mediaKind(path: string): MediaKind | null {
  return MEDIA[mediaExtension(path)]?.kind ?? null;
}

/** The content type to serve a path with, by its extension. */
export function mediaMime(path: string): string | null {
  return MEDIA[mediaExtension(path)]?.mime ?? null;
}

/** The extension for a browser's MIME type, for a file that came without a name. */
export function extensionForMime(mime: string): string | null {
  const type = mime.toLowerCase().split(";")[0].trim();
  if (type === "image/jpeg") return ".jpg";
  if (type === "audio/mpeg" || type === "audio/mp3") return ".mp3";
  if (type === "audio/x-m4a") return ".m4a";
  if (type === "audio/x-wav" || type === "audio/wave") return ".wav";
  if (type === "video/x-m4v") return ".m4v";
  for (const [ext, info] of Object.entries(MEDIA)) {
    if (info.mime === type) return ext;
  }
  return null;
}

/** Whether a browser `File` (or its type and name) is something to attach. */
export function isAttachable(file: { type: string; name?: string }): boolean {
  if (file.type && extensionForMime(file.type)) return true;
  return mediaKind(file.name ?? "") !== null;
}

const ascii = (bytes: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...bytes.subarray(from, to));

/**
 * Whether these bytes are the format the extension names. Containers that
 * share a header (MP4, M4A and MOV are all ISO "ftyp" boxes; WebM is
 * Matroska) are accepted for any of their extensions — the header proves the
 * family, and the browser plays them by what is inside.
 */
export function bytesMatchExtension(bytes: Uint8Array, ext: string): boolean {
  const e = ext.toLowerCase();
  const n = bytes.length;
  const ftyp = n >= 12 && ascii(bytes, 4, 8) === "ftyp";
  switch (e) {
    case ".png":
      return n >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 4) === "PNG";
    case ".jpg":
    case ".jpeg":
      return n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case ".gif":
      return n >= 6 && ascii(bytes, 0, 4) === "GIF8";
    case ".webp":
      return n >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP";
    case ".avif":
      return ftyp && ["avif", "avis"].includes(ascii(bytes, 8, 12));
    case ".bmp":
      return n >= 2 && ascii(bytes, 0, 2) === "BM";
    case ".mp3":
      // An ID3 tag, or straight into an MPEG audio frame (11 sync bits).
      return (n >= 3 && ascii(bytes, 0, 3) === "ID3") || (n >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    case ".aac":
      return n >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0;
    case ".wav":
      return n >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WAVE";
    case ".ogg":
    case ".oga":
      return n >= 4 && ascii(bytes, 0, 4) === "OggS";
    case ".flac":
      return n >= 4 && ascii(bytes, 0, 4) === "fLaC";
    case ".m4a":
    case ".mp4":
    case ".m4v":
    case ".mov":
      return ftyp || (n >= 8 && ["moov", "mdat", "wide", "free"].includes(ascii(bytes, 4, 8)));
    case ".webm":
      return n >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    case ".pdf":
      return n >= 5 && ascii(bytes, 0, 5) === "%PDF-";
    default:
      return false;
  }
}
