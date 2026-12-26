import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { CourseManifest, Lesson } from "./course";
import { backTarget, currentWord } from "./current-word";

const entry = (id: string, startSeconds: number, meaningSeconds: number) => ({
  id,
  es: id,
  en: id,
  pos: "word",
  tags: [],
  startSeconds,
  meaningSeconds,
});

const LESSON: Lesson = {
  id: "lesson-01",
  index: 1,
  kind: "words",
  title: "Test",
  durationSeconds: 45,
  introSeconds: 10,
  outroStartSeconds: 40,
  audioPath: "",
  entries: [entry("uno", 10, 15), entry("dos", 25, 30)],
};

const at = (seconds: number) => {
  const word = currentWord(LESSON, seconds);
  return word && [word.entry.id, word.meaningSaid];
};

describe("currentWord", () => {
  it("follows the audio and holds the English back until it is said", () => {
    expect(at(10)).toEqual(["uno", false]);
    expect(at(14.9)).toEqual(["uno", false]);
    expect(at(15)).toEqual(["uno", true]);
    expect(at(24.9)).toEqual(["uno", true]);
    expect(at(25)).toEqual(["dos", false]);
  });

  it("is empty before the first word, after the last, and before loading", () => {
    expect(at(9.9)).toBeNull();
    expect(at(40)).toBeNull();
    expect(at(Number.NaN)).toBeNull();
  });
});

describe("backTarget", () => {
  const starts = [11.5, 26, 40];

  it("goes to the start of the current word", () => {
    expect(backTarget(starts, 38)).toBe(26);
    expect(backTarget(starts, 27.5)).toBe(26);
  });

  it("goes on to the word before when pressed again", () => {
    expect(backTarget(starts, 26)).toBe(11.5);
    expect(backTarget(starts, 26.8)).toBe(11.5);
    expect(backTarget(starts, 11.6)).toBe(11.5);
  });

  it("goes back 10 seconds where no word has begun", () => {
    expect(backTarget(starts, 11)).toBe(1);
    expect(backTarget(starts, 4)).toBe(0);
    expect(backTarget([], 60)).toBe(50);
  });
});

describe("the word times of the course", () => {
  const { lessons } = JSON.parse(
    readFileSync("public/audio/lessons.json", "utf8"),
  ) as CourseManifest;

  it.each(lessons)("run in order through $id", (lesson) => {
    const times = lesson.entries.flatMap((e) => [
      e.startSeconds,
      e.meaningSeconds,
    ]);
    expect(times[0]).toBe(lesson.introSeconds);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.at(-1)).toBeLessThan(lesson.durationSeconds);
  });
});
