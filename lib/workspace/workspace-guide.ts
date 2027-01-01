// The guide an AI reads before it writes here: which frontmatter keys there
// are, which kinds of note, which notation is drawn, and which tool does what.
//
// It is put together from what the app itself uses — the property list, the
// settings schema, the notes' own frontmatter — and never kept as a file. A
// written guide would go out of date with the first feature added after it,
// and an AI has no way to tell. The notation below is the one part that is
// prose; workspace-guide.test.tsx fails when a renderer feature is missing
// from it.
//
// Facts only. How notes are named and where they go is the owner's to say, in
// the Workspace Protocol (lib/protocols/), which the guide points to.

import type { AppSettings } from "@/lib/axisnote/settings-schema";
import { BRAND } from "@/lib/branding";
import { BASE_VIEWS } from "@/lib/database/base";
import { DEFAULT_PROPERTY_KEYS, type PropertyKeySpec } from "@/lib/markdown/meta-keys";
import { CALLOUT_TYPES } from "@/lib/markdown/rehype-callouts";
import type { NoteType } from "@/lib/workspace/note-types";
import { TEMPLATE_DIR } from "@/lib/workspace/templates";

/** What the app does with each key it reads itself. */
export const PROPERTY_USES: Record<string, string> = {
  title: "Shown instead of the file name.",
  tags: "Found by search and find_notes. `#tag` in the body counts too.",
  aliases: "Other names a `[[link]]` may use for this note.",
  type: "The kind of note. Notes of one type are listed together as a table, with their other keys as columns.",
  status: "The note's state. find_notes filters by it.",
  icon: "One emoji, shown beside the title and in the file tree.",
  color: "The note's colour on the notes board. Any other value is ignored.",
};

/** One piece of notation, and the renderer feature (lib/markdown/registry.tsx) that draws it. */
export type GuideSyntax = {
  /** The feature's id; null for what is drawn whatever is switched off. */
  feature: string | null;
  write: string;
  result: string;
  /** Drawn only where beta features are on. */
  beta?: boolean;
};

export const GUIDE_SYNTAX: readonly GuideSyntax[] = [
  { feature: null, write: "`[[Note]]`, `[[Note|label]]`, `[[Note#Heading]]`", result: "a link to a note" },
  { feature: null, write: "`![[image.png]]`", result: "an image in the workspace (save_image puts one there)" },
  { feature: "note-embeds", write: "`![[Note]]`, `![[Note#Heading]]` alone on a line", result: "that note, or that section, drawn in place" },
  { feature: "block-refs", write: "` ^name` at the end of a paragraph, then `[[Note#^name]]`", result: "a link to that paragraph" },
  { feature: "callouts", write: "`> [!tip] Title`, then `> ` lines (`[!tip]-` starts folded)", result: `a coloured box. Types: ${CALLOUT_TYPES.join(", ")}` },
  { feature: "gfm", write: "`- [ ]` / `- [x]`, tables, `~~text~~`, `[^1]`", result: "tasks, tables, strikethrough, footnotes" },
  { feature: "mark", write: "`==text==`", result: "highlighted text" },
  { feature: "math", write: "`$…$`, `$$…$$`", result: "a formula (KaTeX)" },
  { feature: "breaks", write: "a single newline", result: "a line break, not a space" },
  { feature: "mermaid", write: "a ```mermaid block", result: "a diagram" },
  { feature: "drawio", write: "a ```drawio block holding draw.io XML", result: "a draw.io diagram" },
  { feature: "link-cards", write: "a ```embed or ```bookmark block holding one URL", result: "the embedded post or video, or a link card" },
  { feature: "html", write: "a ```html block", result: "the page it holds, run in an isolated frame" },
  {
    feature: "database",
    write: "a ```base block with lines such as `from: Books`, `type: book`, `view: board`, `group: status`",
    result: `the matching notes as an editable view. Views: ${BASE_VIEWS.join(", ")}`,
    beta: true,
  },
  { feature: "dataview", write: "a ```dataview block, e.g. `TABLE status FROM \"Projects\" WHERE status = \"active\"`", result: "the query's result", beta: true },
];

/** Which tool to reach for. Names are checked against the tool list in the test. */
export const GUIDE_TOOLS: readonly { goal: string; tools: readonly string[] }[] = [
  { goal: "Find notes by their words", tools: ["search_notes"] },
  { goal: "Find notes by tag, type, status or folder", tools: ["find_notes"] },
  { goal: "Add to the end of a note", tools: ["append_note"] },
  { goal: "Change only the frontmatter: one note, or tags/type/status on several", tools: ["set_note_meta", "set_meta"] },
  { goal: "Rewrite part of a note: read it, then write it with its version", tools: ["read_note", "write_note"] },
  { goal: "Change several notes in one commit", tools: ["edit_notes"] },
  { goal: "Rename or move a note", tools: ["move_note"] },
  { goal: "Tick a task", tools: ["list_tasks", "complete_task"] },
  { goal: "Save a web page or an image", tools: ["fetch_page", "save_image"] },
  { goal: "Take back a change", tools: ["note_history", "undo_change"] },
];

/** A type as the guide shows it: how the workspace's notes of that kind look. */
export type GuideType = Pick<NoteType, "name" | "columns" | "folder" | "template"> & {
  count: number;
  /** The `status` values its notes carry, most used first. */
  statuses: string[];
};

export type GuideInput = {
  settings: AppSettings;
  types: readonly GuideType[];
  tags: readonly { tag: string; count: number }[];
  /** Every template, by path, with its `type` when it has one. */
  templates: readonly { path: string; type: string | null }[];
  /** Notes that were not read, when the workspace has more than one call reads. */
  unread: number;
};

const MAX_TYPES = 30;
const MAX_TAGS = 40;
const MAX_TEMPLATES = 50;

/** One line of text that came from a note or a setting, safe inside a table cell. */
function cell(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${cells.map(cell).join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}

function more(total: number, max: number): string {
  return total > max ? `\n\n… and ${total - max} more.` : "";
}

function valueOf(spec: PropertyKeySpec): string {
  if (spec.kind === "choice") return `one of: ${spec.choices.join(", ")}`;
  return spec.kind === "list" ? "list, e.g. [a, b]" : "one line of text";
}

function properties(keys: readonly PropertyKeySpec[]): string {
  // The app reads its own keys whether or not the workspace lists them, so
  // they always come first; a key the workspace redefined shows its version.
  const own = DEFAULT_PROPERTY_KEYS.map((d) => keys.find((k) => k.key === d.key) ?? d);
  const added = keys.filter((k) => !DEFAULT_PROPERTY_KEYS.some((d) => d.key === k.key));
  return table(
    ["Key", "Value", "Use"],
    [
      ...own.map((k) => [`\`${k.key}\``, valueOf(k), PROPERTY_USES[k.key] ?? ""]),
      ...added.map((k) => [`\`${k.key}\``, valueOf(k), "Added by this workspace."]),
    ],
  );
}

function folders(s: AppSettings): string {
  const lines = [
    `- New notes: ${s.noteFolder ? `\`${s.noteFolder}/\`` : "no fixed folder"}`,
    `- Quick captures: ${s.captureFolder ? `\`${s.captureFolder}/\`` : "no fixed folder"}`,
    `- Imported web pages: ${s.importFolder ? `\`${s.importFolder}/\`` : "no fixed folder"}`,
    `- Archived notes: \`${s.archiveFolder}/\``,
  ];
  if (s.dailyNotePath) {
    lines.push(
      `- Daily note: \`${s.dailyNotePath}\`` +
        (s.dailyNoteTemplate ? `, from the template \`${s.dailyNoteTemplate}\`` : ""),
    );
  }
  return lines.join("\n");
}

/** The notation this workspace draws, without the features it switched off. */
export function syntaxFor(settings: AppSettings): GuideSyntax[] {
  const off = new Set(settings.disabledMarkdownFeatures);
  if (settings.htmlBlocks === "text") off.add("html");
  return GUIDE_SYNTAX.filter(
    (s) => (s.feature === null || !off.has(s.feature)) && (!s.beta || settings.betaFeatures),
  );
}

export function workspaceGuide({ settings, types, tags, templates, unread }: GuideInput): string {
  const parts = [
    `# ${BRAND.name} workspace guide`,
    "What this workspace supports and how its notes are set up, generated from its current settings and notes. " +
      "The owner's rules (naming, where a note goes, what not to write) are separate: get_workspace_protocol.",
    "## Frontmatter properties",
    properties(settings.propertyKeys),
    "Any other key is kept as written. Prefer the keys above, and the ones listed for the note's type below, over a new spelling of the same thing.",
    "## Note types",
    types.length === 0
      ? "No note has a `type` yet."
      : table(
          ["type", "Notes", "Keys its notes use", "status values", "Folder", "Template"],
          types.slice(0, MAX_TYPES).map((t) => [
            t.name,
            String(t.count),
            t.columns.join(", ") || "—",
            t.statuses.join(", ") || "—",
            t.count === 0 ? "—" : t.folder ? `${t.folder}/` : "(root)",
            t.template ?? "—",
          ]),
        ) + more(types.length, MAX_TYPES),
    "## Tags in use",
    tags.length === 0
      ? "None yet."
      : tags
          .slice(0, MAX_TAGS)
          .map((t) => `${cell(t.tag)} (${t.count})`)
          .join(", ") + more(tags.length, MAX_TAGS),
    "## Templates",
    templates.length === 0
      ? `None. A note written to \`${TEMPLATE_DIR}/<name>.md\` becomes one.`
      : `${templates
          .slice(0, MAX_TEMPLATES)
          .map((t) => `- \`${cell(t.path)}\`${t.type ? ` (type: ${cell(t.type)})` : ""}`)
          .join("\n")}${more(templates.length, MAX_TEMPLATES)}\n\n` +
        "To start a note from one, read it with read_note and write the result yourself. " +
        "Fill in `{{date}}`, `{{time}}`, `{{datetime}}` and `{{folder}}`: only the app's own menu does that for you.",
    "## Folders",
    folders(settings),
    "## Notation",
    // A list rather than a table: a cell would have to write the `|` of
    // `[[Note|label]]` as `\|`, and that is what would be copied into a note.
    `Standard Markdown, plus:\n\n${syntaxFor(settings)
      .map((s) => `- ${s.write} → ${s.result}`)
      .join("\n")}`,
    "## Which tool to use",
    table(
      ["To", "Use"],
      GUIDE_TOOLS.map((t) => [t.goal, t.tools.join(", ")]),
    ),
  ];
  if (unread > 0) {
    parts.push(
      `(${unread} notes were not read, so types and tags may be incomplete. list_meta with refresh: true reads more of them.)`,
    );
  }
  return `${parts.join("\n\n")}\n`;
}
