"use client";

import { useCallback, useState } from "react";

import { useT } from "@/components/i18n";
import { ModalOverlay } from "@/components/modal";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  DEFAULT_PRINT_OPTIONS,
  PRINT_MARGINS,
  PRINT_ORIENTATIONS,
  PRINT_PAGE_BREAKS,
  PRINT_PAPERS,
  parsePrintOptions,
  type PrintOptions,
} from "@/lib/workspace/print-css";
import { storageKey } from "@/lib/branding";

/**
 * What to ask before handing the note to the browser's print dialog.
 *
 * The browser asks about paper and orientation itself — but a page cannot read
 * those answers, so anything that has to be decided in CSS has to be decided
 * before the dialog opens. Page breaks at headings are the reason this screen
 * exists; paper and orientation are here because `@page size` overrides the
 * dialog's own and leaving them out would make its answer a lie.
 *
 * The choice is kept on this device (localStorage), not in the workspace's
 * settings: it is a property of the printer in front of you, not of the notes.
 * Which also means the dialog opens on what you picked last time, so the
 * common case is one extra press.
 */

const STORAGE_KEY = storageKey("print");

export function readPrintOptions(): PrintOptions {
  if (typeof window === "undefined") return DEFAULT_PRINT_OPTIONS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return parsePrintOptions(raw ? JSON.parse(raw) : null);
  } catch {
    // Unparseable or blocked storage: the defaults print just as well.
    return DEFAULT_PRINT_OPTIONS;
  }
}

function writePrintOptions(options: PrintOptions): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    // Private mode: the choice just won't survive the tab.
  }
}

const SELECT_CLASS =
  "w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft outline-none focus:border-blue-400";

/**
 * Label above its control rather than beside it: the modal is a fixed 320px
 * (components/modal.tsx), where a settings-style row would squeeze four
 * dropdowns into half of that.
 */
function Row<T extends string>({
  label,
  value,
  values,
  labelKey,
  onChange,
}: {
  label: string;
  value: T;
  values: readonly T[];
  labelKey: (value: T) => MessageKey;
  onChange: (value: T) => void;
}) {
  const t = useT();
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-ink-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={SELECT_CLASS}
      >
        {values.map((v) => (
          <option key={v} value={v}>
            {t(labelKey(v))}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PrintOptionsDialog({
  onClose,
  onPrint,
}: {
  onClose: () => void;
  /** Called with the chosen options once they have been remembered. */
  onPrint: (options: PrintOptions) => void;
}) {
  const t = useT();
  const [options, setOptions] = useState<PrintOptions>(readPrintOptions);
  const set = <K extends keyof PrintOptions>(key: K) => (value: PrintOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));

  const submit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      writePrintOptions(options);
      onPrint(options);
    },
    [options, onPrint],
  );

  return (
    <ModalOverlay onClose={onClose} label={t("print.title")}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            {t("print.title")}
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            {t("print.description")}
          </p>
        </div>

        <Row
          label={t("print.pageBreak")}
          value={options.pageBreak}
          values={PRINT_PAGE_BREAKS}
          labelKey={(v) => `print.pageBreak.${v}` as MessageKey}
          onChange={set("pageBreak")}
        />
        <Row
          label={t("print.orientation")}
          value={options.orientation}
          values={PRINT_ORIENTATIONS}
          labelKey={(v) => `print.orientation.${v}` as MessageKey}
          onChange={set("orientation")}
        />
        <Row
          label={t("print.paper")}
          value={options.paper}
          values={PRINT_PAPERS}
          labelKey={(v) => `print.paper.${v}` as MessageKey}
          onChange={set("paper")}
        />
        <Row
          label={t("print.margin")}
          value={options.margin}
          values={PRINT_MARGINS}
          labelKey={(v) => `print.margin.${v}` as MessageKey}
          onChange={set("margin")}
        />

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-3 py-2 text-sm text-ink-detail hover:bg-fill"
          >
            {t("note.cancel")}
          </button>
          <button
            type="submit"
            className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
          >
            {t("print.submit")}
          </button>
        </div>
      </form>
    </ModalOverlay>
  );
}
