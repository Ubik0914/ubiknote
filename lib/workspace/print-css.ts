// What the print dialog's options come to, as CSS.
//
// Printing goes through the browser (lib/workspace/export.ts says why there is
// no PDF library), and the browser's own dialog offers paper and orientation
// — but a page cannot ask it anything, and `@page` cannot be reached by a
// class selector. So the options the app offers are compiled to a stylesheet
// here and injected for the duration of one print.
//
// A pure function on purpose: everything that decides what the paper looks
// like is in this file, testable without a browser, while the DOM side is a
// `<style>` element that goes in and comes out again (components/note-view.tsx).

/** Start a new page at each heading of this level and above. */
export type PrintPageBreak = "none" | "h1" | "h2";
export type PrintOrientation = "portrait" | "landscape";
/** `auto` leaves the paper to the browser's print dialog. */
export type PrintPaper = "auto" | "A4" | "Letter";
export type PrintMargin = "narrow" | "normal" | "wide";

export type PrintOptions = {
  pageBreak: PrintPageBreak;
  orientation: PrintOrientation;
  paper: PrintPaper;
  margin: PrintMargin;
};

export const PRINT_PAGE_BREAKS: readonly PrintPageBreak[] = ["none", "h1", "h2"];
export const PRINT_ORIENTATIONS: readonly PrintOrientation[] = ["portrait", "landscape"];
export const PRINT_PAPERS: readonly PrintPaper[] = ["auto", "A4", "Letter"];
export const PRINT_MARGINS: readonly PrintMargin[] = ["narrow", "normal", "wide"];

/** `normal` is the 16mm the stylesheet has always used. */
const MARGINS: Record<PrintMargin, string> = {
  narrow: "10mm",
  normal: "16mm",
  wide: "24mm",
};

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  pageBreak: "none",
  orientation: "portrait",
  paper: "auto",
  margin: "normal",
};

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * Read back what was stored for this device, defaulting anything unrecognised.
 *
 * The options live in localStorage rather than the workspace's settings: they
 * are a property of the printer in front of you, and a value that has gone
 * stale or strange must never be able to stop a note printing.
 */
export function parsePrintOptions(raw: unknown): PrintOptions {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    pageBreak: pick(o.pageBreak, PRINT_PAGE_BREAKS, DEFAULT_PRINT_OPTIONS.pageBreak),
    orientation: pick(o.orientation, PRINT_ORIENTATIONS, DEFAULT_PRINT_OPTIONS.orientation),
    paper: pick(o.paper, PRINT_PAPERS, DEFAULT_PRINT_OPTIONS.paper),
    margin: pick(o.margin, PRINT_MARGINS, DEFAULT_PRINT_OPTIONS.margin),
  };
}

/**
 * `size`, as `@page` spells it. Omitted entirely for "whatever the browser is
 * set to, upright" — saying `size: portrait` there would override the paper
 * chosen in the print dialog with the browser's default one.
 */
function pageSize({ paper, orientation }: PrintOptions): string | null {
  const landscape = orientation === "landscape";
  if (paper === "auto") return landscape ? "landscape" : null;
  return landscape ? `${paper} landscape` : paper;
}

/**
 * Which headings start a page. Never the first one: the note's title sits
 * above the prose, outside it (note-view.tsx), so breaking before the first
 * heading leaves a page with nothing on it but the title.
 *
 * The stylesheet's own `break-after: avoid` on these same headings stays —
 * it keeps a heading with the text under it, which is a different question
 * from where a page starts.
 */
function breakSelector(pageBreak: PrintPageBreak): string | null {
  if (pageBreak === "none") return null;
  const levels = pageBreak === "h1" ? ["h1"] : ["h1", "h2"];
  return levels.map((h) => `.websidian-prose ${h}:not(:first-child)`).join(",\n  ");
}

/** The stylesheet for one print. Empty string when there is nothing to say. */
export function printPageCss(options: PrintOptions): string {
  const size = pageSize(options);
  const rules: string[] = [
    `@page {\n    ${size ? `size: ${size};\n    ` : ""}margin: ${MARGINS[options.margin]};\n  }`,
  ];
  const selector = breakSelector(options.pageBreak);
  if (selector) rules.push(`${selector} {\n    break-before: page;\n  }`);
  return `@media print {\n  ${rules.join("\n  ")}\n}\n`;
}
