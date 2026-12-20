import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRINT_OPTIONS,
  parsePrintOptions,
  printPageCss,
  type PrintOptions,
} from "@/lib/workspace/print-css";

const opts = (over: Partial<PrintOptions> = {}): PrintOptions => ({
  ...DEFAULT_PRINT_OPTIONS,
  ...over,
});

describe("printPageCss", () => {
  it("says only the margin when the paper is the browser's own", () => {
    const css = printPageCss(opts());
    expect(css).toContain("margin: 16mm;");
    // No `size` at all: `size: portrait` would replace the paper picked in the
    // print dialog with the browser's default one.
    expect(css).not.toContain("size:");
    expect(css).not.toContain("break-before");
  });

  it("turns the paper and the orientation into one `size`", () => {
    expect(printPageCss(opts({ paper: "A4" }))).toContain("size: A4;");
    expect(printPageCss(opts({ paper: "A4", orientation: "landscape" }))).toContain(
      "size: A4 landscape;",
    );
    expect(printPageCss(opts({ paper: "Letter" }))).toContain("size: Letter;");
  });

  it("can turn the page sideways without naming the paper", () => {
    expect(printPageCss(opts({ orientation: "landscape" }))).toContain("size: landscape;");
  });

  it("has three margins and writes them in millimetres", () => {
    expect(printPageCss(opts({ margin: "narrow" }))).toContain("margin: 10mm;");
    expect(printPageCss(opts({ margin: "normal" }))).toContain("margin: 16mm;");
    expect(printPageCss(opts({ margin: "wide" }))).toContain("margin: 24mm;");
  });

  it("starts a page at each heading of the level asked for", () => {
    const h1 = printPageCss(opts({ pageBreak: "h1" }));
    expect(h1).toContain(".websidian-prose h1:not(:first-child)");
    expect(h1).not.toContain("h2");
    expect(h1).toContain("break-before: page;");

    const h2 = printPageCss(opts({ pageBreak: "h2" }));
    expect(h2).toContain(".websidian-prose h1:not(:first-child)");
    expect(h2).toContain(".websidian-prose h2:not(:first-child)");
  });

  // The note's title is above the prose, not in it. A break before the very
  // first heading would leave page one holding the title and nothing else.
  it("never breaks before the first heading", () => {
    for (const pageBreak of ["h1", "h2"] as const) {
      const css = printPageCss(opts({ pageBreak }));
      expect(css).not.toMatch(/\.websidian-prose h\d(?!:not\(:first-child\))/);
    }
  });

  it("is one print-only block, whatever was asked for", () => {
    const css = printPageCss(opts({ pageBreak: "h2", paper: "A4", margin: "wide" }));
    expect(css.startsWith("@media print {")).toBe(true);
    expect(css.trimEnd().endsWith("}")).toBe(true);
    // Nothing escapes the block and styles the screen.
    expect(css.split("@media print {").length).toBe(2);
  });
});

describe("parsePrintOptions", () => {
  it("reads back what was stored", () => {
    const stored = { pageBreak: "h2", orientation: "landscape", paper: "A4", margin: "wide" };
    expect(parsePrintOptions(stored)).toEqual(stored);
  });

  // A value that has gone stale or strange must never stop a note printing.
  it("defaults anything it does not recognise, field by field", () => {
    expect(parsePrintOptions({ pageBreak: "h7", paper: "A3", margin: "wide" })).toEqual({
      pageBreak: "none",
      orientation: "portrait",
      paper: "auto",
      margin: "wide",
    });
  });

  it("takes nothing at all", () => {
    for (const raw of [undefined, null, "", 0, [], {}]) {
      expect(parsePrintOptions(raw)).toEqual(DEFAULT_PRINT_OPTIONS);
    }
  });
});
