"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { tapHaptic } from "@/lib/haptics";
import { storageKey } from "@/lib/branding";

type ToastVariant = "success" | "error" | "info";

export type ToastAction = { label: string; onClick: () => void };

// Event-driven toasts. A caller anywhere in the tree (e.g. the save flow) can
// dispatch this window event to raise a popup without reaching for the React
// context — the ToastProvider listens for it. The event carries the same
// payload as `toast(...)`; `detail` is passed by reference (window events
// aren't structured-cloned), so an action's `onClick` survives intact.
export const TOAST_EVENT = "workspace:toast";

export type ToastEventDetail = {
  variant: ToastVariant;
  message: string;
  action?: ToastAction;
  duration?: number;
};

/**
 * Raise a toast by dispatching a `workspace:toast` window event, decoupled from the
 * React context. Used where a popup should follow a discrete event (a save
 * committing, wiki links updating) rather than a direct context call. No-op
 * during SSR, and silently drops if no ToastProvider is mounted to catch it.
 */
export function emitToast(
  variant: ToastVariant,
  message: string,
  opts?: { action?: ToastAction; duration?: number },
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ToastEventDetail>(TOAST_EVENT, {
      detail: {
        variant,
        message,
        action: opts?.action,
        duration: opts?.duration,
      },
    }),
  );
}

/**
 * Raise a toast on the next page load instead of this one.
 *
 * For a write that ends in a hard navigation — the page it would have been
 * raised on is about to be thrown away, and so is the provider holding it.
 * Kept in `sessionStorage`, so it is this tab's and lives exactly until the
 * next provider mounts and shows it.
 */
const PENDING_TOAST_KEY = storageKey("pendingToast");

export function emitToastAfterReload(variant: ToastVariant, message: string): void {
  try {
    sessionStorage.setItem(PENDING_TOAST_KEY, JSON.stringify({ variant, message }));
  } catch {
    // No storage: the page that lands is its own evidence the write worked.
  }
}

function takePendingToast(): { variant: ToastVariant; message: string } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_TOAST_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_TOAST_KEY);
    const v = JSON.parse(raw) as { variant?: unknown; message?: unknown };
    if (
      (v.variant === "success" || v.variant === "error" || v.variant === "info") &&
      typeof v.message === "string"
    ) {
      return { variant: v.variant, message: v.message };
    }
  } catch {
    // Unreadable: drop it.
  }
  return null;
}

type ToastItem = {
  id: number;
  variant: ToastVariant;
  message: string;
  action?: ToastAction;
  /** On its way out: collapsing, so the ones below close the gap. */
  leaving?: boolean;
};

type ToastContextValue = {
  toast: (
    variant: ToastVariant,
    message: string,
    opts?: { action?: ToastAction; duration?: number },
  ) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

/** Nullable so components outside a provider (e.g. in tests) degrade silently. */
export function useToast(): ToastContextValue | null {
  return useContext(ToastContext);
}

// Errors linger longer so a user looking away still catches them; toasts with
// an action (Undo / Retry) linger longer still so the button is reachable.
const DURATION: Record<ToastVariant, number> = {
  success: 4000,
  info: 4000,
  error: 8000,
};
const ACTION_DURATION = 10000;
const MAX_VISIBLE = 3;
/** How long a toast takes to go: its exit, then the gap closing behind it. */
const LEAVE_MS = 260;
/** A toast let go of after being held gets this long again, not its whole time. */
const RESUME_MS = 2500;

const subscribeNothing = () => () => {};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  // Out in two steps: marked leaving (it plays its exit and its row
  // collapses, so the toasts below slide up rather than jump), then removed.
  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), LEAVE_MS);
  }, []);

  // Held while a finger or the pointer is on it: a toast being read, or being
  // swiped, must not leave on its own in the middle of that.
  const hold = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);
  const release = useCallback(
    (id: number) => {
      if (timers.current.has(id)) return;
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), RESUME_MS),
      );
    },
    [dismiss],
  );

  const toast = useCallback<ToastContextValue["toast"]>(
    (variant, message, opts) => {
      const id = ++idRef.current;
      setToasts((prev) => [
        ...prev.slice(-(MAX_VISIBLE - 1)),
        { id, variant, message, action: opts?.action },
      ]);
      const duration =
        opts?.duration ?? (opts?.action ? ACTION_DURATION : DURATION[variant]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), duration),
      );
    },
    [dismiss],
  );

  // Bridge window `workspace:toast` events onto the same queue, so event-driven
  // callers (see `emitToast`) raise popups without the context. `toast` is
  // stable, so this subscribes once for the provider's lifetime.
  useEffect(() => {
    const onToastEvent = (e: Event) => {
      const detail = (e as CustomEvent<ToastEventDetail>).detail;
      if (!detail) return;
      toast(detail.variant, detail.message, {
        action: detail.action,
        duration: detail.duration,
      });
    };
    window.addEventListener(TOAST_EVENT, onToastEvent);
    return () => window.removeEventListener(TOAST_EVENT, onToastEvent);
  }, [toast]);

  // A result handed over from the page before a hard navigation.
  useEffect(() => {
    const pending = takePendingToast();
    if (pending) toast(pending.variant, pending.message);
  }, [toast]);

  // `toast` is stable (memoized on `dismiss`), so this context value only
  // changes when it must — no ref-write during render.
  const value = useMemo<ToastContextValue>(() => ({ toast }), [toast]);
  // The stack is drawn once the page has hydrated, never on the server or in
  // the first client render: the provider sits at the root of every page, and
  // a portal that exists on one side of hydration and not the other is a
  // mismatch on all of them.
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {mounted &&
        createPortal(
          <div // Phone: at the top, under the header. Desktop: at the bottom right,
            // stacked above the FAB (bottom-6, h-14) — the top right is where
            // the page's buttons are, and a toast over them hid them until it
            // went.
            // In front of everything — dialogs, sheets, the settings window,
            // the image preview (z-100, the highest of the rest): a notice
            // that lands behind the thing it is about goes unread.
            className="pointer-events-none fixed right-4 top-[calc(var(--header-h)+60px)] z-[1000] flex w-[calc(100%-2rem)] max-w-sm flex-col items-end md:top-auto md:right-6 md:bottom-[calc(1.5rem+3.5rem+0.75rem+var(--wsd-safe-bottom))]">
            {toasts.map((t) => (
              // The row collapses (grid 1fr → 0fr, with its gap inside it)
              // as the toast leaves, so the stack closes up smoothly.
              <div
                key={t.id}
                className={`grid w-full transition-[grid-template-rows] ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  t.leaving ? "grid-rows-[0fr]" : "grid-rows-[1fr]"
                }`}
                style={{ transitionDuration: `${LEAVE_MS}ms` }}
              >
                <div className={`min-h-0 ${t.leaving ? "overflow-hidden" : ""}`}>
                  <div className="pb-2">
                    <ToastCard
                      toast={t}
                      onDismiss={() => dismiss(t.id)}
                      onHold={() => hold(t.id)}
                      onRelease={() => release(t.id)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

const VARIANT_STYLES: Record<ToastVariant, string> = {
  success: "bg-emerald-600 text-white",
  error: "bg-red-600 text-white",
  info: "bg-zinc-800 text-white dark:bg-zinc-700",
};

/**
 * One toast, which can be swiped away.
 *
 * Sideways either way, or up — on a phone the stack sits at the top of the
 * screen, so "up and away" is as natural as "off the side". (On a desktop it
 * sits at the bottom right, where sideways is the gesture that reads.) It follows the finger (or a
 * dragged mouse), fading as it goes, and stays level — it slides, it does not
 * tilt. Let go far enough out, or with a flick, and it is
 * thrown the rest of the way and dismissed; otherwise it springs back.
 *
 * Any touch holds its timer, so a toast being read or swiped never leaves on
 * its own mid-gesture; letting go gives it a few seconds more.
 *
 * Pointer events rather than touch events so a mouse can do it too, and
 * `touch-action: none` on the card so the browser hands over every direction
 * instead of keeping vertical movement for scrolling.
 */
const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const THROW = "cubic-bezier(0.32, 0.72, 0, 1)";

function setStyles(el: HTMLElement | null, styles: Record<string, string>): void {
  if (!el) return;
  for (const [name, value] of Object.entries(styles)) {
    if (value === "") el.style.removeProperty(name);
    else el.style.setProperty(name, value);
  }
}

function ToastCard({
  toast,
  onDismiss,
  onHold,
  onRelease,
}: {
  toast: ToastItem;
  onDismiss: () => void;
  onHold: () => void;
  onRelease: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{
    id: number;
    x0: number;
    y0: number;
    dx: number;
    dy: number;
    lastX: number;
    lastY: number;
    lastT: number;
    vx: number;
    vy: number;
    moved: boolean;
  } | null>(null);
  const [thrown, setThrown] = useState(false);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    onHold();
    // The buttons are for pressing; a drag that starts on one is not a swipe.
    if ((e.target as Element).closest("button")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      dx: 0,
      dy: 0,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: e.timeStamp,
      vx: 0,
      vy: 0,
      moved: false,
    };
    setStyles(ref.current, { transition: "none" });
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el || e.pointerId !== d.id) return;
    d.dx = e.clientX - d.x0;
    // Up freely; down only a little, with resistance — there is nowhere to
    // throw it downward.
    const rawDy = e.clientY - d.y0;
    d.dy = rawDy < 0 ? rawDy : 24 * (1 - 1 / (rawDy / 24 + 1));
    if (Math.abs(d.dx) > 3 || Math.abs(rawDy) > 3) d.moved = true;
    const width = el.offsetWidth || 320;
    const away = Math.min(1, Math.max(Math.abs(d.dx) / width, -d.dy / 90));
    setStyles(el, {
      translate: `${d.dx}px ${d.dy}px`,
      opacity: (1 - away * 0.75).toFixed(3),
    });
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) {
      d.vx = 0.7 * ((e.clientX - d.lastX) / dt) + 0.3 * d.vx;
      d.vy = 0.7 * ((e.clientY - d.lastY) / dt) + 0.3 * d.vy;
    }
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null;
    const el = ref.current;
    if (!d || !el || e.pointerId !== d.id) {
      onRelease();
      return;
    }
    const width = el.offsetWidth || 320;
    const sideways = Math.abs(d.dx) > width * 0.35 || Math.abs(d.vx) > 0.5;
    const upward = d.dy < -40 || d.vy < -0.5;
    if (d.moved && (sideways || upward)) {
      // Thrown: on in the direction it was going, gone, then dismissed.
      setThrown(true);
      const horizontal = sideways && Math.abs(d.dx) >= Math.abs(d.dy);
      const x = horizontal ? Math.sign(d.dx || d.vx) * (width + 48) : d.dx;
      const y = horizontal ? d.dy : -120;
      setStyles(el, {
        transition: `translate 220ms ${THROW}, opacity 200ms ease-out`,
        translate: `${x}px ${y}px`,
        opacity: "0",
      });
      tapHaptic();
      window.setTimeout(onDismiss, 180);
      return;
    }
    // Not far enough: back where it was, with a spring.
    setStyles(el, {
      transition: `translate 420ms ${SPRING}, opacity 200ms ease-out`,
      translate: "0px 0px",
      opacity: "1",
    });
    onRelease();
  }

  return (
    <div
      ref={ref}
      role={toast.variant === "error" ? "alert" : "status"}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onMouseEnter={onHold}
      onMouseLeave={() => {
        if (!drag.current) onRelease();
      }}
      // A toast going on its own slides out to the side it would be swiped
      // to; one that was thrown is already gone and keeps where it went.
      className={`${toast.leaving ? (thrown ? "" : "wsd-toast-out") : "wsd-toast-in"} pointer-events-auto flex w-full cursor-grab touch-none select-none items-center gap-3 rounded-lg px-4 py-2.5 text-sm shadow-lg active:cursor-grabbing ${VARIANT_STYLES[toast.variant]}`}
    >
      <span className="shrink-0">
        {toast.variant === "success" ? (
          <CheckCircleIcon />
        ) : toast.variant === "error" ? (
          <AlertCircleIcon />
        ) : (
          <InfoIcon />
        )}
      </span>
      <span className="min-w-0 flex-1 break-words">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            onDismiss();
            toast.action!.onClick();
          }}
          className="shrink-0 rounded-md bg-white/20 px-2.5 py-1 text-xs font-semibold hover:bg-white/30"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="shrink-0 rounded-md p-1 text-white/70 hover:bg-white/20 hover:text-white"
      >
        <XIcon />
      </button>
    </div>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m8.5 12 2.5 2.5L16 9" />
    </svg>
  );
}

function AlertCircleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
