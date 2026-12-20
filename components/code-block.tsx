"use client";

import { useRef, useState } from "react";

import { CopyIcon } from "@/components/workspace-icons";
import { writeClipboard } from "@/lib/workspace/clipboard";

// Wraps a rendered code block (`<pre>`) and overlays a copy-to-clipboard button
// in the top-right corner. The button stays out of the way until you hover the
// block (or focus it for keyboard users), then confirms with a check on copy.
export function CodeBlock({
  children,
  ...props
}: React.HTMLAttributes<HTMLPreElement>) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    const text = (preRef.current?.innerText ?? "").replace(/\n$/, "");
    const ok = await writeClipboard(text);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy code"}
        className="wsd-glass wsd-glass-edge wsd-glass-press absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md border px-1.5 py-1 text-xs text-ink-faint hover:text-ink"
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </button>
      <pre ref={preRef} {...props}>
        {children}
      </pre>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}
