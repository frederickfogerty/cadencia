import { describe, expect, it, vi } from "vitest";

import { removeAllDownloads, resetLearningProgress } from "./maintenance";

/**
 * Settings maintenance actions (docs/PLAN.md P3): "remove downloads" purges
 * BOTH the worker's audio cache and the persisted registry while leaving
 * learning progress untouched, and "reset progress" clears the progress AND
 * resume stores together.
 */

describe("removeAllDownloads", () => {
  it("unions registry paths with device paths and forgets each once", async () => {
    const listCachedAudio = vi
      .fn()
      .mockResolvedValue([
        "/audio/lessons/lesson-02.mp3",
        "/audio/lessons/lesson-03.mp3", // cached but not in the registry
        "/audio/spike/spike-10min.mp3", // non-lesson path must be filtered
      ]);
    const forgetCachedAudio = vi.fn().mockResolvedValue(undefined);
    const removeRegistryEntries = vi.fn();

    const removed = await removeAllDownloads({
      registryLessons: {
        "lesson-01": { audioPath: "/audio/lessons/lesson-01.mp3", savedAt: "x" },
        "lesson-02": { audioPath: "/audio/lessons/lesson-02.mp3", savedAt: "x" },
      },
      removeRegistryEntries,
      listCachedAudio,
      forgetCachedAudio,
    });

    expect(forgetCachedAudio).toHaveBeenCalledWith([
      "/audio/lessons/lesson-01.mp3",
      "/audio/lessons/lesson-02.mp3",
      "/audio/lessons/lesson-03.mp3",
    ]);
    expect(removed).toBe(3);
    // Every registry entry goes, even one whose URL the worker no longer had.
    expect(removeRegistryEntries).toHaveBeenCalledWith(["lesson-01", "lesson-02"]);
  });

  it("clears an empty registry without touching the worker", async () => {
    const forgetCachedAudio = vi.fn();
    const removed = await removeAllDownloads({
      registryLessons: {},
      removeRegistryEntries: vi.fn(),
      listCachedAudio: vi.fn().mockResolvedValue([]),
      forgetCachedAudio,
    });
    expect(forgetCachedAudio).not.toHaveBeenCalled();
    expect(removed).toBe(0);
  });

  it("degrades to registry-only removal when listing fails", async () => {
    const forgetCachedAudio = vi.fn().mockResolvedValue(undefined);
    const removeRegistryEntries = vi.fn();
    const removed = await removeAllDownloads({
      registryLessons: {
        "lesson-01": { audioPath: "/audio/lessons/lesson-01.mp3", savedAt: "x" },
      },
      removeRegistryEntries,
      listCachedAudio: vi.fn().mockRejectedValue(new Error("no worker")),
      forgetCachedAudio,
    });
    expect(forgetCachedAudio).toHaveBeenCalledWith([
      "/audio/lessons/lesson-01.mp3",
    ]);
    expect(removed).toBe(1);
    expect(removeRegistryEntries).toHaveBeenCalledTimes(1);
  });

  it("propagates cache-purge failures so the UI can offer a retry", async () => {
    await expect(
      removeAllDownloads({
        registryLessons: {
          "lesson-01": { audioPath: "/audio/lessons/lesson-01.mp3", savedAt: "x" },
        },
        removeRegistryEntries: vi.fn(),
        listCachedAudio: vi.fn().mockResolvedValue([]),
        forgetCachedAudio: vi.fn().mockRejectedValue(new Error("purge failed")),
      }),
    ).rejects.toThrow("purge failed");
  });
});

describe("resetLearningProgress", () => {
  it("clears both the progress store and the resume store", () => {
    const resetProgress = vi.fn();
    const clearAttempt = vi.fn();
    resetLearningProgress({ resetProgress, clearAttempt });
    expect(resetProgress).toHaveBeenCalledTimes(1);
    expect(clearAttempt).toHaveBeenCalledTimes(1);
  });
});
