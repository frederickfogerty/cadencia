import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type PersistStorage,
} from "zustand/middleware";

/**
 * Learning progress for the P2 player and lesson-end grading loop.
 *
 * COMMIT RULE (docs/PLAN.md P2): progress is committed ONLY when the learner
 * explicitly submits grading at the end of a lesson. Nothing in this store is
 * written during playback; started-but-ungraded attempts live in the separate
 * resume store (src/stores/resume-store.ts) so an abandoned attempt never
 * looks like learning progress.
 *
 * All state is on-device (localStorage via zustand persist) — Cadencia has no
 * backend (AGENTS.md). Timestamps are ISO 8601 strings so the persisted JSON
 * stays inspectable.
 *
 * Persist key "cadencia:progress" is stable across shape evolution. Version
 * bumped 1 -> 2 only to backfill `streak` on pre-P2 records via migrate;
 * reading v1 records without it would still default safely.
 */

/** Light spaced-repetition ladder, in days, indexed by recall streak.
 *
 * streak counts consecutive gradings in which the learner did NOT mark the
 * entry as missed:
 *   streak 0 (just missed) -> review in 1 day
 *   streak 1               -> review in 3 days
 *   streak 2+              -> review in 7 days
 */
export const DUE_INTERVAL_DAYS: readonly [number, number, number] = [1, 3, 7];

/** SRS-shaped scheduling state for a single vocabulary/phrase entry. */
export interface EntryProgress {
  /** Last exposure committed via grading, or null before first submission. */
  lastSeen: string | null;
  /** When this entry is next due for review, or null when unscheduled. */
  dueAt: string | null;
  /** How many gradings marked this entry as missed (monotonic). */
  missedCount: number;
  /** Consecutive gradings without missing this entry (drives the ladder). */
  streak: number;
}

/** Lesson-level completion record. */
export interface LessonCompletion {
  /** Explicit grading submission time (progress commits only on submission). */
  completedAt: string | null;
}

const emptyEntry = (): EntryProgress => ({
  lastSeen: null,
  dueAt: null,
  missedCount: 0,
  streak: 0,
});

/** Fill defaulted fields onto a possibly-partial persisted record. */
export function normalizeEntry(raw?: Partial<EntryProgress>): EntryProgress {
  return { ...emptyEntry(), ...raw };
}

/** Normalize a whole persisted payload (entries + lessons defaults). */
export function normalizeProgressData(
  raw?: Partial<ProgressData> | null,
): ProgressData {
  const entries: Record<string, EntryProgress> = {};
  for (const [id, entry] of Object.entries(raw?.entries ?? {})) {
    entries[id] = normalizeEntry(entry);
  }
  return { entries, lessons: raw?.lessons ?? {} };
}

export interface ProgressData {
  entries: Record<string, EntryProgress>;
  lessons: Record<string, LessonCompletion>;
}

export interface CommitGradingInput {
  /** Lesson the graded attempt belonged to. */
  lessonId: string;
  /** Every entry the attempt taught (all get lastSeen/dueAt updates). */
  taughtEntryIds: readonly string[];
  /** Subset of taughtEntryIds the learner marked as missed. */
  missedEntryIds: ReadonlySet<string> | readonly string[];
}

/** Days until next review after a grading, given the post-grading streak. */
export function dueInDaysFor(streak: number): number {
  const index = Math.min(Math.max(streak, 0), DUE_INTERVAL_DAYS.length - 1);
  return DUE_INTERVAL_DAYS[index]!;
}

function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * Pure grading-commit reducer: returns the NEXT progress data after the
 * learner explicitly submits grading. Missing this time resets the streak to
 * 0 (due tomorrow); recalling it grows the streak along the ladder. Entries
 * outside `taughtEntryIds` are untouched.
 */
export function applyGradingCommit(
  state: ProgressData,
  input: CommitGradingInput,
  at: Date,
): ProgressData {
  const missed = input.missedEntryIds instanceof Set
    ? input.missedEntryIds
    : new Set(input.missedEntryIds);
  const iso = at.toISOString();
  const dueAtFor = (streakAfter: number): string =>
    addDays(at, dueInDaysFor(streakAfter)).toISOString();

  const entries: Record<string, EntryProgress> = { ...state.entries };
  for (const id of input.taughtEntryIds) {
    const prev = normalizeEntry(entries[id]);
    entries[id] = missed.has(id)
      ? {
          lastSeen: iso,
          dueAt: dueAtFor(0),
          missedCount: prev.missedCount + 1,
          streak: 0,
        }
      : {
          lastSeen: iso,
          dueAt: dueAtFor(prev.streak + 1),
          missedCount: prev.missedCount,
          streak: prev.streak + 1,
        };
  }

  return {
    entries,
    lessons: {
      ...state.lessons,
      [input.lessonId]: { completedAt: iso },
    },
  };
}

export interface ProgressState extends ProgressData {
  /**
   * The ONLY way learning progress changes: explicit grading submission at
   * lesson end. Applies entries + lesson completion atomically (one persist).
   */
  commitGrading: (input: CommitGradingInput, at?: Date) => void;
  resetProgress: () => void;
}

type PersistedProgress = ProgressData;
type ProgressStore = ReturnType<typeof buildProgressStore>;

function buildProgressStore(storage?: PersistStorage<PersistedProgress>) {
  return create<ProgressState>()(
    persist(
      (set) => ({
        entries: {},
        lessons: {},
        commitGrading: (input, at = new Date()) =>
          set((state) => applyGradingCommit(state, input, at)),
        resetProgress: () => set({ entries: {}, lessons: {} }),
      }),
      {
        name: "cadencia:progress",
        version: 2,
        // Injectable so unit tests can assert exactly what is persisted.
        // Undefined outside browsers (tests/SSR): persist degrades to memory.
        storage: storage ??
          (typeof localStorage === "undefined"
            ? undefined
            : createJSONStorage<PersistedProgress>(() => localStorage)),
        migrate: (persisted) =>
          normalizeProgressData(persisted as Partial<PersistedProgress>),
        // migrate only runs across versions; normalize every rehydration so
        // even same-version records missing fields get safe defaults.
        merge: (persisted, current) => ({
          ...current,
          ...normalizeProgressData(
            persisted as Partial<PersistedProgress>,
          ),
        }),
      },
    ),
  );
}

export const useProgressStore = buildProgressStore();

/** Test seam: a fresh store backed by the given storage. */
export function createProgressStoreForTest(
  storage: NonNullable<ReturnType<typeof createJSONStorage<PersistedProgress>>>,
): ProgressStore {
  return buildProgressStore(storage);
}
