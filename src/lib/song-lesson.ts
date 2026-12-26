import type { Lesson } from "./course";
import type { LessonTiming, Song, SongCatalog, SongWord } from "./songs";
import type { ProgressData } from "@/stores/progress-store";

/**
 * Lessons made on the device, each from one favourite song. Choosing the words
 * is pure logic over the catalog and the learner's own progress, so unlike the
 * fixed course these lessons react to what was missed.
 */

/** Same size as the phrase lessons: about three minutes. */
export const SONG_LESSON_SIZE = 12;
/** Places kept for words that are due again, when there are any. */
export const SONG_LESSON_REVIEWS = 4;

export interface SongLessonPlan {
  /** 1-based; the learner's how-manieth song lesson this is. */
  number: number;
  songId: string;
  /** In playback order. */
  wordIds: string[];
}

export function songLessonId(number: number): string {
  return `songs-${number}`;
}

/** How many of a song's words the learner has met. */
export function metWords(song: Song, entries: ProgressData["entries"]): number {
  return song.words.filter((id) => entries[id]?.lastSeen).length;
}

/**
 * The song to learn from now: favourites come in the order they were chosen,
 * and each one stays until all its words are met. When every favourite is
 * done, the one practised longest ago comes back.
 */
export function nextSong(
  catalog: SongCatalog,
  favouriteIds: readonly string[],
  entries: ProgressData["entries"],
): Song | null {
  const songs = favouriteIds.flatMap(
    (id) => catalog.songs.find((song) => song.id === id) ?? [],
  );
  const unfinished = songs.find(
    (song) => metWords(song, entries) < song.words.length,
  );
  if (unfinished) return unfinished;
  const lastPractised = (song: Song) =>
    song.words.reduce((latest, id) => {
      const seen = entries[id]?.lastSeen ?? "";
      return seen > latest ? seen : latest;
    }, "");
  return songs.reduce<Song | null>(
    (oldest, song) =>
      oldest === null || lastPractised(song) < lastPractised(oldest)
        ? song
        : oldest,
    null,
  );
}

/**
 * Words for the next lesson of a song: up to SONG_LESSON_REVIEWS that are due
 * again (just-missed first), then new ones, the most repeated in the song
 * first. When new words run out, words already met fill the lesson, longest
 * unseen first.
 */
export function pickSongWords(
  song: Song,
  entries: ProgressData["entries"],
  now: Date,
): string[] {
  const seen = song.words.filter((id) => entries[id]?.lastSeen);
  const unseen = song.words.filter((id) => !entries[id]?.lastSeen);

  const nowIso = now.toISOString();
  const due = seen
    .filter((id) => (entries[id]!.dueAt ?? "") <= nowIso)
    .sort((a, b) => {
      const [x, y] = [entries[a]!, entries[b]!];
      return (
        Number(x.streak > 0) - Number(y.streak > 0) ||
        (x.dueAt ?? "").localeCompare(y.dueAt ?? "")
      );
    })
    .slice(0, SONG_LESSON_REVIEWS);
  const rest = seen
    .filter((id) => !due.includes(id))
    .sort((a, b) => entries[a]!.lastSeen!.localeCompare(entries[b]!.lastSeen!));
  return [...due, ...unseen, ...rest].slice(0, SONG_LESSON_SIZE);
}

/** Random order, so reviews are spread among the new words. */
export function shuffled<T>(
  items: readonly T[],
  random: () => number = Math.random,
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Silence for recalling the meaning, from the length of the Spanish clip. */
export function recallSeconds(timing: LessonTiming, esSeconds: number): number {
  return Math.min(
    Math.max(esSeconds * timing.recallRatio, timing.recallMinSeconds),
    timing.recallMaxSeconds,
  );
}

/** Each word with its place in the audio, and where the last one is over. */
function placeWords(timing: LessonTiming, words: readonly SongWord[]) {
  let now = timing.leadInSeconds + timing.instructionSeconds;
  const entries = words.map(({ id, es, en, esSeconds, enSeconds }) => {
    const startSeconds = now;
    const meaningSeconds =
      startSeconds + esSeconds + recallSeconds(timing, esSeconds);
    now = meaningSeconds + enSeconds + timing.repeatSeconds;
    return { id, es, en, pos: "word", tags: [], startSeconds, meaningSeconds };
  });
  return { entries, endSeconds: now };
}

/**
 * The plan as a lesson the player understands, or null when a newer catalog no
 * longer has its song or one of its words. `audioPath` is empty: the audio is put together
 * when the lesson opens (src/lib/song-audio.ts).
 */
export function songLesson(
  catalog: SongCatalog,
  plan: SongLessonPlan,
): Lesson | null {
  const song = catalog.songs.find(({ id }) => id === plan.songId);
  const byId = new Map(catalog.words.map((word) => [word.id, word]));
  const words = plan.wordIds.flatMap((id) => byId.get(id) ?? []);
  if (!song || words.length < plan.wordIds.length) return null;
  const { timing } = catalog;
  const { entries, endSeconds } = placeWords(timing, words);
  return {
    id: songLessonId(plan.number),
    index: plan.number,
    kind: "words",
    title: song.title,
    durationSeconds:
      endSeconds + timing.outroSeconds + song.titleSeconds + timing.tailSeconds,
    introSeconds: timing.leadInSeconds + timing.instructionSeconds,
    outroStartSeconds: endSeconds,
    song,
    audioPath: "",
    entries,
  };
}
