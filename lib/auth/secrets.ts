import "server-only";

/**
 * AUTH_SECRET rotation support (VAULT-008).
 *
 * Auth.js encrypts session JWTs with the FIRST secret in the array and tries
 * every entry when decrypting. Rotation procedure:
 *   1. Move the current value of AUTH_SECRET into AUTH_SECRET_PREVIOUS.
 *   2. Set AUTH_SECRET to a freshly generated secret (`npx auth secret`).
 *   3. Deploy. Existing sessions keep working; new sessions use the new key.
 *   4. After the session maxAge has elapsed, remove AUTH_SECRET_PREVIOUS.
 */
export function getAuthSecrets(): string[] {
  return [process.env.AUTH_SECRET, process.env.AUTH_SECRET_PREVIOUS].filter(
    (secret): secret is string => typeof secret === "string" && secret.length > 0,
  );
}
