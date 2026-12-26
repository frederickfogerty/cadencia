import type { Lesson, LessonEntry } from "./course";
import { SKIP_BACK_SECONDS } from "./player-state";

/** This soon after a word begins, going back means the word before it. */
const JUST_BEGUN_SECONDS = 1;

export interface CurrentWord {
  entry: LessonEntry;
  /** The English has been said, so showing it no longer gives it away. */
  meaningSaid: boolean;
}

/**
 * The word a position in the lesson belongs to: from its Spanish until the
 * next word begins. Null in the introduction and the closing words.
 */
export function currentWord(
  lesson: Lesson,
  positionSeconds: number,
): CurrentWord | null {
  if (positionSeconds >= (lesson.outroStartSeconds ?? Infinity)) return null;
  const entry = lesson.entries
    .filter(({ startSeconds }) => startSeconds <= positionSeconds)
    .at(-1);
  return entry
    ? { entry, meaningSaid: positionSeconds >= entry.meaningSeconds }
    : null;
}

/**
 * Where the player's back control goes: the start of the current word, or of
 * the word before when this one has only just begun, so pressing it again keeps
 * going back. Where there is no word yet, it goes back SKIP_BACK_SECONDS.
 */
export function backTarget(
  wordStarts: readonly number[],
  positionSeconds: number,
): number {
  const begun = wordStarts.filter((start) => start <= positionSeconds);
  const current = begun.at(-1);
  if (current === undefined) {
    return Math.max(0, positionSeconds - SKIP_BACK_SECONDS);
  }
  return positionSeconds - current < JUST_BEGUN_SECONDS
    ? (begun.at(-2) ?? current)
    : current;
}
