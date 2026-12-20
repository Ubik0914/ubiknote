"use client";

import { createContext, useContext, useMemo } from "react";

import {
  translate,
  type Language,
  type Locale,
  type MessageKey,
} from "@/lib/i18n/locale";

export type Translate = (
  key: MessageKey,
  vars?: Record<string, string | number>,
) => string;

const I18nContext = createContext<{ locale: Locale; t: Translate } | null>(null);

/**
 * Puts the resolved locale in reach of everything under the workspace shell.
 * Outside it — the docs site, the login page — there is no provider and `useT`
 * falls back to English, which is what those pages are written in anyway.
 */
export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const value = useMemo(
    () => ({
      locale,
      t: ((key, vars) => translate(locale, key, vars)) as Translate,
    }),
    [locale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** The translator for the current locale. */
export function useT(): Translate {
  return useContext(I18nContext)?.t ?? ((key, vars) => translate("en", key, vars));
}

/** The locale itself, for the rare caller that needs to branch on it. */
export function useLocale(): Locale {
  return useContext(I18nContext)?.locale ?? "en";
}

export type { Language, Locale, MessageKey };
