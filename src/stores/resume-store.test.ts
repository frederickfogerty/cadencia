import { beforeEach, describe, expect, it } from "vitest";

import {
  createResumeStoreForTest,
  type ResumeData,
} from "./resume-store";
import type { PersistStorage, StorageValue } from "zustand/middleware";

function createRecordingStorage() {
  let raw: string | null = null;
  const storage: PersistStorage<ResumeData> = {
    getItem: (_name) => (raw === null ? null : (JSON.parse(raw) as never)),
    setItem: (_name, value: StorageValue<ResumeData>) => {
      raw = JSON.stringify(value);
    },
    removeItem: () => {
      raw = null;
    },
  };
  return {
    storage,
    persistedState: (): ResumeData | null =>
      raw === null ? null : (JSON.parse(raw).state as ResumeData),
  };
}

const T0 = new Date("2026-02-01T09:00:00.000Z");

describe("resume store (ungraded-attempt pointer)", () => {
  let rec: ReturnType<typeof createRecordingStorage>;

  beforeEach(() => {
    rec = createRecordingStorage();
  });

  it("startAttempt persists a zero-position pointer for the lesson", () => {
    const store = createResumeStoreForTest(rec.storage);

    store.getState().startAttempt("lesson-01", T0);

    expect(store.getState().attempt).toEqual({
      lessonId: "lesson-01",
      positionSeconds: 0,
      updatedAt: T0.toISOString(),
    });
    expect(rec.persistedState()?.attempt?.lessonId).toBe("lesson-01");
  });

  it("savePosition persists playback position for the same lesson", () => {
    const store = createResumeStoreForTest(rec.storage);
    store.getState().startAttempt("lesson-01", T0);

    store.getState().savePosition("lesson-01", 97.5);

    expect(store.getState().attempt?.positionSeconds).toBe(97.5);
    expect(rec.persistedState()?.attempt?.positionSeconds).toBe(97.5);
  });

  it("ignores stale position writes from a different lesson", () => {
    const store = createResumeStoreForTest(rec.storage);
    store.getState().startAttempt("lesson-02", T0);

    store.getState().savePosition("lesson-01", 42);

    expect(store.getState().attempt?.lessonId).toBe("lesson-02");
    expect(store.getState().attempt?.positionSeconds).toBe(0);
  });

  it("clearAttempt removes the pointer from memory and persistence", () => {
    const store = createResumeStoreForTest(rec.storage);
    store.getState().startAttempt("lesson-01", T0);

    store.getState().clearAttempt();

    expect(store.getState().attempt).toBeNull();
    expect(rec.persistedState()?.attempt).toBeNull();
  });

  it("an ungraded attempt survives an app reload via persisted storage", () => {
    // Instance 1 plays a while, then the app dies.
    const firstSession = createResumeStoreForTest(rec.storage);
    firstSession.getState().startAttempt("lesson-02", T0);
    firstSession.getState().savePosition("lesson-02", 97.5);

    // Instance 2 is a completely fresh in-memory store rehydrating from the
    // same storage: exactly what happens after a reload.
    const secondSession = createResumeStoreForTest(rec.storage);

    expect(secondSession.getState().attempt).toEqual({
      lessonId: "lesson-02",
      positionSeconds: 97.5,
      // savePosition stamps wall-clock time, not the attempt start.
      updatedAt: expect.any(String),
    });
  });
});
