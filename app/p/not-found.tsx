import Link from "next/link";

import { BRAND } from "@/lib/branding";

// A published page that is not there — never published, or taken down. A real
// 404 rather than the app's usual redirect to the docs (app/not-found.tsx):
// turning publishing off has to leave nothing at the address.
export default function PublishedNotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-deep px-6 text-center text-ink">
      <p className="text-5xl font-semibold text-ink-muted">404</p>
      <p className="text-sm text-ink-muted">This page is not published.</p>
      <Link href="/docs" className="text-sm text-[var(--wsd-link)] hover:underline">
        {BRAND.name}
      </Link>
    </div>
  );
}
