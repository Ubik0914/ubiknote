import { describe, expect, it } from "vitest";

import {
  UPLOAD_IMAGE_EXTENSIONS,
  dropFilename,
  partitionDropFiles,
} from "@/lib/workspace/drop-upload";

function file(name: string, type = ""): File {
  return new File(["x"], name, { type });
}

describe("partitionDropFiles", () => {
  it("sorts raster images, Markdown, and everything else into buckets", () => {
    const { images, markdown, unsupported } = partitionDropFiles([
      file("photo.png"),
      file("scan.JPG"),
      file("note.md"),
      file("archive.zip"),
      file("diagram.svg"), // vector image: not writable via the upload route
    ]);
    expect(images.map((f) => f.name)).toEqual(["photo.png", "scan.JPG"]);
    expect(markdown.map((f) => f.name)).toEqual(["note.md"]);
    expect(unsupported.map((f) => f.name)).toEqual(["archive.zip", "diagram.svg"]);
  });

  it("classifies by extension regardless of the browser-reported MIME type", () => {
    const { images, unsupported } = partitionDropFiles([
      file("weird.png", "application/octet-stream"),
      file("nomime", ""),
    ]);
    expect(images.map((f) => f.name)).toEqual(["weird.png"]);
    expect(unsupported.map((f) => f.name)).toEqual(["nomime"]);
  });

  it("accepts every raster extension the upload route allows", () => {
    const names = UPLOAD_IMAGE_EXTENSIONS.map((ext) => `img${ext}`);
    const { images, unsupported } = partitionDropFiles(names.map((n) => file(n)));
    expect(images).toHaveLength(UPLOAD_IMAGE_EXTENSIONS.length);
    expect(unsupported).toHaveLength(0);
  });
});

describe("dropFilename", () => {
  it("keeps a sanitized name with its extension", () => {
    expect(dropFilename(file("My Notes.md"))).toBe("My Notes.md");
  });

  it("strips path-unsafe characters from the stem", () => {
    expect(dropFilename(file("a/b:c?.png"))).toBe("b c.png");
  });

  it("returns an empty string when nothing usable is left", () => {
    expect(dropFilename(file("???"))).toBe("");
  });
});
