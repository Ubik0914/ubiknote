// The folders an open note is in, as the row above its title shows them
// (components/note-breadcrumbs.tsx).

export type Crumb = { name: string; path: string };

/** The folders from the top of the workspace down to the note's own. */
export function crumbsOf(notePath: string): Crumb[] {
  const names = notePath.split("/").slice(0, -1);
  return names.map((name, i) => ({ name, path: names.slice(0, i + 1).join("/") }));
}

/**
 * The crumbs with room for `keep` of them. What is left out is the middle, so
 * the top folder and the nearest ones stay; on a phone it is everything above
 * the nearest, which are the ones a person is likely to want.
 */
export function foldCrumbs(
  crumbs: readonly Crumb[],
  keep: number,
  phone: boolean,
): { head: Crumb[]; hidden: Crumb[]; tail: Crumb[] } {
  if (crumbs.length <= keep) return { head: [], hidden: [], tail: [...crumbs] };
  const head = !phone && keep > 1 ? 1 : 0;
  const tail = Math.max(1, keep - head);
  return {
    head: crumbs.slice(0, head),
    hidden: crumbs.slice(head, crumbs.length - tail),
    tail: crumbs.slice(crumbs.length - tail),
  };
}
