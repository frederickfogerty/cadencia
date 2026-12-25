import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type PersistStorage,
} from "zustand/middleware";

import type { SongLessonPlan } from "@/lib/song-lesson";

/**
 * Favourite songs and the lesson being made from them.
 *
 * `plan` is stored because a resumed attempt must play the same words in the
 * same order. It is replaced freely until playback starts, and dropped when
 * the lesson is graded.
 *
 * Persist key "cadencia:songs", version 1.
 */
export interface SongsData {
  /** Song ids, in the order they were chosen. */
  favourites: string[];
  /** Song lessons graded so far; the next one is number `completed + 1`. */
  completed: number;
  plan: SongLessonPlan | null;
}

export interface SongsState extends SongsData {
  toggleFavourite: (songId: string) => void;
  /** Set the song and words of the next lesson. */
  planLesson: (songId: string, wordIds: string[]) => void;
  completeLesson: () => void;
}

function buildSongsStore(storage?: PersistStorage<SongsData>) {
  return create<SongsState>()(
    persist(
      (set) => ({
        favourites: [],
        completed: 0,
        plan: null,
        toggleFavourite: (songId) =>
          set(({ favourites }) => ({
            favourites: favourites.includes(songId)
              ? favourites.filter((id) => id !== songId)
              : [...favourites, songId],
          })),
        planLesson: (songId, wordIds) =>
          set(({ completed }) => ({
            plan: { number: completed + 1, songId, wordIds },
          })),
        completeLesson: () =>
          set(({ completed }) => ({ completed: completed + 1, plan: null })),
      }),
      {
        name: "cadencia:songs",
        version: 1,
        // Undefined outside browsers (tests/SSR): persist degrades to memory.
        storage:
          storage ??
          (typeof localStorage === "undefined"
            ? undefined
            : createJSONStorage<SongsData>(() => localStorage)),
      },
    ),
  );
}

export const useSongsStore = buildSongsStore();

/** Test seam: a fresh store backed by the given storage. */
export function createSongsStoreForTest(storage: PersistStorage<SongsData>) {
  return buildSongsStore(storage);
}
