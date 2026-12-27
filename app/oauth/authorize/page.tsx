import type { Metadata } from "next";

import { ConsentButtons, SignInButton } from "@/components/oauth-consent-controls";
import { auth } from "@/auth";
import { expiredSignInHref } from "@/lib/auth/callback-url";
import { getSessionJwt } from "@/lib/auth/token";
import { GithubError } from "@/lib/github/client";
import { githubAppSettingsUrl } from "@/lib/github/hosts";
import { installationSettingsUrl, listRepos } from "@/lib/github/repos";
import { openClient } from "@/lib/oauth/tokens";
import { getAllowedRepoIds } from "@/lib/security/repo-access";
import { noIndex } from "@/lib/seo/site";

// A consent screen reached mid-flow from an MCP client, never from a search
// result.
export const metadata: Metadata = { title: "Authorize", robots: noIndex };

/**
 * The consent screen an MCP client sends the user to.
 *
 * Two rules shape the error handling here. A request whose `client_id` or
 * `redirect_uri` we cannot vouch for is answered *on this page* — redirecting
 * an error to an unverified URL is the open-redirect this endpoint exists to
 * avoid. Everything else (a bad `response_type`, a missing PKCE challenge) is
 * a protocol error the client should see, so it goes back to the verified
 * redirect_uri as `?error=`, per RFC 6749 §4.1.2.1. That second case is
 * handled by the decision route; this page just refuses to render a consent
 * form for a request it would not honor.
 */

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 py-12">
      {children}
    </main>
  );
}

const LINK_CLASS =
  "flex items-center justify-center rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-soft hover:bg-fill";

function Problem({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children?: React.ReactNode;
}) {
  return (
    <Shell>
      <h1 className="text-lg font-semibold text-ink">{title}</h1>
      <p className="text-sm text-ink-secondary">{detail}</p>
      {children}
      <p className="text-xs text-ink-dim">
        Nothing was shared. You can close this window.
      </p>
    </Shell>
  );
}

export default async function AuthorizePage({
  searchParams,
}: PageProps<"/oauth/authorize">) {
  const sp = await searchParams;
  const get = (key: string): string => {
    const value = sp[key];
    return typeof value === "string" ? value : "";
  };

  const clientId = get("client_id");
  const redirectUri = get("redirect_uri");

  const client = clientId ? openClient(clientId) : null;
  if (!client) {
    return (
      <Problem
        title="Unrecognized app"
        detail="This authorization request came with a client_id this server did not issue, or one issued before the server's signing secret was rotated. The app needs to register again."
      />
    );
  }
  // Exact string match against the registered list — no prefix or wildcard
  // matching, which is where open redirects usually get in.
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return (
      <Problem
        title="Redirect address doesn't match"
        detail="The address this app asked to be sent back to isn't one it registered. This can happen if the app changed its configuration; it needs to register again."
      />
    );
  }

  const session = await auth();
  const jwt = session ? await getSessionJwt() : null;
  const token = jwt?.accessToken;

  // The whole query string is preserved so signing in returns to exactly this
  // request rather than dropping the client back at a half-finished flow.
  const selfHref = `/oauth/authorize?${new URLSearchParams(
    Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as [string, string]] : [])),
  ).toString()}`;

  if (!session || !token) {
    return (
      <Shell>
        <h1 className="text-lg font-semibold text-ink">
          Sign in to continue
        </h1>
        <p className="text-sm text-ink-secondary">
          <strong>{client.name ?? "An application"}</strong> wants to read and edit notes in one of
          your workspaces. Sign in with GitHub first, then you&rsquo;ll pick which workspace.
        </p>
        <SignInButton
          href={`/login?callbackUrl=${encodeURIComponent(selfHref)}`}
          label="Sign in with GitHub"
        />
      </Shell>
    );
  }

  // Only repos the GitHub App is actually installed on can be picked — the
  // same set the workspace switcher shows, and the same set every write route
  // would allow anyway.
  let repos: { fullName: string; private: boolean }[] = [];
  // Distinguished from a generic failure because the fix is different: a 401
  // means the session's GitHub token is no longer good and signing in again
  // resolves it, while anything else is GitHub being unreachable and retrying
  // is all the user can do.
  let failure: "expired" | "other" | null = null;
  try {
    const [all, allowed] = await Promise.all([
      listRepos(token),
      getAllowedRepoIds(token),
    ]);
    repos = all
      // `listRepos` answers "everything this person can see on GitHub", which
      // is a much larger set than the App was granted. A connector pointed at
      // one of the others would authorize fine and then 403 on every single
      // call, with nothing on the consent screen having hinted at it.
      .filter((r) => allowed.has(r.id))
      .sort((a, b) => {
        const da = new Date(a.pushed_at ?? a.updated_at).getTime();
        const db = new Date(b.pushed_at ?? b.updated_at).getTime();
        return db - da;
      })
      .map((r) => ({ fullName: r.full_name, private: r.private }));
  } catch (e) {
    // Logged, not swallowed: without this the consent screen fails with no
    // trace anywhere, which is exactly what made the first real connection
    // attempt hard to diagnose.
    console.error("[oauth/authorize] listRepos failed", e);
    failure = e instanceof GithubError && e.status === 401 ? "expired" : "other";
  }

  if (failure === "expired") {
    return (
      <Shell>
        <h1 className="text-lg font-semibold text-ink">
          Sign in again to continue
        </h1>
        <p className="text-sm text-ink-secondary">
          Your GitHub sign-in has expired, so your workspaces couldn&rsquo;t be listed. Signing in
          again brings you straight back here.
        </p>
        {/* Not /login: the session is still there, so that page would send
            them straight back here with the same rejected token. */}
        <a href={expiredSignInHref(selfHref)} className={LINK_CLASS}>
          Sign in with GitHub
        </a>
      </Shell>
    );
  }

  if (failure === "other") {
    return (
      <Problem
        title="Couldn't load your workspaces"
        detail="GitHub didn't answer just now. Wait a moment, then try again."
      >
        <a href={selfHref} className={LINK_CLASS}>
          Try again
        </a>
      </Problem>
    );
  }

  if (repos.length === 0) {
    return (
      <Problem
        title="No workspaces to connect"
        detail="The GitHub App isn't installed on any repository yet. Add one on GitHub, then reload this page."
      >
        <a
          href={
            (await installationSettingsUrl(token)) ??
            githubAppSettingsUrl(process.env.GITHUB_APP_SLUG)
          }
          target="_blank"
          rel="noopener noreferrer"
          className={LINK_CLASS}
        >
          Add a repository on GitHub
        </a>
        <a href={selfHref} className={LINK_CLASS}>
          Reload
        </a>
      </Problem>
    );
  }

  return (
    <Shell>
      <div>
        <h1 className="text-lg font-semibold text-ink">
          Connect a workspace
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          <strong>{client.name ?? "An application"}</strong> is asking to read and edit Markdown
          notes in one workspace, as <strong>{jwt.githubLogin ?? "you"}</strong>.
        </p>
      </div>

      <form method="POST" action="/oauth/authorize/decision" className="flex flex-col gap-3">
        {/* Echoed back so the decision route works from the request itself and
            never has to trust a half-remembered server-side state. */}
        {["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "response_type", "scope", "resource"].map(
          (key) => (
            <input key={key} type="hidden" name={key} value={get(key)} />
          ),
        )}

        <label className="flex flex-col gap-1 text-sm text-ink-soft">
          Workspace
          <select
            name="workspace"
            defaultValue={repos[0]?.fullName}
            className="rounded-md border border-line bg-transparent px-2 py-1.5 text-sm"
          >
            {repos.map((r) => (
              <option key={r.fullName} value={r.fullName}>
                {r.fullName}
                {r.private ? " (private)" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-start gap-2 text-sm text-ink-soft">
          <input type="checkbox" name="protocol_write" className="mt-0.5" />
          <span>
            Allow changes to this workspace&rsquo;s protocols
            <span className="block text-xs text-ink-muted">
              Protocols are the workspace&rsquo;s operating rules. Without this, the app can read them but not create,
              edit or delete them.
            </span>
          </span>
        </label>

        <ul className="list-disc space-y-1 pl-5 text-xs text-ink-muted">
          <li>Only the workspace you pick here — no other repository.</li>
          <li>Markdown notes only. Workflows, config and other files stay out of reach.</li>
          <li>Every change is an ordinary commit you can read and revert on GitHub.</li>
        </ul>

        <ConsentButtons
          allowLabel="Allow"
          allowPendingLabel="Connecting…"
          denyLabel="Deny"
        />
      </form>
    </Shell>
  );
}
