import type { Metadata } from "next";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { WelcomeCharacter } from "@/components/welcome/character";
import { SiteFooter } from "@/components/welcome/site-footer";
import { SITE_NAME, SOURCE_URL } from "@/lib/seo/site";

import shotEdit from "@/public/welcome/edit.webp";
import shotGraph from "@/public/welcome/graph.webp";
import shotPalette from "@/public/welcome/palette.webp";
import shotRead from "@/public/welcome/read.webp";

const TITLE = "ノートは自分のリポジトリに置く";
const DESCRIPTION =
  "GitHub のリポジトリを Markdown のノート帳として開くエディタ。ブラウザで編集でき、保存するたびにコミットされます。";

export const metadata: Metadata = {
  // The tab reads just the product name: this page is the front door, and the
  // headline is already the first thing on it. `absolute` skips the root
  // layout's "%s · Name" template, which would otherwise repeat the name.
  title: { absolute: SITE_NAME },
  description: DESCRIPTION,
  alternates: { canonical: "/welcome" },
  openGraph: {
    type: "website",
    title: `${SITE_NAME} — ${TITLE}`,
    description: DESCRIPTION,
    url: "/welcome",
  },
};

/**
 * The landing page.
 *
 * Its own visual world — plain black, with nothing behind the words —
 * rather than the app's theming, which follows whatever the reader chose for
 * their own workspace and has no business deciding what a stranger sees
 * first. So the colours here are literal rather than tokens, and the page
 * paints its own background instead of inheriting one.
 *
 * The hero is the page it replaced, unchanged in look: the character, the
 * sentence that resolves out of a blur, one lit button. Below it the page
 * answers, in order, the questions somebody has after that sentence — what
 * does it look like, what happens to my notes, what can it do, can I trust
 * it, how do I start — and nothing else. The colour on the page comes from
 * the screenshots of the real app; the page itself stays black and white so
 * the app is the thing being looked at.
 *
 * The screenshots are of the local workspace (`/local`) with a set of demo
 * notes, in dark mode, at 2× — real UI, not a mock-up, so they go stale when
 * the UI changes and are retaken rather than repainted.
 */
export default function WelcomePage() {
  return (
    <div
      lang="ja"
      // `overflow-x-clip`, not `overflow-x-hidden`. `hidden` on one axis
      // promotes the other from `visible` to `auto`, so this div was quietly a
      // vertical scroll container. `clip` leaves the other axis alone, which
      // is all this ever wanted: keep anything oversized from widening the
      // page.
      //
      // `auto-phrase` breaks Japanese lines between phrases instead of
      // between any two characters, so a headline never strands one kana on
      // the next line. Browsers without it ignore it and break as before.
      //
      // `shrink-0` because the body is a flex column one screen tall: without
      // it this div is held to that height and everything below the first
      // screen overflows onto the body's white instead of this black.
      className="relative min-h-dvh w-full shrink-0 overflow-x-clip bg-[#0a0a0a] text-zinc-100 [word-break:auto-phrase]"
    >
      {/* Black over the ground and under the words, fading once the sentence
          has resolved. See "The landing page's arrival" in globals.css. */}
      <div className="wsd-lp-curtain" aria-hidden />

      <main className="relative z-10 flex w-full flex-col items-center">
        <Hero />
        <ProductShot />
        <SaveIsCommit />
        <Features />
        <MoreScreens />
        <Trust />
        <GetStarted />
        <Closing />
        <div className="w-full max-w-5xl px-5 sm:px-8">
          <SiteFooter lang="ja" />
        </div>
      </main>
    </div>
  );
}

/* ── Sections ──────────────────────────────────────────────────────────── */

function Hero() {
  return (
    <section className="flex min-h-[86svh] w-full max-w-4xl flex-col items-center justify-center px-5 pt-14 text-center sm:px-8">
      {/* Where an app's icon sits above its name: small, centred, and the
          first thing the headline is read under. */}
      <div className="wsd-lp-in mb-6 sm:mb-8" style={delay("240ms")}>
        <WelcomeCharacter className="h-24 w-24 cursor-pointer touch-manipulation select-none overflow-visible sm:h-28 sm:w-28" />
      </div>
      <h1
        className="wsd-lp-title text-balance font-semibold leading-[1.18] tracking-[-0.02em]"
        // clamp() rather than breakpoints: the headline is the one thing on
        // the page whose size should follow the viewport continuously.
        // Smaller than the English it replaced — Japanese glyphs are full
        // width, so the same size runs half again as wide.
        style={{ fontSize: "clamp(2rem, 6vw, 3.75rem)" }}
      >
        ノートは
        <br />
        自分のリポジトリに置く。
      </h1>

      <p
        className="wsd-lp-in mt-7 max-w-lg text-pretty text-sm leading-[1.9] text-zinc-300 sm:mt-8 sm:text-base"
        style={delay("760ms")}
      >
        GitHub のリポジトリを Markdown のノート帳として開きます。
        <br className="hidden sm:inline" />
        ブラウザで編集でき、保存するたびにコミットされます。
        <br className="hidden sm:inline" />
        ただのファイルなので、いつでも持ち出せます。
      </p>

      <div
        className="wsd-lp-in mt-11 flex flex-col items-center gap-5 sm:mt-12"
        style={delay("920ms")}
      >
        <PrimaryButton href="/login">GitHub で始める</PrimaryButton>
        <div className="flex items-center gap-6 text-sm">
          <QuietLink href="/local">サインインせずに試す</QuietLink>
          <QuietLink href="/docs">ドキュメント</QuietLink>
        </div>
      </div>
    </section>
  );
}

function ProductShot() {
  return (
    <section className="w-full max-w-6xl px-3 pb-24 sm:px-8 sm:pb-36">
      <figure className="wsd-lp-shot">
        <Frame>
          <Image
            src={shotRead}
            alt={`${SITE_NAME} のワークスペース。左にファイルツリー、中央に「引っ越し計画」のノート（タスク・表・フローチャート）、右にアウトラインとバックリンクが表示されている`}
            sizes="(min-width: 1152px) 1088px, 100vw"
            placeholder="blur"
            priority
          />
        </Frame>
        <figcaption className="mt-5 text-center text-xs text-zinc-500 sm:text-sm">
          ファイルツリー・本文・アウトラインとバックリンクを1画面で表示します。
        </figcaption>
      </figure>
    </section>
  );
}

/* What a save is, shown as the two things it produces: the file as GitHub
   holds it, and the commit that put it there. The point of the product is
   that these are ordinary — so they are drawn as plain text in the mono face,
   not as an illustration. The file is the same note as the screenshot above,
   so the reader can see one thing from both sides. */
const RAW_NOTE = [
  "---",
  "status: 進行中",
  "tags: [生活, 計画]",
  "---",
  "## やること",
  "",
  "- [x] 予算の上限を決める",
  "- [x] 不動産サイトで候補を3件に絞る",
  "- [ ] 内見の日程を決める",
  "",
  "候補の比較は [[物件の比較]] にまとめている。",
];

const COMMITS = [
  { hash: "e3a91f0", message: "Update プロジェクト/引っ越し計画.md", when: "いま" },
  { hash: "7c4d2b8", message: "Create プロジェクト/物件の比較.md", when: "12分前" },
  { hash: "19fe6a3", message: "Update 学習/Rust 入門.md", when: "昨日" },
  { hash: "b08c57d", message: "Update 日次/2026-12-19.md", when: "昨日" },
];

function SaveIsCommit() {
  return (
    <Section>
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="wsd-lp-reveal">
          <Eyebrow>保存の仕組み</Eyebrow>
          <Heading>保存すると、そのままコミットになる。</Heading>
          <Body>
            編集したノートを保存すると、リポジトリにコミットされます。ノートは
            {SITE_NAME} のサーバーには保存されず、GitHub のリポジトリにある Markdown
            ファイルがすべてです。
          </Body>
          <Body>
            履歴は Git に残るので、いつでも前の版に戻せます。GitHub で直接開いても、手元に
            clone して別のエディタで編集しても、同じファイルとして扱えます。
          </Body>
        </div>

        <div className="wsd-lp-reveal flex min-w-0 flex-col gap-4 font-mono text-[12px] leading-[1.75] sm:text-[13px]">
          <Panel label="プロジェクト/引っ越し計画.md">
            <ol className="overflow-x-auto py-3">
              {RAW_NOTE.map((line, i) => (
                <li key={i} className="flex gap-4 whitespace-pre px-4">
                  <span className="w-5 shrink-0 select-none text-right tabular-nums text-zinc-600">
                    {i + 1}
                  </span>
                  <span className={line.startsWith("---") || line.startsWith("##") ? "text-zinc-400" : "text-zinc-200"}>
                    {line || " "}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel label="git log">
            <ul className="overflow-x-auto py-3">
              {COMMITS.map((c, i) => (
                <li key={c.hash} className="flex items-baseline gap-3 whitespace-nowrap px-4">
                  <span
                    aria-hidden
                    className={`inline-block h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full ${i === 0 ? "bg-zinc-100" : "bg-zinc-600"}`}
                  />
                  <span className="tabular-nums text-zinc-500">{c.hash}</span>
                  <span className={i === 0 ? "text-zinc-100" : "text-zinc-300"}>{c.message}</span>
                  <span className="ml-auto pl-4 text-zinc-500">{c.when}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </Section>
  );
}

/* Each feature is labelled by what you type to get it, because that is what
   the reader will actually meet: the syntax is the interface. Two that are
   not Markdown — the palette's shortcut and the MCP connector — are labelled
   the same way, by the key or the name you use to reach them. */
const FEATURES: { token: string; title: string; body: string }[] = [
  {
    token: "[[ ]]",
    title: "ノートをつなぐ",
    body: "[[ノート名]] で別のノートにリンクできます。リンク元はバックリンクとグラフで確認できます。",
  },
  {
    token: "- [ ]",
    title: "タスクを管理する",
    body: "閲覧中の画面のままチェックできます。AI 連携からタスクを一覧にしてチェックすることもできます。",
  },
  {
    token: "```mermaid",
    title: "図を書く",
    body: "フローチャートやシーケンス図を文字で書くと、図として表示されます。",
  },
  {
    token: "$$",
    title: "数式を書く",
    body: "LaTeX の記法で書いた数式が表示されます。",
  },
  {
    token: "---",
    title: "プロパティを付ける",
    body: "frontmatter に書いた状態・タグ・日付がプロパティとして表示されます。",
  },
  {
    token: "⌘K",
    title: "すぐに探す",
    body: "ファイル名・本文・タグをまとめて検索できます。",
  },
  {
    token: "MCP",
    title: "AI からノートを扱う",
    body: "Claude などの AI クライアントを接続すると、ノートの検索・閲覧・編集を任せられます。",
  },
  {
    token: "/local",
    title: "アカウントなしで使う",
    body: "ノートはこのブラウザか、選んだフォルダに保存されます。サインインは不要です。",
  },
];

function Features() {
  return (
    <Section>
      <div className="wsd-lp-reveal max-w-2xl">
        <Eyebrow>書けるもの</Eyebrow>
        <Heading>Markdown で書いたものが、そのまま表示される。</Heading>
        <Body>
          編集画面には見出し・太字・リスト・リンクを入れるツールバーがあり、記法を覚えていなくても書けます。
        </Body>
      </div>

      <figure className="wsd-lp-reveal mt-12 sm:mt-14">
        <Frame>
          <Image
            src={shotEdit}
            alt="編集モードの画面。「Rust 入門」のノートにツールバー・コードブロック・タスクが表示されている"
            sizes="(min-width: 1152px) 1088px, 100vw"
            placeholder="blur"
          />
        </Frame>
      </figure>

      <dl className="mt-16 grid gap-x-12 border-t border-white/10 sm:mt-20 sm:grid-cols-2">
        {FEATURES.map((f) => (
          <div
            key={f.token}
            className="wsd-lp-reveal grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 border-b border-white/10 py-6 sm:grid-cols-[7.5rem_minmax(0,1fr)]"
          >
            <dt className="contents">
              <span className="pt-0.5 font-mono text-[13px] text-zinc-400">{f.token}</span>
              <span className="sr-only">：</span>
            </dt>
            <dd>
              <span className="block text-[15px] font-medium text-zinc-100">{f.title}</span>
              <span className="mt-1.5 block text-sm leading-[1.85] text-zinc-400">{f.body}</span>
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function MoreScreens() {
  return (
    <Section>
      <div className="grid gap-10 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:gap-8">
        <Screen
          src={shotGraph}
          alt="グラフビュー。ノートが点、リンクが線で表示され、フォルダごとに色分けされている"
          caption="グラフ：ノートどうしのリンクをフォルダごとに色分けして表示します。"
          sizes="(min-width: 768px) 60vw, 100vw"
        />
        <Screen
          src={shotPalette}
          alt="コマンドパレット。「引っ越し」で検索し、ノート名と本文の一致が表示されている"
          caption="コマンドパレット：名前と本文の一致を分けて表示します。"
          sizes="(min-width: 768px) 40vw, 100vw"
        />
      </div>
    </Section>
  );
}

const TRUST: { title: string; body: ReactNode }[] = [
  {
    title: "ノートは自分のリポジトリにある",
    body: `${SITE_NAME} のサーバーにノートは保存されません。サービスが終了しても、ノートはリポジトリに残ります。`,
  },
  {
    title: "トークンはブラウザに渡らない",
    body: "GitHub App でサインインするので、個人用アクセストークンの入力は不要です。トークンは暗号化した cookie の中だけに置かれ、GitHub への通信はすべてサーバーで実行されます。",
  },
  {
    title: "書き込めるのはノートだけ",
    body: "許可したリポジトリの .md ファイルと小さな設定ファイル以外は変更できません。コードや GitHub Actions の設定が書き換えられることはありません。",
  },
  {
    title: "コードを公開している",
    body: (
      <>
        {SITE_NAME} のコードは MIT ライセンスで{" "}
        <a
          href={SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          className="text-zinc-200 underline decoration-zinc-600 underline-offset-4 transition-colors hover:decoration-zinc-300"
        >
          GitHub
        </a>{" "}
        に公開しています。自分のドメインで動かすこともできます。
      </>
    ),
  },
];

function Trust() {
  return (
    <Section>
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="wsd-lp-reveal">
          <Eyebrow>安全性</Eyebrow>
          <Heading>預けるのは、編集する権限だけ。</Heading>
          <Body>
            ノートの置き場所も GitHub への権限も、自分で選んだ範囲から広がりません。
          </Body>
          <p className="mt-6 text-sm">
            <QuietLink href="/docs/security">セキュリティの詳細</QuietLink>
          </p>
        </div>
        <ul className="border-t border-white/10">
          {TRUST.map((t) => (
            <li key={t.title} className="wsd-lp-reveal border-b border-white/10 py-6">
              <p className="text-[15px] font-medium text-zinc-100">{t.title}</p>
              <p className="mt-2 text-sm leading-[1.85] text-zinc-400">{t.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

const WAYS: { title: string; body: string; href: string; action: string; primary?: boolean }[] = [
  {
    title: "GitHub で始める",
    body: "GitHub でサインインし、ノートを置くリポジトリを選びます。新しいリポジトリもその場で作成できます。",
    href: "/login",
    action: "サインイン",
    primary: true,
  },
  {
    title: "サインインせずに試す",
    body: "ノートはこのブラウザか、選んだフォルダに保存され、端末の外には送信されません。",
    href: "/local",
    action: "ローカルで開く",
  },
  {
    title: "自分で動かす",
    body: "コードを取得し、自分のドメインと GitHub App で動かせます。",
    href: "/docs/self-hosting",
    action: "手順を読む",
  },
];

function GetStarted() {
  return (
    <Section>
      <div className="wsd-lp-reveal max-w-2xl">
        <Eyebrow>始め方</Eyebrow>
        <Heading>始め方は3通り。</Heading>
      </div>
      <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 md:grid-cols-3">
        {WAYS.map((w) => (
          <div key={w.title} className="wsd-lp-reveal flex flex-col bg-[#0a0a0a] p-6 sm:p-7">
            <p className="text-[15px] font-medium text-zinc-100">{w.title}</p>
            <p className="mt-2 flex-1 text-sm leading-[1.85] text-zinc-400">{w.body}</p>
            <Link
              href={w.href}
              className={`mt-6 inline-flex w-fit items-center gap-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-400 ${w.primary ? "text-zinc-100 hover:text-white" : "text-zinc-400 hover:text-zinc-100"}`}
            >
              {w.action}
              <span aria-hidden>→</span>
            </Link>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Closing() {
  return (
    <section className="wsd-lp-reveal flex w-full max-w-3xl flex-col items-center px-5 pb-28 pt-10 text-center sm:px-8 sm:pb-36">
      <p
        className="text-balance font-semibold leading-[1.3] tracking-[-0.02em]"
        style={{ fontSize: "clamp(1.6rem, 4.2vw, 2.6rem)" }}
      >
        ノートを、自分の手元に。
      </p>
      <div className="mt-10">
        <PrimaryButton href="/login">GitHub で始める</PrimaryButton>
      </div>
    </section>
  );
}

/* ── Pieces ────────────────────────────────────────────────────────────── */

function delay(ms: string): CSSProperties {
  return { "--wsd-lp-delay": ms } as CSSProperties;
}

function Section({ children }: { children: ReactNode }) {
  return <section className="w-full max-w-6xl px-5 pb-28 sm:px-8 sm:pb-40">{children}</section>;
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-xs font-medium tracking-[0.12em] text-zinc-500">{children}</p>;
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h2
      className="mt-4 text-balance font-semibold leading-[1.35] tracking-[-0.015em] text-zinc-50"
      style={{ fontSize: "clamp(1.5rem, 3.4vw, 2.25rem)" }}
    >
      {children}
    </h2>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <p className="mt-5 text-pretty text-sm leading-[1.95] text-zinc-400 sm:text-[15px]">{children}</p>;
}

/* The window the screenshots sit in: a hairline and a shadow, no chrome. A
   fake title bar with three dots would be a second, invented UI wrapped
   round the real one. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-black shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)] sm:rounded-2xl [&_img]:block [&_img]:h-auto [&_img]:w-full">
      {children}
    </div>
  );
}

function Screen({
  src,
  alt,
  caption,
  sizes,
}: {
  src: StaticImageData;
  alt: string;
  caption: string;
  sizes: string;
}) {
  return (
    <figure className="wsd-lp-reveal flex flex-col">
      <Frame>
        <Image src={src} alt={alt} sizes={sizes} placeholder="blur" />
      </Frame>
      <figcaption className="mt-4 text-xs leading-relaxed text-zinc-500 sm:text-sm">{caption}</figcaption>
    </figure>
  );
}

function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
      <p className="border-b border-white/10 px-4 py-2 text-[11px] text-zinc-500">{label}</p>
      {children}
    </div>
  );
}

function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    // The wrapper carries the light: its two pseudo-elements are the rim and
    // the bloom, and tree order is what puts one in front of the button and
    // the other behind it.
    <span className="wsd-cta-ring">
      <Link
        href={href}
        className="wsd-cta wsd-glass wsd-glass-lift relative rounded-full px-7 py-3 text-sm font-medium text-white transition-[background-color,box-shadow] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-300"
      >
        {children}
      </Link>
    </span>
  );
}

function QuietLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-ink-quiet underline-offset-4 transition-colors hover:text-zinc-200 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-400"
    >
      {children}
    </Link>
  );
}
