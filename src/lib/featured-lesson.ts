import type { Lesson } from "./course";
import type { LessonStatus } from "./lesson-status";
import type { ProgressData } from "@/stores/progress-store";

/**
 * The one lesson the home screen puts on the big poster: the attempt in
 * progress, else the next new lesson, else (course finished) the lesson that
 * was practised longest ago.
 */
export function featuredLesson(
  lessons: readonly Lesson[],
  statuses: Record<string, LessonStatus>,
  progress: ProgressData["lessons"],
): Lesson | null {
  const byStatus = (status: LessonStatus) =>
    lessons.find((lesson) => statuses[lesson.id] === status);
  const active = byStatus("resumable") ?? byStatus("current");
  if (active) return active;

  const completedAt = (lesson: Lesson) =>
    progress[lesson.id]?.completedAt ?? "";
  return lessons.reduce<Lesson | null>(
    (oldest, lesson) =>
      oldest === null || completedAt(lesson) < completedAt(oldest)
        ? lesson
        : oldest,
    null,
  );
}
