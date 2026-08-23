import type { ProgressData } from "@/stores/progress-store";

/**
 * Lesson list states for the single linear course (docs/PLAN.md P2).
 *
 * Derivation rules, in precedence order:
 * 1. resumable  - the ungraded-attempt pointer (resume store) targets this
 *                 lesson. An abandoned attempt is newer and more actionable
 *                 information than an older completion, so resumable wins
 *                 even over completed ("Practice again" mid-replay).
 * 2. completed  - a grading submission exists for this lesson.
 * 3. current    - the FIRST lesson that is neither resumable nor completed;
 *                 exactly one lesson is ever "current" ("next up").
 * 4. locked     - every later lesson: the course is strictly sequential, so
 *                 future lessons are locked rather than merely unhighlighted
 *                 (decision documented for P2; revisiting means editing this
 *                 function only).
 */

export type LessonStatus = "resumable" | "completed" | "current" | "locked";

export const LESSON_STATUS_LABEL: Record<LessonStatus, string> = {
  resumable: "Resume",
  completed: "Completed",
  current: "Up next",
  locked: "Locked",
};

export function deriveLessonStatuses(
  orderedIds: readonly string[],
  lessons: ProgressData["lessons"],
  resumeLessonId: string | null,
): Record<string, LessonStatus> {
  const statuses: Record<string, LessonStatus> = {};

  for (const id of orderedIds) {
    if (resumeLessonId === id) {
      statuses[id] = "resumable";
    } else if (lessons[id]?.completedAt) {
      statuses[id] = "completed";
    }
  }

  let currentAssigned = false;
  for (const id of orderedIds) {
    if (statuses[id]) continue;
    if (!currentAssigned) {
      statuses[id] = "current";
      currentAssigned = true;
    } else {
      statuses[id] = "locked";
    }
  }

  return statuses;
}
