// UI language.
//
// Deliberately not a library. The app has one translated language beside its
// source language, a few hundred strings, and no plural or date formatting to
// speak of — an i18n framework would be more configuration than the thing it
// configures. What is here is a flat key → string map per locale, `en` being
// the source of truth (its keys are the type) and every other locale a partial
// override, so a string that has not been translated yet renders in English
// rather than as a missing-key marker.

import { MESSAGES, type MessageKey } from "@/lib/i18n/messages";

/** Languages the UI can be set to. `auto` follows the browser. */
export const VALID_LANGUAGES = ["auto", "en", "ja"] as const;
export type Language = (typeof VALID_LANGUAGES)[number];

/** A language actually rendered in — `auto` has been resolved away. */
export type Locale = Exclude<Language, "auto">;

export function isLanguage(value: unknown): value is Language {
  return (VALID_LANGUAGES as readonly unknown[]).includes(value);
}

/**
 * The locale a setting means right now. `auto` reads the browser's languages
 * in order and takes the first one the UI actually speaks, so a `ja-JP` or
 * plain `ja` browser lands on Japanese and everything else on English.
 */
export function resolveLocale(
  language: Language,
  browserLanguages: readonly string[] = [],
): Locale {
  if (language !== "auto") return language;
  for (const tag of browserLanguages) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "ja") return "ja";
    if (base === "en") return "en";
  }
  return "en";
}

/** The browser's language preferences, or nothing on the server. */
/** The language tags of an `Accept-Language` header, most wanted first. */
export function acceptLanguageTags(header: string | null | undefined): string[] {
  return (header ?? "")
    .split(",")
    .map((part) => part.split(";")[0].trim())
    .filter(Boolean);
}

export function browserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

/**
 * Looks up `key`, falling back to English when the locale has no translation
 * for it. `vars` fills `{name}`-style placeholders; a placeholder with no
 * matching var is left alone, so a typo shows up as itself rather than as an
 * empty gap in a sentence.
 */
export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const message = MESSAGES[locale]?.[key] ?? MESSAGES.en[key];
  if (!vars) return message;
  return message.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export type { MessageKey };
