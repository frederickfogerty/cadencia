// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PlayerStateName } from "@/lib/player-state";
import { useLockScreenControls } from "./use-lock-screen-controls";

const controls = { play: vi.fn(), pause: vi.fn(), skipBack: vi.fn() };
let handlers: Record<string, (() => void) | null>;
let session: {
  metadata: { title: string; artist: string } | null;
  playbackState: string;
  setActionHandler: (action: string, handler: (() => void) | null) => void;
};
let root: Root;

function Harness({ state, title }: { state: PlayerStateName; title: string }) {
  useLockScreenControls({
    title,
    artist: "Lesson 1",
    controller: { state, ...controls },
  });
  return null;
}

const render = (state: PlayerStateName, title = "Jaleos & Calls") =>
  React.act(() => root.render(<Harness state={state} title={title} />));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  handlers = {};
  session = {
    metadata: null,
    playbackState: "none",
    setActionHandler: (action, handler) => {
      handlers[action] = handler;
    },
  };
  Object.defineProperty(navigator, "mediaSession", {
    configurable: true,
    value: session,
  });
  vi.stubGlobal(
    "MediaMetadata",
    class {
      constructor(init: object) {
        Object.assign(this, init);
      }
    },
  );
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  React.act(() => root.unmount());
  Reflect.deleteProperty(navigator, "mediaSession");
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useLockScreenControls", () => {
  it("shows nothing before the lesson has started", () => {
    render("ready");
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
  });

  it("names the lesson and connects the buttons while it plays", () => {
    render("playing");
    expect(session.metadata).toMatchObject({
      title: "Jaleos & Calls",
      artist: "Lesson 1",
    });
    expect(session.playbackState).toBe("playing");

    handlers.pause?.();
    handlers.play?.();
    handlers.previoustrack?.();
    expect(controls.pause).toHaveBeenCalledTimes(1);
    expect(controls.play).toHaveBeenCalledTimes(1);
    expect(controls.skipBack).toHaveBeenCalledTimes(1);
  });

  it("stays on the lock screen while paused", () => {
    render("playing");
    render("paused");
    expect(session.metadata).not.toBeNull();
    expect(session.playbackState).toBe("paused");
  });

  it.each(["completed", "error"] as const)("clears everything when %s", (end) => {
    render("playing");
    render(end);
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
    expect(Object.values(handlers).every((h) => h === null)).toBe(true);
  });

  it("keeps the other buttons when a browser rejects one action", () => {
    const set = session.setActionHandler;
    session.setActionHandler = (action, handler) => {
      if (action === "previoustrack") throw new TypeError("unsupported");
      set(action, handler);
    };
    render("playing");
    expect(handlers.play).toBeTypeOf("function");
    expect(handlers.pause).toBeTypeOf("function");
  });

  it("shows a new lesson as playing when it replaces the last one", () => {
    render("playing");
    render("playing", "Another lesson");
    expect(session.metadata).toMatchObject({ title: "Another lesson" });
    expect(session.playbackState).toBe("playing");
  });

  it("does nothing in a browser without the Media Session API", () => {
    Reflect.deleteProperty(navigator, "mediaSession");
    expect(() => render("playing")).not.toThrow();
  });
});
