import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Learning progress, shaped for the P2 player and lesson-end grading.
 *
 * All state is on-device (localStorage via zustand persist) — Cadencia has no
 * backend (AGENTS.md). Timestamps are ISO 8601 strings so the persisted JSON
 * stays inspectable; wiring into the player and review flow happens in P2.
 */

/** SRS-shaped scheduling state for a single vocabulary/phrase entry. */
export interface EntryProgress {
  /** Last exposure to this entry, or null before first play. */
  lastSeen: string | null;
  /** When this entry is next due for review, or null when unscheduled. */
  dueAt: string | null;
  /** How many gradings marked this entry as missed. */
  missedCount: number;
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
});

interface ProgressState {
  entries: Record<string, EntryProgress>;
  lessons: Record<string, LessonCompletion>;
  markEntrySeen: (entryId: string, seenAt?: Date) => void;
  markEntryMissed: (entryId: string, at?: Date) => void;
  completeLesson: (lessonId: string, at?: Date) => void;
  resetProgress: () => void;
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set) => ({
      entries: {},
      lessons: {},
      markEntrySeen: (entryId, seenAt = new Date()) =>
        set((state) => ({
          entries: {
            ...state.entries,
            [entryId]: {
              ...emptyEntry(),
              ...state.entries[entryId],
              lastSeen: seenAt.toISOString(),
            },
          },
        })),
      markEntryMissed: (entryId) =>
        set((state) => {
          const current = state.entries[entryId] ?? emptyEntry();
          return {
            entries: {
              ...state.entries,
              [entryId]: { ...current, missedCount: current.missedCount + 1 },
            },
          };
        }),
      completeLesson: (lessonId, at = new Date()) =>
        set((state) => ({
          lessons: {
            ...state.lessons,
            [lessonId]: { completedAt: at.toISOString() },
          },
        })),
      resetProgress: () => set({ entries: {}, lessons: {} }),
    }),
    {
      name: "cadencia:progress",
      version: 1,
    },
  ),
);
