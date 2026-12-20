"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { useT } from "@/components/i18n";
import { CheckMarkIcon, CrossMarkIcon } from "@/components/ui-glyphs";
import { applyFrontmatter, parseFrontmatter, type FrontmatterField } from "@/lib/markdown/frontmatter";
import { DEFAULT_PROPERTY_KEYS, propertyKeySpec, type PropertyKeySpec } from "@/lib/markdown/meta-keys";
import type { MessageKey } from "@/lib/i18n/messages";

type Props = {
  /** The note's full source (frontmatter + body) — the live draft. */
  raw: string;
  /**
   * Writes the note's new source. Without it the panel only shows the
   * properties: a read-only note, or a viewer who cannot change it.
   */
  onChange?: (next: string) => void;
  /**
   * The keys a property may be added under, from the workspace's settings
   * (Settings → Properties). Defaults to the keys the app reads itself.
   */
  keys?: readonly PropertyKeySpec[];
  /**
   * The workspace's tags, most used first: the `tags` row's box suggests
   * them. Without it the box takes typed tags only.
   */
  tags?: readonly string[];
};

/** Names for the default keys, shown beside the key in the list. */
const KEY_LABELS: Record<string, MessageKey> = {
  title: "note.properties.keys.title",
  tags: "note.properties.keys.tags",
  aliases: "note.properties.keys.aliases",
  type: "note.properties.keys.type",
  status: "note.properties.keys.status",
  icon: "note.properties.keys.icon",
  color: "note.properties.keys.color",
};

/**
 * The note's leading YAML frontmatter, as rows that can be edited in place.
 *
 * A value is committed when its field is left (blur) or Enter is pressed,
 * not on every keystroke: the block is rewritten whole each time
 * (lib/markdown/frontmatter.ts, `applyFrontmatter`), and rewriting it under
 * a value still being typed would churn the note for nothing. Escape puts the
 * field back. Lists are chips — × takes one out, the box after them adds one.
 *
 * A property is added by choosing its key from the workspace's list
 * (`keys`, kept in settings), never by typing one. Keys already in the note
 * that are not on that list are kept, shown and editable like the rest.
 *
 * Blocks this panel cannot round-trip safely (comments, nested maps, block
 * scalars) are shown and left alone, with a pointer to the source (E).
 */
export function NoteProperties({ raw, onChange, keys = DEFAULT_PROPERTY_KEYS, tags }: Props) {
  const t = useT();
  const parsed = parseFrontmatter(raw);
  const editable = !!onChange && parsed.editable;
  const fields = parsed.fields;

  const commit = (next: FrontmatterField[]) => {
    if (onChange) onChange(applyFrontmatter(raw, next));
  };
  const replace = (i: number, field: FrontmatterField) =>
    commit(fields.map((f, j) => (j === i ? field : f)));
  const remove = (i: number) => commit(fields.filter((_, j) => j !== i));

  return (
    <section className="mb-4 border-b border-line-subtle pb-3" data-testid="note-properties">
      {fields.length === 0 && !editable && <p className="text-xs text-ink-hint">{t("note.properties.empty")}</p>}
      {fields.length > 0 && (
        <dl className="space-y-0.5 text-sm">
          {fields.map((f, i) => (
            <div key={`${i}:${f.key}`} className="group/row flex min-h-8 items-start gap-2">
              <dt className="w-28 shrink-0 truncate pt-1.5 text-ink-faint" title={f.key}>
                {f.key}
              </dt>
              <dd className="flex min-w-0 flex-1 items-start gap-1">
                <div className="min-w-0 flex-1">
                  {editable ? (
                    f.kind === "text" ? (
                      <TextOrChoice field={f} keys={keys} onCommit={(value) => replace(i, { ...f, value })} />
                    ) : (
                      <ListValue
                        field={f}
                        onCommit={(items) => replace(i, { ...f, items })}
                        tags={f.key === "tags" ? (tags ?? []) : undefined}
                      />
                    )
                  ) : (
                    <ShownValue field={f} />
                  )}
                </div>
                {editable && (
                  <RowButton label={t("note.properties.remove", { key: f.key })} onClick={() => remove(i)}>
                    <CrossMarkIcon size={12} />
                  </RowButton>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {editable && (
        <AddProperty
          keys={keys}
          tags={tags}
          taken={fields.map((f) => f.key)}
          onAdd={(field) => commit([...fields, field])}
        />
      )}
      {onChange && !parsed.editable && <p className="mt-2 text-xs text-ink-hint">{t("note.properties.complex")}</p>}
    </section>
  );
}

/**
 * Wraps the panel in an accordion: it opens and closes by sliding its height
 * (a 0fr → 1fr grid row, so no height is measured), and while closed it is
 * `inert` and hidden — out of the tab order and away from screen readers.
 */
export function PropertiesAccordion({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div
      id={id}
      inert={!open}
      // `invisible` once closed as well: the rows are only clipped by the
      // 0fr track, still laid out, and a clipped field is not a hidden one.
      // Visibility is in the transition so it changes at the end of a close
      // and at the start of an open.
      className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none ${
        open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0"
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="pt-3">{children}</div>
      </div>
    </div>
  );
}

const FIELD_CLASS =
  "rounded-md bg-transparent px-1.5 py-1 text-ink-soft outline-none transition-colors placeholder:text-ink-hint hover:bg-fill/60 focus:bg-fill";

/** Keys that belong to the field, not to the note's or the app's shortcuts. */
function ownKeys(e: KeyboardEvent) {
  if (e.key === "Enter" || e.key === "Escape") e.stopPropagation();
}

/** A text field, or a choice for a key whose values are fixed (`color`). */
function TextOrChoice({
  field,
  keys,
  onCommit,
}: {
  field: Extract<FrontmatterField, { kind: "text" }>;
  keys: readonly PropertyKeySpec[];
  onCommit: (value: string) => void;
}) {
  const spec = propertyKeySpec(keys, field.key);
  if (spec?.kind === "choice") {
    return <ChoiceValue choices={spec.choices} value={field.value} label={field.key} onCommit={onCommit} />;
  }
  return <TextValue field={field} label={field.key} onCommit={onCommit} />;
}

function ChoiceValue({
  choices,
  value,
  label,
  onCommit,
  autoFocus,
}: {
  choices: readonly string[];
  value: string;
  label: string;
  onCommit: (value: string) => void;
  autoFocus?: boolean;
}) {
  // A value written by hand that is not one of the choices stays selectable,
  // so opening the list does not silently change it.
  const options = value === "" || choices.includes(value) ? choices : [value, ...choices];
  return (
    <select
      value={value}
      autoFocus={autoFocus}
      aria-label={label}
      onChange={(e) => onCommit(e.target.value)}
      onKeyDown={ownKeys}
      className={`${FIELD_CLASS} -ml-0.5 cursor-pointer`}
    >
      {value === "" && <option value="" disabled />}
      {options.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

function TextValue({
  field,
  label,
  onCommit,
}: {
  field: Extract<FrontmatterField, { kind: "text" }>;
  label: string;
  onCommit: (value: string) => void;
}) {
  // Uncontrolled, and keyed on the stored value: when the
  // note changes underneath (another tab, the source editor) the field shows
  // the new value rather than a stale draft of the old one.
  return (
    <input
      key={field.value}
      type="text"
      defaultValue={field.value}
      aria-label={label}
      spellCheck={false}
      className={`w-full ${FIELD_CLASS}`}
      onKeyDown={(e) => {
        ownKeys(e);
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.currentTarget.value = field.value;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        if (e.currentTarget.value !== field.value) onCommit(e.currentTarget.value);
      }}
    />
  );
}

/** At most this many suggestions are listed under a tag box. */
const MAX_SUGGESTIONS = 8;

/**
 * The suggestions for what has been typed so far: tags the note does not have
 * yet, those starting with the text first, each group in the workspace's own
 * order (most used first). Matching ignores case and a leading `#`.
 */
export function suggestTags(all: readonly string[], have: readonly string[], typed: string): string[] {
  const taken = new Set(have.map((h) => h.toLowerCase()));
  const q = typed.trim().replace(/^#/, "").toLowerCase();
  const free = all.filter((s) => !taken.has(s.toLowerCase()));
  if (!q) return free.slice(0, MAX_SUGGESTIONS);
  const starts = free.filter((s) => s.toLowerCase().startsWith(q));
  const contains = free.filter((s) => !s.toLowerCase().startsWith(q) && s.toLowerCase().includes(q));
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
}

function ListValue({
  field,
  onCommit,
  autoFocus,
  tags,
}: {
  field: Extract<FrontmatterField, { kind: "list" }>;
  onCommit: (items: string[]) => void;
  autoFocus?: boolean;
  /**
   * The workspace's tags, most used first. When given, this list is tags:
   * the box becomes a combobox that suggests them (anything else typed is
   * still taken), and a leading `#` is dropped from what is added.
   */
  tags?: readonly string[];
}) {
  const t = useT();
  const [adding, setAdding] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const options = tags && open ? suggestTags(tags, field.items, adding) : [];
  const shown = options.length > 0;

  const add = (value: string) => {
    const item = (tags ? value.trim().replace(/^#/, "") : value).trim();
    setAdding("");
    setActive(-1);
    if (item && !field.items.some((i) => i.toLowerCase() === item.toLowerCase())) onCommit([...field.items, item]);
  };
  return (
    <div className="py-0.5">
      <div className="flex flex-wrap items-center gap-1">
        {field.items.map((item, i) => (
          <span
            key={`${i}:${item}`}
            className="inline-flex items-center gap-0.5 rounded bg-fill py-0.5 pl-1.5 pr-0.5 text-xs text-ink-detail"
          >
            {item}
            <button
              type="button"
              aria-label={t("note.properties.removeItem", { item })}
              onClick={() => onCommit(field.items.filter((_, j) => j !== i))}
              className="rounded p-0.5 text-ink-quiet hover:bg-fill-strong hover:text-ink"
            >
              <CrossMarkIcon size={10} />
            </button>
          </span>
        ))}
        <input
          type="text"
          autoFocus={autoFocus}
          value={adding}
          onChange={(e) => {
            setAdding(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          placeholder={t("note.properties.addItem")}
          aria-label={t("note.properties.addItem")}
          spellCheck={false}
          autoComplete="off"
          {...(tags
            ? {
                role: "combobox",
                "aria-autocomplete": "list" as const,
                "aria-expanded": shown,
                "aria-controls": listId,
                "aria-activedescendant": shown && active >= 0 ? `${listId}-${active}` : undefined,
              }
            : {})}
          className="min-w-20 flex-1 rounded-md bg-transparent px-1.5 py-0.5 text-xs text-ink-soft outline-none placeholder:text-ink-hint hover:bg-fill/60 focus:bg-fill"
          onKeyDown={(e) => {
            if (shown && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive((a) => Math.max(-1, Math.min(options.length - 1, a + step)));
              return;
            }
            // The first Escape only closes the suggestions.
            if (e.key === "Escape" && shown) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              setActive(-1);
              return;
            }
            ownKeys(e);
            if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add(e.key === "Enter" && shown && active >= 0 ? options[active] : adding);
            } else if (e.key === "Escape") {
              e.preventDefault();
              setAdding("");
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            setOpen(false);
            add(adding);
          }}
        />
      </div>
      {tags && (
        // In the flow rather than floating: the panel sits in an accordion
        // that clips what overflows it, and a list pushed below the chips is
        // never cut off.
        <ul
          id={listId}
          role="listbox"
          aria-label={t("note.properties.addItem")}
          hidden={!shown}
          className="mt-1 flex flex-wrap gap-1"
        >
          {options.map((tag, i) => (
            <li
              key={tag}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // Before the box's blur, which would add what is typed instead.
              onMouseDown={(e) => {
                e.preventDefault();
                add(tag);
              }}
              className={`cursor-pointer rounded border px-1.5 py-0.5 text-xs transition-colors ${
                i === active
                  ? "border-ink-faint bg-fill-strong text-ink"
                  : "border-line-subtle text-ink-muted hover:bg-fill hover:text-ink-detail"
              }`}
            >
              #{tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddProperty({
  keys,
  tags,
  taken,
  onAdd,
}: {
  keys: readonly PropertyKeySpec[];
  tags?: readonly string[];
  taken: string[];
  onAdd: (field: FrontmatterField) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const available = keys.filter((m) => !taken.includes(m.key));
  const spec = key ? propertyKeySpec(keys, key) : null;

  const reset = () => {
    setOpen(false);
    setKey("");
    setValue("");
    setItems([]);
  };
  const add = (text: string, list: string[]) => {
    if (!spec || !key) return;
    if (spec.kind === "list") {
      if (list.length === 0) return;
      onAdd({ key, kind: "list", items: list });
    } else {
      if (text.trim() === "") return;
      onAdd({ key, kind: "text", value: text.trim() });
    }
    reset();
  };
  const ready = spec ? (spec.kind === "list" ? items.length > 0 : value.trim() !== "") : false;

  // Every key the app offers is already on the note.
  if (available.length === 0) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1 rounded-md px-1.5 py-1 text-xs text-ink-quiet transition-colors hover:bg-fill/60 hover:text-ink-detail"
      >
        {t("note.properties.add")}
      </button>
    );
  }
  return (
    <div
      className="group/row mt-1 flex min-h-8 items-start gap-2 text-sm"
      // Escape anywhere in the row gives up on it. Capture, because the
      // fields inside stop Escape from going further (ownKeys).
      onKeyDownCapture={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        e.preventDefault();
        reset();
      }}
    >
      <select
        autoFocus
        value={key}
        onChange={(e) => {
          setKey(e.target.value);
          setValue("");
          setItems([]);
        }}
        aria-label={t("note.properties.key")}
        className={`-ml-1.5 w-[7.375rem] shrink-0 cursor-pointer ${FIELD_CLASS}`}
      >
        <option value="" disabled>
          {t("note.properties.pick")}
        </option>
        {available.map((m) => (
          <option key={m.key} value={m.key}>
            {KEY_LABELS[m.key] ? `${t(KEY_LABELS[m.key])} (${m.key})` : m.key}
          </option>
        ))}
      </select>
      <div className="min-w-0 flex-1">
        {spec?.kind === "choice" && (
          // Picking the value is the whole decision: it is added at once.
          <ChoiceValue
            key={key}
            autoFocus
            choices={spec.choices}
            value=""
            label={t("note.properties.value")}
            onCommit={(v) => add(v, [])}
          />
        )}
        {spec?.kind === "list" && (
          <ListValue
            key={key}
            field={{ key, kind: "list", items }}
            onCommit={setItems}
            autoFocus
            tags={key === "tags" ? (tags ?? []) : undefined}
          />
        )}
        {spec?.kind === "text" && (
          <input
            key={key}
            type="text"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              ownKeys(e);
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                add(value, []);
              }
            }}
            placeholder={t("note.properties.value")}
            aria-label={t("note.properties.value")}
            spellCheck={false}
            className={`w-full ${FIELD_CLASS}`}
          />
        )}
      </div>
      {spec && spec.kind !== "choice" && (
        <RowButton label={t("note.properties.add")} onClick={() => add(value, items)} disabled={!ready}>
          <CheckMarkIcon size={12} />
        </RowButton>
      )}
    </div>
  );
}

function RowButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-quiet transition-colors hover:bg-fill hover:text-ink disabled:opacity-40 md:opacity-0 md:focus-visible:opacity-100 md:group-hover/row:opacity-100 md:group-focus-within/row:opacity-100"
    >
      {children}
    </button>
  );
}

// Lists as chips, so `tags: [a, b]` reads as two things rather than one string
// that happens to have a comma in it.
function ShownValue({ field }: { field: FrontmatterField }) {
  if (field.kind === "text") return <span className="block px-1.5 py-1 text-ink-soft">{field.value}</span>;
  if (field.items.length === 0) return <span className="block px-1.5 py-1 text-ink-hint">—</span>;
  return (
    <span className="flex flex-wrap gap-1 py-1">
      {field.items.map((item, i) => (
        <span key={i} className="rounded bg-fill px-1.5 py-0.5 text-xs text-ink-detail">
          {item}
        </span>
      ))}
    </span>
  );
}
