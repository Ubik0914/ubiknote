"use client";

// "3 days ago", in the interface language — the home's lists and the local
// workspace's folder picker both say when something last happened.

import { useLocale } from "@/components/i18n";

export function useRelativeTime(): (at: number, now?: number) => string {
  const locale = useLocale();
  return (at, now = Date.now()) => {
    const seconds = Math.round((at - now) / 1000);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
      ["year", 31_536_000],
      ["month", 2_592_000],
      ["week", 604_800],
      ["day", 86_400],
      ["hour", 3_600],
      ["minute", 60],
    ];
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
    }
    return rtf.format(0, "minute");
  };
}
