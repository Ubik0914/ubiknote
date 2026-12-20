import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { BRAND, storageKey } from "@/lib/branding";

// #472: renaming the product is an edit to lib/branding.ts. These fail when a
// name or a storage key is written out somewhere else again.

const ROOT = join(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

/** Code lines only: comments may name the product, which is how they explain. */
function codeLines(file: string): string[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line));
}

const FILES = ["app", "components", "lib"].flatMap((d) => sources(join(ROOT, d)));
const rel = (file: string) => relative(ROOT, file).split("\\").join("/");

describe("branding", () => {
  it("names the product only in lib/branding.ts", () => {
    const offenders = FILES.filter((f) => rel(f) !== "lib/branding.ts").filter((f) =>
      codeLines(f).some((line) => line.includes(BRAND.name)),
    );
    expect(offenders.map(rel)).toEqual([]);
  });

  // Protocol names that only look like storage keys: a postMessage channel and
  // a key-derivation label, which must not move when the namespace does.
  const NOT_STORAGE = new Set(["lib/markdown/html-sandbox.ts", "lib/auth/sealed.ts"]);

  it("builds every storage key from the prefix", () => {
    const literal = new RegExp(`["'\`]${BRAND.storagePrefix}`);
    const offenders = FILES.filter((f) => !NOT_STORAGE.has(rel(f)) && rel(f) !== "lib/branding.ts")
      .filter((f) => codeLines(f).some((line) => literal.test(line)));
    expect(offenders.map(rel)).toEqual([]);
  });

  it("keeps the keys people's preferences are already stored under", () => {
    // A change here resets every browser's saved preferences; see the file's
    // own comment before doing it.
    expect(storageKey("theme")).toBe("websidian:theme");
  });
});
