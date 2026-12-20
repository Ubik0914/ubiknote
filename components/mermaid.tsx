"use client";

import { useEffect, useId, useRef, useState } from "react";
import { loadMermaid } from "@/lib/markdown/mermaid-loader";

export function Mermaid({ chart }: { chart: string }) {
  const reactId = useId();
  const renderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMermaid()
      .then((mermaid) => mermaid.render(renderId, chart))
      .then(({ svg, bindFunctions }) => {
        if (cancelled) return;
        setError(null);
        setSvg(svg);
        // bindFunctions wires up interactive callbacks once the SVG is in the DOM.
        queueMicrotask(() => {
          if (!cancelled && containerRef.current) {
            bindFunctions?.(containerRef.current);
          }
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setSvg(null);
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [chart, renderId]);

  if (error) {
    return (
      <pre className="text-xs text-red-700 dark:text-red-300">
        <code>Mermaid error: {error}</code>
      </pre>
    );
  }

  return (
    <div
      ref={containerRef}
      className="my-4 flex justify-center overflow-x-auto"
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}
