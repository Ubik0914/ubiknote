"use client";

import { useEffect, useRef } from "react";

import { useToast } from "@/components/toast";

/**
 * Raise one toast when the page arrives — for a server page with news to
 * give (the sign-in page after a session expired), which cannot call the
 * toast itself. Renders nothing.
 */
export function ToastOnMount({
  variant,
  message,
}: {
  variant: "success" | "error" | "info";
  message: string;
}) {
  const toast = useToast();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !toast) return;
    done.current = true;
    toast.toast(variant, message, { duration: 10_000 });
  }, [toast, variant, message]);
  return null;
}
