// Which notes the installed desktop app keeps open out of sight, so that
// splitting the window shows them at once (components/note-panes.tsx).

/** What one list of tabs asks for: its notes, and the one on screen. */
export type TabStrip = { tabs: readonly string[]; shown: string | null };

/** Each is the whole app once more, so not every one of fifty tabs. A device
 * that says it is short of memory (in GB) gets fewer. */
export function spareLimit(memory: number | undefined): number {
  return memory !== undefined && memory <= 4 ? 3 : 6;
}

/**
 * The notes to have ready, the most wanted first: the ones nearest to what is
 * on screen, one from each strip in turn. `first` is a note being dragged.
 *
 * `onPage` while the window is not split: the note on screen is the page then,
 * and will need a frame of its own like the others.
 */
export function wantedSpares(
  strips: readonly TabStrip[],
  { onPage, first = null, limit }: { onPage: boolean; first?: string | null; limit: number },
): string[] {
  const shown = new Set(strips.flatMap((s) => (s.shown === null ? [] : [s.shown])));
  const near = strips.map(({ tabs, shown: at }) => {
    const from = at === null ? tabs.length : tabs.indexOf(at);
    return tabs
      .map((path, i) => ({ path, far: Math.abs(i - from) }))
      .sort((a, b) => a.far - b.far)
      .map((t) => t.path);
  });
  const wanted: string[] = [];
  const add = (path: string | null) => {
    if (path !== null && !wanted.includes(path) && (onPage || !shown.has(path))) wanted.push(path);
  };
  add(first);
  if (onPage) for (const path of shown) add(path);
  for (let i = 0; i < Math.max(0, ...near.map((n) => n.length)); i++) {
    for (const n of near) add(n[i] ?? null);
  }
  return wanted.slice(0, limit);
}
