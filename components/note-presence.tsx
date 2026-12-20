"use client";

import { useState } from "react";

import { useT } from "@/components/i18n";
import { avatarUrl, profileUrl, type Collaborator } from "@/lib/workspace/presence";

/** How many faces before the rest are summed up as "N more". */
const MAX_FACES = 4;

/**
 * The other people on this note, as their GitHub avatars.
 *
 * An editor's face has a ring in the accent colour and a pen badge; a reader's
 * has neither. Each face links to the GitHub profile and names the person and
 * what they are doing in its tooltip. Nothing is drawn when nobody else is
 * here, so a note used by one person looks exactly as it always did.
 */
export function NotePresence({ collaborators }: { collaborators: Collaborator[] }) {
  const t = useT();
  if (collaborators.length === 0) return null;
  const shown = collaborators.slice(0, MAX_FACES);
  const rest = collaborators.length - shown.length;
  return (
    <div
      className="flex shrink-0 items-center pl-2"
      role="group"
      aria-label={t("presence.label")}
      data-note-presence
    >
      {shown.map((c, i) => {
        const label = t(c.editing ? "presence.editing" : "presence.viewing", { name: c.login });
        return (
          <a
            key={c.login}
            href={profileUrl(c.login)}
            target="_blank"
            rel="noreferrer"
            aria-label={label}
            data-tooltip={label}
            data-presence-state={c.editing ? "editing" : "viewing"}
            className={`relative inline-flex h-7 w-7 shrink-0 rounded-full bg-fill ${
              i > 0 ? "-ml-1.5" : ""
            } ${
              c.editing
                ? "ring-2 ring-[var(--wsd-accent,#3b82f6)] ring-offset-1 ring-offset-[var(--wsd-bg,transparent)]"
                : "ring-1 ring-black/10 dark:ring-white/15"
            }`}
          >
            <Face login={c.login} />
            {c.editing && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--wsd-accent,#3b82f6)] text-white"
              >
                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              </span>
            )}
          </a>
        );
      })}
      {rest > 0 && (
        <span
          className="-ml-1.5 inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-fill px-1.5 text-xs text-ink-label ring-1 ring-black/10 dark:ring-white/15"
          data-tooltip={collaborators
            .slice(MAX_FACES)
            .map((c) => `@${c.login}`)
            .join(", ")}
          aria-label={t("presence.more", { count: rest })}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}

/**
 * The avatar, or the login's first letter when it cannot be loaded (blocked by
 * a network policy, or a GitHub Enterprise host without public avatars), so a
 * person never shows as a broken image.
 */
function Face({ login }: { login: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-fill text-xs font-semibold text-ink-label uppercase"
      >
        {login.slice(0, 1)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- GitHub's avatar, sized by query
    <img
      src={avatarUrl(login, 28)}
      alt=""
      width={28}
      height={28}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-7 w-7 rounded-full"
    />
  );
}
