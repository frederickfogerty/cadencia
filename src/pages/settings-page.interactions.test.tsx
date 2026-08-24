// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SettingsPage from "./settings-page";

/**
 * Settings destructive-handler behavior (docs/PLAN.md P3), driven in jsdom:
 * the "Remove all downloads" confirm dialog round-trips through
 * removeAllDownloads with the CURRENT registry as its source and closes on
 * success; a rejection surfaces the inline error status and the action can
 * be re-invoked. maintenance/sw-bridge are mocked so the handler wiring is
 * what is under test (the maintenance orchestration itself is covered by
 * src/lib/maintenance.test.ts).
 */

const capacitorMock = vi.hoisted(() => ({
  isNativePlatform: (): boolean => false,
}));

const maintenanceMock = vi.hoisted(() => ({
  removeAllDownloads: vi.fn(),
  resetLearningProgress: vi.fn(),
}));

const downloadsMock = vi.hoisted(() => ({
  lessons: {} as Record<string, { audioPath: string; savedAt: string }>,
  removeLessons: vi.fn(),
}));

const progressMock = vi.hoisted(() => ({
  resetProgress: vi.fn(),
}));

const resumeMock = vi.hoisted(() => ({
  clearAttempt: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({ Capacitor: capacitorMock }));

vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/maintenance", () => maintenanceMock);

const downloadsState = {
  get lessons() {
    return downloadsMock.lessons;
  },
  savingPaths: new Set<string>(),
  failedPaths: new Set<string>(),
  removeLessons: downloadsMock.removeLessons,
  markSaving: () => {},
  markCached: () => {},
  markFailed: () => {},
  pruneToCachedUrls: () => {},
};

vi.mock("@/stores/downloads-store", () => ({
  useDownloadsStore: Object.assign(
    (selector: (s: typeof downloadsState) => unknown) => selector(downloadsState),
    { getState: () => downloadsState },
  ),
}));

vi.mock("@/stores/progress-store", () => ({
  useProgressStore: Object.assign(
    (() => undefined) as unknown as React.FC,
    { getState: () => ({ resetProgress: progressMock.resetProgress, commitGrading: () => {}, entries: {}, lessons: {} }) },
  ),
}));

vi.mock("@/stores/resume-store", () => ({
  useResumeStore: Object.assign(
    (() => undefined) as unknown as React.FC,
    { getState: () => ({ clearAttempt: resumeMock.clearAttempt, attempt: null, startAttempt: () => {}, savePosition: () => {} }) },
  ),
}));

/* ------------------------------ render helpers ---------------------------- */

let mounted: { root: Root; unmount: () => void } | null = null;

function renderPage(): void {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(<SettingsPage />);
  });
  mounted = { root, unmount: () => root.unmount() };
}

function click(el: Element | null): void {
  if (!el) throw new Error("expected an element to click");
  React.act(() => (el as HTMLElement).click());
}

function buttonByText(text: string): HTMLButtonElement | null {
  const buttons = Array.from(document.body.querySelectorAll("button"));
  return (buttons.find((b) => b.textContent?.includes(text)) as
    | HTMLButtonElement
    | null) ?? null;
}

function bodyText(): string {
  return document.body.textContent ?? "";
}

beforeEach(() => {
  mounted = null;
  capacitorMock.isNativePlatform = () => false;
  downloadsMock.lessons = {
    "lesson-01": {
      audioPath: "/audio/lessons/lesson-01.mp3",
      savedAt: "2026-03-01T10:00:00.000Z",
    },
  };
  downloadsMock.removeLessons.mockClear();
  maintenanceMock.removeAllDownloads.mockReset();
  maintenanceMock.resetLearningProgress.mockClear();
  progressMock.resetProgress.mockClear();
  resumeMock.clearAttempt.mockClear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  if (mounted) {
    React.act(() => mounted!.unmount());
    mounted = null;
  }
  document.body.innerHTML = "";
});

describe("SettingsPage remove-downloads confirm dialog", () => {
  it("passes the current registry to removeAllDownloads and closes on success", async () => {
    maintenanceMock.removeAllDownloads.mockResolvedValue(1);
    renderPage();

    // Open the confirm dialog from the trigger.
    click(buttonByText("Remove all downloads"));
    expect(bodyText()).toContain("Remove all downloads?");

    // Confirm: handler receives the CURRENT registry as its source.
    click(buttonByText("Remove downloads"));

    await vi.waitFor(() => {
      expect(maintenanceMock.removeAllDownloads).toHaveBeenCalledTimes(1);
    });

    const deps = maintenanceMock.removeAllDownloads.mock.calls[0]![0] as {
      registryLessons: unknown;
      removeRegistryEntries: (ids: readonly string[]) => void;
    };
    expect(deps.registryLessons).toEqual({
      "lesson-01": {
        audioPath: "/audio/lessons/lesson-01.mp3",
        savedAt: "2026-03-01T10:00:00.000Z",
      },
    });
    // The removal callback is wired to the store's removeLessons action.
    deps.removeRegistryEntries(["lesson-01"]);
    expect(downloadsMock.removeLessons).toHaveBeenCalledWith(["lesson-01"]);

    // Success closes the dialog.
    await vi.waitFor(() => {
      expect(bodyText()).not.toContain("Remove all downloads?");
    });
  });

  it("a rejection surfaces the inline error and a retry re-invokes", async () => {
    maintenanceMock.removeAllDownloads
      .mockRejectedValueOnce(new Error("cache busy"))
      .mockResolvedValueOnce(1);
    renderPage();

    click(buttonByText("Remove all downloads"));
    click(buttonByText("Remove downloads"));

    // First attempt fails: dialog stays open, error status appears.
    await vi.waitFor(() => {
      expect(bodyText()).toContain("Couldn't remove everything.");
    });
    expect(bodyText()).toContain("Remove all downloads?");
    expect(maintenanceMock.removeAllDownloads).toHaveBeenCalledTimes(1);

    // Retry re-invokes and, this time, succeeds -> dialog closes.
    click(buttonByText("Remove downloads"));

    await vi.waitFor(() => {
      expect(maintenanceMock.removeAllDownloads).toHaveBeenCalledTimes(2);
    });
    await vi.waitFor(() => {
      expect(bodyText()).not.toContain("Remove all downloads?");
    });
  });

  it("hides the Remove-all trigger once nothing is downloaded", () => {
    downloadsMock.lessons = {};
    renderPage();

    expect(bodyText()).toContain("No lessons saved for offline yet.");
    expect(buttonByText("Remove all downloads")).toBeNull();
  });
});
