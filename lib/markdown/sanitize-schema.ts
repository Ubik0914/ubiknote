// Sanitization schema for rendered notes (MarkdownView). rehype-raw turns raw
// HTML embedded in Markdown into real DOM, so without sanitization any note
// can carry <script>, onerror= handlers, javascript: URLs, … — a stored XSS
// for everyone who opens the note (issue #221). rehype-sanitize with this
// schema runs right after rehype-raw and BEFORE every feature's rehype plugin
// (KaTeX, highlight, …), so user-supplied markup is filtered while the DOM
// those trusted plugins generate afterwards is untouched.
//
// This is the base: GitHub's default plus what the core pipeline needs —
// `checked` on task-list checkboxes (the default schema only keeps `disabled`
// and `type=checkbox`, silently unchecking done items). A Markdown feature
// that needs more declares it next to itself (`sanitize` in
// lib/markdown/registry.tsx — remark-math's classes, for one), and
// composeMarkdown() folds those in. The sanitizer itself always runs.

import { defaultSchema } from "rehype-sanitize";

export type SanitizeSchema = typeof defaultSchema;

export const baseSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    input: [
      ["disabled", true],
      ["type", "checkbox"],
      ["checked", true],
    ],
  },
};
