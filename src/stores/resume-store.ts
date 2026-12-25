import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type PersistStorage,
} from "zustand/middleware";

/**
 * Resume pointer for started-but-ungraded lesson attempts (docs/PLAN.md P2).
 *
 * This is deliberately a SEPARATE store from learning progress: the commit
 * rule says progress is written only on explicit grading submission, yet an
 * abandoned attempt must still survive a reload so the lesson can be resumed.
 * Persisting this pointer is bookkeeping, not progress — it never affects
 * entry scheduling or lesson completion.
 *
 * Lifecycle:
 * - startAttempt  when playback first starts in a lesson
 * - savePosition  throttled by the player while playing (and on pause/exit)
 * - clearAttempt  when grading is submitted (attempt graded -> not resumable)
 *
 * Persist key "cadencia:resume", version 2 (2: positions in the shorter audio).
 */

export interface LessonAttempt {
  /** Lesson this ungraded attempt belongs to. */
  lessonId: string;
  /** Playback position to resume from; 0 when never advanced. */
  positionSeconds: number;
  /** Last time the pointer was written (ISO 8601). */
  updatedAt: string;
}

export interface ResumeData {
  attempt: LessonAttempt | null;
}

export interface ResumeState extends ResumeData {
  startAttempt: (lessonId: string, at?: Date) => void;
  /** Position writes for a non-matching lesson are ignored (stale async). */
  savePosition: (lessonId: string, positionSeconds: number) => void;
  clearAttempt: () => void;
}

/** Spoken instructions that open every lesson; their timing did not change. */
const INSTRUCTIONS_SECONDS = 12.5;

/** Lesson lengths before and after the recall pauses were shortened. */
const SHORTENED_LESSONS: Record<string, { before: number; after: number }> = {
  "lesson-01": { before: 327.77, after: 173.78 },
  "lesson-02": { before: 326.87, after: 171.6 },
  "lesson-03": { before: 324.84, after: 173.26 },
};

/** Move a position saved in the long-pause audio to the same phrase now. */
export function toShortenedPosition(
  lessonId: string,
  positionSeconds: number,
): number {
  const lesson = SHORTENED_LESSONS[lessonId];
  if (!lesson || positionSeconds <= INSTRUCTIONS_SECONDS) {
    return positionSeconds;
  }
  const ratio =
    (lesson.after - INSTRUCTIONS_SECONDS) /
    (lesson.before - INSTRUCTIONS_SECONDS);
  return INSTRUCTIONS_SECONDS + (positionSeconds - INSTRUCTIONS_SECONDS) * ratio;
}

function migrateResume(persisted: unknown, version: number): PersistedResume {
  const { attempt } = persisted as PersistedResume;
  if (version >= 2 || !attempt) return { attempt };
  return {
    attempt: {
      ...attempt,
      positionSeconds: toShortenedPosition(
        attempt.lessonId,
        attempt.positionSeconds,
      ),
    },
  };
}

type PersistedResume = ResumeData;
type ResumeStore = ReturnType<typeof buildResumeStore>;

function buildResumeStore(storage?: PersistStorage<PersistedResume>) {
  return create<ResumeState>()(
    persist(
      (set) => ({
        attempt: null,
        startAttempt: (lessonId, at = new Date()) =>
          set({
            attempt: {
              lessonId,
              positionSeconds: 0,
              updatedAt: at.toISOString(),
            },
          }),
        savePosition: (lessonId, positionSeconds) =>
          set((state) => {
            // A stale write from a previous lesson must not hijack the
            // pointer after the learner has already moved on.
            if (state.attempt?.lessonId !== lessonId) return state;
            return {
              attempt: {
                ...state.attempt,
                positionSeconds,
                updatedAt: new Date().toISOString(),
              },
            };
          }),
        clearAttempt: () => set({ attempt: null }),
      }),
      {
        name: "cadencia:resume",
        version: 2,
        migrate: migrateResume,
        // Undefined outside browsers (tests/SSR): persist degrades to memory.
        storage: storage ??
          (typeof localStorage === "undefined"
            ? undefined
            : createJSONStorage<PersistedResume>(() => localStorage)),
      },
    ),
  );
}

export const useResumeStore = buildResumeStore();

/** Test seam: a fresh store backed by the given storage. */
export function createResumeStoreForTest(
  storage: NonNullable<ReturnType<typeof createJSONStorage<PersistedResume>>>,
): ResumeStore {
  return buildResumeStore(storage);
}
