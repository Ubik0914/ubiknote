// The public docs site's fixed look.
//
// Workspace routes wear whatever CSS theme and note font the reader picked (kept on
// <html> by components/appearance-scope.tsx). The docs site is operator-designed
// instead: one committed theme and typeface for everyone, so these are constants
// rather than settings. They still ride the same <html> class mechanism, because
// the theme stylesheets in `.axisnote/themes` are scoped as `html.theme-<slug>`
// and Next.js only lets the root layout write to <html> — a nested docs layout
// can't. See the pre-paint script in app/layout.tsx (hard loads) and
// AppearanceScope (client navigation), which both read the values below.

/**
 * CSS theme worn by /docs.
 *
 * "default" — no theme stylesheet at all. The docs used to wear Kanagawa,
 * which brought a cream ground and a mincho body face; they now wear the
 * landing page's look instead, and that is defined directly in
 * `html.wsd-docs` (app/globals.css) rather than as a theme. A theme would
 * work and would also turn up in the workspace theme picker beside the forty
 * a reader can actually choose, which is one more thing to scroll past for
 * something nobody is meant to pick.
 */
export const DOCS_THEME_SLUG = "default";

/** `html` class carrying the docs typography (see `html.wsd-docs` in globals.css). */
export const DOCS_APPEARANCE_CLASS = "wsd-docs";

/** True for the docs site's own routes (`/docs` and everything under it). */
export function isDocsRoute(pathname: string): boolean {
  return pathname === "/docs" || pathname.startsWith("/docs/");
}
