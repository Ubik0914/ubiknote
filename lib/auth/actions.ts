"use server";

import { signIn, signOut } from "@/auth";

import { sanitizeCallbackUrl } from "./callback-url";

export async function signOutAction() {
  await signOut({ redirectTo: "/login" });
}

/**
 * Re-authenticate in place after a session expires. The form carries the page
 * the user was on (validated as a same-origin path) so GitHub sends them back
 * there once they sign in again, rather than to the generic workspace list.
 */
export async function reloginAction(formData: FormData) {
  const raw = formData.get("callbackUrl");
  const redirectTo =
    sanitizeCallbackUrl(typeof raw === "string" ? raw : null) ?? "/";
  await signIn("github", { redirectTo });
}
