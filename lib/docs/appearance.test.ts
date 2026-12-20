import { describe, expect, it } from "vitest";

import {
  DOCS_APPEARANCE_CLASS,
  DOCS_THEME_SLUG,
  isDocsRoute,
} from "@/lib/docs/appearance";

describe("isDocsRoute", () => {
  it("matches the docs index and its pages", () => {
    expect(isDocsRoute("/docs")).toBe(true);
    expect(isDocsRoute("/docs/overview")).toBe(true);
    expect(isDocsRoute("/docs/design/ux-redesign")).toBe(true);
  });

  it("does not match workspace, local or other public routes", () => {
    expect(isDocsRoute("/")).toBe(false);
    expect(isDocsRoute("/local")).toBe(false);
    expect(isDocsRoute("/workspace/owner/repo")).toBe(false);
    expect(isDocsRoute("/contact")).toBe(false);
  });

  it("does not match a route that merely starts with the same letters", () => {
    // Guards the `startsWith` against eating e.g. a future /docsearch route.
    expect(isDocsRoute("/docsearch")).toBe(false);
    expect(isDocsRoute("/docs-archive")).toBe(false);
  });
});

describe("docs appearance constants", () => {
  it("either wears no theme, or names one that ships under .websidian/themes", async () => {
    // The slug becomes an `html.theme-<slug>` class, which only styles anything
    // if the matching stylesheet is imported by globals.css. So a slug naming a
    // theme that does not ship is a silent no-op, and that is what this guards.
    //
    // "default" is not such a slug: it is the absence of one. The docs look is
    // defined by `html.wsd-docs` in globals.css (black ground, grey accent,
    // the sans the landing page uses) rather than by a workspace theme, which
    // would also have to appear in the reader's own theme picker to be
    // selectable at all.
    if (DOCS_THEME_SLUG === "default") return;

    const { readFile } = await import("node:fs/promises");
    const css = await readFile(
      new URL("../../app/globals.css", import.meta.url),
      "utf8",
    );
    const imported = [...css.matchAll(/themes\/([^/]+)\/theme\.css/g)].map(
      (m) => m[1].toLowerCase(),
    );
    expect(imported).toContain(DOCS_THEME_SLUG);
  });

  it("names a class globals.css actually defines", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile(
      new URL("../../app/globals.css", import.meta.url),
      "utf8",
    );
    expect(css).toContain(`html.${DOCS_APPEARANCE_CLASS} {`);
  });

  it("gives the docs their own accent rather than inheriting the app's", async () => {
    // With no theme stylesheet behind it, the class is the whole of the docs
    // look: if it stops redefining the accent, the docs quietly go back to
    // wearing the interface blue and nothing else would notice.
    const { readFile } = await import("node:fs/promises");
    const css = await readFile(
      new URL("../../app/globals.css", import.meta.url),
      "utf8",
    );
    const block = css.slice(
      css.indexOf(`html.${DOCS_APPEARANCE_CLASS} {`),
    );
    const body = block.slice(0, block.indexOf("}"));
    // The chrome accent and the one links in rendered notes use are separate
    // families, and the docs need both: the first colours buttons and focus
    // rings, the second colours the prose.
    expect(body).toContain("--wsd-accent-500:");
    expect(body).toContain("--wsd-link:");
  });
});
