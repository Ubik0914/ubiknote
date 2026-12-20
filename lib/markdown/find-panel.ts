// The editor's ⌘F panel, drawn by us instead of CodeMirror's default.
//
// CodeMirror's own panel is a row of browser-default text buttons — "next",
// "previous", "all", checkboxes labelled "match case", "regexp", "by word" —
// that looked like nothing else in the app. This is the same search, with the
// controls people expect from an editor's find bar: one field with the match
// count inside it ("3 / 16"), the three options as toggle icons, arrows for
// previous/next, and replace folded away behind a toggle until it is wanted.
//
// Only the drawing is ours. Matching, highlighting, moving between matches and
// replacing are CodeMirror's commands (@codemirror/search), driven by the
// query this panel keeps in the editor state, so the keyboard shortcuts and
// the highlighted matches behave exactly as they did with the stock panel.

import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorState } from "@codemirror/state";
import { runScopeHandlers, type EditorView, type Panel, type ViewUpdate } from "@codemirror/view";

export type FindPanelLabels = {
  find: string;
  replace: string;
  previous: string;
  next: string;
  matchCase: string;
  regexp: string;
  wholeWord: string;
  toggleReplace: string;
  replaceOne: string;
  replaceAll: string;
  close: string;
  noResults: string;
  invalidRegexp: string;
  /** "{count} matches" — the total while the selection is on none of them. */
  matches: string;
};

export const DEFAULT_FIND_LABELS: FindPanelLabels = {
  find: "Find",
  replace: "Replace",
  previous: "Previous match (⇧⏎)",
  next: "Next match (⏎)",
  matchCase: "Match case",
  regexp: "Regular expression",
  wholeWord: "Whole word",
  toggleReplace: "Replace",
  replaceOne: "Replace",
  replaceAll: "Replace all",
  close: "Close (Esc)",
  noResults: "No results",
  invalidRegexp: "Invalid expression",
  matches: "{count} matches",
};

/** Counting stops here; a note with more matches says "999+". */
export const MAX_COUNTED = 999;

/**
 * Where the selection sits among the query's matches: its 1-based position
 * (0 when the selection is not on a match) and how many there are, capped.
 */
export function matchPosition(
  state: EditorState,
  query: SearchQuery,
): { index: number; total: number; capped: boolean } {
  if (!query.search || !query.valid) return { index: 0, total: 0, capped: false };
  const sel = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let index = 0;
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total += 1;
    if (next.value.from === sel.from && next.value.to === sel.to) index = total;
    if (total > MAX_COUNTED) return { index, total: MAX_COUNTED, capped: true };
  }
  return { index, total, capped: false };
}

const ICONS = {
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
} as const;

function svg(paths: string): string {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function iconButton(label: string, icon: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "wsd-find-btn";
  b.setAttribute("aria-label", label);
  b.innerHTML = svg(icon);
  b.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the field
  b.addEventListener("click", onClick);
  return b;
}

/** A text toggle (Aa, ab, .*) — pressed state in aria-pressed. */
function toggleButton(label: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "wsd-find-btn wsd-find-toggle";
  b.setAttribute("aria-label", label);
  b.setAttribute("aria-pressed", "false");
  b.textContent = text;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", onClick);
  return b;
}

function textButton(label: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "wsd-find-text-btn";
  b.setAttribute("aria-label", label);
  b.textContent = text;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", onClick);
  return b;
}

/** Whether replace was open the last time the panel was, for the next ⌘F. */
let replaceWasOpen = false;

class FindPanel implements Panel {
  dom: HTMLElement;
  top = true;
  private query: SearchQuery;
  private readonly findField: HTMLInputElement;
  private readonly replaceField: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly replaceRow: HTMLElement;
  private readonly caseBtn: HTMLButtonElement;
  private readonly wordBtn: HTMLButtonElement;
  private readonly reBtn: HTMLButtonElement;
  private readonly replaceToggle: HTMLButtonElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;

  constructor(
    private readonly view: EditorView,
    private readonly labels: FindPanelLabels,
  ) {
    this.query = getSearchQuery(view.state);

    const dom = document.createElement("div");
    dom.className = "cm-search wsd-find";
    dom.setAttribute("role", "search");
    dom.addEventListener("keydown", (e) => this.onKey(e));

    // Row 1: [replace toggle] [field + count + toggles] [↑ ↓] [×]
    const row = document.createElement("div");
    row.className = "wsd-find-row";

    this.replaceToggle = iconButton(labels.toggleReplace, ICONS.chevron, () =>
      this.setReplaceOpen(this.replaceRow.hidden !== false),
    );
    this.replaceToggle.classList.add("wsd-find-replace-toggle");
    this.replaceToggle.setAttribute("aria-expanded", "false");

    const box = document.createElement("div");
    box.className = "wsd-find-box";
    const lens = document.createElement("span");
    lens.className = "wsd-find-lens";
    lens.innerHTML = svg(ICONS.search);
    this.findField = document.createElement("input");
    this.findField.className = "wsd-find-field";
    this.findField.name = "search";
    this.findField.placeholder = labels.find;
    this.findField.setAttribute("aria-label", labels.find);
    this.findField.setAttribute("main-field", "true");
    this.findField.spellcheck = false;
    this.findField.autocomplete = "off";
    this.findField.value = this.query.search;
    this.findField.addEventListener("input", () => this.commit());
    this.count = document.createElement("span");
    this.count.className = "wsd-find-count";
    this.count.setAttribute("aria-live", "polite");
    this.caseBtn = toggleButton(labels.matchCase, "Aa", () => this.flip("caseSensitive"));
    this.wordBtn = toggleButton(labels.wholeWord, "ab", () => this.flip("wholeWord"));
    this.wordBtn.classList.add("wsd-find-word");
    this.reBtn = toggleButton(labels.regexp, ".*", () => this.flip("regexp"));
    box.append(lens, this.findField, this.count, this.caseBtn, this.wordBtn, this.reBtn);

    this.prevBtn = iconButton(labels.previous, ICONS.up, () => findPrevious(this.view));
    this.nextBtn = iconButton(labels.next, ICONS.down, () => findNext(this.view));
    const close = iconButton(labels.close, ICONS.close, () => closeSearchPanel(this.view));

    row.append(this.replaceToggle, box, this.prevBtn, this.nextBtn, close);

    // Row 2: [replace field] [replace] [replace all]
    this.replaceRow = document.createElement("div");
    this.replaceRow.className = "wsd-find-row wsd-find-replace-row";
    this.replaceField = document.createElement("input");
    this.replaceField.className = "wsd-find-field wsd-find-replace-field";
    this.replaceField.name = "replace";
    this.replaceField.placeholder = labels.replace;
    this.replaceField.setAttribute("aria-label", labels.replace);
    this.replaceField.spellcheck = false;
    this.replaceField.autocomplete = "off";
    this.replaceField.value = this.query.replace;
    this.replaceField.addEventListener("input", () => this.commit());
    const one = textButton(labels.replaceOne, labels.replaceOne, () => replaceNext(this.view));
    one.name = "replace";
    const all = textButton(labels.replaceAll, labels.replaceAll, () => replaceAll(this.view));
    all.name = "replaceAll";
    this.replaceRow.append(this.replaceField, one, all);

    dom.append(row, this.replaceRow);
    this.dom = dom;
    this.setReplaceOpen(replaceWasOpen || this.query.replace !== "", false);
    this.render();
  }

  mount() {
    this.findField.select();
  }

  update(update: ViewUpdate) {
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
          this.query = effect.value;
          this.findField.value = this.query.search;
          this.replaceField.value = this.query.replace;
        }
      }
    }
    if (update.docChanged || update.selectionSet || update.transactions.some((t) => t.effects.length)) {
      this.render();
    }
  }

  private setReplaceOpen(open: boolean, focus = true) {
    this.replaceRow.hidden = !open;
    replaceWasOpen = open;
    this.replaceToggle.setAttribute("aria-expanded", String(open));
    this.replaceToggle.classList.toggle("wsd-find-on", open);
    if (focus) (open ? this.replaceField : this.findField).focus();
  }

  private flip(key: "caseSensitive" | "wholeWord" | "regexp") {
    this.commit({ [key]: !this.query[key] });
  }

  private commit(over: Partial<Record<"caseSensitive" | "wholeWord" | "regexp", boolean>> = {}) {
    const query = new SearchQuery({
      search: this.findField.value,
      replace: this.replaceField.value,
      caseSensitive: over.caseSensitive ?? this.query.caseSensitive,
      regexp: over.regexp ?? this.query.regexp,
      wholeWord: over.wholeWord ?? this.query.wholeWord,
      literal: this.query.literal,
    });
    if (query.eq(this.query)) return;
    this.query = query;
    this.view.dispatch({ effects: setSearchQuery.of(query) });
  }

  private render() {
    const q = this.query;
    this.caseBtn.setAttribute("aria-pressed", String(q.caseSensitive));
    this.wordBtn.setAttribute("aria-pressed", String(q.wholeWord));
    this.reBtn.setAttribute("aria-pressed", String(q.regexp));
    const invalid = q.search !== "" && !q.valid;
    this.dom.classList.toggle("wsd-find-invalid", invalid);
    const { index, total, capped } = matchPosition(this.view.state, q);
    let text = "";
    if (invalid) text = this.labels.invalidRegexp;
    else if (q.search && total === 0) text = this.labels.noResults;
    else if (total > 0) {
      const shown = `${total}${capped ? "+" : ""}`;
      text = index ? `${index} / ${shown}` : this.labels.matches.replace("{count}", shown);
    }
    this.count.textContent = text;
    this.dom.classList.toggle("wsd-find-none", q.search !== "" && total === 0);
    this.prevBtn.disabled = total === 0;
    this.nextBtn.disabled = total === 0;
  }

  private onKey(e: KeyboardEvent) {
    // Let the editor's own bindings (⌘G, ⌘⇧L, Escape …) run from the panel.
    if (runScopeHandlers(this.view, e, "search-panel")) {
      e.preventDefault();
      return;
    }
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (e.target === this.replaceField) {
      if (e.metaKey || e.ctrlKey) replaceAll(this.view);
      else replaceNext(this.view);
      return;
    }
    if (e.shiftKey) findPrevious(this.view);
    else findNext(this.view);
  }
}

/** For `search({ createPanel })`. `labels` is read when the panel opens. */
export function findPanel(labels: () => FindPanelLabels): (view: EditorView) => Panel {
  return (view) => new FindPanel(view, labels());
}
