import { describe, expect, it } from "vitest";

import { deriveLessonStatuses } from "./lesson-status";

const ids = ["lesson-01", "lesson-02", "lesson-03"];

describe("deriveLessonStatuses", () => {
  it("fresh learner: first lesson current, the rest locked", () => {
    expect(deriveLessonStatuses(ids, {}, null)).toEqual({
      "lesson-01": "current",
      "lesson-02": "locked",
      "lesson-03": "locked",
    });
  });

  it("completed lessons stay completed; next unstarted is current", () => {
    const statuses = deriveLessonStatuses(
      ids,
      { "lesson-01": { completedAt: "2026-02-01T00:00:00.000Z" } },
      null,
    );

    expect(statuses).toEqual({
      "lesson-01": "completed",
      "lesson-02": "current",
      "lesson-03": "locked",
    });
  });

  it("resumable wins over current for an abandoned attempt", () => {
    const statuses = deriveLessonStatuses(ids, {}, "lesson-01");

    expect(statuses["lesson-01"]).toBe("resumable");
    expect(statuses["lesson-02"]).toBe("current");
  });

  it("resumable wins over completed when a replay was abandoned", () => {
    const statuses = deriveLessonStatuses(
      ids,
      { "lesson-01": { completedAt: "2026-02-01T00:00:00.000Z" } },
      "lesson-01",
    );

    expect(statuses["lesson-01"]).toBe("resumable");
    // The pointer consumes no 'current' slot: lesson-02 stays next up.
    expect(statuses["lesson-02"]).toBe("current");
    expect(statuses["lesson-03"]).toBe("locked");
  });

  it("fully completed course leaves nothing current or locked", () => {
    const done = Object.fromEntries(
      ids.map((id) => [id, { completedAt: "2026-02-01T00:00:00.000Z" }]),
    );
    const statuses = deriveLessonStatuses(ids, done, null);

    expect(Object.values(statuses)).toEqual(["completed", "completed", "completed"]);
  });

  it("a resumable later lesson does not unlock earlier ones", () => {
    const statuses = deriveLessonStatuses(ids, {}, "lesson-03");

    expect(statuses).toEqual({
      "lesson-01": "current",
      "lesson-02": "locked",
      "lesson-03": "resumable",
    });
  });

  it("ignores lesson records with no completion timestamp", () => {
    const statuses = deriveLessonStatuses(
      ids,
      { "lesson-01": { completedAt: null } },
      null,
    );

    expect(statuses["lesson-01"]).toBe("current");
  });
});
