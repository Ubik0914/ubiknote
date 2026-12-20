"use client";

// Settings → Home: which of the home's sections are shown, and in what order.
//
// Saved per device like the rest of the home's record (lib/workspace/
// home-store.ts), and applied at once: the home re-reads the layout on the
// same change event, so it is already right when the dialog is closed.

import { HOME_SECTIONS, SECTION_TITLE, isSectionId } from "@/components/home/home-sections";
import { useHomeLayout } from "@/components/home/use-home-data";
import type { Translate } from "@/components/i18n";
import { SettingRow } from "@/components/settings-row";
import { Toggle } from "@/components/toggle";
import { resetLayout, writeLayout } from "@/lib/workspace/home-store";

const ICON_BUTTON =
  "flex h-7 w-7 items-center justify-center rounded-md text-ink-muted outline-none hover:bg-fill-soft hover:text-ink-soft focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:pointer-events-none disabled:opacity-30";

export function HomeSettings({ t }: { t: Translate }) {
  const layout = useHomeLayout(HOME_SECTIONS);
  if (!layout) return null;
  const order = layout.order.filter(isSectionId);
  const hidden = new Set(layout.hidden);

  const move = (index: number, by: -1 | 1) => {
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    writeLayout({ order: next, hidden: layout.hidden });
  };
  const setShown = (id: string, shown: boolean) => {
    const next = new Set(hidden);
    if (shown) next.delete(id);
    else next.add(id);
    writeLayout({ order, hidden: [...next] });
  };

  return (
    <>
      <p className="px-2 pb-1 pt-2 text-xs text-ink-muted md:pt-1">
        {t("home.customize.description")}
      </p>
      {order.map((id, i) => {
        const title = t(SECTION_TITLE[id]);
        const shown = !hidden.has(id);
        return (
          <SettingRow
            key={id}
            title={<span className={shown ? undefined : "text-ink-faint"}>{title}</span>}
          >
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={i === 0}
                aria-label={`${t("home.customize.up")}: ${title}`}
                className={ICON_BUTTON}
              >
                <ArrowIcon up />
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={i === order.length - 1}
                aria-label={`${t("home.customize.down")}: ${title}`}
                className={ICON_BUTTON}
              >
                <ArrowIcon />
              </button>
              <span className="ml-2 flex">
                <Toggle checked={shown} onChange={(v) => setShown(id, v)} label={title} />
              </span>
            </div>
          </SettingRow>
        );
      })}
      <div className="px-2 pb-2 pt-3">
        <button
          type="button"
          onClick={resetLayout}
          className="rounded-md px-2.5 py-1 text-xs text-ink-muted outline-none hover:bg-fill-soft hover:text-ink-soft focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          {t("home.customize.reset")}
        </button>
      </div>
    </>
  );
}

function ArrowIcon({ up = false }: { up?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {up ? <path d="m18 15-6-6-6 6" /> : <path d="m6 9 6 6 6-6" />}
    </svg>
  );
}
