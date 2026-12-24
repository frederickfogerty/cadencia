import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrast guard for the sleeve tokens: every sleeve must keep its text roles
 * at WCAG AA (4.5:1), so a palette change cannot quietly make text unreadable.
 */

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

function sleeveTokens(): Record<string, Record<string, string>> {
  const sleeves: Record<string, Record<string, string>> = {};
  for (const [, name, body] of css.matchAll(
    /\[data-sleeve="(\w+)"\] \{([^}]+)\}/g,
  )) {
    // A sleeve can have a second block that adjusts derived tints.
    sleeves[name!] ??= {};
    for (const [, role, hex] of body!.matchAll(
      /--([\w-]+): (#[0-9a-f]{6});/g,
    )) {
      sleeves[name!]![role!] = hex!;
    }
  }
  return sleeves;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("sleeve tokens", () => {
  const sleeves = sleeveTokens();

  it("defines all seven sleeves with the same roles", () => {
    expect(Object.keys(sleeves).sort()).toEqual(
      ["cane", "guava", "ink", "lagoon", "mango", "paper", "tomato"],
    );
    const roles = Object.keys(sleeves.guava!).sort();
    for (const tokens of Object.values(sleeves)) {
      expect(Object.keys(tokens).sort()).toEqual(roles);
    }
  });

  it.each(Object.entries(sleeves))("%s keeps text at AA contrast", (_, t) => {
    const pairs = [
      [t.foreground!, t.background!],
      [t["muted-foreground"]!, t.background!],
      [t.destructive!, t.background!],
      [t["primary-foreground"]!, t.primary!],
    ] as const;
    for (const [text, ground] of pairs) {
      expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
