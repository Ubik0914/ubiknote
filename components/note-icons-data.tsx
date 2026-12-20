import type { ReactNode } from "react";

// Data and rendering for the note page-icon picker (components/icon-picker.tsx).
//
// An icon is stored in the note's frontmatter as a plain string: an emoji
// (`icon: 🚀`) kept verbatim, or an SVG icon as `svg:<id>` (`icon: svg:rocket`).
// NoteGlyph renders either — an emoji as text, a known SVG id as its drawing,
// and an unknown value as text so a hand-typed value still shows *something*.

/** Prefix that marks a stored icon as one of the built-in SVGs below. */
export const SVG_ICON_PREFIX = "svg:";

// Every SVG shares these attributes; `1em` ties the drawing's size to the
// surrounding font-size, so the same text-* class sizes an emoji and an icon
// alike, and the slight negative baseline shift sits it on the text baseline.
function glyph(children: ReactNode): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="inline-block align-[-0.15em]"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** The built-in SVG icons, keyed by the id stored after `svg:`. */
export const SVG_ICONS: Record<string, ReactNode> = {
  star: glyph(<path d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z" />),
  heart: glyph(<path d="M20.8 6.6a5 5 0 0 0-7.1 0L12 8.3l-1.7-1.7a5 5 0 1 0-7.1 7.1L12 21l8.8-8.9a5 5 0 0 0 0-5.5z" />),
  flag: glyph(<><path d="M4 21V4" /><path d="M4 4h12l-2 4 2 4H4" /></>),
  bookmark: glyph(<path d="M6 3h12v18l-6-4-6 4z" />),
  check: glyph(<><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></>),
  bell: glyph(<><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M10.5 21a2 2 0 0 0 3 0" /></>),
  calendar: glyph(<><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /></>),
  clock: glyph(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  pin: glyph(<><path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>),
  folder: glyph(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />),
  file: glyph(<><path d="M6 2h8l4 4v16H6z" /><path d="M14 2v4h4" /></>),
  tag: glyph(<><path d="M3 12V4h8l9 9-8 8z" /><circle cx="7.5" cy="7.5" r="1.2" /></>),
  lightbulb: glyph(<><path d="M9 18h6" /><path d="M10 21h4" /><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z" /></>),
  flame: glyph(<path d="M12 2c0 4 3 5 3 9a3 3 0 1 1-6 0c0-1 .5-2 1-2.5C8 11 7 13 7 15a5 5 0 0 0 10 0c0-5-5-7-5-13z" />),
  rocket: glyph(<><path d="M5 15c-1 1-1.5 4-1.5 4s3-.5 4-1.5" /><path d="M9 15l-3-3c6-9 11-9 11-9s0 5-9 11z" /><circle cx="14.5" cy="9.5" r="1.3" /></>),
  target: glyph(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.3" /></>),
  bug: glyph(<><rect x="8" y="7" width="8" height="12" rx="4" /><path d="M8 11H3M21 11h-5M8 15H4M20 15h-4M9 7l-1.5-2M15 7l1.5-2M12 7V4" /></>),
  chat: glyph(<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z" />),
  book: glyph(<path d="M4 4h11a2 2 0 0 1 2 2v14H6a2 2 0 0 0-2 2z M17 6h3v14" />),
  pencil: glyph(<path d="M4 20l1-4L16 5l3 3L8 19z" />),
  trash: glyph(<><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" /></>),
  camera: glyph(<><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="3.5" /></>),
  image: glyph(<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="M21 17l-5-5L5 20" /></>),
  music: glyph(<><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>),
  video: glyph(<><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3z" /></>),
  link: glyph(<><path d="M9 15l6-6" /><path d="M10 6l1-1a4 4 0 0 1 6 6l-1 1" /><path d="M14 18l-1 1a4 4 0 0 1-6-6l1-1" /></>),
  lock: glyph(<><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>),
  key: glyph(<><circle cx="8" cy="8" r="4" /><path d="M11 11l9 9M17 17l2-2M15 19l2-2" /></>),
  gear: glyph(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></>),
  home: glyph(<path d="M3 11l9-8 9 8M5 10v10h14V10" />),
  user: glyph(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>),
  users: glyph(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 21a6.5 6.5 0 0 1 13 0" /><path d="M16 5a3.5 3.5 0 0 1 0 7M18 21a6 6 0 0 0-3-5.2" /></>),
  mail: glyph(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>),
  globe: glyph(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  cloud: glyph(<path d="M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.3A4 4 0 0 1 17 18z" />),
  sun: glyph(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" /></>),
  moon: glyph(<path d="M20 13A8 8 0 1 1 11 4a6 6 0 0 0 9 9z" />),
  coffee: glyph(<><path d="M4 8h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M17 9h2a2 2 0 0 1 0 5h-2" /><path d="M7 2v2M11 2v2" /></>),
  gift: glyph(<><rect x="3" y="8" width="18" height="5" rx="1" /><path d="M5 13v8h14v-8M12 8v13" /><path d="M12 8S10 3 7.5 4.5 10 8 12 8zM12 8s2-5 4.5-3.5S14 8 12 8z" /></>),
  trophy: glyph(<><path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M10 14h4M9 21h6M12 14v3" /></>),
  bolt: glyph(<path d="M13 2L4 14h7l-1 8 9-12h-7z" />),
  leaf: glyph(<><path d="M4 20c0-9 7-16 16-16 0 9-7 16-16 16z" /><path d="M4 20c4-6 8-9 12-10" /></>),
  warning: glyph(<><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" /></>),
  info: glyph(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>),
  question: glyph(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 0 1 4 2c0 1.5-2 2-2 3.5M12 17h.01" /></>),
  map: glyph(<path d="M9 4l6 2 6-2v14l-6 2-6-2-6 2V6zM9 4v14M15 6v14" />),
  code: glyph(<path d="M8 8l-4 4 4 4M16 8l4 4-4 4" />),
  terminal: glyph(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3 3-3 3M13 15h4" /></>),
  database: glyph(<><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>),
  chart: glyph(<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8" />),
  cart: glyph(<><circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h2l2.5 13h12l2-9H6" /></>),
  coins: glyph(<><ellipse cx="9" cy="7" rx="6" ry="3" /><path d="M3 7v5c0 1.7 2.7 3 6 3M3 12v5c0 1.7 2.7 3 6 3" /><circle cx="16" cy="15" r="5" /></>),
  compass: glyph(<><circle cx="12" cy="12" r="9" /><path d="M16 8l-2 6-6 2 2-6z" /></>),
  music2: glyph(<><path d="M12 3v12" /><circle cx="9" cy="16" r="3" /><path d="M12 3l6 2" /></>),
  award: glyph(<><circle cx="12" cy="9" r="6" /><path d="M9 14l-2 7 5-3 5 3-2-7" /></>),
  eye: glyph(<><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></>),
  paperclip: glyph(<path d="M20 11l-8 8a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7" />),
};

/** The SVG ids, in display order. */
export const SVG_ICON_IDS = Object.keys(SVG_ICONS);

/** Emoji offered by the picker, grouped so the grid can show category headers. */
export const EMOJI_CATEGORIES: { label: string; emoji: readonly string[] }[] = [
  {
    label: "Objects",
    emoji: ["📝", "📄", "📃", "📑", "🗒️", "📚", "📖", "🔖", "📌", "📍", "✅", "☑️", "🎯", "💡", "🔥", "🚀", "⭐", "🌟", "✨", "💬", "🗂️", "📁", "📂", "🗃️", "🧩", "🔑", "🔒", "🔓", "🔗", "📎", "✂️", "📐", "📏", "🧰", "🔧", "🔨", "🛠️", "⚙️", "🧪", "🔬", "🔭", "💰", "💳", "🎁", "🏆", "🥇", "🚩", "🏁", "🕯️", "🔋"],
  },
  {
    label: "Tech",
    emoji: ["💻", "🖥️", "📱", "⌨️", "🖱️", "🖨️", "💾", "💿", "📷", "📸", "🎥", "🎬", "🎧", "🎮", "🕹️", "📡", "🔌", "🧮", "📟", "☎️"],
  },
  {
    label: "Smileys",
    emoji: ["😀", "😃", "😄", "😁", "😅", "😂", "🙂", "😉", "😊", "😍", "😘", "😎", "🤓", "🧐", "🤔", "🤨", "😐", "😴", "🤯", "😱", "🥳", "😇", "🙃", "😬", "😭", "😡", "🤗", "🤫", "🤐", "😤"],
  },
  {
    label: "People",
    emoji: ["👍", "👎", "👏", "🙏", "💪", "🤝", "👀", "🧠", "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "💔", "💯", "🎉", "🎊", "🔔", "👑", "🎓", "🧑‍💻", "🤷", "🙌"],
  },
  {
    label: "Nature",
    emoji: ["🐶", "🐱", "🦊", "🐻", "🐼", "🐨", "🐸", "🐵", "🦁", "🐯", "🐷", "🐮", "🐔", "🦄", "🐢", "🐝", "🦋", "🌳", "🌲", "🌵", "🌸", "🌼", "🌻", "🍀", "🍁", "🌙", "☀️", "⚡", "💧", "🌊", "🌈", "❄️"],
  },
  {
    label: "Food",
    emoji: ["🍎", "🍊", "🍋", "🍓", "🍇", "🍉", "🍌", "🍔", "🍟", "🍕", "🌮", "🍜", "🍣", "🍱", "🍙", "🍰", "🍩", "🍪", "🍫", "☕", "🍵", "🍺", "🍷", "🥂"],
  },
  {
    label: "Travel & Time",
    emoji: ["✈️", "🚗", "🚕", "🚆", "🚲", "🛵", "🏠", "🏢", "🏫", "🗺️", "🧭", "⛰️", "🏖️", "📅", "📆", "⏰", "⏱️", "⌛", "🕐"],
  },
  {
    label: "Symbols",
    emoji: ["✅", "❌", "⭕", "❗", "❓", "⚠️", "♻️", "➕", "➖", "✔️", "✖️", "⬆️", "⬇️", "⬅️", "➡️", "🔼", "🔽", "🔄", "🔁", "💲", "🆕", "🆗", "🔝", "💠", "🟢", "🟡", "🔴", "🔵", "🟣", "⚫", "⚪"],
  },
];

/** True when a stored icon value names one of the built-in SVGs. */
export function isSvgIcon(value: string): boolean {
  return value.startsWith(SVG_ICON_PREFIX) && value.slice(SVG_ICON_PREFIX.length) in SVG_ICONS;
}

/**
 * Render a stored icon value: a known `svg:<id>` as its drawing, anything else
 * (an emoji, or a hand-typed value) as text. Size and colour come from the
 * surrounding font via `className` — the SVG is drawn at `1em`.
 */
export function NoteGlyph({
  value,
  className,
  testid,
}: {
  value: string;
  className?: string;
  testid?: string;
}) {
  const svg = value.startsWith(SVG_ICON_PREFIX)
    ? SVG_ICONS[value.slice(SVG_ICON_PREFIX.length)]
    : null;
  // An SVG icon's lines take the heading colour (the strokes are
  // `currentColor`, so colouring the span is enough). `--wsd-heading` defaults
  // to `inherit`, so an unthemed note just keeps the surrounding text colour.
  // Emoji are left alone — they carry their own colours.
  return (
    <span
      data-testid={testid}
      className={className}
      style={svg ? { color: "var(--wsd-heading)" } : undefined}
      aria-hidden="true"
    >
      {svg ?? value}
    </span>
  );
}
