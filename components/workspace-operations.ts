// The contract between the shell and anything that mutates the workspace.
//
// The shell owns `performOperation`: it shows the spinner, refreshes the tree
// when the mutation lands, and turns a failure into a toast. The file tree and
// the repositories tree call it. Both sides need the same vocabulary for that
// call, and both used to reach into `components/workspace-shell.tsx` for it —
// which is how a 2,500-line file tree came to depend on the 2,700-line shell
// module. Each also kept its own hand-written copy of the callback's shape;
// `PerformOperation` below is now the single one (#468).

import type { ToastAction } from "@/components/toast";

/** Extra feedback attached to a tree/file operation (see `performOperation`). */
export type OperationOptions = {
  /**
   * Success toast message shown once the operation and refresh complete.
   *
   * Required: every create, update or delete reports how it went — a failure
   * as an error toast, which `performOperation` raises itself, and a success
   * as this. An operation that finished silently left the person checking the
   * tree to find out whether anything had happened.
   *
   * `null` only for an operation whose outcome is not one sentence known in
   * advance — an upload of several files where some can fail — and which
   * raises its own result toasts from inside `fn` instead.
   */
  success: string | null;
  /** Optional toast action (e.g. Undo) rendered next to the success message. */
  successAction?: ToastAction;
};

/**
 * The shape the shell exposes to whatever performs a workspace mutation:
 * a label for the spinner, the work itself (which may update that label as it
 * goes), and optional follow-up feedback.
 */
export type PerformOperation = (
  message: string,
  fn: (setMessage: (m: string) => void) => Promise<void>,
  opts: OperationOptions,
) => void;

/**
 * Thrown by an operation fn that already presented its own follow-up UI
 * (e.g. an overwrite-confirmation dialog after a 409): `performOperation` ends
 * the operation without showing the generic error toast.
 */
export class HandledOperationError extends Error {
  constructor() {
    super("Operation handled by caller");
    this.name = "HandledOperationError";
  }
}
