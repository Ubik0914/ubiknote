import { describe, expect, it } from "vitest";

import { importAddressHref, parseImportAddress } from "@/lib/workspace/import-address";

describe("parseImportAddress", () => {
  it("reads the folder and the page, and mends a folded https://", () => {
    expect(parseImportAddress(["Import", "url=https:", "example.com", "post"])).toEqual({
      dir: "Import",
      url: "https://example.com/post",
    });
    expect(parseImportAddress(["Import", "url=https:", "", "example.com", "a", "b"])?.url).toBe(
      "https://example.com/a/b",
    );
  });

  it("takes an address given encoded whole", () => {
    expect(parseImportAddress(["Clips", "url=https%3A%2F%2Fexample.com%2Fx%3Fa%3D1"])).toEqual({
      dir: "Clips",
      url: "https://example.com/x?a=1",
    });
  });

  it("puts the page's query string back on it", () => {
    expect(parseImportAddress(["Import", "url=https:", "example.com", "post"], { id: "7", t: ["a", "b"] })?.url).toBe(
      "https://example.com/post?id=7&t=a&t=b",
    );
  });

  it("assumes https for a bare host, and nests folders", () => {
    expect(parseImportAddress(["A", "B", "url=example.com", "x"])).toEqual({
      dir: "A/B",
      url: "https://example.com/x",
    });
  });

  it("imports into the root when no folder is given", () => {
    expect(parseImportAddress(["url=https:", "example.com"])?.dir).toBe("");
  });

  it("is null for an ordinary note, a bad folder, or a non-web address", () => {
    expect(parseImportAddress(["Notes", "plan.md"])).toBeNull();
    expect(parseImportAddress(["..", "url=https:", "example.com"])).toBeNull();
    expect(parseImportAddress(["Import", "url=javascript:alert(1)"])).toBeNull();
    expect(parseImportAddress(["Import", "url="])).toBeNull();
    expect(parseImportAddress(["Import", "url=nohost"])).toBeNull();
  });
});

describe("importAddressHref", () => {
  const url = "https://example.com/post?id=1";
  const ws = { owner: "owner", repo: "notes" };

  it("sends a GitHub workspace's import to its import folder", () => {
    const href = importAddressHref({ backend: "github", workspace: ws, folder: "Import", url });
    expect(href).toBe(`/workspace/note/owner/notes/Import/url=${encodeURIComponent(url)}`);
  });

  it("puts it at the root when no import folder is set", () => {
    const href = importAddressHref({ backend: "github", workspace: ws, folder: "", url });
    expect(href).toBe(`/workspace/note/owner/notes/url=${encodeURIComponent(url)}`);
  });

  it("uses the local workspace when that was the last side", () => {
    const href = importAddressHref({ backend: "local", workspace: ws, folder: "Clips/Web", url });
    expect(href).toBe(`/local/note/Clips/Web/url=${encodeURIComponent(url)}`);
  });

  it("falls back to the remembered repository when the side is unknown", () => {
    expect(importAddressHref({ backend: null, workspace: ws, folder: "", url })).toBe(
      `/workspace/note/owner/notes/url=${encodeURIComponent(url)}`,
    );
  });

  it("has nowhere to go without a workspace", () => {
    expect(importAddressHref({ backend: null, workspace: null, folder: "", url })).toBeNull();
    expect(importAddressHref({ backend: "github", workspace: null, folder: "", url })).toBeNull();
  });

  it("round-trips through the address parser", () => {
    const href = importAddressHref({ backend: "github", workspace: ws, folder: "読書 メモ", url })!;
    const segments = href.replace("/workspace/note/owner/notes/", "").split("/");
    expect(parseImportAddress(segments)).toEqual({ dir: "読書 メモ", url });
  });
});
