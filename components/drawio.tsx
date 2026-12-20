"use client";

import { useMemo } from "react";

import { useIsDark } from "@/components/use-is-dark";
import { drawioToSvg } from "@/lib/markdown/drawio";

// Renders a fenced ```drawio block (mxGraph / diagrams.net XML) as inline SVG,
// mirroring <Mermaid>. drawioToSvg is a pure, synchronous transform (see
// lib/markdown/drawio), so the render is a plain useMemo keyed on the source
// and the current theme.
export function Drawio({ xml }: { xml: string }) {
  const dark = useIsDark();
  const result = useMemo(() => drawioToSvg(xml, dark), [xml, dark]);

  if ("error" in result) {
    return (
      <pre className="text-xs text-red-700 dark:text-red-300">
        <code>draw.io: {result.error}</code>
      </pre>
    );
  }

  return (
    <div
      className="my-4 flex justify-center overflow-x-auto"
      dangerouslySetInnerHTML={{ __html: result.svg }}
    />
  );
}
