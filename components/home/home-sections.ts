// The home's sections and their names. Their own module so the settings
// panel can list them without loading the dashboard.

import type { MessageKey } from "@/lib/i18n/messages";

/** Every section, in its default order. */
export const HOME_SECTIONS = [
  "capture",
  "stats",
  "recent",
  "pinned",
  "inbox",
  "updated",
  "activity",
  "random",
  "stale",
  "related",
  "categories",
] as const;
export type SectionId = (typeof HOME_SECTIONS)[number];

export const isSectionId = (id: string): id is SectionId =>
  (HOME_SECTIONS as readonly string[]).includes(id);

export const SECTION_TITLE: Record<SectionId, MessageKey> = {
  capture: "home.section.capture",
  stats: "home.section.stats",
  recent: "home.section.recent",
  pinned: "home.section.pinned",
  inbox: "home.section.inbox",
  updated: "home.section.updated",
  activity: "home.section.activity",
  random: "home.section.random",
  stale: "home.section.stale",
  related: "home.section.related",
  categories: "home.section.categories",
};
