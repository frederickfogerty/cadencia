import { recallSeconds } from "./song-lesson";
import { CLIPS_PATH, type LessonTiming } from "./songs";

/**
 * Joins the recordings of a song lesson into one MP3 on the device. One file,
 * not a queue of clips, because that is what keeps playing on a locked phone
 * and lets the player seek and resume like in any other lesson.
 *
 * scripts/generate-clips.py encodes every clip the same way: 24 kHz mono at a
 * constant 64 kbps, no header frame, and no frame that borrows bits from the
 * one before it. Such a file is a row of equal, independent frames, so files
 * can be joined byte by byte and silence is one silent frame repeated.
 */
export const FRAME_BYTES = 192;
export const FRAME_SECONDS = 0.024;

export function clipSeconds(clip: ArrayBuffer): number {
  return (clip.byteLength / FRAME_BYTES) * FRAME_SECONDS;
}

function silence(silentFrame: ArrayBuffer, seconds: number): ArrayBuffer[] {
  return Array<ArrayBuffer>(Math.round(seconds / FRAME_SECONDS)).fill(
    silentFrame,
  );
}

export interface WordClips {
  es: ArrayBuffer;
  en: ArrayBuffer;
}

export interface FrameClips {
  instruction: ArrayBuffer;
  /** "Now go and listen to", the title, "See if you can recognise...". */
  outro: readonly ArrayBuffer[];
  silentFrame: ArrayBuffer;
}

/**
 * The instruction; then Spanish, time to recall, English and time to repeat
 * for each word; then the invitation to go and listen to the song.
 */
export function joinLesson(
  timing: LessonTiming,
  { instruction, outro, silentFrame }: FrameClips,
  words: readonly WordClips[],
): Blob {
  const pause = (seconds: number) => silence(silentFrame, seconds);
  return new Blob(
    [
      ...pause(timing.leadInSeconds),
      instruction,
      ...words.flatMap(({ es, en }) => [
        es,
        ...pause(recallSeconds(timing, clipSeconds(es))),
        en,
        ...pause(timing.repeatSeconds),
      ]),
      ...outro,
      ...pause(timing.tailSeconds),
    ],
    { type: "audio/mpeg" },
  );
}

async function fetchClip(name: string): Promise<ArrayBuffer> {
  const response = await fetch(`${CLIPS_PATH}${name}.mp3`);
  if (!response.ok) throw new Error(`Clip ${name} failed: ${response.status}`);
  const clip = await response.arrayBuffer();
  if (clip.byteLength === 0 || clip.byteLength % FRAME_BYTES !== 0) {
    throw new Error(`Clip ${name} is incomplete`);
  }
  return clip;
}

/** Fetch every recording of a lesson and join them. */
export async function buildLessonAudio(
  timing: LessonTiming,
  songId: string,
  wordIds: readonly string[],
): Promise<Blob> {
  const [instruction, silentFrame, outro, words] = await Promise.all([
    fetchClip("instruction"),
    fetchClip("silence"),
    Promise.all(
      ["outro-listen", `title-${songId}`, "outro-recognise"].map(fetchClip),
    ),
    Promise.all(
      wordIds.map(async (id) => {
        const [es, en] = await Promise.all([
          fetchClip(`${id}-es`),
          fetchClip(`${id}-en`),
        ]);
        return { es, en };
      }),
    ),
  ]);
  return joinLesson(timing, { instruction, outro, silentFrame }, words);
}
