import type { DefaultSession } from "next-auth";

declare module "next-auth/jwt" {
  interface JWT {
    accessToken?: string;
    /** GitHub refresh token, rotated on every refresh (VAULT-010). */
    refreshToken?: string;
    /** Access token expiry, epoch seconds. Absent when the App disables token expiration. */
    expiresAt?: number;
    /** Refresh token expiry, epoch seconds (~6 months). */
    refreshTokenExpiresAt?: number;
    /** Set when a token refresh failed, so callers can prompt re-authentication. */
    error?: "RefreshAccessTokenError";
    githubLogin?: string;
    githubId?: number;
  }
}

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & {
      githubLogin?: string;
    };
  }
}
