import { describe, expect, it } from "vitest";

import { formatDuration } from "./duration";

describe("formatDuration", () => {
  it("renders whole-minute readouts", () => {
    expect(formatDuration(300)).toBe("about 5 min");
    expect(formatDuration(327.77)).toBe("about 5 min");
    expect(formatDuration(601)).toBe("about 10 min");
  });

  it("rounds sub-minute lessons up instead of reading 0 min", () => {
    expect(formatDuration(20)).toBe("about 1 min");
    expect(formatDuration(0)).toBe("about 1 min");
  });
});
