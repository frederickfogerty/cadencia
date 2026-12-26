// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LessonPlayerPage from "./lesson-player-page";
import { COMPLETION_EPSILON_SECONDS } from "@/lib/player-state";
import { makeFakeAudio, type FakeAudioFixture } from "@/test/fake-audio";

/**
 * Page-level composition test of the lesson loop (docs/PLAN.md P2). Drives
 * the REAL LessonPlayerPage through its mocked surroundings (wouter, course
 * manifest, sw-bridge) with the REAL player hook talking to the FakeAudio
 * stub, and asserts the COMMIT RULE at the page boundary:
 *
 * - only the explicit grading submission writes progress (exactly one
 *   commitGrading call for the whole loop) and clears the attempt;
 * - "Leave without saving" writes nothing and keeps the attempt resumable.
 *
 * The progress/resume stores are mocked so the page's wiring (which store
 * actions it calls, with which arguments) is asserted directly.
 */

/* ------------------------------ mock modules ----------------------------- */

const fixtures = vi.hoisted(() => ({
  makeManifest: () => ({
    version: 1,
    course: { id: "course-1", title: "Test Course" },
    lessons: [
      {
        id: "lesson-01",
        index: 1,
        kind: "words" as const,
        title: "La Clave",
        durationSeconds: 300,
        introSeconds: 11.5,
        audioPath: "/audio/lessons/lesson-01.mp3",
        entries: [
          { id: "e1", es: "la clave", en: "the key", pos: "noun" as const, tags: [], startSeconds: 11.5, meaningSeconds: 17 },
          { id: "e2", es: "el son", en: "the sound", pos: "noun" as const, tags: [], startSeconds: 26, meaningSeconds: 31 },
        ],
      },
    ],
  }),
}));

const navigateMock = vi.hoisted(() => vi.fn());

const progressHarness = vi.hoisted(() => ({
  commitGrading: vi.fn(),
}));

const resumeHarness = vi.hoisted(() => {
  let attempt: {
    lessonId: string;
    positionSeconds: number;
    updatedAt: string;
  } | null = null;
  const state = {
    get attempt() {
      return attempt;
    },
    startAttempt: vi.fn((lessonId: string) => {
      attempt = { lessonId, positionSeconds: 0, updatedAt: new Date().toISOString() };
    }),
    savePosition: vi.fn((lessonId: string, positionSeconds: number) => {
      if (attempt && attempt.lessonId === lessonId) {
        attempt = { ...attempt, positionSeconds };
      }
    }),
    clearAttempt: vi.fn(() => {
      attempt = null;
    }),
  };
  const getState = () => state;
  type ResumeHook = ((selector: (s: typeof state) => unknown) => unknown) & {
    getState: () => typeof state;
  };
  const useResumeStore = Object.assign(
    (selector: (s: typeof state) => unknown) => selector(state),
    { getState },
  ) as ResumeHook;
  return { state, useResumeStore, setAttempt: (a: typeof attempt) => { attempt = a; } };
});

vi.mock("wouter", () => ({
  useParams: () => ({ id: "lesson-01" }),
  useLocation: () => ["", navigateMock],
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/course", () => ({
  useCourseManifest: () => ({
    status: "ready" as const,
    manifest: fixtures.makeManifest(),
  }),
}));

vi.mock("@/lib/sw-bridge", () => ({
  requestLessonCache: () => Promise.resolve("cached" as const),
}));

vi.mock("@/stores/progress-store", () => ({
  useProgressStore: (selector: (s: unknown) => unknown) =>
    selector({ commitGrading: progressHarness.commitGrading, resetProgress: () => {} }),
}));

vi.mock("@/stores/resume-store", () => ({
  useResumeStore: resumeHarness.useResumeStore,
}));

vi.mock("@/stores/downloads-store", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/stores/downloads-store")
  >();
  const emptyState = {
    lessons: {},
    savingPaths: new Set<string>(),
    failedPaths: new Set<string>(),
    markSaving: () => {},
    markCached: () => {},
    markFailed: () => {},
    removeLessons: () => {},
    pruneToCachedUrls: () => {},
  };
  const fakeHook = Object.assign(
    ((selector: (s: typeof emptyState) => unknown) =>
      selector(emptyState)) as typeof actual.useDownloadsStore,
    { getState: () => emptyState },
  );
  return { ...actual, useDownloadsStore: fakeHook };
});

/* ----------------------------- render helpers ---------------------------- */

let fakeAudio: FakeAudioFixture;
let mounted: { root: Root; container: HTMLElement; unmount: () => void } | null =
  null;

const DURATION = 300;

function renderPage(): void {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(<LessonPlayerPage />);
  });
  mounted = { root, container, unmount: () => root.unmount() };
}

function unmountPage(): void {
  if (mounted) {
    React.act(() => mounted!.unmount());
    mounted = null;
  }
}

function page(): HTMLElement {
  if (!mounted) throw new Error("page not mounted");
  return mounted.container;
}

function fire(type: string): void {
  React.act(() => fakeAudio.element.dispatch(type));
}

function click(el: Element | null): void {
  if (!el) throw new Error("expected element to click");
  React.act(() => (el as HTMLElement).click());
}

function buttonByLabel(label: string): HTMLButtonElement | null {
  return page().querySelector(`button[aria-label="${label}"]`);
}

function buttonByText(text: string): HTMLButtonElement | null {
  return (
    (Array.from(
      page().querySelectorAll("button"),
    ).find((b) => b.textContent?.includes(text)) as HTMLButtonElement | null) ??
    null
  );
}

beforeEach(() => {
  mounted = null;
  fakeAudio = makeFakeAudio();
  navigateMock.mockClear();
  progressHarness.commitGrading.mockClear();
  resumeHarness.state.startAttempt.mockClear();
  resumeHarness.state.savePosition.mockClear();
  resumeHarness.state.clearAttempt.mockClear();
  resumeHarness.setAttempt(null);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  unmountPage();
});

/** Full eyes-free playback straight into the entry reveal. */
function completePlayback(): void {
  fakeAudio.element.duration = DURATION;
  fire("loadedmetadata"); // loading -> ready
  click(buttonByLabel("Play")); // ready -> playing (fires play + playing)
  fakeAudio.element.currentTime = DURATION - COMPLETION_EPSILON_SECONDS / 2;
  fire("ended"); // near end -> completed -> entry reveal
}

describe("LessonPlayerPage commit rule (page-level composition)", () => {
  it("submit grading writes progress exactly once, clears the attempt, and confirms", () => {
    renderPage();
    completePlayback();

    // We are on the reveal, waiting on explicit grading.
    expect(page().textContent).toContain("How much did you catch?");
    click(buttonByText("Submit grading"));

    // The single progress write for the whole lesson loop, with the taught
    // entries and the (empty) missed subset.
    expect(progressHarness.commitGrading).toHaveBeenCalledTimes(1);
    expect(progressHarness.commitGrading).toHaveBeenCalledWith({
      lessonId: "lesson-01",
      taughtEntryIds: ["e1", "e2"],
      missedEntryIds: [],
    });

    // The attempt that made the lesson resumable is gone.
    expect(resumeHarness.state.clearAttempt).toHaveBeenCalledTimes(1);
    expect(resumeHarness.state.attempt).toBeNull();

    // Confirmation replaces the reveal.
    expect(page().textContent).toContain("Progress saved!");
    expect(buttonByText("Back to lessons")).not.toBeNull();
  });

  it("leaving without saving writes zero progress and keeps the attempt resumable", () => {
    renderPage();
    completePlayback();

    // The resume pointer exists because playback started (ungraded attempt).
    expect(fakeAudio.element.playCalls).toBe(1);
    expect(resumeHarness.state.attempt).not.toBeNull();

    click(buttonByText("Leave without saving"));

    // No progress write, no attempt clear: the attempt stays resumable.
    expect(progressHarness.commitGrading).not.toHaveBeenCalled();
    expect(resumeHarness.state.clearAttempt).not.toHaveBeenCalled();
    expect(resumeHarness.state.attempt).not.toBeNull();
    expect(navigateMock).toHaveBeenCalledWith("/");
  });

  it("does not reach the reveal until playback actually completed", () => {
    renderPage();
    expect(page().textContent).toContain("La Clave");

    fakeAudio.element.duration = DURATION;
    fire("loadedmetadata");
    fire("ended"); // ended BEFORE any play: atEnd requires a near-end position

    // No reveal yet - still the lesson-details branch.
    expect(page().textContent).not.toContain("How much did you catch?");
    expect(page().textContent).toContain("Lesson 1 of 1");
  });
});

describe("LessonPlayerPage start again", () => {
  it("takes the place of skipping the introduction, and replays from 0", () => {
    renderPage();
    fakeAudio.element.duration = DURATION;
    fire("loadedmetadata");
    expect(buttonByText("Start again")).toBeFalsy();
    expect(buttonByText("Skip introduction")).toBeTruthy();

    click(buttonByLabel("Play"));
    fakeAudio.element.currentTime = 90;
    fire("timeupdate");
    click(buttonByText("Start again")); // no need to pause first

    expect(fakeAudio.element.currentTime).toBe(0);
    expect(buttonByLabel("Pause")).not.toBeNull();
  });

  it("leaves the review for a fresh listen and forgets earlier marks", () => {
    renderPage();
    completePlayback();
    click(buttonByText("la clave"));
    click(buttonByText("Start again"));

    expect(page().textContent).not.toContain("How much did you catch?");
    expect(fakeAudio.element.currentTime).toBe(0);
    expect(progressHarness.commitGrading).not.toHaveBeenCalled();

    fakeAudio.element.currentTime = DURATION;
    fire("ended");
    click(buttonByText("Submit grading"));
    expect(progressHarness.commitGrading).toHaveBeenCalledWith(
      expect.objectContaining({ missedEntryIds: [] }),
    );
  });
});

describe("LessonPlayerPage show words", () => {
  const playAt = (seconds: number) => {
    fakeAudio.element.currentTime = seconds;
    fire("timeupdate");
  };

  it("writes the word being said only when asked to", () => {
    renderPage();
    fakeAudio.element.duration = DURATION;
    fire("loadedmetadata");
    click(buttonByLabel("Play"));
    playAt(12);
    expect(page().textContent).not.toContain("la clave");

    click(buttonByText("Show words"));
    expect(page().textContent).toContain("la clave");
    playAt(27);
    expect(page().textContent).not.toContain("la clave");
    expect(page().textContent).toContain("el son");

    click(buttonByLabel("Pause"));
    expect(page().textContent).toContain("el son");

    click(buttonByText("Hide words"));
    expect(page().textContent).not.toContain("el son");
  });
});
