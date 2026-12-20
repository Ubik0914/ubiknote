/**
 * Task extraction — treats GFM task-list items (`- [ ]` / `- [x]`) found in
 * Markdown notes as the workspace's TODO items. The note is the single source of
 * truth: we only ever read these lines here; toggling a task is a normal
 * Markdown edit to the owning note (lib/markdown/task-toggle.ts).
 */

export type WorkspaceTask = {
  /** Repo-relative path of the note the task lives in. */
  path: string;
  /** 1-based line number of the task within the note. */
  line: number;
  /** `true` for `- [x]`, `false` for `- [ ]`. */
  checked: boolean;
  /** The task text after the checkbox, trimmed. */
  text: string;
};

// A GFM task-list item: optional indentation, a bullet (-, * or +), the
// checkbox, then the text. The checkbox char is a space (open) or x/X (done).
const TASK_LINE = /^\s*[-*+]\s+\[([ xX])\]\s+(.*\S)\s*$/;

/** Extracts every task-list item from a single note's contents. */
export function parseTasks(path: string, content: string): WorkspaceTask[] {
  const tasks: WorkspaceTask[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const match = TASK_LINE.exec(lines[i]);
    if (!match) continue;
    tasks.push({
      path,
      line: i + 1,
      checked: match[1] !== " ",
      text: match[2].trim(),
    });
  }
  return tasks;
}

// Ticking a task is one implementation, shared with the read view's boxes.
export { toggleTaskLine } from "@/lib/markdown/task-toggle";
