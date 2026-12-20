import type { Metadata } from "next";
import Link from "next/link";

import { ContactForm } from "@/components/contact-form";
import { BRAND } from "@/lib/branding";

export const metadata: Metadata = {
  title: "お問い合わせ",
  description: `${BRAND.name} へのお問い合わせフォーム。`,
  alternates: { canonical: "/contact" },
  openGraph: {
    type: "website",
    title: "お問い合わせ",
    description: `${BRAND.name} へのお問い合わせフォーム。`,
    url: "/contact",
  },
};

export default function ContactPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 p-6 md:p-8">
      <div className="w-full max-w-lg rounded-xl border border-line-subtle bg-surface p-6 shadow-sm md:p-8">
        <div className="mb-6 space-y-1">
          <h1 className="text-lg font-semibold text-ink">
            お問い合わせ
          </h1>
          <p className="text-sm text-ink-muted">
            ご質問・ご要望をお送りください。<span className="text-red-500">*</span>{" "}
            は必須項目です。
          </p>
        </div>
        <ContactForm />
      </div>
      <Link
        href="/docs"
        className="text-xs text-ink-quiet transition hover:text-ink-detail"
      >
        ドキュメント
      </Link>
    </div>
  );
}
