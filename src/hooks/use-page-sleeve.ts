import { useLayoutEffect } from "react";

import type { Sleeve } from "@/lib/rhythm";

/**
 * Floods the whole document with a sleeve for as long as the page is mounted,
 * then returns to the guava ground. Set on <html> so overscroll, dialogs and
 * the browser's own chrome (theme-color) follow the page.
 */
export function usePageSleeve(sleeve: Sleeve | null): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const syncThemeColor = () => {
      const color = getComputedStyle(root)
        .getPropertyValue("--background")
        .trim();
      if (color) {
        document
          .querySelector('meta[name="theme-color"]')
          ?.setAttribute("content", color);
      }
    };

    if (sleeve) root.dataset.sleeve = sleeve;
    else delete root.dataset.sleeve;
    syncThemeColor();

    return () => {
      delete root.dataset.sleeve;
      syncThemeColor();
    };
  }, [sleeve]);
}
