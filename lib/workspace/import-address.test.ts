import { describe, expect, it } from "vitest";

import { parseImportAddress } from "@/lib/workspace/import-address";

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
