import { describe, expect, it } from "vitest";

import { rewriteAssetLinks } from "./rename";

const PATHS = ["notes/a.md", "notes/b.md", "assets/old.png"];

describe("rewriteAssetLinks", () => {
  it("rewrites a basename embed to the new basename", () => {
    const out = rewriteAssetLinks(
      "See ![[old.png]] here.",
      "assets/old.png",
      "assets/new.png",
      PATHS,
    );
    expect(out).toBe("See ![[new.png]] here.");
  });

  it("keeps a path-style embed as a path", () => {
    const out = rewriteAssetLinks(
      "![[assets/old.png]]",
      "assets/old.png",
      "assets/new.png",
      PATHS,
    );
    expect(out).toBe("![[assets/new.png]]");
  });

  it("preserves an alias and the embed bang", () => {
    const out = rewriteAssetLinks(
      "![[old.png|A caption]]",
      "assets/old.png",
      "assets/new.png",
      PATHS,
    );
    expect(out).toBe("![[new.png|A caption]]");
  });

  it("rewrites a plain (non-embed) wiki link too, keeping its style", () => {
    const out = rewriteAssetLinks(
      "[[old.png]]",
      "assets/old.png",
      "assets/new.png",
      PATHS,
    );
    expect(out).toBe("[[new.png]]");
  });

  it("leaves embeds that resolve elsewhere untouched", () => {
    const out = rewriteAssetLinks(
      "![[other.png]]",
      "assets/old.png",
      "assets/new.png",
      PATHS,
    );
    expect(out).toBeNull();
  });

  it("returns null when nothing matched", () => {
    expect(
      rewriteAssetLinks("no embeds here", "assets/old.png", "assets/new.png", PATHS),
    ).toBeNull();
  });

  it("rewrites every matching embed in the content", () => {
    const out = rewriteAssetLinks(
      "![[old.png]] and again ![[assets/old.png]]",
      "assets/old.png",
      "assets/new.png",
      PATHS,
    );
    expect(out).toBe("![[new.png]] and again ![[assets/new.png]]");
  });
});
