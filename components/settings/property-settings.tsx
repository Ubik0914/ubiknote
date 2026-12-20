// Settings → Properties: the keys a note's properties panel offers when a
// property is added (components/note-properties.tsx), each with the kind of
// value it takes.
//
// One of the settings dialog's categories. The shell owns the state; this
// draws it and reports every change back as the whole list. A row with a
// problem (an invalid or repeated key, a choice key with no choices) is kept
// here so it can be fixed, said so beside it, and left out when the settings
// are saved: settings.json is read through parsePropertyKeys, which drops it.

import type { Translate } from "@/components/i18n";
import { SettingRow } from "@/components/settings-row";
import { CrossMarkIcon } from "@/components/ui-glyphs";
import {
  DEFAULT_PROPERTY_KEYS,
  isValidPropertyKey,
  MAX_PROPERTY_KEYS,
  PROPERTY_KINDS,
  type PropertyKeySpec,
  type PropertyKind,
} from "@/lib/markdown/meta-keys";

type Props = {
  t: Translate;
  readOnly: boolean;
  propertyKeys: PropertyKeySpec[];
  changePropertyKeys: (next: PropertyKeySpec[]) => void;
};

const KIND_LABEL = {
  text: "settings.properties.kind.text",
  list: "settings.properties.kind.list",
  choice: "settings.properties.kind.choice",
} as const;

const FIELD =
  "rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-soft disabled:opacity-60";

/** The same row with a different kind; a choice keeps its choices, or starts with none. */
function withKind(spec: PropertyKeySpec, kind: PropertyKind): PropertyKeySpec {
  if (kind === "choice") return { key: spec.key, kind, choices: spec.kind === "choice" ? spec.choices : [] };
  return { key: spec.key, kind };
}

function splitChoices(text: string): string[] {
  return [...new Set(text.split(",").map((c) => c.trim()).filter(Boolean))];
}

export function PropertySettings({ t, readOnly, propertyKeys, changePropertyKeys }: Props) {
  const set = (i: number, spec: PropertyKeySpec) =>
    changePropertyKeys(propertyKeys.map((s, j) => (j === i ? spec : s)));
  const counts = new Map<string, number>();
  for (const s of propertyKeys) counts.set(s.key, (counts.get(s.key) ?? 0) + 1);
  // An empty key is a row just added, not a mistake: it says nothing until
  // something is typed into it, and is left out on save like any other.
  const problems = propertyKeys.map((s) =>
    s.key === ""
      ? null
      : !isValidPropertyKey(s.key)
      ? t("settings.properties.invalid")
      : (counts.get(s.key) ?? 0) > 1
        ? t("settings.properties.duplicate")
        : s.kind === "choice" && s.choices.length === 0
          ? t("settings.properties.choices.empty")
          : null,
  );
  const anyProblem = problems.some(Boolean);
  const isDefault = JSON.stringify(propertyKeys) === JSON.stringify(DEFAULT_PROPERTY_KEYS);

  return (
    <SettingRow
      title={t("settings.properties.keys")}
      description={t("settings.properties.keys.description")}
      stack
    >
      <ul className="flex flex-col gap-2" data-testid="property-keys">
        {propertyKeys.map((spec, i) => (
          <li key={i} className="rounded-lg border border-line-subtle p-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={spec.key}
                disabled={readOnly}
                onChange={(e) => set(i, { ...spec, key: e.target.value })}
                aria-label={t("settings.properties.key")}
                aria-invalid={problems[i] ? true : undefined}
                placeholder={t("settings.properties.key")}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                className={`${FIELD} min-w-0 flex-1 ${problems[i] ? "border-red-400 dark:border-red-500" : ""}`}
              />
              <select
                value={spec.kind}
                disabled={readOnly}
                onChange={(e) => set(i, withKind(spec, e.target.value as PropertyKind))}
                aria-label={t("settings.properties.kind")}
                className={`${FIELD} cursor-pointer`}
              >
                {PROPERTY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(KIND_LABEL[k])}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => changePropertyKeys(propertyKeys.filter((_, j) => j !== i))}
                aria-label={t("settings.properties.remove", { key: spec.key })}
                title={t("settings.properties.remove", { key: spec.key })}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-quiet transition-colors hover:bg-fill hover:text-ink disabled:opacity-40"
              >
                <CrossMarkIcon size={12} />
              </button>
            </div>
            {spec.kind === "choice" && (
              <input
                // Uncontrolled, keyed on the list: typing "a," would otherwise
                // lose its comma the moment it is split and joined again.
                key={spec.choices.join("\u0000")}
                type="text"
                defaultValue={spec.choices.join(", ")}
                disabled={readOnly}
                onBlur={(e) => {
                  const next = splitChoices(e.currentTarget.value);
                  if (next.join("\u0000") !== spec.choices.join("\u0000")) set(i, { ...spec, choices: next });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                aria-label={t("settings.properties.choices", { key: spec.key })}
                placeholder={t("settings.properties.choices.placeholder")}
                spellCheck={false}
                className={`${FIELD} mt-2 w-full`}
              />
            )}
            {problems[i] && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{problems[i]}</p>}
          </li>
        ))}
      </ul>
      {anyProblem && <p className="mt-2 text-xs text-ink-faint">{t("settings.properties.dropped")}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={readOnly || propertyKeys.length >= MAX_PROPERTY_KEYS}
          onClick={() => changePropertyKeys([...propertyKeys, { key: "", kind: "text" }])}
          className="rounded-md border border-line px-2.5 py-1.5 text-xs text-ink-detail transition-colors hover:bg-fill disabled:opacity-50"
        >
          {t("settings.properties.add")}
        </button>
        <button
          type="button"
          disabled={readOnly || isDefault}
          onClick={() => changePropertyKeys(DEFAULT_PROPERTY_KEYS.map((s) => ({ ...s })))}
          className="rounded-md px-2.5 py-1.5 text-xs text-ink-quiet transition-colors hover:bg-fill hover:text-ink-detail disabled:opacity-50"
        >
          {t("settings.properties.reset")}
        </button>
      </div>
    </SettingRow>
  );
}
