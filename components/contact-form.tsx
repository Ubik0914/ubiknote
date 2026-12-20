"use client";

import { useId, useState } from "react";

import { emitToast } from "@/components/toast";

type Field = "subject" | "message";
type Errors = Partial<Record<Field, string>>;
type Status = "idle" | "submitting" | "success";

const MAX_SUBJECT = 120;
const MAX_MESSAGE = 5000;

function validate(values: Record<Field, string>): Errors {
  const errors: Errors = {};
  if (!values.message.trim()) errors.message = "本文を入力してください。";
  return errors;
}

/** Why a send did not go through, in the words the form shows. */
function failureText(status: number): string {
  if (status === 429) return "送信が続いたため、受け付けを止めています。しばらくしてから送ってください。";
  if (status === 400) return "本文を入力してください。";
  return "送信できませんでした。時間をおいて、もう一度送ってください。";
}

const EMPTY: Record<Field, string> = { subject: "", message: "" };

/**
 * The contact form (after Navy's "要望はこちらへ！"): a subject and the
 * message, nothing that identifies the sender. What it sends is received by
 * /api/contact (lib/contact/send.ts).
 *
 * `compact` is the form inside Settings: a sent message is reported in a
 * toast and the form empties for the next one, rather than the contact page's
 * full "sent" panel.
 */
export function ContactForm({ compact = false }: { compact?: boolean }) {
  const [values, setValues] = useState<Record<Field, string>>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<Status>("idle");
  const [failure, setFailure] = useState<string | null>(null);
  // Never shown to a person; a form-filling bot fills it, and is ignored.
  const [website, setWebsite] = useState("");
  const baseId = useId();

  function update(field: Field, value: string) {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
    setFailure(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "submitting") return;
    const found = validate(values);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    setErrors({});
    setFailure(null);
    setStatus("submitting");
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: values.subject,
          message: values.message,
          page: window.location.pathname,
          website,
        }),
      });
      if (!res.ok) {
        setStatus("idle");
        setFailure(failureText(res.status));
        return;
      }
    } catch {
      setStatus("idle");
      setFailure(failureText(0));
      return;
    }
    setValues(EMPTY);
    if (compact) {
      setStatus("idle");
      emitToast("success", "送信しました。ありがとうございます。");
    } else {
      setStatus("success");
    }
  }

  if (status === "success") {
    return (
      <div role="status" className="flex flex-col items-center gap-4 py-6 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
          <CheckIcon />
        </span>
        <div className="space-y-1">
          <p className="text-sm font-medium text-ink">送信しました</p>
          <p className="text-sm text-ink-muted">
            お問い合わせありがとうございます。いただいた内容は、今後の改善に使います。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setStatus("idle")}
          className="rounded-lg border border-line px-4 py-2 text-sm text-ink-detail transition hover:bg-fill-soft"
        >
          続けて送信する
        </button>
      </div>
    );
  }

  const submitting = status === "submitting";

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <TextField
        id={`${baseId}-subject`}
        label="件名"
        value={values.subject}
        error={errors.subject}
        disabled={submitting}
        maxLength={MAX_SUBJECT}
        placeholder="例: 検索で見つからないノートがある"
        onChange={(v) => update("subject", v)}
      />
      <TextField
        id={`${baseId}-message`}
        label="本文"
        required
        multiline
        value={values.message}
        error={errors.message}
        disabled={submitting}
        maxLength={MAX_MESSAGE}
        placeholder="質問・要望・不具合の内容を書いてください。"
        onChange={(v) => update("message", v)}
      />
      {/* Off screen and out of the tab order: a person never meets it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>
      <p className="text-xs text-ink-muted">
        名前やメールアドレスは送られません。アクセストークンや、人に見せられないノートの内容は書かないでください。
      </p>
      {failure && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {failure}
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "送信中…" : "送信する"}
      </button>
    </form>
  );
}

function TextField({
  id,
  label,
  value,
  error,
  onChange,
  type = "text",
  required = false,
  multiline = false,
  disabled = false,
  autoComplete,
  maxLength,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
  multiline?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
}) {
  const errorId = `${id}-error`;
  const shared = {
    id,
    value,
    disabled,
    maxLength,
    placeholder,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(e.target.value),
    className: [
      "w-full rounded-lg border bg-surface px-3 py-2 text-sm text-ink outline-none transition placeholder:text-ink-quiet focus:border-blue-400 disabled:opacity-60",
      error
        ? "border-red-400 dark:border-red-500"
        : "border-line",
    ].join(" "),
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-ink-soft">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      {multiline ? (
        <textarea {...shared} rows={5} className={`${shared.className} resize-y`} />
      ) : (
        <input {...shared} type={type} autoComplete={autoComplete} />
      )}
      {error && (
        <p id={errorId} className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
