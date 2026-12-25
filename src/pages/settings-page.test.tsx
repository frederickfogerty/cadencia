import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SettingsPage from "./settings-page";

/**
 * SSR smoke renders (node environment, no DOM): the settings page paints its
 * destructive-action surface - named triggers, honest consequence copy - and
 * gates the reminder section on native capability ONLY (docs/PLAN.md P3;
 * the section's scheduling logic itself is unit-tested separately in
 * src/lib/reminders.test.ts and src/stores/settings-store.test.ts).
 *
 * zustand's SSR snapshot reads creation-time state, so the registry is
 * mocked here with a controllable facade; its real semantics are covered by
 * downloads-store.test.ts and maintenance.test.ts. Dialog interactions stay
 * covered there too.
 */

const text = (html: string): string =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

const capacitorMock = vi.hoisted(() => ({
  isNativePlatform: (): boolean => false,
}));
const registryMock = vi.hoisted(() => ({
  lessons: {} as Record<string, { audioPath: string; savedAt: string }>,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: capacitorMock,
}));

// SSR smoke only: render links as plain anchors without a router context.
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/stores/downloads-store", () => {
  // The page needs exactly two shapes: the hook (selector over state) and
  // getState() for the removeLessons action. `lessons` is a live getter so
  // tests can seed by replacing registryMock.lessons.
  type LessonEntry = { audioPath: string; savedAt: string };
  const state = {
    get lessons(): Record<string, LessonEntry> {
      return registryMock.lessons;
    },
    removeLessons: (_ids: readonly string[]) => {},
  };
  const useDownloadsStore = Object.assign(
    (selector: (s: typeof state) => unknown) => selector(state),
    { getState: () => state },
  );
  return { useDownloadsStore };
});

describe("SettingsPage render surface", () => {
  beforeEach(() => {
    capacitorMock.isNativePlatform = () => false;
    registryMock.lessons = {};
  });

  it("paints both destructive triggers when a lesson is downloaded", () => {
    registryMock.lessons = {
      "lesson-01": {
        audioPath: "/audio/lessons/lesson-01.mp3",
        savedAt: "2026-03-01T10:00:00.000Z",
      },
    };
    const html = text(renderToString(<SettingsPage />));
    expect(html).toContain("1 lesson saved for offline");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Remove all downloads");
    expect(html).toContain("Reset learning progress");
    // Consequence copy is explicit BEFORE any confirmation dialog opens.
    expect(html).toContain("review schedule");
    expect(html).toContain("resume point");
  });

  it("hides the destructive download control when nothing is downloaded", () => {
    const html = text(renderToString(<SettingsPage />));
    expect(html).toContain("No lessons saved for offline yet.");
    expect(html).not.toContain("Remove all downloads");
  });

  it("hides the reminder section on web", () => {
    const html = renderToString(<SettingsPage />);
    expect(html).not.toContain("Daily reminder");
  });

  it("renders the reminder section only when the native shell is present", () => {
    capacitorMock.isNativePlatform = () => true;
    const html = text(renderToString(<SettingsPage />));
    expect(html).toContain("Daily reminder");
    // Toggle is labelled and rendered as a switch control.
    expect(html).toContain("Daily reminders");
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('id="reminder-toggle"');
    // Time picker is a named control with the contract default "19:00".
    expect(html).toContain('type="time"');
    expect(html).toContain('value="19:00"');
    expect(html).toContain('id="reminder-time"');
  });

  it("native: says lessons are built in and links to the playback test", () => {
    capacitorMock.isNativePlatform = () => true;
    const html = text(renderToString(<SettingsPage />));
    expect(html).toContain("built into the app");
    expect(html).not.toContain("saved for offline");
    expect(html).toContain('href="/spike"');
  });

  it("web: does not link to the playback test", () => {
    expect(renderToString(<SettingsPage />)).not.toContain('href="/spike"');
  });
});
