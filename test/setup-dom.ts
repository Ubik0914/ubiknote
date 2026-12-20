// Setup for the `dom` vitest project (see vitest.config.mts).
//
// Testing Library unmounts rendered trees automatically only when Vitest's
// `globals` are enabled. This suite imports `describe`/`it`/`expect` explicitly
// instead, so the cleanup is registered here — without it, every rendered
// component from one test stays in the document for the next one.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

afterEach(cleanup);

// jsdom implements no `matchMedia`, and several components ask it a question
// on mount — the editor for hover/fine-pointer (to decide whether the block
// gutter makes sense), the shell for the `md` breakpoint, `use-is-dark` for the
// colour scheme. Without this they throw before rendering anything.
//
// Every query answers "no match", which is the conservative reading: a coarse
// pointer, a narrow viewport, a light scheme. Installed unconditionally before
// each test; a test needing a different answer stubs `window.matchMedia` in its
// own body or `beforeEach`, both of which run after this one.
beforeEach(() => {
  if (typeof window === "undefined") return;
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
});
