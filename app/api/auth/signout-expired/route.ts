import { signOut } from "@/auth";
import { sanitizeCallbackUrl } from "@/lib/auth/callback-url";
import { crossOriginResponse, isAllowedNavigationRequest } from "@/lib/security/origin";

// Route handler so signOut can delete the session cookie (cookie writes are
// not available in bare server components). The browser is redirected here
// from /login when session_expired is detected but a stale session cookie is
// still present — this clears it and revokes the GitHub token before sending
// the user to the "please sign in again" page.
export async function GET(request: Request) {
  // Side-effectful GET (deletes the session and revokes the GitHub token), so
  // it must not be drive-by triggerable: without this, any page could embed
  // <img src=".../api/auth/signout-expired"> and silently force-sign-out
  // visitors (issue #224). See isAllowedNavigationRequest for why cross-site
  // *document* navigations remain allowed.
  if (!isAllowedNavigationRequest(request)) {
    return crossOriginResponse();
  }
  const callbackUrl = sanitizeCallbackUrl(
    new URL(request.url).searchParams.get("callbackUrl"),
  );
  // Carry the page the user was on through sign-out so /login can hand them
  // back to it once they re-authenticate.
  const params = new URLSearchParams({ reason: "session_expired" });
  if (callbackUrl) params.set("callbackUrl", callbackUrl);
  await signOut({ redirectTo: `/login?${params.toString()}` });
}
