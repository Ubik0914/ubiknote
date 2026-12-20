"use client";

import { useT } from "@/components/i18n";
import type { HistoryLayout } from "@/lib/workspace/settings-types";

/**
 * Vertical or split, for the note's version history. A two-way segmented
 * control whose highlight slides from one side to the other rather than
 * jumping. Used in Settings → Editing & saving and in the history itself, so
 * the two are the same control as well as the same setting.
 */
export function HistoryLayoutSwitch({
  value,
  onChange,
  compact = false,
}: {
  value: HistoryLayout;
  onChange: (value: HistoryLayout) => void;
  compact?: boolean;
}) {
  const t = useT();
  const options: { value: HistoryLayout; label: string; icon: React.ReactNode }[] = [
    { value: "vertical", label: t("history.layout.vertical"), icon: <VerticalIcon /> },
    { value: "split", label: t("history.layout.split"), icon: <SplitIcon /> },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t("settings.historyLayout")}
      className="relative grid shrink-0 grid-cols-2 rounded-full bg-zinc-900/[0.06] p-0.5 dark:bg-white/[0.08]"
    >
      <span
        aria-hidden="true"
        className="wsd-segment-thumb absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-white shadow-sm dark:bg-zinc-700"
        style={{ translate: value === "split" ? "100% 0" : "0 0" }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.label}
          title={o.label}
          onClick={() => onChange(o.value)}
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-colors duration-200 ${
            compact ? "h-8 w-10" : "h-8 px-3"
          } ${value === o.value ? "text-zinc-900 dark:text-white" : "text-ink-muted"}`}
        >
          {o.icon}
          {!compact && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

function VerticalIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M3 10h18" />
    </svg>
  );
}

function SplitIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M10 3v18" />
    </svg>
  );
}
