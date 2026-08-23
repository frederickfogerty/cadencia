import { describe, expect, it } from "vitest";

import {
  formatClock,
  isNearEnd,
  transitionPlayer,
  type PlayerEvent,
  type PlayerStateName,
} from "./player-state";

function reach(
  from: PlayerStateName,
  events: PlayerEvent[],
): PlayerStateName {
  return events.reduce(transitionPlayer, from);
}

describe("transitionPlayer", () => {
  it("walks the happy path loading -> ready -> playing -> completed", () => {
    expect(reach("loading", [{ type: "loaded" }])).toBe("ready");
    expect(reach("ready", [{ type: "playbackStarted" }])).toBe("playing");
    expect(
      reach("playing", [{ type: "ended", atEnd: true }]),
    ).toBe("completed");
  });

  it("pausing and resuming keeps state machine consistent", () => {
    expect(reach("playing", [{ type: "userPaused" }])).toBe("paused");
    expect(reach("paused", [{ type: "playbackStarted" }])).toBe("playing");
  });

  it("pause while hidden is an interruption, not a user pause", () => {
    expect(reach("playing", [{ type: "pausedWhileHidden" }])).toBe(
      "interrupted",
    );
  });

  it("ended before the end is an unexpected interruption", () => {
    expect(reach("playing", [{ type: "ended", atEnd: false }])).toBe(
      "interrupted",
    );
    expect(reach("paused", [{ type: "ended", atEnd: false }])).toBe(
      "interrupted",
    );
  });

  it("stall and error surface from playing", () => {
    expect(reach("playing", [{ type: "stalled" }])).toBe("interrupted");
    expect(reach("playing", [{ type: "failed" }])).toBe("error");
  });

  it("retry reloads from error and interrupted only", () => {
    expect(reach("error", [{ type: "retry" }])).toBe("loading");
    expect(reach("interrupted", [{ type: "retry" }])).toBe("loading");
    expect(reach("paused", [{ type: "retry" }])).toBe("paused");
    expect(reach("ready", [{ type: "retry" }])).toBe("ready");
  });

  it("completed is terminal against stray playback events", () => {
    const strays: PlayerEvent[] = [
      { type: "playbackStarted" },
      { type: "userPaused" },
      { type: "stalled" },
      { type: "failed" },
      { type: "ended", atEnd: true },
      { type: "loaded" },
    ];
    for (const stray of strays) {
      expect(reach("completed", [stray])).toBe("completed");
    }
  });

  it("ignores impossible events for the current state", () => {
    expect(reach("ready", [{ type: "userPaused" }])).toBe("ready");
    expect(reach("error", [{ type: "playbackStarted" }])).toBe("error");
    expect(reach("playing", [{ type: "loaded" }])).toBe("playing");
  });

  it("retry from loading reaches ready and can play to completion", () => {
    const full = reach("error", [
      { type: "retry" },
      { type: "loaded" },
      { type: "playbackStarted" },
      { type: "userPaused" },
      { type: "playbackStarted" },
      { type: "ended", atEnd: true },
    ]);
    expect(full).toBe("completed");
  });
});

describe("formatClock", () => {
  it("formats mm:ss and tolerates unknown durations", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(327.77)).toBe("5:27");
    expect(formatClock(Number.NaN)).toBe("--:--");
  });
});

describe("isNearEnd (completion epsilon)", () => {
  it("counts the exact end and positions within the epsilon", () => {
    const duration = 327.77;
    expect(isNearEnd(duration, duration)).toBe(true);
    expect(isNearEnd(duration - 0.5, duration)).toBe(true);
    expect(isNearEnd(duration - 0.49, duration)).toBe(true);
  });

  it("rejects positions meaningfully before the end", () => {
    expect(isNearEnd(300, 327.77)).toBe(false);
    expect(isNearEnd(0, 327.77)).toBe(false);
  });

  it("never fires for unknown or degenerate durations", () => {
    expect(isNearEnd(120, Number.NaN)).toBe(false);
    expect(isNearEnd(Number.NaN, 100)).toBe(false);
    expect(isNearEnd(0, 0)).toBe(false);
  });
});
