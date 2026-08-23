import { beforeEach, describe, expect, it } from "vitest";
import type { PersistStorage, StorageValue } from "zustand/middleware";

import {
  createDownloadsStoreForTest,
  lessonDownloadStatus,
  pruneRegistry,
  type DownloadsData,
} from "./downloads-store";

/**
 * Downloads registry semantics (docs/PLAN.md P3): an entry exists ONLY after
 * the service worker confirms a complete cache write, the persisted record
 * carries just confirmed entries (transient saving/failed state never
 * survives a restart), and startup reconciliation prunes toward the worker's
 * actual cache - it can only claim less availability, never invent more.
 */

function createRecordingStorage<T>() {
  let raw: string | null = null;
  const storage: PersistStorage<T> = {
    getItem: (_name) => (raw === null ? null : (JSON.parse(raw) as never)),
    setItem: (_name, value: StorageValue<T>) => {
      raw = JSON.stringify(value);
    },
    removeItem: () => {
      raw = null;
    },
  };
  return {
    storage,
    persistedState: (): T | null =>
      raw === null ? null : (JSON.parse(raw).state as T),
    persistedKeys: (): string[] =>
      raw === null ? [] : Object.keys(JSON.parse(raw).state as object),
  };
}

const NOW = new Date("2026-03-01T10:00:00.000Z");

describe("downloads registry store", () => {
  let rec: ReturnType<typeof createRecordingStorage<DownloadsData>>;

  beforeEach(() => {
    rec = createRecordingStorage<DownloadsData>();
  });

  it("records an entry only after the confirmed cache write", () => {
    const store = createDownloadsStoreForTest(rec.storage);

    // A save in flight is NOT downloadable state.
    store.getState().markSaving("/audio/lessons/lesson-01.mp3");
    expect(store.getState().lessons["lesson-01"]).toBeUndefined();
    expect(store.getState().savingPaths.has("/audio/lessons/lesson-01.mp3")).toBe(
      true,
    );

    // Worker confirms the complete write: only now does the entry exist.
    store.getState().markCached("lesson-01", "/audio/lessons/lesson-01.mp3", NOW);
    expect(store.getState().lessons["lesson-01"]).toEqual({
      audioPath: "/audio/lessons/lesson-01.mp3",
      savedAt: NOW.toISOString(),
    });
    expect(store.getState().savingPaths.size).toBe(0);

    expect(rec.persistedState()?.lessons["lesson-01"]).toBeDefined();
  });

  it("never persists transient saving/failed bookkeeping", () => {
    const store = createDownloadsStoreForTest(rec.storage);
    store.getState().markSaving("/audio/lessons/lesson-02.mp3");
    store.getState().markFailed("/audio/lessons/lesson-02.mp3");
    store.getState().markCached("lesson-01", "/audio/lessons/lesson-01.mp3", NOW);

    expect(rec.persistedKeys()).toEqual(["lessons"]);
    expect(rec.persistedState()?.lessons["lesson-02"]).toBeUndefined();

    // A fresh store rehydrates ONLY the confirmed entry; failure state resets.
    const rehydrated = createDownloadsStoreForTest(rec.storage);
    expect(rehydrated.getState().failedPaths.size).toBe(0);
    expect(Object.keys(rehydrated.getState().lessons)).toEqual(["lesson-01"]);
  });

  it("a failed write clears when a retry starts saving again", () => {
    const store = createDownloadsStoreForTest(rec.storage);
    store.getState().markFailed("/audio/lessons/lesson-03.mp3");
    expect(store.getState().failedPaths.has("/audio/lessons/lesson-03.mp3")).toBe(
      true,
    );
    store.getState().markSaving("/audio/lessons/lesson-03.mp3");
    expect(store.getState().failedPaths.size).toBe(0);
    expect(store.getState().savingPaths.has("/audio/lessons/lesson-03.mp3")).toBe(
      true,
    );
  });

  it("removeLessons drops registry entries but leaves other lessons alone", () => {
    const store = createDownloadsStoreForTest(rec.storage);
    store.getState().markCached("lesson-01", "/audio/lessons/lesson-01.mp3", NOW);
    store.getState().markCached("lesson-02", "/audio/lessons/lesson-02.mp3", NOW);

    store.getState().removeLessons(["lesson-01"]);

    expect(store.getState().lessons["lesson-01"]).toBeUndefined();
    expect(store.getState().lessons["lesson-02"]).toBeDefined();
  });
});

describe("pruneRegistry reconciliation", () => {
  const registry: DownloadsData["lessons"] = {
    "lesson-01": { audioPath: "/audio/lessons/lesson-01.mp3", savedAt: "2026-03-01T10:00:00.000Z" },
    "lesson-02": { audioPath: "/audio/lessons/lesson-02.mp3", savedAt: "2026-03-01T10:00:00.000Z" },
  };

  it("keeps entries whose audio is still on device", () => {
    const pruned = pruneRegistry(registry, [
      "/audio/lessons/lesson-01.mp3",
      "/audio/lessons/lesson-02.mp3",
    ]);
    expect(Object.keys(pruned)).toEqual(["lesson-01", "lesson-02"]);
  });

  it("drops entries whose audio vanished (deploy cleanup / cleared data)", () => {
    const pruned = pruneRegistry(registry, ["/audio/lessons/lesson-02.mp3"]);
    expect(Object.keys(pruned)).toEqual(["lesson-02"]);
  });

  it("an empty device cache empties the registry entirely", () => {
    expect(pruneRegistry(registry, [])).toEqual({});
  });

  it("never invents entries for cached URLs the registry did not know", () => {
    const pruned = pruneRegistry({}, ["/audio/lessons/lesson-09.mp3"]);
    expect(pruned).toEqual({});
  });
});

describe("lessonDownloadStatus derivation", () => {
  const saved: DownloadsData = {
    lessons: {
      "lesson-01": { audioPath: "/audio/lessons/lesson-01.mp3", savedAt: "x" },
    },
  };
  const none = { lessons: {} } as DownloadsData;
  const noSets = { savingPaths: new Set<string>(), failedPaths: new Set<string>() };

  it("reports ready only for confirmed entries", () => {
    expect(
      lessonDownloadStatus(saved, noSets.savingPaths, noSets.failedPaths, "/audio/lessons/lesson-01.mp3"),
    ).toBe("ready");
    expect(
      lessonDownloadStatus(none, noSets.savingPaths, noSets.failedPaths, "/audio/lessons/lesson-02.mp3"),
    ).toBe("idle");
  });

  it("failure and in-flight states win over stale registry data", () => {
    const saving = new Set(["/audio/lessons/lesson-01.mp3"]);
    expect(
      lessonDownloadStatus(saved, saving, noSets.failedPaths, "/audio/lessons/lesson-01.mp3"),
    ).toBe("saving");

    const failed = new Set(["/audio/lessons/lesson-01.mp3"]);
    expect(
      lessonDownloadStatus(saved, noSets.savingPaths, failed, "/audio/lessons/lesson-01.mp3"),
    ).toBe("failed");
  });
});
