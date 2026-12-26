import { describe, expect, it } from "vitest";

import {
  metWords,
  nextSong,
  pickSongWords,
  shuffled,
  songLesson,
} from "./song-lesson";
import { findSongs, spotifyUrl, type Song, type SongCatalog } from "./songs";
import type { EntryProgress } from "@/stores/progress-store";

const NOW = new Date("2026-12-25T12:00:00.000Z");

const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`);

function catalog(songs: Record<string, string[]>): SongCatalog {
  const words = [...new Set(Object.values(songs).flat())];
  return {
    version: 1,
    timing: {
      leadInSeconds: 0.5,
      tailSeconds: 1,
      recallRatio: 2,
      recallMinSeconds: 1,
      recallMaxSeconds: 4,
      repeatSeconds: 6,
      instructionSeconds: 10,
      outroSeconds: 4,
    },
    words: words.map((id) => ({
      id,
      es: id,
      en: `${id} (en)`,
      esSeconds: 1.5,
      enSeconds: 1,
    })),
    songs: Object.entries(songs).map(([id, list]) => ({
      id,
      title: id,
      artist: "Artist",
      words: list,
      titleSeconds: 2,
    })),
  };
}

const met = (over: Partial<EntryProgress> = {}): EntryProgress => ({
  lastSeen: "2026-12-20T00:00:00.000Z",
  dueAt: "2026-12-30T00:00:00.000Z",
  missedCount: 0,
  streak: 1,
  ...over,
});

/** The song under test, and its words picked for `entries`. */
function pick(words: string[], entries: Record<string, EntryProgress>) {
  return pickSongWords(catalog({ mine: words }).songs[0]!, entries, NOW);
}

describe("pickSongWords", () => {
  it("starts with the most repeated words of the song", () => {
    expect(pick(ids("m", 20), {})).toEqual(ids("m", 12));
  });

  it("brings back due words, just-missed first, in at most four places", () => {
    const due = "2026-12-24T00:00:00.000Z";
    const picked = pick(ids("m", 30), {
      m0: met({ dueAt: due }),
      m1: met({ dueAt: due }),
      m2: met({ dueAt: due }),
      m3: met({ dueAt: due }),
      m4: met({ dueAt: due, streak: 0 }),
      m5: met(),
    });
    expect(picked.slice(0, 4)).toEqual(["m4", "m0", "m1", "m2"]);
    expect(picked).toHaveLength(12);
    expect(picked).not.toContain("m5"); // met, not due, and new words remain
  });

  it("falls back to practice when every word has been met", () => {
    const picked = pick(["x", "y"], {
      x: met(),
      y: met({ lastSeen: "2026-12-01T00:00:00.000Z" }),
    });
    expect(picked).toEqual(["y", "x"]);
  });
});

describe("nextSong", () => {
  const c = catalog({ a: ["x"], b: ["y"], other: ["z"] });

  it("stays with the first favourite until all its words are met", () => {
    expect(nextSong(c, ["b", "a"], {})!.id).toBe("b");
    expect(nextSong(c, ["b", "a"], { y: met() })!.id).toBe("a");
  });

  it("returns to the song practised longest ago when all are done", () => {
    const entries = {
      x: met(),
      y: met({ lastSeen: "2026-12-01T00:00:00.000Z" }),
    };
    expect(nextSong(c, ["a", "b"], entries)!.id).toBe("b");
  });

  it("is null without favourites, or when they left the catalog", () => {
    expect(nextSong(c, [], {})).toBeNull();
    expect(nextSong(c, ["gone"], {})).toBeNull();
  });
});

describe("songLesson", () => {
  const c = catalog({ a: ["x", "y"] });

  it("knows its length before any audio is fetched", () => {
    const lesson = songLesson(c, {
      number: 3,
      songId: "a",
      wordIds: ["y", "x"],
    })!;
    expect(lesson.id).toBe("songs-3");
    expect(lesson.title).toBe("a");
    expect(lesson.entries.map((e) => e.id)).toEqual(["y", "x"]);
    expect(lesson.introSeconds).toBeCloseTo(10.5);
    // 0.5 + 10, twice 1.5 + 3 (recall) + 1 + 6, then 4 + 2 (title) + 1.
    expect(lesson.durationSeconds).toBeCloseTo(40.5);
  });

  it("knows where each word is in the audio", () => {
    const { entries, outroStartSeconds } = songLesson(c, {
      number: 1,
      songId: "a",
      wordIds: ["y", "x"],
    })!;
    expect(
      entries.map((e) => [e.startSeconds, e.meaningSeconds]),
    ).toEqual([
      [10.5, 15],
      [22, 26.5],
    ]);
    expect(outroStartSeconds).toBeCloseTo(33.5);
  });

  it("is null when the song or a word left the catalog", () => {
    const plan = { number: 1, songId: "a", wordIds: ["x"] };
    expect(songLesson(c, { ...plan, wordIds: ["x", "gone"] })).toBeNull();
    expect(songLesson(c, { ...plan, songId: "gone" })).toBeNull();
  });
});

it("counts the words of a song that were met", () => {
  const [song] = catalog({ a: ["x", "y"], other: ["q"] }).songs;
  expect(metWords(song!, { y: met(), q: met() })).toBe(1);
});

it("links to the track, or to a search while its id is unknown", () => {
  const [song] = catalog({ "La Vida": ["x"] }).songs;
  expect(spotifyUrl(song!)).toBe(
    "https://open.spotify.com/search/La%20Vida%20Artist",
  );
  expect(spotifyUrl({ ...song!, spotifyId: "123" })).toBe(
    "https://open.spotify.com/track/123",
  );
});

it("shuffles without losing words", () => {
  const list = ids("m", 12);
  expect(shuffled(list, () => 0)).not.toEqual(list);
  expect(shuffled(list).sort()).toEqual([...list].sort());
});

describe("findSongs", () => {
  const song = (title: string, artist: string): Song => ({
    id: title,
    title,
    artist,
    words: [],
    titleSeconds: 1,
  });
  const songs = [
    song("Pasaporte", "Havana D'Primera"),
    song("Llegué", "Maykel Blanco"),
    song("La Carta", "Havana D'Primera"),
  ];

  it("groups by artist, both alphabetical", () => {
    expect(
      findSongs(songs, "").map((g) => [g.artist, g.songs.map((s) => s.title)]),
    ).toEqual([
      ["Havana D'Primera", ["La Carta", "Pasaporte"]],
      ["Maykel Blanco", ["Llegué"]],
    ]);
  });

  it("ignores accents and matches title and artist together", () => {
    expect(findSongs(songs, "llegue")[0]!.songs[0]!.title).toBe("Llegué");
    expect(findSongs(songs, "havana carta")[0]!.songs).toHaveLength(1);
    expect(findSongs(songs, "nothing")).toEqual([]);
  });
});
