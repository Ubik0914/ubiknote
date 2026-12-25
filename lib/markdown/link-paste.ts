// Pasting a link: what a pasted URL can become, as text in the note file.
//
// Pasting a URL is ambiguous — sometimes you want the address itself, sometimes
// a tidy reference to it, sometimes the thing it points at. This module decides
// which of those a given URL can offer; `link-paste-menu.ts` presents them and
// `markdown-view.tsx` renders the results.
//
// Embeds and bookmarks are written as fenced blocks holding nothing but the
// original URL, the same shape `mermaid` and `drawio` already use. The note
// therefore never contains HTML, stays readable in any other Markdown editor
// (a code block with a URL in it), and the rendering — including anything in an
// iframe — is built by our own components from that URL rather than from
// markup a note supplied.

import { isEmbeddable } from "@/lib/markdown/link-embed";
import { IMAGE_EXTENSIONS } from "@/lib/workspace/path";

/** How a pasted URL should be written into the note. */
export type LinkPasteKind = "url" | "embed" | "bookmark" | "mention" | "import";

export type LinkPasteChoice = {
  kind: LinkPasteKind;
  label: string;
  /** One-line explanation of what this inserts. */
  detail: string;
  /**
   * The text to insert. Empty for `import`, whose text is the page itself and
   * so has to be fetched — see `link-paste-menu.ts`.
   */
  markdown: string;
};

/**
 * True for a single, whole http(s) URL — the only shape worth offering a
 * choice for. Anything with inner whitespace is prose that happens to contain
 * a link, and a non-http scheme (`javascript:`, `data:`, …) is never a link
 * here.
 */
export function isHttpUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const { protocol } = new URL(trimmed);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** True when the URL's path ends in an extension the note renderer can show. */
export function isImageUrl(url: string): boolean {
  let pathname: string;
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    return false;
  }
  return IMAGE_EXTENSIONS.some((ext) => pathname.endsWith(ext));
}

/**
 * Short, readable stand-in for a URL — its host without `www.`. Used as the
 * link text for a mention, so a paragraph reads as prose instead of being
 * interrupted by a full address.
 */
export function mentionLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** `[` and `]` would end the link text early. */
function escapeLinkText(text: string): string {
  return text.replace(/([[\]])/g, "\\$1");
}

/** A target containing brackets or spaces has to be wrapped to stay one link. */
function escapeLinkTarget(url: string): string {
  return /[()\s]/.test(url) ? `<${url}>` : url;
}

/**
 * An inline link, with both halves escaped. The one definition of the shape,
 * so the menu, the toolbar button and the after-the-fact title swap cannot
 * drift apart on how a bracket or a space is handled.
 */
export function inlineLink(label: string, url: string): string {
  return `[${escapeLinkText(label)}](${escapeLinkTarget(url)})`;
}

/** A fenced block carrying just the URL, for the renderer to expand. */
function fence(lang: string, url: string): string {
  return `\`\`\`${lang}\n${url}\n\`\`\``;
}

/**
 * The choices offered for a pasted URL, in menu order. `selection` is the text
 * the paste is replacing, if any — with a selection, "URL" keeps that text and
 * turns it into a link, which is what pasting a URL over a phrase should do.
 *
 * Embed is offered only when there is actually something to embed: an image the
 * renderer can show inline, or a provider on the allowlist it can play. For
 * anything else it would be a button that quietly does nothing, so it is left
 * out rather than shown and disappointing.
 */
export function linkPasteChoices(
  url: string,
  selection = "",
): LinkPasteChoice[] {
  const target = escapeLinkTarget(url);
  const selected = selection.trim();
  const choices: LinkPasteChoice[] = [
    {
      kind: "url",
      label: "URL",
      detail: selected ? "選択したテキストをリンクにする" : "アドレスを貼り付ける",
      markdown: selected ? inlineLink(selected, url) : url,
    },
  ];

  if (isImageUrl(url)) {
    choices.push({
      kind: "embed",
      label: "埋め込み",
      detail: "画像として表示する",
      markdown: `![${escapeLinkText(selected)}](${target})`,
    });
  } else if (isEmbeddable(url)) {
    choices.push({
      kind: "embed",
      label: "埋め込み",
      detail: "プレイヤーを埋め込む",
      markdown: fence("embed", url),
    });
  }

  choices.push({
    kind: "bookmark",
    label: "ブックマーク",
    detail: "タイトル付きのカードで表示する",
    markdown: fence("bookmark", url),
  });

  choices.push({
    kind: "mention",
    label: "メンション",
    detail: `${mentionLabel(url)} として短く挿入`,
    markdown: inlineLink(selected || mentionLabel(url), url),
  });

  // Reading the page is a round trip, so it is offered only where there is a
  // page to read: an image or a video URL has no article in it.
  if (!isImageUrl(url) && !isEmbeddable(url)) {
    choices.push({
      kind: "import",
      label: "取り込み",
      detail: "本文を Markdown に変換して貼り付ける",
      markdown: "",
    });
  }

  return choices;
}

/**
 * The same choices, for a URL already sitting in the note that the user has
 * selected rather than just pasted.
 *
 * Two differences, both following from the URL already being there:
 *
 *  - "URL" is dropped. Pasting offers it because the plain address is a real
 *    outcome; selecting one and asking for the plain address again would
 *    rewrite the text as itself.
 *  - The inline link comes first and is named for what it does here. It is the
 *    same rewrite the paste menu calls a mention — `[host](url)` — but for a
 *    URL sitting mid-paragraph it is not a mention of anything, it is the act
 *    of folding a bare address into the prose around it.
 */
export function linkSelectionChoices(url: string): LinkPasteChoice[] {
  const inline: LinkPasteChoice[] = [];
  const rest: LinkPasteChoice[] = [];
  for (const choice of linkPasteChoices(url)) {
    if (choice.kind === "url") continue;
    if (choice.kind === "mention") {
      inline.push({
        ...choice,
        label: "インライン",
        detail: "ページのタイトルをリンクテキストにする",
      });
      continue;
    }
    rest.push(choice);
  }
  return [...inline, ...rest];
}
