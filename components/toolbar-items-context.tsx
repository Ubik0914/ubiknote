"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * One arrangeable button, as data rather than as markup.
 *
 * It is data because the same button is drawn by two rows in two shapes — in
 * the sidebar's top row and in the note's floating pill — and because the
 * reader can move it from one to the other (Settings → Appearance). The shell
 * owns every one of them, since the shell owns what they do; each row draws
 * the ones its own layout names, in its own style.
 */
export type ToolbarItem = {
  id: string;
  icon: ReactNode;
  label: string;
  onSelect: () => void;
  /**
   * A view or a destination: whether it is the one on screen. Present only for
   * those, which is also what says the button will not fold into a "⋯" — a tab
   * inside a dropdown is not a tab.
   */
  pressed?: boolean;
  /** Behind the beta switch; drawn with a dot so it reads as provisional. */
  beta?: boolean;
  /** A keyboard hint for the title, e.g. "⌘N". */
  hint?: string | null;
  /** Greyed and unpressable — there is nothing for it to do just now. */
  disabled?: boolean;
  /**
   * Written beside the icon. Only the note's read-only badge uses it: the one
   * entry that says a state rather than offering an action, and which is
   * nothing without its words.
   */
  text?: string;
  /**
   * What the button means, where plain is wrong:
   *
   * - `primary` — the one that commits. Filled, the way the Save that creates
   *   a note has always been.
   * - `danger` — the one that throws work away.
   * - `on` — a toggle that is currently engaged, tinted rather than filled.
   *   Distinct from `pressed`, which is a view being the one on screen.
   */
  tone?: "primary" | "danger" | "on";
};

/**
 * The buttons the shell is currently able to offer either row.
 *
 * Separate from the header slot, which is memoised to a stable identity
 * because note-view keeps effects on it. This one is rebuilt every render — a
 * button's label and what it does both depend on the shell's live state — and
 * is only ever read while rendering, which is the whole reason it is not in
 * there with the rest.
 */
export const ToolbarItemsContext = createContext<ToolbarItem[]>([]);

export function useToolbarItems(): ToolbarItem[] {
  return useContext(ToolbarItemsContext);
}
