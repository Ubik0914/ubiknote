// Small line icons for spots that used to borrow a character — an emoji, ✓,
// ↗, ▲ — as a picture. The interface draws its marks, it does not type them:
// an emoji is a different picture on every system and reads as decoration, and
// a symbol character takes the size and weight of whatever font it lands in.
// The rest of the interface's icons are in workspace-icons.tsx and
// file-tree-icons.tsx; these are the ones nothing there covered.

type Props = { className?: string };

function Svg({ className, size = 14, children }: Props & { size?: number; children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

/** A tick: something chosen or done. */
export function CheckMarkIcon({ className, size }: Props & { size?: number }) {
  return (
    <Svg className={className} size={size}>
      <path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

/** A cross: false, or not done. */
export function CrossMarkIcon({ className, size }: Props & { size?: number }) {
  return (
    <Svg className={className} size={size}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Svg>
  );
}

/** Opens somewhere else: a new tab. */
export function ExternalIcon({ className }: Props) {
  return (
    <Svg className={className}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </Svg>
  );
}

/** A column's sort direction: up for ascending, down for descending. */
export function SortIcon({ desc, className }: Props & { desc: boolean }) {
  return (
    <Svg className={className} size={12}>
      {desc ? <path d="M12 5v14M6 13l6 6 6-6" /> : <path d="M12 19V5M6 11l6-6 6 6" />}
    </Svg>
  );
}

/** Add a text card. */
export function TextCardIcon({ className }: Props) {
  return (
    <Svg className={className} size={16}>
      <path d="M5 6V5h14v1M12 5v14M9 19h6" />
    </Svg>
  );
}

/** Add a group: a dashed frame. */
export function GroupFrameIcon({ className }: Props) {
  return (
    <Svg className={className} size={16}>
      <rect x="3" y="4" width="18" height="16" rx="2" strokeDasharray="3 3" />
    </Svg>
  );
}

/** Fit everything in view: four corners. */
export function FitViewIcon({ className }: Props) {
  return (
    <Svg className={className} size={16}>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </Svg>
  );
}
