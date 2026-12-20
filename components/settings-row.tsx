"use client";

/**
 * The two shapes every settings panel is built from.
 *
 * Their own module rather than workspace-shell's, because the shortcuts panel
 * (components/shortcuts-settings.tsx) is a settings panel too and importing
 * them from the shell would be a cycle — the shell renders that panel. One
 * copy is what keeps the two looking like one screen.
 */
import { createContext, useContext, useId, type ReactNode } from "react";

/**
 * The id of the row's title, for a control inside the row that has no name of
 * its own — a switch is drawn beside its setting's name, not with one — to be
 * named by it (and so to have a tooltip; components/tooltip-layer.tsx).
 */
const RowTitleContext = createContext<string | undefined>(undefined);

export function useSettingRowTitleId(): string | undefined {
  return useContext(RowTitleContext);
}

// One setting in the dialog. On a phone this is the shape a native settings
// screen uses: the name on its own line at reading size, the explanation under
// it in the full width, the control to the right — or, when the control is a
// wide one (a dropdown, a slider), on its own line below, where it has room.
// Squeezing all of that onto one row is what made "Commit interval / How long
// after you stop typing…" wrap a word at a time. From md up the dialog is a
// small card and the compact one-row form is still what fits, so that is what
// it goes back to.
export function SettingRow({
  title,
  description,
  /** Control on its own full-width line on phones — for the wide ones. */
  block = false,
  /**
   * Control under the text at every width, taking the whole row.
   *
   * `block` still puts the control beside the text from `md` up, and holds it
   * at its natural width there (`md:shrink-0`). That is right for a dropdown
   * or a slider and wrong for anything that is as wide as the row — a list of
   * draggable rows, say: the control refuses to give ground, so the title
   * beside it is squeezed to one character per line.
   */
  stack = false,
  /** Rendered full width under the control, inside the row: the font previews. */
  footer,
  className = "",
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  block?: boolean;
  stack?: boolean;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <RowTitleContext.Provider value={titleId}>
    <div
      className={`border-b border-zinc-100 px-2 py-3 last:border-0 md:border-0 md:py-2.5 dark:border-zinc-800/70 ${className}`}
    >
      <div
        className={
          stack
            ? "flex min-w-0 flex-col gap-2"
            : `gap-3 ${
                block
                  ? "flex flex-col md:flex-row md:items-center md:justify-between"
                  : "flex items-center justify-between"
              }`
        }
      >
        <div className="min-w-0">
          {/* The same size at every width. A desktop used to shrink all of
              this — `md:text-xs` on the title, `md:text-[11px]` under it — on
              the theory that a pointer reads closer than a thumb, and the
              result was a settings screen nobody could read. */}
          <div id={titleId} className="text-sm text-ink-label">{title}</div>
          {description && (
            <p className="mt-0.5 text-xs text-ink-faint">
              {description}
            </p>
          )}
        </div>
        <div
          className={
            stack
              ? "w-full min-w-0"
              : block
                ? // The control fills the row on a phone whatever it is — a bare
                  // <select>, or a picker that wraps its trigger in a div.
                  "w-full [&>*]:w-full [&>select]:w-full md:w-auto md:shrink-0 md:[&>*]:w-auto md:[&>select]:w-auto"
                : "shrink-0"
          }
        >
          {children}
        </div>
      </div>
      {footer && <div className="mt-2 md:mt-1.5">{footer}</div>}
    </div>
    </RowTitleContext.Provider>
  );
}

// A heading over a run of related settings, as a phone's settings screen groups
// them. Muted and small at both sizes — it labels the rows below, it isn't one.
export function SettingSection({ label, icon }: { label: string; icon?: ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 px-2 pb-1 pt-5 text-xs font-medium uppercase tracking-wide text-ink-faint md:pt-4">
      {icon}
      {label}
    </p>
  );
}
