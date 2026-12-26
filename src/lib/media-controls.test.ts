import { beforeEach, describe, expect, it, vi } from "vitest";

import { mediaControls } from "./media-controls";

const plugin = vi.hoisted(() => ({
  calls: [] as string[],
  handlers: {} as Record<string, (() => void) | null>,
  fail: false,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => "android" },
}));
vi.mock("@capgo/capacitor-media-session", () => ({
  MediaSession: {
    setMetadata: async ({ title }: { title: string }) => {
      if (plugin.fail) throw new Error("no service");
      plugin.calls.push(`show ${title}`);
    },
    setPlaybackState: async ({ playbackState }: { playbackState: string }) => {
      plugin.calls.push(playbackState);
    },
    setActionHandler: async (
      { action }: { action: string },
      handler: (() => void) | null,
    ) => {
      plugin.handlers[action] = handler;
    },
  },
}));

const info = { title: "Jaleos", artist: "Lesson 1", play: vi.fn(), pause: vi.fn(), skipBack: vi.fn() };
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  plugin.calls = [];
  plugin.handlers = {};
  plugin.fail = false;
});

describe("mediaControls on Android", () => {
  it("names the lesson before playing starts the background service", async () => {
    mediaControls().show(info);
    mediaControls().setPlaying(true);
    await settled();

    expect(plugin.calls).toEqual(["show Jaleos", "playing"]);
    plugin.handlers.pause?.();
    expect(info.pause).toHaveBeenCalledTimes(1);
    plugin.handlers.previoustrack?.();
    expect(info.skipBack).toHaveBeenCalledTimes(1);
  });

  it("stops the background service when cleared", async () => {
    mediaControls().show(info);
    mediaControls().setPlaying(true);
    mediaControls().clear();
    await settled();

    expect(plugin.calls.at(-1)).toBe("none");
    expect(plugin.handlers).toEqual({
      play: null,
      pause: null,
      previoustrack: null,
    });
  });

  it("still starts the service when another call fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    plugin.fail = true;
    mediaControls().show(info);
    mediaControls().setPlaying(true);
    await settled();

    expect(plugin.calls).toEqual(["playing"]);
  });
});
