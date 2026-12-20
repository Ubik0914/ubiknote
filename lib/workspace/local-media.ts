// How the local workspace's attachments are addressed.
//
// They are bytes in this browser — in its storage, or in the linked folder's
// `.media/` — with no server to fetch them from. So the URL the renderer is
// given for one is a path under LOCAL_MEDIA_PREFIX that nothing serves, and
// the components that draw an attachment (components/media-embed.tsx) turn it
// into a blob URL of the stored bytes. A relative path rather than a custom
// scheme, because the sanitizer keeps relative URLs and drops unknown ones.

export const LOCAL_MEDIA_PREFIX = "/local/media/";

/** The URL the renderer is given for a local attachment at `path`. */
export function localMediaUrl(path: string): string {
  return LOCAL_MEDIA_PREFIX + path.split("/").map(encodeURIComponent).join("/");
}

/** The workspace path a local attachment URL names, or null for any other URL. */
export function localMediaPath(url: string): string | null {
  if (!url.startsWith(LOCAL_MEDIA_PREFIX)) return null;
  try {
    return url.slice(LOCAL_MEDIA_PREFIX.length).split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
}

/**
 * The stored bytes behind a local attachment URL. The store is loaded only
 * here, on first use: it opens IndexedDB as it loads, which a GitHub
 * workspace — the other caller of the renderer — has no reason to do.
 */
export async function getLocalMediaBlob(url: string): Promise<Blob | null> {
  const path = localMediaPath(url);
  if (!path) return null;
  const { getMedia } = await import("@/lib/workspace/local-store");
  return getMedia(path);
}

/**
 * A URL the browser can load for `url`: itself, or — for a local attachment —
 * a blob URL of its bytes, for the places that take a URL once rather than
 * drawing it through components/media-embed.tsx (the wallpaper, the file
 * tree's preview). The blob URL lives as long as the page; there are few.
 */
export async function loadableUrl(url: string): Promise<string | null> {
  if (!url.startsWith(LOCAL_MEDIA_PREFIX)) return url;
  const blob = await getLocalMediaBlob(url);
  return blob ? URL.createObjectURL(blob) : null;
}
