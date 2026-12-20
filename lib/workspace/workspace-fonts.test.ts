import { describe, expect, it } from "vitest";

import { parseSettingsObject } from "@/lib/axisnote/settings-schema";
import { isProtectedPath } from "@/lib/workspace/path";
import type { TreeNode } from "@/lib/workspace/tree";
import {
  fontBytesMatch,
  fontFileName,
  fontMime,
  isWorkspaceFontPath,
  workspaceFontName,
  workspaceFontNames,
  workspaceFontsCss,
  workspaceFontValue,
} from "@/lib/workspace/workspace-fonts";

const bytes = (s: string | number[]) =>
  typeof s === "string" ? new TextEncoder().encode(s) : new Uint8Array(s);

describe("workspace font files", () => {
  it("live in .workspace-md/fonts/, which may be written to like the wallpapers", () => {
    expect(isWorkspaceFontPath(".workspace-md/fonts/Mine.ttf")).toBe(true);
    expect(isWorkspaceFontPath(".workspace-md/fonts/sub/Mine.ttf")).toBe(false);
    expect(isWorkspaceFontPath(".workspace-md/fonts/Mine.exe")).toBe(false);
    expect(isWorkspaceFontPath("fonts/Mine.ttf")).toBe(false);
    expect(isProtectedPath(".workspace-md/fonts/Mine.ttf")).toBe(false);
    expect(isProtectedPath(".workspace-md/settings.json")).toBe(true);
    expect(fontMime("a.woff2")).toBe("font/woff2");
  });

  it("are checked by their first bytes", () => {
    expect(fontBytesMatch(bytes([0, 1, 0, 0, 9]), "a.ttf")).toBe(true);
    expect(fontBytesMatch(bytes("OTTO"), "a.otf")).toBe(true);
    expect(fontBytesMatch(bytes("OTTO"), "a.ttf")).toBe(true);
    expect(fontBytesMatch(bytes("wOFF"), "a.woff")).toBe(true);
    expect(fontBytesMatch(bytes("wOF2"), "a.woff2")).toBe(true);
    expect(fontBytesMatch(bytes("wOF2"), "a.woff")).toBe(false);
    expect(fontBytesMatch(bytes("%PDF"), "a.ttf")).toBe(false);
  });

  it("get a clean name that is free", () => {
    expect(fontFileName("My Font (Bold).TTF", [])).toBe("My-Font-Bold.ttf");
    expect(fontFileName("x/y/Mine.woff2", ["Mine.woff2"])).toBe("Mine-2.woff2");
    expect(fontFileName("notes.txt", [])).toBeNull();
  });

  it("are listed from the tree, only from the folder itself", () => {
    const file = (path: string): TreeNode => ({
      name: path.split("/").pop()!,
      path,
      type: "file",
      isImage: false,
      isMarkdown: false,
      children: [],
    } as unknown as TreeNode);
    const nodes = [
      file(".workspace-md/fonts/B.otf"),
      file(".workspace-md/fonts/A.ttf"),
      file(".workspace-md/fonts/old/C.ttf"),
      file(".workspace-md/wallpaper/x.webp"),
    ];
    expect(workspaceFontNames(nodes)).toEqual(["A.ttf", "B.otf"]);
  });

  it("are chosen as file:<name>, which the settings accept", () => {
    expect(workspaceFontValue("A.ttf")).toBe("file:A.ttf");
    expect(workspaceFontName("file:A.ttf")).toBe("A.ttf");
    expect(workspaceFontName("file:../x.ttf")).toBeNull();
    const s = parseSettingsObject({ noteFont: "file:A.ttf", codeFont: "file:../x.ttf" });
    expect(s.noteFont).toBe("file:A.ttf");
    expect(s.codeFont).toBe("system");
  });

  it("are written as an @font-face and the three classes", () => {
    const css = workspaceFontsCss([{ name: "A.ttf", url: "/api/github/asset?path=x" }]);
    expect(css).toContain('@font-face{font-family:"wsd-file-A.ttf";src:url("/api/github/asset?path=x") format("truetype")');
    expect(css).toContain('.wsd-font-file\\:A\\.ttf{--wsd-note-font:"wsd-file-A.ttf", var(--wsd-stack-system);}');
    expect(css).toContain(".wsd-ui-file\\:A\\.ttf{");
    expect(css).toContain(".wsd-code-file\\:A\\.ttf{");
  });
});
