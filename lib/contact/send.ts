import "server-only";

import { GITHUB_API_URL } from "@/lib/github/hosts";
import { BRAND } from "@/lib/branding";

/**
 * The contact form's receiving end (components/contact-form.tsx), after
 * Navy's "要望はこちらへ！" (lib/feedback/actions.ts there).
 *
 * A message is kept, then turned into an issue on the app's own repository
 * (CONTACT_GITHUB_REPO, `Ubik0914/vaulter` by default) with a token kept for
 * that alone (CONTACT_GITHUB_TOKEN). Kept first, when there is somewhere to
 * keep it — the shared store (UPSTASH_REDIS_REST_*) — so a message whose issue
 * could not be opened is still not lost. It counts as sent when either worked.
 *
 * Nothing that points at the sender goes into the issue: the form asks for
 * no name and no address, and the issue holds the subject, the text, the page
 * it was sent from and a receipt id. The screen never says where it goes.
 */

export const MAX_SUBJECT = 120;
export const MAX_MESSAGE = 5000;

export type ContactInput = { subject: string; message: string; page?: string | null };
export type ContactResult = { ok: true; id: string } | { ok: false; error: "empty" | "failed" };

/** What the form sent, trimmed and capped; null when there is nothing in it. */
export function normalizeContact(
  input: ContactInput,
): { subject: string; message: string; page: string | null } | null {
  const subject = String(input.subject ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_SUBJECT);
  const message = String(input.message ?? "").trim().slice(0, MAX_MESSAGE);
  if (!subject && !message) return null;
  const rawPage = typeof input.page === "string" ? input.page : "";
  // A path on this site and nothing else: never a full URL, never a query.
  const page = /^\/[A-Za-z0-9/_.~%-]{0,199}$/.test(rawPage) ? rawPage : null;
  return { subject: subject || message.split("\n")[0].slice(0, MAX_SUBJECT), message, page };
}

/** The issue's text: the message, and a footer that says where it came from. */
export function issueBody(message: string, page: string | null, id: string): string {
  return [
    message || "（本文なし）",
    "",
    "---",
    `_${BRAND.name} のお問い合わせフォームから（画面: \`${page ?? "-"}\`、受付: \`${id}\`）_`,
  ].join("\n");
}

async function keep(entry: Record<string, unknown>): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return false;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/lpush/contact:requests`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function openIssue(title: string, body: string): Promise<string | null> {
  const token = process.env.CONTACT_GITHUB_TOKEN;
  if (!token) return null;
  const repo = process.env.CONTACT_GITHUB_REPO || "Ubik0914/vaulter";
  try {
    const res = await fetch(`${GITHUB_API_URL}/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": BRAND.userAgent,
      },
      body: JSON.stringify({ title, body }),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { html_url?: string };
    return data.html_url ?? null;
  } catch {
    return null;
  }
}

export async function sendContact(input: ContactInput): Promise<ContactResult> {
  const clean = normalizeContact(input);
  if (!clean) return { ok: false, error: "empty" };
  const id = crypto.randomUUID();
  const kept = await keep({
    id,
    subject: clean.subject,
    message: clean.message,
    page: clean.page,
    at: new Date().toISOString(),
  });
  const issue = await openIssue(clean.subject, issueBody(clean.message, clean.page, id));
  return kept || issue ? { ok: true, id } : { ok: false, error: "failed" };
}
