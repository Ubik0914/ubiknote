"use client";

import { useEffect, useState } from "react";

import { ThemeStudio } from "@/components/theme-studio";
import { customThemesFromPaths, type CustomThemeRef } from "@/lib/workspace/custom-theme";
import { listPaths } from "@/lib/workspace/local-store";
import { LOCAL_BRANCH, LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

/** The custom-theme page, with the themes read from the local store. */
export function LocalThemeStudio() {
  const [themes, setThemes] = useState<CustomThemeRef[] | null>(null);
  useEffect(() => {
    let alive = true;
    void listPaths()
      .then((paths) => {
        if (alive) setThemes(customThemesFromPaths(paths));
      })
      .catch(() => {
        if (alive) setThemes([]);
      });
    return () => {
      alive = false;
    };
  }, []);
  if (themes === null) return <main className="flex-1" />;
  return <ThemeStudio owner={LOCAL_OWNER} repo={LOCAL_REPO} gitRef={LOCAL_BRANCH} themes={themes} />;
}
