"use client";

// Writing one protocol: the text first (Markdown, with a preview), the few
// settings beside it. Every field is checked as it is typed with the same
// rules the service applies on save (lib/protocols/model.ts), and a protocol
// whose order against another would be undecided says so before it is saved.

import { useEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/components/i18n";
import { MarkdownView } from "@/components/markdown-view";
import { fieldErrorText } from "@/components/protocols/protocol-bits";
import {
  BUILTIN_PROTOCOL_TYPES,
  checkFields,
  DEFAULT_PRIORITY,
  MAX_PRIORITY,
  MIN_PRIORITY,
  normalizeScope,
  PROTOCOL_STATUSES,
  WORKSPACE_SCOPE,
  type Protocol,
  type ProtocolInput,
} from "@/lib/protocols/model";
import type { MessageKey } from "@/lib/i18n/messages";

export type EditorValues = {
  name: string;
  description: string;
  type: string;
  scope: string;
  priority: string;
  status: Protocol["status"];
  content: string;
};

export function valuesOf(p: Protocol | null): EditorValues {
  return p
    ? { name: p.name, description: p.description, type: p.type, scope: p.scope, priority: String(p.priority), status: p.status, content: p.content }
    : { name: "", description: "", type: "core", scope: WORKSPACE_SCOPE, priority: String(DEFAULT_PRIORITY), status: "draft", content: "" };
}

export function inputOf(v: EditorValues): ProtocolInput {
  const n = Number(v.priority);
  return {
    name: v.name,
    description: v.description,
    type: v.type.trim(),
    scope: v.scope,
    priority: v.priority.trim() !== "" && Number.isFinite(n) ? n : v.priority,
    status: v.status,
    content: v.content,
  };
}

/** Only the fields that differ from `base`: what an update sends. */
export function changesOf(base: Protocol, v: EditorValues): ProtocolInput {
  const all = inputOf(v);
  const now = valuesOf(base);
  const out: ProtocolInput = {};
  for (const key of Object.keys(all) as (keyof EditorValues)[]) {
    if (v[key] !== now[key]) (out as Record<string, unknown>)[key] = (all as Record<string, unknown>)[key];
  }
  return out;
}

const field = "w-full rounded-lg border border-line bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-[var(--wsd-accent)]";
const label = "mb-1 block text-xs font-medium text-ink-muted";

export function ProtocolEditor({
  initial,
  others,
  folders,
  saving,
  error,
  onSave,
  onCancel,
}: {
  /** The protocol being edited, or null for a new one. */
  initial: Protocol | null;
  /** Every other protocol, to find the ones this one's order is undecided against. */
  others: readonly Protocol[];
  /** The workspace's folders, offered for the scope. */
  folders: readonly string[];
  saving: boolean;
  /** A save's failure, already in words; the fields stay as typed. */
  error: React.ReactNode;
  onSave: (values: EditorValues) => void;
  onCancel: (dirty: boolean) => void;
}) {
  const t = useT();
  const [values, setValues] = useState<EditorValues>(() => valuesOf(initial));
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [submitted, setSubmitted] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const builtin = (BUILTIN_PROTOCOL_TYPES as readonly string[]).includes(values.type);
  const [customType, setCustomType] = useState(!builtin);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const set = <K extends keyof EditorValues>(key: K, value: EditorValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setTouched((s) => (s.has(key) ? s : new Set(s).add(key)));
  };

  const errors = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of checkFields(inputOf(values), true).errors) {
      map.set(e.field, fieldErrorText(t, e.field) ?? e.message);
    }
    return map;
  }, [values, t]);
  const shown = (key: string) => (submitted || touched.has(key) ? errors.get(key) : undefined);

  // Which active protocols this one would share an undecided order with.
  const twins = useMemo(() => {
    if (values.status !== "active") return [];
    const scope = normalizeScope(values.scope);
    const priority = Number(values.priority);
    return others
      .filter((o) => o.id !== initial?.id && o.status === "active" && o.scope === scope && o.priority === priority)
      .map((o) => o.name);
  }, [others, values.scope, values.priority, values.status, initial?.id]);

  const dirty = JSON.stringify(values) !== JSON.stringify(valuesOf(initial));

  const submit = () => {
    setSubmitted(true);
    if (errors.size > 0 || saving) return;
    onSave(values);
  };

  const errorText = (key: string) => {
    const msg = shown(key);
    return msg ? (
      <p id={`protocol-${key}-error`} className="mt-1 text-xs text-red-600 dark:text-red-400">
        {msg}
      </p>
    ) : null;
  };
  const describedBy = (key: string, hint?: boolean) =>
    [shown(key) ? `protocol-${key}-error` : "", hint ? `protocol-${key}-hint` : ""].filter(Boolean).join(" ") || undefined;

  return (
    <form
      className="mt-4 flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          submit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onCancel(dirty);
        }
      }}
      aria-busy={saving || undefined}
    >
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <label htmlFor="protocol-name" className={label}>
              {t("protocols.field.name")}
            </label>
            <input
              id="protocol-name"
              ref={nameRef}
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={120}
              aria-invalid={Boolean(shown("name")) || undefined}
              aria-describedby={describedBy("name")}
              className={`${field} text-base font-medium`}
            />
            {errorText("name")}
          </div>
          <div>
            <label htmlFor="protocol-description" className={label}>
              {t("protocols.field.description")}
            </label>
            <input
              id="protocol-description"
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              aria-invalid={Boolean(shown("description")) || undefined}
              aria-describedby={describedBy("description")}
              className={field}
            />
            {errorText("description")}
          </div>

          <div>
            <div className="mb-1 flex items-center gap-2">
              <span id="protocol-content-label" className="text-xs font-medium text-ink-muted">
                {t("protocols.field.content")}
              </span>
              <div role="tablist" aria-labelledby="protocol-content-label" className="ml-auto flex rounded-lg border border-line p-0.5 text-xs">
                {(["write", "preview"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    onClick={() => setTab(k)}
                    className={`rounded-md px-2.5 py-1 ${tab === k ? "bg-fill text-ink" : "text-ink-muted hover:text-ink"}`}
                  >
                    {t(`protocols.${k}` as MessageKey)}
                  </button>
                ))}
              </div>
            </div>
            {tab === "write" ? (
              <textarea
                id="protocol-content"
                aria-labelledby="protocol-content-label"
                value={values.content}
                onChange={(e) => set("content", e.target.value)}
                spellCheck={false}
                aria-invalid={Boolean(shown("content")) || undefined}
                aria-describedby={describedBy("content")}
                className={`${field} min-h-[18rem] resize-y font-mono text-[13px] leading-relaxed`}
              />
            ) : (
              <div className="min-h-[18rem] rounded-lg border border-line-subtle px-4 py-3">
                {values.content.trim() ? (
                  <MarkdownView content={values.content} />
                ) : (
                  <p className="text-sm text-ink-faint">{t("protocols.previewEmpty")}</p>
                )}
              </div>
            )}
            {errorText("content")}
          </div>
        </div>

        <aside className="flex flex-col gap-4 md:pt-0">
          <div>
            <label htmlFor="protocol-type" className={label}>
              {t("protocols.field.type")}
            </label>
            <select
              id="protocol-type"
              value={customType ? "" : values.type}
              onChange={(e) => {
                if (e.target.value === "") {
                  setCustomType(true);
                  set("type", "");
                } else {
                  setCustomType(false);
                  set("type", e.target.value);
                }
              }}
              className={field}
            >
              {BUILTIN_PROTOCOL_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`protocols.type.${x}` as MessageKey)}
                </option>
              ))}
              <option value="">{t("protocols.type.other")}</option>
            </select>
            {customType && (
              <input
                aria-label={t("protocols.field.customType")}
                placeholder={t("protocols.field.customType")}
                value={values.type}
                onChange={(e) => set("type", e.target.value.toLowerCase())}
                aria-invalid={Boolean(shown("type")) || undefined}
                aria-describedby={describedBy("type")}
                className={`${field} mt-2 font-mono`}
              />
            )}
            {errorText("type")}
          </div>
          <div>
            <label htmlFor="protocol-scope" className={label}>
              {t("protocols.field.scope")}
            </label>
            <input
              id="protocol-scope"
              list="protocol-scope-folders"
              value={values.scope}
              onChange={(e) => set("scope", e.target.value)}
              aria-invalid={Boolean(shown("scope")) || undefined}
              aria-describedby={describedBy("scope", true)}
              className={`${field} font-mono`}
            />
            <datalist id="protocol-scope-folders">
              <option value={WORKSPACE_SCOPE} />
              {folders.map((f) => (
                <option key={f} value={`${f}/`} />
              ))}
            </datalist>
            <p id="protocol-scope-hint" className="mt-1 text-xs text-ink-faint">
              {t("protocols.field.scopeHint")}
            </p>
            {errorText("scope")}
          </div>
          <div>
            <label htmlFor="protocol-priority" className={label}>
              {t("protocols.field.priority")}
            </label>
            <input
              id="protocol-priority"
              type="number"
              inputMode="numeric"
              min={MIN_PRIORITY}
              max={MAX_PRIORITY}
              step={1}
              value={values.priority}
              onChange={(e) => set("priority", e.target.value)}
              aria-invalid={Boolean(shown("priority")) || undefined}
              aria-describedby={describedBy("priority", true)}
              className={`${field} tabular-nums`}
            />
            <p id="protocol-priority-hint" className="mt-1 text-xs text-ink-faint">
              {t("protocols.field.priorityHint")}
            </p>
            {errorText("priority")}
          </div>
          <div>
            <label htmlFor="protocol-status" className={label}>
              {t("protocols.field.status")}
            </label>
            <select
              id="protocol-status"
              value={values.status}
              onChange={(e) => set("status", e.target.value as Protocol["status"])}
              className={field}
            >
              {PROTOCOL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`protocols.status.${s}` as MessageKey)}
                </option>
              ))}
            </select>
          </div>
        </aside>
      </div>

      {twins.length > 0 && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          {t("protocols.conflict", { names: twins.join(", ") })}
        </p>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onCancel(dirty)}
          className="rounded-lg px-3 py-2 text-sm text-ink-muted hover:bg-fill-soft hover:text-ink"
        >
          {t("protocols.cancel")}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[var(--wsd-accent)] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-60"
        >
          {saving ? t("protocols.saving") : t("protocols.save")}
        </button>
      </div>
    </form>
  );
}
