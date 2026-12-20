import { SignOutIcon } from "@/components/workspace-icons";
import { signOutAction } from "@/lib/auth/actions";

/**
 * A bare "sign out" control: a form that posts the signOut server action.
 *
 * It exists for the dead-end cases where the normal account menu isn't on
 * screen — above all a GitHub API rate limit (429) that traps the user on a
 * page that can't load. "Home" is no escape there: `/` re-fetches the repo
 * list and hits the same limit, looping. Signing out (then back in, or as
 * another account) is the only way forward, so these error views offer it
 * directly.
 *
 * No "use client": it holds no client-only state, so it drops into the
 * server-rendered workspace layout and the client RootRedirect alike. The form
 * is `display:contents` so the button, not the wrapper, is the flex child —
 * letting callers size it (e.g. `flex-1`) next to a sibling link.
 */
export function SignOutButton({
  className,
  label = "Sign out",
  icon = false,
}: {
  className?: string;
  label?: string;
  icon?: boolean;
}) {
  return (
    <form action={signOutAction} className="contents">
      <button
        type="submit"
        className={
          icon
            ? `inline-flex items-center justify-center gap-2 ${className ?? ""}`
            : className
        }
      >
        {icon && <SignOutIcon />}
        {label}
      </button>
    </form>
  );
}
