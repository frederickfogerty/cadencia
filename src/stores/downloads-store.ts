import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type PersistStorage,
} from "zustand/middleware";

/**
 * Downloads registry (docs/PLAN.md P3): which lessons are offline-ready, so
 * the home list can badge "ready offline" vs "streams online" without
 * interrogating the Cache API on every render.
 *
 * Source of truth: the service worker's audio cache. The registry is a
 * persisted projection of it:
 * - an entry is written ONLY after the worker confirms a complete cache write
 *   (public/sw.js never stores partial bodies);
 * - `pruneToCachedUrls` reconciles at startup against the worker's actual
 *   cached-URL list, dropping entries whose audio vanished (deploy cleanup,
 *   cleared browser data). Prune-only direction keeps the badge honest: it
 *   can only ever claim LESS, never invent availability.
 *
 * Persist key "cadencia:downloads", version 1. Only confirmed entries are
 * persisted; in-flight/failed bookkeeping is transient session state.
 */

export interface DownloadedLesson {
  /** Absolute web path of the stored MP3 (matches manifest audioPath). */
  audioPath: string;
  /** When the worker confirmed the complete cache write (ISO 8601). */
  savedAt: string;
}

export interface DownloadsData {
  /** Keyed by lesson id (manifest ids are stable across deploys). */
  lessons: Record<string, DownloadedLesson>;
}

export type DownloadStatus = "idle" | "saving" | "ready" | "failed";

/** Pure reconciliation: keep only entries whose audioPath is still cached. */
export function pruneRegistry(
  lessons: DownloadsData["lessons"],
  cachedUrls: readonly string[],
): DownloadsData["lessons"] {
  const cached = new Set(cachedUrls);
  const next: DownloadsData["lessons"] = {};
  for (const [lessonId, entry] of Object.entries(lessons)) {
    if (cached.has(entry.audioPath)) next[lessonId] = entry;
  }
  return next;
}

/** Registry lookup for badge rendering. */
export function lessonDownloadStatus(
  data: DownloadsData,
  savingPaths: ReadonlySet<string>,
  failedPaths: ReadonlySet<string>,
  audioPath: string,
): DownloadStatus {
  if (failedPaths.has(audioPath)) return "failed";
  if (savingPaths.has(audioPath)) return "saving";
  for (const entry of Object.values(data.lessons)) {
    if (entry.audioPath === audioPath) return "ready";
  }
  return "idle";
}

interface DownloadsActions {
  /** A cache write started for this audio path (clears any prior failure). */
  markSaving: (audioPath: string) => void;
  /** The worker CONFIRMED a complete cache write. */
  markCached: (lessonId: string, audioPath: string, at?: Date) => void;
  /** The cache write failed; the player surfaces a retry affordance. */
  markFailed: (audioPath: string) => void;
  removeLessons: (lessonIds: readonly string[]) => void;
  pruneToCachedUrls: (cachedUrls: readonly string[]) => void;
}

export interface DownloadsState extends DownloadsData, DownloadsActions {
  /** Transient (never persisted): paths with a cache write in flight. */
  savingPaths: Set<string>;
  /** Transient (never persisted): paths whose last cache write failed. */
  failedPaths: Set<string>;
}

type PersistedDownloads = DownloadsData;
type DownloadsStore = ReturnType<typeof buildDownloadsStore>;

function buildDownloadsStore(
  storage?: PersistStorage<PersistedDownloads>,
): DownloadsStore {
  return create<DownloadsState>()(
    persist(
      (set) => ({
        lessons: {},
        savingPaths: new Set<string>(),
        failedPaths: new Set<string>(),
        markSaving: (audioPath) =>
          set((state) => {
            const savingPaths = new Set(state.savingPaths);
            savingPaths.add(audioPath);
            const failedPaths = new Set(state.failedPaths);
            failedPaths.delete(audioPath);
            return { savingPaths, failedPaths };
          }),
        markCached: (lessonId, audioPath, at = new Date()) =>
          set((state) => {
            const savingPaths = new Set(state.savingPaths);
            savingPaths.delete(audioPath);
            const failedPaths = new Set(state.failedPaths);
            failedPaths.delete(audioPath);
            return {
              savingPaths,
              failedPaths,
              lessons: {
                ...state.lessons,
                [lessonId]: {
                  audioPath,
                  savedAt: at.toISOString(),
                },
              },
            };
          }),
        markFailed: (audioPath) =>
          set((state) => {
            const savingPaths = new Set(state.savingPaths);
            savingPaths.delete(audioPath);
            const failedPaths = new Set(state.failedPaths);
            failedPaths.add(audioPath);
            return { savingPaths, failedPaths };
          }),
        removeLessons: (lessonIds) =>
          set((state) => {
            if (lessonIds.length === 0) return state;
            const lessons = { ...state.lessons };
            for (const id of lessonIds) delete lessons[id];
            return { lessons };
          }),
        pruneToCachedUrls: (cachedUrls) =>
          set((state) => ({
            lessons: pruneRegistry(state.lessons, cachedUrls),
          })),
      }),
      {
        name: "cadencia:downloads",
        version: 1,
        // Injectable so unit tests can assert exactly what is persisted.
        // Undefined outside browsers (tests/SSR): persist degrades to memory.
        storage: storage ??
          (typeof localStorage === "undefined"
            ? undefined
            : createJSONStorage<PersistedDownloads>(() => localStorage)),
        partialize: (state): PersistedDownloads => ({
          lessons: state.lessons,
        }),
      },
    ),
  );
}

export const useDownloadsStore = buildDownloadsStore();

/** Test seam: a fresh store backed by the given storage. */
export function createDownloadsStoreForTest(
  storage: NonNullable<
    ReturnType<typeof createJSONStorage<PersistedDownloads>>
  >,
): DownloadsStore {
  return buildDownloadsStore(storage);
}
