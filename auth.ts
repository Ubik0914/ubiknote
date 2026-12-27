import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";

import { getAuthSecrets } from "@/lib/auth/secrets";
import { GITHUB_API_URL } from "@/lib/github/hosts";
import {
  accessTokenNeedsRefresh,
  refreshGithubAccessToken,
  sessionIsUnrecoverable,
} from "@/lib/auth/refresh";

/**
 * Auth.js (NextAuth v5) configuration.
 *
 * IMPORTANT: AUTH_GITHUB_ID / AUTH_GITHUB_SECRET must be a **GitHub App**
 * client ID and secret, NOT a classic OAuth App. A GitHub App user-to-server
 * token is automatically scoped to the repos where the App is installed, so a
 * leaked token cannot access the user's other private repositories. A classic
 * OAuth App with the `repo` scope grants full access to every private repo
 * the user can see, which is unacceptably broad (VAULT-002).
 *
 * Required GitHub App permissions: Contents (Read & Write), Metadata (Read),
 * and Administration (Read & Write) — the last is required to create new
 * repositories via `POST /user/repos` and to attach them to the installation.
 *
 * - The GitHub user access token is stored in the encrypted JWT only.
 * - The `session` callback intentionally does NOT copy the access token onto
 *   the session object, so it never reaches the browser via `/api/auth/session`.
 * - Server-side code reads the token from the JWT via `lib/auth/token.ts`.
 * - AUTH_SECRET rotation (VAULT-008): set AUTH_SECRET to the new secret and
 *   AUTH_SECRET_PREVIOUS to the old one; existing sessions keep decrypting
 *   while new ones are issued under the new secret. See README.
 */
const secrets = getAuthSecrets();

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Trust the deployment host (Vercel sets this dynamically).
  trustHost: true,
  // Newest secret first; older ones only decrypt existing sessions (VAULT-008).
  secret: secrets.length > 0 ? secrets : undefined,
  session: {
    // About a month, so you're not signed out every week. It's a deliberate
    // trade-off against the window a stolen session cookie (or one decryptable
    // via a leaked AUTH_SECRET) stays usable (VAULT-008); the session is rolling
    // (Auth.js re-issues it on activity), so an active user effectively stays
    // signed in and only a month of inactivity ends it.
    maxAge: 30 * 24 * 60 * 60,
  },
  providers: [
    GitHub({
      // `read:user` is needed for the user's profile (login name).
      // Repository access comes from the GitHub App's installation permissions,
      // NOT from OAuth scopes — do not add `repo` here.
      authorization: {
        params: { scope: "read:user" },
      },
    }),
  ],
  // A failed sign-in comes back to our own page with `?error=`, rather than to
  // Auth.js's bare "Error" page, which has no way to try again.
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    // Persist the GitHub access token and identity into the (encrypted,
    // server-side) JWT, and keep the access token fresh by refreshing it before
    // it expires (VAULT-010).
    async jwt({ token, account, profile }) {
      // Initial sign-in: capture the tokens and identity from the provider.
      if (account) {
        if (account.access_token) {
          token.accessToken = account.access_token;
        }
        // refresh_token / expires_at are only present when the GitHub App has
        // user-token expiration enabled; otherwise the access token is durable
        // and there is nothing to refresh.
        token.refreshToken = account.refresh_token;
        token.expiresAt =
          typeof account.expires_at === "number" ? account.expires_at : undefined;
        const refreshTokenExpiresIn = (
          account as { refresh_token_expires_in?: number }
        ).refresh_token_expires_in;
        token.refreshTokenExpiresAt =
          typeof refreshTokenExpiresIn === "number"
            ? Math.floor(Date.now() / 1000) + refreshTokenExpiresIn
            : undefined;

        const githubProfile = profile as
          | { login?: string; id?: number }
          | undefined;
        if (githubProfile?.login) {
          token.githubLogin = githubProfile.login;
        }
        if (typeof githubProfile?.id === "number") {
          token.githubId = githubProfile.id;
        }
        return token;
      }

      // Subsequent reads: refresh shortly before expiry. The rotated token is
      // persisted to the session cookie by proxy.ts (a bare `auth()` call does
      // not persist, so refreshing there is a harmless no-op on the cookie).
      const refreshed = accessTokenNeedsRefresh(token)
        ? await refreshGithubAccessToken(token)
        : token;

      // Once the session is definitively expired (refresh failed and the
      // refresh token is gone too), return null so Auth.js clears the session
      // cookie and the user is actually logged out — rather than carrying a
      // dead session for the rest of the 7-day window (VAULT-010).
      if (sessionIsUnrecoverable(refreshed)) {
        return null;
      }
      return refreshed;
    },
    async session({ session, token }) {
      if (token.githubLogin) {
        session.user.githubLogin = token.githubLogin;
      }
      return session;
    },
  },
  events: {
    /**
     * Revoke the GitHub token when the user signs out (VAULT-005). Without
     * this, signOut only deletes our cookie while the long-lived GitHub token
     * stays valid forever and remains exploitable from logs/backups/leaked
     * AUTH_SECRET. Errors are swallowed: sign-out must still complete even if
     * GitHub is unreachable.
     */
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      const accessToken = token?.accessToken;
      const clientId = process.env.AUTH_GITHUB_ID;
      const clientSecret = process.env.AUTH_GITHUB_SECRET;
      if (!accessToken || !clientId || !clientSecret) return;

      try {
        const res = await fetch(
          `${GITHUB_API_URL}/applications/${clientId}/token`,
          {
            method: "DELETE",
            headers: {
              Authorization:
                "Basic " +
                Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "axisnote",
            },
            body: JSON.stringify({ access_token: accessToken }),
          },
        );
        // 404/422 mean the token is already gone — that's the desired state.
        if (!res.ok && res.status !== 404 && res.status !== 422) {
          console.error(`GitHub token revocation failed: HTTP ${res.status}`);
        }
      } catch {
        console.error("GitHub token revocation failed: network error");
      }
    },
  },
});
