/**
 * What kind of image a run of bytes actually is, and what to call the file.
 *
 * The workspace writes raster images and nothing else — SVG is script-capable
 * markup and is kept out of every path that creates a file (it still displays
 * where one already exists; see IMAGE_EXTENSIONS in lib/workspace/path.ts).
 * The list of what may be written lives here now, because there are three
 * callers of it: the drop handler, the upload route, and the MCP tool that
 * saves an image from a URL.
 *
 * That last one is why this module sniffs. A browser upload comes from someone
 * who picked the file; a URL comes from whatever the address answered with,
 * and `Content-Type` is a claim, not a fact. The repo renders an attachment by
 * its extension, so bytes that say one thing and are named another are a file
 * that will never display — or, read generously, a way to park arbitrary bytes
 * under a trusted-looking name. Both are settled by looking at the first few
 * bytes, which every one of these formats announces.
 *
 * No DOM, no network, no GitHub: pure functions over a name and some bytes.
 */

import { sanitizeAttachmentName } from "@/lib/workspace/path";

/** Raster image extensions anything in this app may create. */
export const IMAGE_UPLOAD_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".bmp",
] as const;

export function hasUploadImageExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return IMAGE_UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** `.jpeg` and `.jpg` are one format with two spellings. */
function canonicalExtension(ext: string): string {
  const lower = ext.toLowerCase();
  return lower === ".jpeg" ? ".jpg" : lower;
}

/** True when two extensions name the same image format. */
export function sameImageType(a: string, b: string): boolean {
  return canonicalExtension(a) === canonicalExtension(b);
}

/** The extension of a filename, lowercased, or "" when it has none. */
export function extensionOf(name: string): string {
  const file = name.split(/[/\\]/).pop() ?? name;
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(dot).toLowerCase() : "";
}

const ascii = (bytes: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...bytes.subarray(from, to));

/**
 * The format these bytes really are, by their header, or null for anything
 * this app does not write. Every supported format announces itself in the
 * first twelve bytes, so nothing here has to parse an image.
 */
export function sniffImageExtension(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && ascii(bytes, 1, 4) === "PNG" && bytes[0] === 0x89) return ".png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return ".jpg";
  }
  if (bytes.length >= 6 && ascii(bytes, 0, 6).startsWith("GIF8")) return ".gif";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return ".webp";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand === "avif" || brand === "avis") return ".avif";
  }
  if (bytes.length >= 2 && ascii(bytes, 0, 2) === "BM") return ".bmp";
  return null;
}

/**
 * A filename for an image fetched from `url`, carrying `extension`.
 *
 * The address's last segment is the name worth keeping — `cover.png` from a
 * blog is more use in a vault than a timestamp — but it is also attacker-chosen
 * text, so it goes through the same sanitiser a dropped file's name does and
 * the extension is replaced with the one the bytes proved. Anything left
 * without a usable stem falls back to `image`.
 */
export function imageNameFromUrl(url: string, extension: string): string {
  let segment = "";
  try {
    const parsed = new URL(url);
    segment = decodeURIComponent(parsed.pathname.split("/").pop() ?? "");
  } catch {
    segment = "";
  }
  const cleaned = sanitizeAttachmentName(segment);
  const dot = cleaned.lastIndexOf(".");
  const stem = (dot > 0 ? cleaned.slice(0, dot) : cleaned).trim();
  return `${stem || "image"}${extension}`;
}
