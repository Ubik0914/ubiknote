import { describe, expect, it } from "vitest";

import { normalizeFolder, DEFAULT_FOLDERS } from "@/lib/workspace/folders";
import {
  MEDIA_DIR,
  bytesMatchExtension,
  extensionForMime,
  isAttachable,
  mediaKind,
  mediaMime,
} from "@/lib/workspace/media";
import { isProtectedPath } from "@/lib/workspace/path";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("media kinds", () => {
  it("tells images, audio, video and PDFs apart by extension", () => {
    expect(mediaKind("a/b.PNG")).toBe("image");
    expect(mediaKind("talk.mp3")).toBe("audio");
    expect(mediaKind("clip.webm")).toBe("video");
    expect(mediaKind("paper.pdf")).toBe("pdf");
    expect(mediaKind("drawing.svg")).toBeNull();
    expect(mediaKind("notes.md")).toBeNull();
    expect(mediaMime("x.m4a")).toBe("audio/mp4");
  });

  it("names a nameless clipboard file by its type", () => {
    expect(extensionForMime("image/jpeg")).toBe(".jpg");
    expect(extensionForMime("audio/mpeg")).toBe(".mp3");
    expect(extensionForMime("application/pdf")).toBe(".pdf");
    expect(extensionForMime("image/svg+xml")).toBeNull();
    expect(isAttachable({ type: "", name: "rec.wav" })).toBe(true);
    expect(isAttachable({ type: "text/plain", name: "a.txt" })).toBe(false);
  });
});

describe("bytesMatchExtension", () => {
  it("accepts bytes that are what the name says", () => {
    expect(bytesMatchExtension(bytes([0x89], "PNG\r\n", [0x1a, 0x0a]), ".png")).toBe(true);
    expect(bytesMatchExtension(bytes("ID3", [3, 0]), ".mp3")).toBe(true);
    expect(bytesMatchExtension(bytes([0xff, 0xfb, 0x90]), ".mp3")).toBe(true);
    expect(bytesMatchExtension(bytes("%PDF-1.7"), ".pdf")).toBe(true);
    expect(bytesMatchExtension(bytes([0, 0, 0, 0x20], "ftypM4A "), ".m4a")).toBe(true);
    expect(bytesMatchExtension(bytes("RIFF", [0, 0, 0, 0], "WAVE"), ".wav")).toBe(true);
    expect(bytesMatchExtension(bytes([0x1a, 0x45, 0xdf, 0xa3]), ".webm")).toBe(true);
  });

  it("refuses bytes that are something else", () => {
    expect(bytesMatchExtension(bytes("<html>"), ".pdf")).toBe(false);
    expect(bytesMatchExtension(bytes("%PDF-1.7"), ".mp3")).toBe(false);
    expect(bytesMatchExtension(bytes("<svg"), ".png")).toBe(false);
    expect(bytesMatchExtension(bytes("anything"), ".exe")).toBe(false);
  });
});

describe("the .media folder", () => {
  it("is where attachments go by default, and a folder setting may name it", () => {
    expect(DEFAULT_FOLDERS.attachment).toBe(MEDIA_DIR);
    expect(normalizeFolder(".media", "x")).toBe(".media");
    expect(normalizeFolder(".media/2026", "x")).toBe(".media/2026");
    expect(normalizeFolder(".github", "x")).toBe("x");
  });

  it("may be written, unlike other dot-folders, but not with dangerous files", () => {
    expect(isProtectedPath(".media/talk.mp3")).toBe(false);
    expect(isProtectedPath(".media/paper.pdf")).toBe(false);
    expect(isProtectedPath(".github/workflows/x.yml")).toBe(true);
    expect(isProtectedPath(".media/.env")).toBe(true);
  });
});
