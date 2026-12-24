import { describe, expect, it } from "vitest";

import {
  lessonCover,
  PULSES,
  pulsePoint,
  RHYTHMS,
  rhythmPolygon,
} from "./rhythm";

describe("rhythms", () => {
  it("only uses ascending pulses that exist on the circle", () => {
    for (const { hits } of RHYTHMS) {
      expect([...hits].sort((a, b) => a - b)).toEqual(hits);
      expect(new Set(hits).size).toBe(hits.length);
      expect(hits.every((h) => h >= 0 && h < PULSES)).toBe(true);
    }
  });

  it("draws one polygon corner per hit", () => {
    for (const rhythm of RHYTHMS) {
      expect(rhythmPolygon(rhythm, 74).split(" ")).toHaveLength(
        rhythm.hits.length,
      );
    }
  });

  it("puts pulse 0 at the top and runs clockwise", () => {
    expect(pulsePoint(0, 10)).toEqual({ x: 0, y: -10 });
    expect(pulsePoint(4, 10)).toEqual({ x: 10, y: 0 });
  });
});

describe("lessonCover", () => {
  it("gives the first 20 lessons distinct covers, then repeats", () => {
    const covers = Array.from({ length: 20 }, (_, i) => {
      const { sleeve, rhythm } = lessonCover(i + 1);
      return `${sleeve}/${rhythm.id}`;
    });
    expect(new Set(covers).size).toBe(20);
    expect(lessonCover(21)).toEqual(lessonCover(1));
  });
});
