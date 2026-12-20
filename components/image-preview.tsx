"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

type PreviewTarget = { src: string; alt?: string };

type ImagePreviewValue = {
  /** Open the lightbox on `src` (an asset URL or image link). */
  preview: (src: string, alt?: string) => void;
};

const ImagePreviewContext = createContext<ImagePreviewValue | null>(null);

/**
 * Provides a full-screen image lightbox for the workspace. Any descendant (a note's
 * embedded image, a sidebar image row) calls `preview(src)` to open it;
 * clicking the backdrop, the close button, or pressing Escape dismisses it.
 * Nullable via {@link useImagePreview} so shared components (e.g. MarkdownView,
 * also used by the docs site) degrade to plain images when no provider is set.
 */
export function ImagePreviewProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<PreviewTarget | null>(null);

  const preview = useCallback((src: string, alt?: string) => {
    setTarget({ src, alt });
  }, []);

  useEffect(() => {
    if (!target) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setTarget(null);
      }
    }
    // Capture so Escape closes the lightbox before any note-level handler.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [target]);

  return (
    <ImagePreviewContext.Provider value={{ preview }}>
      {children}
      {target && (
        <div
          className="wsd-fade-in fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-label={target.alt || "Image preview"}
        >
          <button
            type="button"
            onClick={() => setTarget(null)}
            aria-label="Close preview"
            className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
          >
            <CloseIcon />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element -- workspace assets are
              proxied through /api/github/asset; next/image can't optimise them. */}
          <img
            src={target.src}
            alt={target.alt ?? ""}
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />
        </div>
      )}
    </ImagePreviewContext.Provider>
  );
}

/** Access the lightbox opener, or `null` when rendered outside a provider. */
export function useImagePreview(): ImagePreviewValue | null {
  return useContext(ImagePreviewContext);
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}
