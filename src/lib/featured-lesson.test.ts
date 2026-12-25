import { describe, expect, it } from "vitest";

import type { Lesson } from "./course";
import { featuredLesson } from "./featured-lesson";
import { deriveLessonStatuses } from "./lesson-status";
import { splitLessonTitle } from "./lesson-title";

const lesson = (index: number): Lesson => ({
  id: `l${index}`,
  index,
  kind: "phrases",
  title: `Lesson ${index}`,
  durationSeconds: 1,
  introSeconds: 0,
  audioPath: "",
  entries: [],
});
const lessons = [lesson(1), lesson(2), lesson(3)];
const done = (day: number) => ({ completedAt: `2026-01-0${day}T00:00:00.000Z` });

const pick = (
  progress: Record<string, { completedAt: string }>,
  resume: string | null = null,
) =>
  featuredLesson(
    lessons,
    deriveLessonStatuses(lessons.map((l) => l.id), progress, resume),
    progress,
  )?.id;

describe("featuredLesson", () => {
  it("starts with the first lesson, then the next new one", () => {
    expect(pick({})).toBe("l1");
    expect(pick({ l1: done(1) })).toBe("l2");
  });

  it("prefers an attempt in progress, even a replay", () => {
    expect(pick({ l1: done(1), l2: done(2) }, "l1")).toBe("l1");
  });

  it("falls back to the lesson practised longest ago", () => {
    expect(pick({ l1: done(3), l2: done(1), l3: done(2) })).toBe("l2");
  });

  it("has nothing to feature in an empty course", () => {
    expect(featuredLesson([], {}, {})).toBeNull();
  });
});

describe("splitLessonTitle", () => {
  it("separates the series from the name", () => {
    expect(splitLessonTitle("Salsa Phrases — Jaleos & Calls")).toEqual({
      series: "Salsa Phrases",
      name: "Jaleos & Calls",
    });
  });

  it("keeps undivided and hyphenated titles whole", () => {
    expect(splitLessonTitle("La Clave").series).toBeNull();
    expect(splitLessonTitle("Call-and-response").name).toBe("Call-and-response");
  });
});
