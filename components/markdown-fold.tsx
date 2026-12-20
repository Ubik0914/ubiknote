"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { storageKey } from "@/lib/branding";

// Folding a section in the read view: the chevron beside a heading hides
// everything under it, down to the next heading of the same or a higher
// level. Which headings are folded is kept per note on this device, so a long
// note opens the way it was left.
//
// Its own client module because MarkdownView also renders on the server (the
// docs), where there is no state to keep: the view wraps itself in FoldScope
// only when given a fold key, and headings draw FoldToggle, which draws
// nothing outside a scope.

type FoldState = { folded: ReadonlySet<string>; toggle: (id: string) => void };
const FoldContext = createContext<FoldState | null>(null);

const HEADING_LEVEL: Record<string, number> = { H1: 1, H2: 2, H3: 3, H4: 4, H5: 5, H6: 6 };

/**
 * Hides the blocks under folded headings. Works on the rendered article's
 * own children — the note's top-level blocks — so it needs no change to the
 * Markdown pipeline and costs one pass over a few hundred elements.
 */
export function applyFolds(article: HTMLElement, folded: ReadonlySet<string>) {
  let hideBelow = 0; // a level: hide blocks until a heading at or above it
  for (const el of Array.from(article.children) as HTMLElement[]) {
    const level = HEADING_LEVEL[el.tagName] ?? 0;
    if (level && hideBelow && level <= hideBelow) hideBelow = 0;
    if (hideBelow) {
      el.dataset.foldedAway = "";
      continue;
    }
    delete el.dataset.foldedAway;
    if (level && folded.has(el.id)) hideBelow = level;
  }
}

function readFolds(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey(`folds:${key}`));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Keeps one note's folds and applies them to the article inside it. */
export function FoldScope({
  foldKey,
  content,
  children,
}: {
  foldKey: string;
  /** The Markdown shown, so the folds are applied again when it changes. */
  content: string;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [folds, setFolds] = useState<{ key: string; set: ReadonlySet<string> }>(() => ({
    key: foldKey,
    set: new Set(),
  }));
  // Another note: its own folds, read from this device.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only storage, read per note
    setFolds({ key: foldKey, set: readFolds(foldKey) });
  }, [foldKey]);

  const toggle = useCallback(
    (id: string) => {
      setFolds((cur) => {
        const next = new Set(cur.key === foldKey ? cur.set : []);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        try {
          if (next.size === 0) localStorage.removeItem(storageKey(`folds:${foldKey}`));
          else localStorage.setItem(storageKey(`folds:${foldKey}`), JSON.stringify([...next]));
        } catch {}
        return { key: foldKey, set: next };
      });
    },
    [foldKey],
  );

  const state = useMemo<FoldState>(
    () => ({ folded: folds.key === foldKey ? folds.set : new Set(), toggle }),
    [folds, foldKey, toggle],
  );

  useBrowserLayoutEffect(() => {
    const article = wrapRef.current?.querySelector(":scope > article");
    if (article instanceof HTMLElement) applyFolds(article, state.folded);
  }, [state, content]);

  return (
    <FoldContext.Provider value={state}>
      {/* `display: contents`: a handle for the effect above, no box of its own. */}
      <div ref={wrapRef} className="contents">
        {children}
      </div>
    </FoldContext.Provider>
  );
}

/** The chevron on a heading. Nothing outside a FoldScope. */
export function FoldToggle({ id }: { id: string }) {
  const fold = useContext(FoldContext);
  if (!fold) return null;
  const folded = fold.folded.has(id);
  return (
    <button
      type="button"
      className="wsd-fold-toggle"
      data-folded={folded || undefined}
      aria-expanded={!folded}
      aria-label={folded ? "Expand section" : "Collapse section"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        fold.toggle(id);
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m9 18 6-6-6-6" />
      </svg>
    </button>
  );
}
