// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSaveLessonOffline, type OfflineSaveController } from "./use-save-lesson-offline";
import { createDownloadsStoreForTest, type DownloadsData, type DownloadsState } from "@/stores/downloads-store";
import type { PersistStorage, StorageValue } from "zustand/middleware";

/**
 * Cache-on-first-play seam (docs/PLAN.md P3), driven through a REAL zustand
 * downloads store backed by an injected test storage and a mocked
 * `requestLessonCache`. The `@/stores/downloads-store` module is re-exposed
 * with `useDownloadsStore` redirected at a per-test store instance (built via
 * the injectable `createDownloadsStoreForTest` seam), so persistence,
 * saving/failed bookkeeping, and the `idle/saving/ready/failed` status all
 * behave exactly as in production.
 */

type TestDownloadsStore = ReturnType<typeof createDownloadsStoreForTest>;

const downloadsRef = vi.hoisted(() => ({
  store: null as unknown as TestDownloadsStore,
}));

const bridgeMock = vi.hoisted(() => ({
  requestLessonCache: vi.fn(),
}));

vi.mock("@/lib/sw-bridge", () => bridgeMock);

const capacitorMock = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => false) }));
vi.mock("@capacitor/core", () => ({ Capacitor: capacitorMock }));

vi.mock("@/stores/downloads-store", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/stores/downloads-store")
  >();
  // A useSyncExternalStore-backed hook: mirrors the real zustand hook's
  // reactivity (re-render + re-run selectors on every store change).
  const fakeHook = Object.assign(
    (selector: (s: DownloadsState) => unknown) => {
      const state = React.useSyncExternalStore(
        (cb) => downloadsRef.store.subscribe(cb),
        () => downloadsRef.store.getState(),
      );
      return selector(state);
    },
    { getState: () => downloadsRef.store.getState() },
  ) as typeof actual.useDownloadsStore;
  return { ...actual, useDownloadsStore: fakeHook };
});

function createRecordingStorage() {
  let raw: string | null = null;
  const storage: PersistStorage<DownloadsData> = {
    getItem: (_name) => (raw === null ? null : (JSON.parse(raw) as never)),
    setItem: (_name, value: StorageValue<DownloadsData>) => {
      raw = JSON.stringify(value);
    },
    removeItem: () => {
      raw = null;
    },
  };
  return storage;
}

let latest: OfflineSaveController;

function Harness({
  lessonId,
  audioPath,
  playbackStarted,
}: {
  lessonId: string;
  audioPath: string;
  playbackStarted: boolean;
}) {
  latest = useSaveLessonOffline({ lessonId, audioPath, playbackStarted });
  return null;
}

const LESSON_ID = "lesson-01";
const AUDIO_PATH = "/audio/lessons/lesson-01.mp3";

let mounted: { unmount: () => void } | null = null;

async function renderHarness(playbackStarted: boolean): Promise<void> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await React.act(async () => {
    root.render(
      <Harness lessonId={LESSON_ID} audioPath={AUDIO_PATH} playbackStarted={playbackStarted} />,
    );
  });
  mounted = { unmount: () => root.unmount() };
  // Let the requestLessonCache round-trip settle and re-render.
  await React.act(async () => {});
}

function unmountHarness(): void {
  if (mounted) {
    React.act(() => mounted!.unmount());
    mounted = null;
  }
}

beforeEach(() => {
  bridgeMock.requestLessonCache.mockReset();
  downloadsRef.store = createDownloadsStoreForTest(createRecordingStorage());
  mounted = null;
});

describe("useSaveLessonOffline", () => {
  it("does not re-save an audio path that is already cached", async () => {
    downloadsRef.store.getState().markCached(LESSON_ID, AUDIO_PATH);
    await renderHarness(true);

    expect(bridgeMock.requestLessonCache).not.toHaveBeenCalled();
    expect(latest.status).toBe("ready");
  });

  it("does not re-save while a cache write is already in flight", async () => {
    downloadsRef.store.getState().markSaving(AUDIO_PATH);
    await renderHarness(true);

    expect(bridgeMock.requestLessonCache).not.toHaveBeenCalled();
    expect(latest.status).toBe("saving");
  });

  it("does nothing when playback has not started yet", async () => {
    await renderHarness(false);

    expect(bridgeMock.requestLessonCache).not.toHaveBeenCalled();
    expect(latest.status).toBe("idle");
  });

  it("does nothing in the native app, where lessons are built in", async () => {
    capacitorMock.isNativePlatform.mockReturnValue(true);
    try {
      await renderHarness(true);

      expect(bridgeMock.requestLessonCache).not.toHaveBeenCalled();
      expect(latest.status).toBe("idle");
    } finally {
      capacitorMock.isNativePlatform.mockReturnValue(false);
    }
  });

  it("writes a registry entry once the worker confirms the full cache write", async () => {
    bridgeMock.requestLessonCache.mockResolvedValue("cached");
    await renderHarness(true);

    expect(bridgeMock.requestLessonCache).toHaveBeenCalledTimes(1);
    expect(bridgeMock.requestLessonCache).toHaveBeenCalledWith(AUDIO_PATH);
    expect(downloadsRef.store.getState().lessons[LESSON_ID]?.audioPath).toBe(
      AUDIO_PATH,
    );
    expect(downloadsRef.store.getState().savingPaths.size).toBe(0);
    expect(latest.status).toBe("ready");
  });

  it("marks the path failed when the worker reports a failed write", async () => {
    bridgeMock.requestLessonCache.mockResolvedValue("failed");
    await renderHarness(true);

    expect(
      downloadsRef.store.getState().failedPaths.has(AUDIO_PATH),
    ).toBe(true);
    expect(Object.keys(downloadsRef.store.getState().lessons)).toEqual([]);
    expect(latest.status).toBe("failed");
  });

  it("marks the path failed when the worker round-trip rejects", async () => {
    bridgeMock.requestLessonCache.mockRejectedValue(new Error("sw unavailable"));
    await renderHarness(true);

    expect(
      downloadsRef.store.getState().failedPaths.has(AUDIO_PATH),
    ).toBe(true);
    expect(latest.status).toBe("failed");
  });

  it("keeps the save idempotent under retry: a retry re-invokes the worker", async () => {
    bridgeMock.requestLessonCache.mockRejectedValueOnce(new Error("sw down"));
    await renderHarness(true);
    expect(latest.status).toBe("failed");

    // The explicit retry affordance re-asks the worker; a success this time
    // lands the registry entry and recovers to `ready`.
    bridgeMock.requestLessonCache.mockResolvedValueOnce("cached");
    await React.act(async () => {
      latest.retry();
    });
    await React.act(async () => {});

    expect(bridgeMock.requestLessonCache).toHaveBeenCalledTimes(2);
    expect(downloadsRef.store.getState().lessons[LESSON_ID]?.audioPath).toBe(
      AUDIO_PATH,
    );
    expect(
      downloadsRef.store.getState().failedPaths.has(AUDIO_PATH),
    ).toBe(false);
    expect(latest.status).toBe("ready");
  });

  it("is a no-op while the status is not idle even when playback started", async () => {
    downloadsRef.store.getState().markFailed(AUDIO_PATH);
    await renderHarness(true);

    expect(latest.status).toBe("failed");
    expect(bridgeMock.requestLessonCache).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  unmountHarness();
});
