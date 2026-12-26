// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLessonPlayer, type LessonPlayerController } from "./use-lesson-player";
import {
  COMPLETION_EPSILON_SECONDS,
  POSITION_SAVE_INTERVAL_MS,
  STALL_TIMEOUT_MS,
} from "@/lib/player-state";
import { DEVICE_AUDIO_QUERY } from "@/lib/sw-bridge";
import { useDownloadsStore } from "@/stores/downloads-store";
import { useResumeStore } from "@/stores/resume-store";
import { useSettingsStore } from "@/stores/settings-store";
import { makeFakeAudio, type FakeAudio } from "@/test/fake-audio";

/** The controllable <audio> instance installed for this test. */
let fakeAudio: FakeAudio;

/** Latest controller value (reassigned on every hook render). */
let controller: LessonPlayerController;

function Harness({
  lessonId,
  audioPath,
}: {
  lessonId: string;
  audioPath: string;
}) {
  controller = useLessonPlayer({
    lessonId,
    audioPath,
    introSeconds: INTRO,
    wordStarts: WORD_STARTS,
  });
  return null;
}

interface Mounted {
  root: Root;
  container: HTMLElement;
  unmount: () => void;
}

const LESSON_ID = "lesson-01";
const AUDIO_PATH = "/audio/lessons/lesson-01.mp3";
const DURATION = 300;
const INTRO = 11.5;
const WORD_STARTS = Array.from({ length: 20 }, (_, i) => 12 + i * 8);

let mounted: Mounted | null = null;

function mount(lessonId = LESSON_ID, audioPath = AUDIO_PATH): Mounted {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(<Harness lessonId={lessonId} audioPath={audioPath} />);
  });
  mounted = { root, container, unmount: () => root.unmount() };
  return mounted;
}

function unmount() {
  if (!mounted) throw new Error("not mounted");
  React.act(() => {
    mounted!.unmount();
  });
  mounted = null;
}

/** Fire loadedmetadata once the fake knows its duration. */
function load(seconds = DURATION): void {
  fakeAudio.duration = seconds;
  React.act(() => fakeAudio.dispatch("loadedmetadata"));
}

function play(): void {
  React.act(() => controller.play());
}

function pause(): void {
  React.act(() => controller.pause());
}

function reload(): void {
  React.act(() => controller.reload());
}

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
}

const savePositionSpy = () => vi.mocked(useResumeStore.getState().savePosition);
const startAttemptSpy = () => vi.mocked(useResumeStore.getState().startAttempt);

beforeEach(() => {
  mounted = null;
  // The hook lazily constructs `new Audio()` on mount; the fixture wires it.
  fakeAudio = makeFakeAudio().element;
  // jsdom reports the page visible by default.
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => false,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  useResumeStore.setState({ attempt: null });
  useSettingsStore.setState({ skipIntroduction: false });
  // NOTE: vi.restoreAllMocks() does not reliably run while fake timers are
  // installed (vitest scheduling quirk), so each test re-spies and clears
  // history explicitly instead of relying on afterEach restoration.
  vi.spyOn(useResumeStore.getState(), "startAttempt").mockClear();
  vi.spyOn(useResumeStore.getState(), "savePosition").mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  if (mounted) unmount();
  vi.useRealTimers();
});

describe("useLessonPlayer: load, play, stall recovery", () => {
  it("load -> ready -> playing via place()", () => {
    mount();
    expect(controller.state).toBe("loading");

    load();
    expect(controller.state).toBe("ready");
    expect(controller.duration).toBe(DURATION);

    play();
    expect(controller.state).toBe("playing");
    expect(fakeAudio.playCalls).toBe(1);
  });

  it("stall watchdog moves playing -> interrupted after ~5s without a timeupdate", () => {
    mount();
    load();
    play();
    expect(controller.state).toBe("playing");

    React.act(() => {
      vi.advanceTimersByTime(STALL_TIMEOUT_MS + 1000);
    });

    expect(controller.state).toBe("interrupted");
  });

  it("the `playing` event alone exits interrupted (stall auto-recovery, 971a23b)", () => {
    mount();
    load();
    play();
    React.act(() => {
      vi.advanceTimersByTime(STALL_TIMEOUT_MS + 1000);
    });
    expect(controller.state).toBe("interrupted");

    // A stalled stream that recovers fires ONLY `playing`, not `play`; the
    // hook's onPlaying handler resumes playback without a reload.
    React.act(() => fakeAudio.dispatch("playing"));

    expect(controller.state).toBe("playing");
    expect(fakeAudio.playCalls).toBe(1); // no second play() was issued
  });

  it("a backgrounding pause is pausedWhileHidden (interrupted); a visible tap pause is paused", () => {
    mount();
    load();
    play();

    setHidden(true);
    React.act(() => fakeAudio.pause());
    expect(controller.state).toBe("interrupted");

    // Coming back is a plain play() - interrupted -> playing, no reload.
    setHidden(false);
    play();
    expect(controller.state).toBe("playing");

    pause();
    expect(controller.state).toBe("paused");
  });

  it("ended near the end -> completed", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = DURATION - COMPLETION_EPSILON_SECONDS / 2;
    React.act(() => fakeAudio.dispatch("ended"));

    expect(controller.state).toBe("completed");
    expect(controller.announcement).toBe("Lesson complete");
  });
});

describe("useLessonPlayer: resume-pointer bookkeeping", () => {
  it("startAttempt is called exactly once, on the first play", () => {
    mount();
    load();
    expect(startAttemptSpy()).not.toHaveBeenCalled();

    play();
    expect(startAttemptSpy()).toHaveBeenCalledTimes(1);

    // pausing and resuming must not re-register the attempt
    pause();
    play();
    expect(startAttemptSpy()).toHaveBeenCalledTimes(1);
  });

  it("saves position on pause", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = 42;
    React.act(() => fakeAudio.dispatch("timeupdate"));

    pause();

    expect(savePositionSpy()).toHaveBeenLastCalledWith(LESSON_ID, 42);
  });

  it("saves position on the throttled interval while playing", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = 10;
    React.act(() => fakeAudio.dispatch("timeupdate"));
    expect(savePositionSpy()).not.toHaveBeenCalled();

    React.act(() => {
      vi.advanceTimersByTime(POSITION_SAVE_INTERVAL_MS);
    });

    expect(savePositionSpy()).toHaveBeenCalledWith(LESSON_ID, 10);
  });

  it("saves position on unmount while playing, but never after completed", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = 60;
    React.act(() => fakeAudio.dispatch("timeupdate"));
    expect(savePositionSpy()).not.toHaveBeenCalled();

    unmount();
    expect(savePositionSpy()).toHaveBeenLastCalledWith(LESSON_ID, 60);
    const callsAfterPlayingUnmount = savePositionSpy().mock.calls.length;

    // Fresh session that completes: no further writes afterwards.
    mount();
    load();
    play();
    fakeAudio.currentTime = DURATION - COMPLETION_EPSILON_SECONDS / 2;
    React.act(() => fakeAudio.dispatch("ended"));
    expect(controller.state).toBe("completed");
    // completion itself wrote the final position once
    const callsAfterCompleted = savePositionSpy().mock.calls.length;

    // advancing the watchdog + unmounting a completed attempt writes nothing.
    React.act(() => {
      vi.advanceTimersByTime(POSITION_SAVE_INTERVAL_MS * 3);
    });
    unmount();
    expect(savePositionSpy().mock.calls.length).toBe(callsAfterCompleted);
    expect(callsAfterCompleted).toBeGreaterThan(callsAfterPlayingUnmount);
  });

  it("restores a saved position on the first load after a reload", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = 55;
    React.act(() => fakeAudio.dispatch("timeupdate"));

    // Interrupt, then reload: retry -> loading, seek target = 55.
    React.act(() => {
      vi.advanceTimersByTime(STALL_TIMEOUT_MS + 1000);
    });
    expect(controller.state).toBe("interrupted");
    reload();
    expect(controller.state).toBe("loading");

    load();
    expect(controller.state).toBe("ready");
    // The seek was applied to the element as the metadata arrived.
    expect(fakeAudio.currentTime).toBe(55);
  });

  it("a previous completed attempt restores straight to completed on re-open", () => {
    // Seed the pointer at the very end (what an aborted run would persist).
    useResumeStore.setState({
      attempt: {
        lessonId: LESSON_ID,
        positionSeconds: DURATION,
        updatedAt: new Date(0).toISOString(),
      },
    });

    mount();
    load();

    // isNearEnd(seek, duration) -> dispatch ended-atEnd directly.
    expect(controller.state).toBe("completed");
  });

  it("saves the position when pausing while hidden (backgrounding)", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = 77;
    React.act(() => fakeAudio.dispatch("timeupdate"));

    setHidden(true);
    React.act(() => fakeAudio.pause());

    expect(controller.state).toBe("interrupted");
    expect(savePositionSpy()).toHaveBeenLastCalledWith(LESSON_ID, 77);
  });

  it("a pause from the lock screen is a pause, not an interruption", () => {
    mount();
    load();
    play();

    setHidden(true);
    pause();
    expect(controller.state).toBe("paused");

    // The next system pause is still an interruption.
    play();
    React.act(() => fakeAudio.pause());
    expect(controller.state).toBe("interrupted");
  });

  it("keeps playing when only timeupdate events stop on a locked phone", () => {
    mount();
    load();
    play();
    setHidden(true);

    for (let elapsed = 0; elapsed < STALL_TIMEOUT_MS * 2; elapsed += 1000) {
      fakeAudio.currentTime += 1;
      React.act(() => vi.advanceTimersByTime(1000));
    }

    expect(controller.state).toBe("playing");
  });
});

describe("useLessonPlayer: skip back", () => {
  const skipBack = () => React.act(() => controller.skipBack());

  function playTo(seconds: number): void {
    load();
    play();
    fakeAudio.currentTime = seconds;
    React.act(() => fakeAudio.dispatch("timeupdate"));
  }

  it("goes to the start of the word and keeps playing", () => {
    mount();
    playTo(58);
    skipBack();
    expect(fakeAudio.currentTime).toBe(52);
    expect(controller.currentTime).toBe(52);
    expect(controller.state).toBe("playing");
    expect(savePositionSpy()).toHaveBeenLastCalledWith(LESSON_ID, 52);
  });

  it("stops at the start of the introduction and stays paused when paused", () => {
    mount();
    playTo(4);
    pause();
    skipBack();
    expect(fakeAudio.currentTime).toBe(0);
    expect(controller.state).toBe("paused");
  });
});

describe("useLessonPlayer: restart", () => {
  const restart = () => React.act(() => controller.restart());

  it("goes from the middle of a paused lesson to playing from 0", () => {
    mount();
    load();
    play();
    fakeAudio.currentTime = 120;
    React.act(() => fakeAudio.dispatch("timeupdate"));
    pause();

    restart();

    expect(controller.state).toBe("playing");
    expect(controller.currentTime).toBe(0);
    expect(fakeAudio.currentTime).toBe(0);
    expect(useResumeStore.getState().attempt?.positionSeconds).toBe(0);
  });

  it("replays a finished attempt that was reopened, and can finish again", () => {
    useResumeStore.setState({
      attempt: {
        lessonId: LESSON_ID,
        positionSeconds: DURATION,
        updatedAt: new Date(0).toISOString(),
      },
    });
    mount();
    load();
    expect(controller.state).toBe("completed");

    restart();
    expect(controller.state).toBe("playing");
    expect(fakeAudio.currentTime).toBe(0);
    expect(useResumeStore.getState().attempt?.positionSeconds).toBe(0);

    fakeAudio.currentTime = DURATION;
    React.act(() => fakeAudio.dispatch("ended"));
    expect(controller.state).toBe("completed");
  });
});

describe("useLessonPlayer: device copy and network never mix", () => {
  const DEVICE_URL = AUDIO_PATH + DEVICE_AUDIO_QUERY;

  const saveLesson = () =>
    useDownloadsStore.getState().markCached(LESSON_ID, AUDIO_PATH);
  const fail = () => React.act(() => fakeAudio.fail());

  function playTo(seconds: number): void {
    load();
    play();
    fakeAudio.currentTime = seconds;
    React.act(() => fakeAudio.dispatch("timeupdate"));
  }

  beforeEach(() => {
    useDownloadsStore.setState({ lessons: {} });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { controller: {} },
    });
  });

  afterEach(() => {
    useDownloadsStore.setState({ lessons: {} });
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("plays the saved copy when the lesson is on the device", () => {
    saveLesson();
    mount();
    expect(fakeAudio.src).toBe(DEVICE_URL);
  });

  it("streams when no worker controls the page, even if saved", () => {
    saveLesson();
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { controller: null },
    });
    mount();
    expect(fakeAudio.src).toBe(AUDIO_PATH);
  });

  it("keeps the same source when the save finishes during playback", () => {
    mount();
    playTo(20);
    React.act(saveLesson);
    expect(fakeAudio.src).toBe(AUDIO_PATH);
    expect(fakeAudio.loadCalls).toBe(1);
  });

  it("a broken stream continues from the saved copy at the same position", () => {
    mount();
    playTo(120);
    React.act(saveLesson);
    fail();

    expect(fakeAudio.src).toBe(DEVICE_URL);
    // The new load reports 0 before its seek; the learner must not see it.
    React.act(() => fakeAudio.dispatch("timeupdate"));
    expect(controller.currentTime).toBe(120);

    load();
    expect(controller.state).toBe("playing");
    expect(fakeAudio.paused).toBe(false);
    expect(fakeAudio.currentTime).toBe(120);
  });

  it("skipping back during a switch moves the position it returns to", () => {
    mount();
    playTo(120);
    React.act(saveLesson);
    fail();
    React.act(() => controller.skipBack());
    load();
    expect(fakeAudio.currentTime).toBe(116);
  });

  it("stays paused when the source breaks while paused", () => {
    mount();
    playTo(120);
    React.act(saveLesson);
    pause();
    fail();
    load();

    expect(controller.state).toBe("paused");
    expect(fakeAudio.paused).toBe(true);
    expect(fakeAudio.currentTime).toBe(120);
  });

  it("a missing saved copy falls back to the network", () => {
    saveLesson();
    mount();
    fail();
    expect(fakeAudio.src).toBe(AUDIO_PATH);
    load();
    expect(controller.state).toBe("ready");
  });

  it("keeps the resume position when the page closes during a switch", () => {
    mount();
    playTo(120);
    React.act(saveLesson);
    fail();
    unmount();
    expect(savePositionSpy()).toHaveBeenLastCalledWith(LESSON_ID, 120);
  });

  it("shows the error only when both sources fail, and retry starts over", () => {
    saveLesson();
    mount();
    fail();
    fail();
    expect(controller.state).toBe("error");

    reload();
    expect(controller.state).toBe("loading");
    expect(fakeAudio.src).toBe(DEVICE_URL);
  });

  it("retry after both sources failed still resumes at the last position", () => {
    mount();
    playTo(120);
    React.act(saveLesson);
    fail();
    fail();
    expect(controller.state).toBe("error");

    reload();
    load();
    expect(fakeAudio.currentTime).toBe(120);
  });

  it("shows the error at once when nothing is saved", () => {
    mount();
    playTo(30);
    fail();
    expect(controller.state).toBe("error");
  });
});

describe("useLessonPlayer: skipping the introduction", () => {
  it("jumps from the introduction to the first word and plays", () => {
    mount();
    load();
    expect(controller.inIntro).toBe(true);

    React.act(() => controller.skipIntro());
    expect(fakeAudio.currentTime).toBe(INTRO);
    expect(controller.state).toBe("playing");
    expect(controller.inIntro).toBe(false);
  });

  it("starts and restarts at the first word when the learner always skips", () => {
    useSettingsStore.setState({ skipIntroduction: true });
    mount();
    load();
    expect(fakeAudio.currentTime).toBe(INTRO);

    play();
    fakeAudio.currentTime = 100;
    React.act(() => controller.restart());
    expect(fakeAudio.currentTime).toBe(INTRO);
  });

  it("does not move a lesson that is already further on", () => {
    useSettingsStore.setState({ skipIntroduction: true });
    useResumeStore.setState({
      attempt: {
        lessonId: LESSON_ID,
        positionSeconds: 42,
        updatedAt: "2026-12-25T00:00:00.000Z",
      },
    } as never);
    mount();
    load();
    expect(fakeAudio.currentTime).toBe(42);
  });
});
