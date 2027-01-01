import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Zen_Old_Mincho } from "next/font/google";
import "./globals.css";

import { AppearanceScope } from "@/components/appearance-scope";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import { ThemeColorSync } from "@/components/theme-color-sync";
import { ToastProvider } from "@/components/toast";
import { TooltipLayer } from "@/components/tooltip-layer";
import {
  DOCS_APPEARANCE_CLASS,
  DOCS_THEME_SLUG,
} from "@/lib/docs/appearance";
import { loadAppConfig } from "@/lib/axisnote/config";
import { RENAMED_THEMES } from "@/lib/axisnote/workspace-config";
import { JsonLd } from "@/components/json-ld";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/seo/site";
import {
  softwareApplicationJsonLd,
  websiteJsonLd,
} from "@/lib/seo/structured-data";
import { BRAND, storageKey } from "@/lib/branding";
import { fontCatalogCss } from "@/lib/workspace/font-catalog";
import { webFontFamilyParams } from "@/lib/workspace/web-fonts";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// The docs site's typeface (see lib/docs/appearance.ts). Deliberately declares
// no `subsets`: Google splits a Japanese face into ~120 unicode-range chunks
// that aren't exposed as named subsets, and naming only "latin" would ship a
// font with no kanji. Omitting them keeps every chunk, which in turn requires
// `preload: false` — preloading all 120 would be far worse than letting the
// browser fetch the handful of ranges a page actually uses.
const zenOldMincho = Zen_Old_Mincho({
  variable: "--font-zen-old-mincho",
  weight: ["400", "700"],
  preload: false,
  display: "swap",
});

export const metadata: Metadata = {
  // Every relative URL in any page's metadata — canonical links, OG images —
  // resolves against this. Without it Next emits relative og:image paths,
  // which crawlers and link unfurlers cannot fetch. See lib/seo/site.ts for
  // where the address comes from.
  metadataBase: new URL(siteUrl()),
  title: {
    default: SITE_NAME,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  // Defaults every page inherits and may override. The image is not named
  // here: app/opengraph-image.tsx is picked up by file convention, and a
  // route with its own opengraph-image replaces it automatically.
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: siteUrl(),
    locale: "ja_JP",
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
  // Standalone install on iOS (Add to Home Screen). black-translucent makes
  // the status bar see-through so the page's own background — kept in step
  // with the theme by <ThemeColorSync> — shows behind it and behind the home
  // indicator, the way a native app's chrome would. Requires viewport-fit=cover
  // (see `viewport` below). The layout keeps no safe-area margin: the app runs
  // edge to edge, under the clock and down to the home indicator, by choice.
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: BRAND.shortName,
  },
};

// theme-color follows the system scheme for the very first paint; from then
// on <ThemeColorSync> re-points these metas at the app's actual background,
// so the installed PWA's system bars track the in-app theme and CSS themes
// rather than the OS setting.
//
// viewport-fit=cover lets the page extend under iOS's translucent status bar
// and home indicator (see appleWebApp.statusBarStyle), so the app fills the
// whole screen; nothing in the layout steps back from either edge.
export const viewport: Viewport = {
  themeColor: [
    // The same two values `--background` takes in globals.css. They were
    // `#09090b` on the dark side, which is a different black from the page's
    // `#0a0a0a`: for the one frame before <ThemeColorSync> runs, the system
    // bars were a shade off the app behind them.
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The default CSS theme comes from `.axisnote/appearance.json` so the
  // pre-paint script and the in-app selector agree on what "unset" means.
  const { defaultThemeSlug } = await loadAppConfig();

  return (
    <html
      lang="en"
      // The docs site scrolls smoothly to a section (globals.css); this tells
      // Next to jump instantly on a route change instead of gliding there.
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} ${zenOldMincho.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* The fonts the settings offer (lib/workspace/font-catalog.ts): a
            stack per font and the classes that switch one on. Here rather
            than in globals.css so the catalog is the one list of them, and
            in the head so a stored choice applies in the first paint. */}
        <style id="wsd-font-catalog" dangerouslySetInnerHTML={{ __html: fontCatalogCss() }} />
        {/* Apply dark + CSS-theme + note-font classes before first paint to
            prevent flash. Dark mode is shared app-wide (the docs site has its
            own toggle writing the same `storageKey("theme")`). The reader-chosen
            look — CSS theme (which recolours the whole palette, including
            `--color-white`) and note font — applies only on workspace routes
            (/workspace/* and /local). The docs site instead wears its own
            committed, operator-designed pair (see lib/docs/appearance.ts), and
            every other public page keeps the plain default. AppearanceScope
            re-scopes all of this on client navigation (this pre-paint only
            runs on a hard load).

            All of the reader's look is applied here, not only the theme and
            the note font: the interface and code fonts and the note's size,
            line height and width too, mirroring AppearanceScope. The cached
            first paint (components/cached-workspace-overlay.tsx) draws the
            sidebar's names before anything else runs, and they have to be in
            the type they will stay in, not the default for a frame or two.

            The docs start dark when the reader has expressed no preference,
            because that is what the landing page they arrived from looks
            like and a site that changes colour between two of its own pages
            reads as two sites. A stored choice still wins, in both
            directions — the toggle in the docs top bar writes the same key
            as everywhere else, so turning the lights on there keeps them on.

            A theme name stored before a bundled theme was renamed is moved to
            the new name first (RENAMED_THEMES), in both the chosen value and
            its `:base` copy, so the pick survives and the workspace sync does
            not read the rename as a change made elsewhere. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var e=document.documentElement;if(window.parent!==window&&window.name.indexOf('wsd-pane:')===0)e.setAttribute('data-note-pane','');var pn=location.pathname;var dk=pn==='/docs'||pn.indexOf('/docs/')===0;var t=localStorage.getItem('${storageKey("theme")}');var d=t?t==='dark':(dk||window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)e.classList.add('dark');var v=pn.indexOf('/workspace/')===0||pn==='/local'||pn.indexOf('/local/')===0;var rn=${JSON.stringify(
              RENAMED_THEMES,
            )};var ks=['${storageKey("cssTheme")}','${storageKey("cssTheme:base")}'];for(var j=0;j<ks.length;j++){var o=localStorage.getItem(ks[j]);var n=o&&rn[o.toLowerCase()];if(n)localStorage.setItem(ks[j],n)}var c=localStorage.getItem('${storageKey("cssTheme")}');c=c===null?${JSON.stringify(
              defaultThemeSlug,
            )}:c;if(v&&c&&c!=='default')e.classList.add('theme-'+c);if(v){var fp=[['${storageKey("noteFont")}','wsd-font-'],['${storageKey("interfaceFont")}','wsd-ui-'],['${storageKey("codeFont")}','wsd-code-']];for(var i=0;i<fp.length;i++){var f=localStorage.getItem(fp[i][0]);if(f&&f!=='system')e.classList.add(fp[i][1]+f)}var wf=${JSON.stringify(webFontFamilyParams())},wq=[];for(var k=0;k<fp.length;k++){var g=wf[localStorage.getItem(fp[k][0])||''];if(g&&wq.indexOf(g)<0)wq.push(g)}if(wq.length){var ln=document.createElement('link');ln.id='wsd-webfonts';ln.rel='stylesheet';ln.href='https://fonts.googleapis.com/css2?'+wq.join('&')+'&display=swap';document.head.appendChild(ln)}var sz=localStorage.getItem('${storageKey("noteFontSize")}');if(sz)e.style.setProperty('--wsd-note-font-size',sz+'px');var lh=localStorage.getItem('${storageKey("noteLineHeight")}');if(lh)e.style.setProperty('--wsd-note-line-height',String(Number(lh)/100));var clh=localStorage.getItem('${storageKey("codeLineHeight")}');if(clh)e.style.setProperty('--wsd-code-line-height',String(Number(clh)/100));var w=localStorage.getItem('${storageKey("noteWidth")}');if(w)e.style.setProperty('--wsd-note-width',w+'vw')}if(dk){e.classList.add(${JSON.stringify(
              DOCS_APPEARANCE_CLASS,
            )});var dt=${JSON.stringify(
              DOCS_THEME_SLUG,
            )};if(dt&&dt!=='default')e.classList.add('theme-'+dt)}})()`,
          }}
        />
      </head>
      <body className="h-full flex flex-col">
        {/* Site-level structured data, on every page: what this domain is
            called, and that it is a piece of software rather than an article.
            Per-page nodes (a doc's TechArticle, its breadcrumbs) are added by
            the pages themselves and reference these by @id. */}
        <JsonLd data={[websiteJsonLd(), softwareApplicationJsonLd()]} />
        <ServiceWorkerRegister />
        <AppearanceScope />
        <ThemeColorSync />
        {/* The installed app's window handle when it runs without a title
            bar; hidden everywhere else (see .wsd-titlebar-drag). */}
        <div className="wsd-titlebar-drag" aria-hidden />
        {/* Every notice in the app is a toast, on every page — the workspace,
            and the sign-in, welcome and local-store screens around it. */}
        <ToastProvider>{children}</ToastProvider>
        <TooltipLayer />
      </body>
    </html>
  );
}
