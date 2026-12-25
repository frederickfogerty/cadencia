import { afterEach, describe, expect, it, vi } from "vitest";

import { buildLessonAudio, FRAME_BYTES, joinLesson } from "./song-audio";
import type { LessonTiming } from "./songs";

const timing: LessonTiming = {
  leadInSeconds: 0.048,
  tailSeconds: 0.024,
  recallRatio: 2,
  recallMinSeconds: 0.048,
  recallMaxSeconds: 0.24,
  repeatSeconds: 0.072,
  instructionSeconds: 0.024,
  outroSeconds: 0.048,
};

const frames = (count: number, fill: number) =>
  new Uint8Array(count * FRAME_BYTES).fill(fill).buffer;

/** One number per frame of the joined file. */
async function frameMap(audio: Blob): Promise<number[]> {
  const bytes = new Uint8Array(await audio.arrayBuffer());
  return Array.from(
    { length: bytes.length / FRAME_BYTES },
    (_, i) => bytes[i * FRAME_BYTES]!,
  );
}

afterEach(() => vi.unstubAllGlobals());

it("joins Spanish, recall pause, English and repeat pause in order", async () => {
  const audio = joinLesson(
    timing,
    {
      instruction: frames(1, 9),
      outro: [frames(1, 5), frames(1, 6), frames(1, 7)],
      silentFrame: frames(1, 0),
    },
    [{ es: frames(2, 1), en: frames(1, 2) }],
  );
  expect(audio.type).toBe("audio/mpeg");
  // prettier-ignore
  expect(await frameMap(audio)).toEqual([
    0, 0, 9, // lead-in, instruction
    1, 1, 0, 0, 0, 0, // Spanish, recall pause twice its length
    2, 0, 0, 0, // English, repeat pause
    5, 6, 7, // go and listen to, the title, see if you recognise the words
    0, // tail
  ]);
});

describe("buildLessonAudio", () => {
  const serve = (bodies: Record<string, ArrayBuffer>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        bodies[url]
          ? new Response(bodies[url])
          : new Response(null, { status: 404 }),
      ),
    );
  const shared = {
    "/audio/clips/instruction.mp3": frames(1, 9),
    "/audio/clips/silence.mp3": frames(1, 0),
    "/audio/clips/outro-listen.mp3": frames(1, 5),
    "/audio/clips/title-song.mp3": frames(1, 6),
    "/audio/clips/outro-recognise.mp3": frames(1, 7),
    "/audio/clips/w-es.mp3": frames(1, 1),
  };

  it("fetches the recordings of each word", async () => {
    serve({ ...shared, "/audio/clips/w-en.mp3": frames(1, 2) });
    const map = await frameMap(await buildLessonAudio(timing, "song", ["w"]));
    expect(map.filter((f) => f > 0)).toEqual([9, 1, 2, 5, 6, 7]);
  });

  it("fails when a recording is missing or cut short", async () => {
    serve(shared);
    await expect(buildLessonAudio(timing, "song", ["w"])).rejects.toThrow("w-en");
    serve({ ...shared, "/audio/clips/w-en.mp3": new ArrayBuffer(100) });
    await expect(buildLessonAudio(timing, "song", ["w"])).rejects.toThrow("incomplete");
  });
});
