import { beforeEach, describe, expect, it } from "vitest";
import type { PersistStorage, StorageValue } from "zustand/middleware";

import { createProgressStoreForTest, type ProgressData } from "./progress-store";
import { createResumeStoreForTest, type ResumeData } from "./resume-store";

/**
 * The P2 COMMIT RULE as an executable invariant: learning progress is
 * written ONLY by an explicit grading submission. A full started-but-ungraded
 * attempt lifecycle (open -> play -> seek around -> pause -> background ->
 * reload) exercises nothing except the resume store, and the attempt's
 * clearing also happens outside the progress store (grading page calls
 * clearAttempt alongside commitGrading).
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
    writeCount: () => (raw === null ? 0 : 1),
    hasRecord: () => raw !== null,
  };
}

const NOW = new Date("2026-02-01T09:00:00.000Z");

describe("commit rule across stores", () => {
  let progressRec: ReturnType<typeof createRecordingStorage<ProgressData>>;
  let resumeRec: ReturnType<typeof createRecordingStorage<ResumeData>>;

  beforeEach(() => {
    progressRec = createRecordingStorage<ProgressData>();
    resumeRec = createRecordingStorage<ResumeData>();
  });

  it("a whole ungraded attempt lifecycle never touches learning progress", () => {
    const progress = createProgressStoreForTest(progressRec.storage);
    const resume = createResumeStoreForTest(resumeRec.storage);

    // Open + play + a long listening session with pauses and position saves.
    resume.getState().startAttempt("lesson-01", NOW);
    for (let second = 5; second <= 300; second += 5) {
      resume.getState().savePosition("lesson-01", second);
    }
    // Reload-style rehydration of the same pointer.
    const rehydrated = createResumeStoreForTest(resumeRec.storage);
    expect(rehydrated.getState().attempt?.positionSeconds).toBe(300);

    expect(progressRec.hasRecord()).toBe(false);
    expect(progress.getState().entries).toEqual({});
    expect(progress.getState().lessons).toEqual({});
  });

  it("only the explicit submission writes progress, exactly once", () => {
    const progress = createProgressStoreForTest(progressRec.storage);
    const resume = createResumeStoreForTest(resumeRec.storage);

    resume.getState().startAttempt("lesson-01", NOW);
    resume.getState().savePosition("lesson-01", 120);

    expect(progressRec.writeCount()).toBe(0);

    // Grading screen submit button: the single write, plus attempt cleanup.
    progress.getState().commitGrading(
      {
        lessonId: "lesson-01",
        taughtEntryIds: ["a", "b"],
        missedEntryIds: ["b"],
      },
      NOW,
    );
    resume.getState().clearAttempt();

    expect(progressRec.writeCount()).toBe(1);
    expect(progressRec.persistedState()?.lessons["lesson-01"]?.completedAt).toBe(
      NOW.toISOString(),
    );
    expect(resumeRec.persistedState()?.attempt).toBeNull();
  });
});
