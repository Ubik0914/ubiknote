import { describe, expect, it } from "vitest";

import type { TreeNode } from "@/lib/workspace/tree";
import { BACKGROUND_VEIL_DEFAULT } from "@/lib/axisnote/settings-schema";
import {
  WALLPAPER_DIR,
  clampVeil,
  fitWithin,
  photoLayer,
  veilColor,
  wallpaperFileName,
  wallpaperNames,
  wallpaperPath,
} from "@/lib/workspace/background";

describe("clampVeil", () => {
  it("keeps a value in range, rounded", () => {
    expect(clampVeil(0)).toBe(0);
    expect(clampVeil(72.4)).toBe(72);
    expect(clampVeil(100)).toBe(100);
  });

  it("pulls anything outside the range in", () => {
    expect(clampVeil(-20)).toBe(0);
    expect(clampVeil(140)).toBe(100);
  });

  it("falls back on a value that is not a number at all", () => {
    expect(clampVeil(Number.NaN)).toBe(BACKGROUND_VEIL_DEFAULT);
    expect(clampVeil(Number.POSITIVE_INFINITY)).toBe(BACKGROUND_VEIL_DEFAULT);
  });
});

describe("veilColor", () => {
  it("is nothing at all at zero, and the page's own colour at full", () => {
    expect(veilColor(0)).toBe("transparent");
    expect(veilColor(100)).toBe("var(--background)");
  });

  it("mixes the page's colour rather than naming one", () => {
    // Following `--background` is what makes one setting work in both themes.
    expect(veilColor(72)).toBe(
      "color-mix(in srgb, var(--background) 72%, transparent)",
    );
  });
});

describe("photoLayer", () => {
  it("is `none` without a photo", () => {
    expect(photoLayer(null)).toBe("none");
    expect(photoLayer("")).toBe("none");
  });

  it("quotes the url", () => {
    expect(photoLayer("/api/github/asset?path=a.png")).toBe(
      'url("/api/github/asset?path=a.png")',
    );
  });

  it("escapes a quote, so a file name cannot end the value early", () => {
    // The url is assembled by the app, but out of a name somebody chose.
    expect(photoLayer('a".png')).toBe('url("a\\".png")');
    expect(photoLayer("a\\b.png")).toBe('url("a\\\\b.png")');
  });
});

describe("wallpaperPath", () => {
  it("puts a bare name in the wallpaper folder", () => {
    expect(wallpaperPath("kyoto.webp")).toBe(`${WALLPAPER_DIR}/kyoto.webp`);
  });

  it("leaves a path where it already points", () => {
    // What a setting written before the folder existed holds, and what
    // somebody editing settings.json by hand might mean.
    expect(wallpaperPath("attachments/old.png")).toBe("attachments/old.png");
  });

  it("is nothing for nothing", () => {
    expect(wallpaperPath("")).toBe("");
  });
});

describe("wallpaperNames", () => {
  const dir = (path: string, children: TreeNode[]): TreeNode => ({
    name: path.split("/").pop() ?? path,
    path,
    type: "dir",
    children,
    isImage: false,
    isHtml: false,
    isMarkdown: false,
    hasMeta: false,
  });
  const file = (path: string, isImage: boolean): TreeNode => ({
    name: path.split("/").pop() ?? path,
    path,
    type: "file",
    children: [],
    isImage,
    isHtml: false,
    isMarkdown: !isImage,
    hasMeta: false,
  });

  it("lists the wallpaper folder, by name, and nothing else", () => {
    const nodes = [
      file("cover.webp", true),
      dir("attachments", [file("attachments/a.jpg", true)]),
      dir(".workspace-md", [
        file(`${WALLPAPER_DIR.split("/")[0]}/settings.json`, false),
        dir(WALLPAPER_DIR, [
          file(`${WALLPAPER_DIR}/b.webp`, true),
          file(`${WALLPAPER_DIR}/a.webp`, true),
          file(`${WALLPAPER_DIR}/notes.md`, false),
        ]),
      ]),
    ];
    expect(wallpaperNames(nodes)).toEqual(["a.webp", "b.webp"]);
  });

  it("does not reach into a folder inside it", () => {
    const nodes = [
      dir(WALLPAPER_DIR, [
        dir(`${WALLPAPER_DIR}/old`, [file(`${WALLPAPER_DIR}/old/x.webp`, true)]),
      ]),
    ];
    expect(wallpaperNames(nodes)).toEqual([]);
  });

  it("is empty when there is no such folder", () => {
    expect(wallpaperNames([file("Note.md", false)])).toEqual([]);
  });
});

describe("wallpaperFileName", () => {
  it("keeps the picked name, as webp", () => {
    expect(wallpaperFileName("Kyoto Garden.JPG", [])).toBe("Kyoto-Garden.webp");
  });

  it("steps aside from a name already in the folder", () => {
    expect(wallpaperFileName("a.png", ["a.webp"])).toBe("a-2.webp");
    expect(wallpaperFileName("a.png", ["a.webp", "a-2.webp"])).toBe("a-3.webp");
  });

  it("drops the directories off a path", () => {
    expect(wallpaperFileName("/home/me/pics/sea.png", [])).toBe("sea.webp");
  });

  it("keeps letters that are not ascii", () => {
    expect(wallpaperFileName("京都.jpg", [])).toBe("京都.webp");
  });

  it("always has a name to write, whatever came in", () => {
    expect(wallpaperFileName("", [])).toBe("wallpaper.webp");
    expect(wallpaperFileName("///.png", [])).toBe("wallpaper.webp");
  });
});

describe("fitWithin", () => {
  it("leaves something already small alone", () => {
    expect(fitWithin(800, 600, 2560)).toEqual({ width: 800, height: 600 });
  });

  it("brings the longest edge down to the cap, keeping the shape", () => {
    expect(fitWithin(5120, 2880, 2560)).toEqual({ width: 2560, height: 1440 });
    expect(fitWithin(2880, 5120, 2560)).toEqual({ width: 1440, height: 2560 });
  });

  it("never rounds an edge away to nothing", () => {
    expect(fitWithin(10000, 3, 2560).height).toBe(1);
  });

  it("answers for a bitmap with no size at all", () => {
    expect(fitWithin(0, 0, 2560)).toEqual({ width: 0, height: 0 });
  });
});
