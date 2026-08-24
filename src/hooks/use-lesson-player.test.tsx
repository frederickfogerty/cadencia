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
import { useResumeStore } from "@/stores/resume-store";

/**
 * Hook-level test of the player seam (src/hooks/use-lesson-player.ts) against
 * a FAKE <audio> element, so the DOM maps onto the state machine without a
 * real media stack:
 *
 * - the element is a controllable stub: tests fire the exact DOM events the
 *   hook listens for (loadedmetadata / play / playing / pause / ended /
 *   timeupdate) and read back what the hook wrote (play()/pause()/load()
 *   calls, currentTime seeks, saved positions);
 * - vi.useFakeTimers() drives the stall watchdog (5s of silence while
 *   playing) and the throttled resume-pointer saves.
 *
 * The resume store is the real zustand singleton (the hook calls its
 * getState()); its actions are spied so position-save side effects are
 * assertable, and state is reset before every test.
 */

/** Controllable stand-in for HTMLAudioElement (see header). */
class FakeAudio {
  preload = "metadata";
  src = "";
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  playCalls = 0;
  loadCalls = 0;
  private target = new EventTarget();

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    this.dispatch("play");
    this.dispatch("playing");
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
    this.dispatch("pause");
  }

  load(): void {
    this.loadCalls += 1;
    this.paused = true;
  }

  /** Test driver: emit a DOM-style event exactly as a browser would. */
  dispatch(type: string): void {
    this.target.dispatchEvent(new Event(type));
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.target.addEventListener(type, listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.target.removeEventListener(type, listener);
  }
}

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
  controller = useLessonPlayer({ lessonId, audioPath });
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
  fakeAudio = new FakeAudio();
  // The hook lazily constructs `new Audio()` on mount.
  const FakeAudioCtor = (class {
    constructor() {
      return fakeAudio;
    }
  }) as unknown as typeof Audio;
  Object.defineProperty(globalThis, "Audio", {
    configurable: true,
    value: FakeAudioCtor,
  });
  // jsdom reports the page visible by default.
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => false,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  useResumeStore.setState({ attempt: null });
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
    pause();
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
    pause();

    expect(controller.state).toBe("interrupted");
    expect(savePositionSpy()).toHaveBeenLastCalledWith(LESSON_ID, 77);
  });
});
