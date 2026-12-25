import { expect, it } from "vitest";
import { createJSONStorage } from "zustand/middleware";

import { createSongsStoreForTest, type SongsData } from "./songs-store";

it("keeps favourites and the planned lesson on the device", () => {
  const saved = new Map<string, string>();
  const storage = createJSONStorage<SongsData>(() => ({
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => void saved.set(key, value),
    removeItem: (key) => void saved.delete(key),
  }))!;

  const store = createSongsStoreForTest(storage).getState;
  store().toggleFavourite("a");
  store().toggleFavourite("b");
  store().toggleFavourite("a");
  store().planLesson("b", ["x"]);

  const reopened = createSongsStoreForTest(storage).getState;
  expect(reopened().favourites).toEqual(["b"]);
  expect(reopened().plan).toEqual({ number: 1, songId: "b", wordIds: ["x"] });

  reopened().completeLesson();
  expect(reopened().plan).toBeNull();
  reopened().planLesson("b", ["y"]);
  expect(reopened().plan!.number).toBe(2);
});
