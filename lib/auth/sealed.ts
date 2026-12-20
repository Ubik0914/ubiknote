import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { getAuthSecrets } from "@/lib/auth/secrets";

/**
 * Authenticated encryption for values this server hands out and later takes
 * back — every OAuth artifact (lib/oauth/tokens.ts). The holder can carry the value around
 * but cannot read or forge it: only this deployment's AUTH_SECRET decrypts it.
 *
 * Two properties matter beyond "it's encrypted":
 *
 * - **Purpose separation.** The key is derived from AUTH_SECRET *and* a
 *   purpose string, so a sealed value minted for one use cannot be presented
 *   as another. An OAuth refresh token replayed as an access token, or an
 *   authorization code replayed as either, fails to decrypt at all rather
 *   than being caught by a check someone might forget to write.
 * - **Rotation.** Decryption tries every configured secret, newest first, so
 *   an AUTH_SECRET rotation keeps existing values working until
 *   AUTH_SECRET_PREVIOUS is dropped — the same window sessions get
 *   (see lib/auth/secrets.ts).
 *
 * Expiry is carried *inside* the sealed payload and enforced on open, so it
 * cannot be edited by the holder the way a cookie's Max-Age can.
 */

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function deriveKey(secret: string, purpose: string): Buffer {
  return createHash("sha256").update(`websidian:${purpose}:${secret}`).digest();
}

/** Encrypts `plaintext` under the newest AUTH_SECRET for this purpose. */
export function sealRaw(plaintext: string, purpose: string): string {
  const secrets = getAuthSecrets();
  if (secrets.length === 0) {
    throw new Error("AUTH_SECRET is not configured");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secrets[0], purpose), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

/** Decrypts a value sealed for this purpose, or null if it isn't one. */
export function openRaw(value: string, purpose: string): string | null {
  for (const secret of getAuthSecrets()) {
    try {
      const raw = Buffer.from(value, "base64url");
      if (raw.length < IV_LENGTH + AUTH_TAG_LENGTH) return null;
      const iv = raw.subarray(0, IV_LENGTH);
      const tag = raw.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
      const ciphertext = raw.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
      const decipher = createDecipheriv(ALGORITHM, deriveKey(secret, purpose), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    } catch {
      // Wrong secret (rotated out), wrong purpose, or a tampered value — try
      // the next secret, and report "not ours" if none work.
    }
  }
  return null;
}

/** Seconds-since-epoch expiry stamped into every sealed object payload. */
type Expiring = { exp?: number };

/**
 * Seals a JSON payload. `ttlSeconds` stamps an `exp` the opener enforces;
 * omit it for a value that stays valid as long as AUTH_SECRET does (a
 * registered client, say).
 */
export function seal<T extends object>(
  payload: T,
  purpose: string,
  ttlSeconds?: number,
): string {
  const body: T & Expiring =
    ttlSeconds === undefined
      ? payload
      : { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  return sealRaw(JSON.stringify(body), purpose);
}

/**
 * Opens a value sealed by {@link seal}. Returns null when it wasn't sealed
 * for this purpose, was tampered with, was sealed under a secret no longer
 * configured, or has expired.
 */
export function open<T extends object>(value: string, purpose: string): T | null {
  const json = openRaw(value, purpose);
  if (json === null) return null;
  let parsed: (T & Expiring) | null;
  try {
    parsed = JSON.parse(json) as T & Expiring;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  if (typeof parsed.exp === "number" && Date.now() / 1000 >= parsed.exp) return null;
  return parsed;
}
