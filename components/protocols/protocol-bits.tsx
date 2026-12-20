"use client";

// Small pieces the protocol screens share: labels for a type, a status and a
// scope, the date format, and the localised text for an issue or a field
// error. The data's own words (codes, field names) are never shown as is.

import type { MessageKey } from "@/lib/i18n/messages";
import { BUILTIN_PROTOCOL_TYPES, WORKSPACE_SCOPE, type ProtocolIssue, type Protocol, type ProtocolStatus } from "@/lib/protocols/model";
import type { Translate } from "@/components/i18n";

type T = Translate;

export function typeLabel(t: T, type: string): string {
  return (BUILTIN_PROTOCOL_TYPES as readonly string[]).includes(type)
    ? t(`protocols.type.${type}` as MessageKey)
    : type;
}

export function scopeLabel(t: T, scope: string): string {
  return scope === WORKSPACE_SCOPE ? t("protocols.scope.workspace") : scope;
}

export function formatDate(iso: string | null, locale: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export function issueText(t: T, issue: ProtocolIssue, byId: ReadonlyMap<string, Protocol>): string {
  const name = (id: string) => byId.get(id)?.name ?? id;
  switch (issue.code) {
    case "unordered":
      return t("protocols.issue.unordered", { a: name(issue.ids[0]), b: name(issue.ids[1]) });
    case "unreadable":
      return t("protocols.issue.unreadable", { path: `.workspace-md/protocols/${issue.ids[0]}.md` });
    case "duplicate-name":
      return t("protocols.issue.duplicateName", { n: String(issue.ids.length), name: name(issue.ids[0]) });
    case "empty-content":
      return t("protocols.issue.emptyContent", { name: name(issue.ids[0]) });
  }
}

const FIELD_ERROR: Record<string, MessageKey> = {
  name: "protocols.error.name",
  type: "protocols.error.type",
  description: "protocols.error.description",
  content: "protocols.error.content",
  scope: "protocols.error.scope",
  priority: "protocols.error.priority",
  status: "protocols.error.status",
};

export function fieldErrorText(t: T, field: string): string | null {
  const key = FIELD_ERROR[field];
  return key ? t(key) : null;
}

const STATUS_CLASS: Record<ProtocolStatus, string> = {
  active: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  draft: "border-line text-ink-muted",
  archived: "border-line bg-fill-soft text-ink-faint",
};

export function StatusPill({ t, status }: { t: T; status: ProtocolStatus }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_CLASS[status]}`}>
      {t(`protocols.status.${status}` as MessageKey)}
    </span>
  );
}

export function TypeChip({ t, type }: { t: T; type: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-fill-soft px-1.5 py-0.5 text-[11px] text-ink-soft">
      {typeLabel(t, type)}
    </span>
  );
}
