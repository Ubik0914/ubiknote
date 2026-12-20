// The one mermaid instance, shared by the reading view (components/mermaid.tsx)
// and the editor's preview of a ```mermaid block (lib/markdown/fence-widgets.ts).
// Loaded on first use: it is a large library most notes never need.

let mermaidPromise: Promise<typeof import("mermaid").default> | null = null;

export function loadMermaid(): Promise<typeof import("mermaid").default> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((mod) => {
      const m = mod.default;
      const isDark =
        typeof document !== "undefined" &&
        document.documentElement.classList.contains("dark");
      m.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: isDark ? "dark" : "default",
        fontFamily: "inherit",
        // A chart that does not parse is reported by the caller, beside its
        // source. Without this, mermaid also draws its own error picture and
        // leaves it appended to <body>, where it sat over the bottom of the
        // page.
        suppressErrorRendering: true,
      });
      return m;
    });
  }
  return mermaidPromise;
}

let renderCount = 0;
/** An id mermaid can use for one render: unique for the life of the page. */
export function nextMermaidId(prefix = "mermaid-edit"): string {
  renderCount += 1;
  return `${prefix}-${renderCount}`;
}
