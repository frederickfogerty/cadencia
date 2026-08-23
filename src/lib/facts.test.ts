import { describe, expect, it } from "vitest";

import type { CourseManifest } from "./course";
import { collectFacts, initialFactIndex, nextFactIndex } from "./facts";

const manifest = {
  version: 1,
  course: { id: "c", title: "t" },
  lessons: [
    {
      id: "l1",
      index: 1,
      kind: "phrases",
      title: "L1",
      durationSeconds: 1,
      audioPath: "/audio/lessons/lesson-01.mp3",
      entries: [
        { id: "a", es: "a", en: "a", pos: "phrase", tags: [], fact: "fact-a" },
        { id: "b", es: "b", en: "b", pos: "phrase", tags: [] },
      ],
    },
    {
      id: "l2",
      index: 2,
      kind: "phrases",
      title: "L2",
      durationSeconds: 1,
      audioPath: "/audio/lessons/lesson-02.mp3",
      entries: [
        { id: "c", es: "c", en: "c", pos: "phrase", tags: [], fact: "fact-c" },
      ],
    },
  ],
} as unknown as CourseManifest;

describe("collectFacts", () => {
  it("gathers only entries that carry facts, in manifest order", () => {
    expect(collectFacts(manifest)).toEqual([
      { entryId: "a", es: "a", fact: "fact-a" },
      { entryId: "c", es: "c", fact: "fact-c" },
    ]);
  });
});

describe("fact rotation", () => {
  it("starts deterministically from the UTC day", () => {
    const morning = new Date("2026-02-01T09:00:00.000Z");
    const evening = new Date("2026-02-01T21:00:00.000Z");

    expect(initialFactIndex(5, morning)).toBe(initialFactIndex(5, evening));
    expect(initialFactIndex(5, morning)).toBe(
      initialFactIndex(5, new Date("2026-02-06T09:00:00.000Z")),
    ); // same position five days later (5-day cycle)
    expect(initialFactIndex(5, new Date("2026-02-03T09:00:00.000Z"))).not.toBe(
      initialFactIndex(5, morning),
    );
  });

  it("wraps cyclically and tolerates empty collections", () => {
    expect(nextFactIndex(0, 3)).toBe(1);
    expect(nextFactIndex(2, 3)).toBe(0);
    expect(nextFactIndex(9, 0)).toBe(0);
    expect(initialFactIndex(0, new Date())).toBe(0);
  });
});
