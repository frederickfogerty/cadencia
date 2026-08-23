import { describe, expect, it } from "vitest";

import {
  gradingConfirmation,
  markedCountLabel,
  pluralize,
  toggleMissed,
} from "./grading";

describe("toggleMissed", () => {
  it("marks an entry, then deselecting restores the empty set", () => {
    let selected = toggleMissed(new Set<string>(), "phrase-sabroso");
    expect(selected.has("phrase-sabroso")).toBe(true);

    selected = toggleMissed(selected, "phrase-dale");
    expect([...selected].sort()).toEqual(["phrase-dale", "phrase-sabroso"]);

    // Tap again to correct a mis-mark.
    selected = toggleMissed(selected, "phrase-sabroso");
    expect([...selected]).toEqual(["phrase-dale"]);
  });

  it("does not mutate the set it was given (render-safe updates)", () => {
    const original = new Set(["a"]);
    const next = toggleMissed(original, "b");
    expect(next.has("b")).toBe(true);
    expect(original.has("b")).toBe(false);
  });
});

describe("pluralize", () => {
  it("uses the singular for exactly one", () => {
    expect(pluralize(1, "phrase")).toBe("phrase");
    expect(pluralize(0, "phrase")).toBe("phrases");
    expect(pluralize(2, "entry", "entries")).toBe("entries");
  });
});

describe("markedCountLabel (aria-live while choosing)", () => {
  it("stays quiet-positive before anything is marked", () => {
    expect(markedCountLabel(0, "phrase")).toBe("Nothing marked yet");
  });

  it("counts marked entries with correct plurality", () => {
    expect(markedCountLabel(1, "phrase")).toBe("1 phrase marked for review");
    expect(markedCountLabel(3, "phrase")).toBe("3 phrases marked for review");
  });
});

describe("gradingConfirmation (post-submit summary)", () => {
  it("describes misses concretely and promises tomorrow's review", () => {
    expect(gradingConfirmation("phrase", 12, 3)).toBe(
      "3 of 12 phrases marked as missed. We'll bring them back tomorrow.",
    );
    expect(gradingConfirmation("word", 20, 1)).toBe(
      "1 of 20 words marked as missed. We'll bring it back tomorrow.",
    );
  });

  it("celebrates a clean recall without inventing scheduling claims", () => {
    expect(gradingConfirmation("phrase", 12, 0)).toBe(
      "All 12 phrases recalled. Nothing needs review right now.",
    );
  });
});
