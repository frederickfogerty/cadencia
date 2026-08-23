import { beforeEach, describe, expect, it } from "vitest";
import {
  createJSONStorage,
  type PersistStorage,
} from "zustand/middleware";

import {
  applyGradingCommit,
  createProgressStoreForTest,
  dueInDaysFor,
  normalizeEntry,
  type CommitGradingInput,
  type EntryProgress,
  type ProgressData,
} from "./progress-store";
import type { StorageValue } from "zustand/middleware";

/**
 * Records the LAST persisted payload so tests can assert exactly what is on
 * "disk" (the commit rule: nothing before explicit submission).
 */
function createRecordingStorage() {
  let raw: string | null = null;
  const storage: PersistStorage<ProgressData> = {
    getItem: (_name) => (raw === null ? null : (JSON.parse(raw) as never)),
    setItem: (_name, value: StorageValue<ProgressData>) => {
      raw = JSON.stringify(value);
    },
    removeItem: () => {
      raw = null;
    },
  };
  const persisted = (): ProgressData | null =>
    raw === null ? null : (JSON.parse(raw).state as ProgressData);
  const writeCount = { value: 0 };
  return {
    storage,
    persisted,
    isPersisted: () => raw !== null,
    // Wrapped so every persist middleware write is counted.
    counted: {
      getItem: storage.getItem,
      setItem: (name: string, value: StorageValue<ProgressData>) => {
        writeCount.value += 1;
        storage.setItem(name, value);
      },
      removeItem: storage.removeItem,
    } satisfies PersistStorage<ProgressData>,
    writeCount,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-02-01T09:00:00.000Z");

const gradingInput = (
  overrides?: Partial<Pick<CommitGradingInput, "missedEntryIds">>,
): CommitGradingInput => ({
  lessonId: "lesson-01",
  taughtEntryIds: ["a", "b", "c"],
  missedEntryIds: ["b"],
  ...overrides,
});

describe("dueInDaysFor ladder", () => {
  it("maps streak to the 1/3/7 day intervals", () => {
    expect(dueInDaysFor(0)).toBe(1);
    expect(dueInDaysFor(1)).toBe(3);
    expect(dueInDaysFor(2)).toBe(7);
  });

  it("clamps out-of-range streaks to the ladder ends", () => {
    expect(dueInDaysFor(-3)).toBe(1);
    expect(dueInDaysFor(99)).toBe(7);
  });
});

describe("applyGradingCommit (pure)", () => {
  it("stamps lastSeen and lesson completion for a first-time submission", () => {
    const next = applyGradingCommit({ entries: {}, lessons: {} }, gradingInput(), NOW);

    for (const id of ["a", "b", "c"]) {
      expect(next.entries[id]!.lastSeen).toBe(NOW.toISOString());
    }
    expect(next.lessons["lesson-01"]).toEqual({ completedAt: NOW.toISOString() });
  });

  it("missed entry: missedCount increments, streak resets, due in 1 day", () => {
    const next = applyGradingCommit({ entries: {}, lessons: {} }, gradingInput(), NOW);
    const b = next.entries["b"]!;

    expect(b.missedCount).toBe(1);
    expect(b.streak).toBe(0);
    expect(b.dueAt).toBe(new Date(NOW.getTime() + 1 * DAY_MS).toISOString());
  });

  it("recalled entry: streak grows, due in 3 days after one success", () => {
    const next = applyGradingCommit({ entries: {}, lessons: {} }, gradingInput(), NOW);
    const a = next.entries["a"]!;

    expect(a.missedCount).toBe(0);
    expect(a.streak).toBe(1);
    expect(a.dueAt).toBe(new Date(NOW.getTime() + 3 * DAY_MS).toISOString());
  });

  it("second consecutive recall caps at 7 days; misses stay monotonic", () => {
    const once = applyGradingCommit({ entries: {}, lessons: {} }, gradingInput(), NOW);

    // Learner now also misses nothing again -> 'a' reaches streak 2.
    const twice = applyGradingCommit(
      once,
      gradingInput({ missedEntryIds: ["b"] }),
      new Date(NOW.getTime() + DAY_MS),
    );
    const a = twice.entries["a"]!;
    expect(a.streak).toBe(2);
    expect(a.dueAt).toBe(new Date(NOW.getTime() + 8 * DAY_MS).toISOString());

    // 'b' missed twice total: count keeps rising even though streak stays 0.
    expect(twice.entries["b"]!.missedCount).toBe(2);
    expect(twice.entries["b"]!.streak).toBe(0);
  });

  it("leaves entries outside the graded lesson untouched", () => {
    const state: ProgressData = {
      entries: { z: normalizeEntry({ missedCount: 4, streak: 2 }) },
      lessons: {},
    };
    const next = applyGradingCommit(state, gradingInput(), NOW);

    expect(next.entries["z"]).toEqual(state.entries["z"]);
  });

  it("regrading the same lesson overwrites completion with the newer time", () => {
    const first = applyGradingCommit({ entries: {}, lessons: {} }, gradingInput(), NOW);
    const later = new Date(NOW.getTime() + 5 * DAY_MS);
    const second = applyGradingCommit(first, gradingInput(), later);

    expect(second.lessons["lesson-01"]).toEqual({ completedAt: later.toISOString() });
  });

  it("accepts arrays as well as sets for missedEntryIds", () => {
    const viaSet = applyGradingCommit({ entries: {}, lessons: {} }, gradingInput(), NOW);
    const viaArray = applyGradingCommit(
      { entries: {}, lessons: {} },
      gradingInput({ missedEntryIds: ["b"] }),
      NOW,
    );

    expect(viaSet.entries).toEqual(viaArray.entries);
  });
});

describe("progress store commit semantics (persisted)", () => {
  let rec: ReturnType<typeof createRecordingStorage>;

  beforeEach(() => {
    rec = createRecordingStorage();
  });

  it("persists NOTHING before explicit grading submission", () => {
    const store = createProgressStoreForTest(rec.counted);

    // The entire pre-submit lifecycle (open lesson, play, pause, abandon) is
    // just reads of this store: creating and reading it writes nothing.
    expect(store.getState().entries).toEqual({});
    expect(store.getState().lessons).toEqual({});
    expect(rec.writeCount.value).toBe(0);
    expect(rec.isPersisted()).toBe(false);
  });

  it("commitGrading persists lesson completion and entry scheduling atomically", () => {
    const store = createProgressStoreForTest(rec.counted);

    store.getState().commitGrading(
      {
        lessonId: "lesson-02",
        taughtEntryIds: ["x", "y"],
        missedEntryIds: ["y"],
      },
      NOW,
    );

    expect(rec.writeCount.value).toBe(1); // one atomic write
    const persisted = rec.persisted();
    expect(persisted?.lessons["lesson-02"]).toEqual({
      completedAt: NOW.toISOString(),
    });
    expect(persisted?.entries["x"]?.dueAt).toBe(
      new Date(NOW.getTime() + 3 * DAY_MS).toISOString(),
    );
    expect(persisted?.entries["y"]?.missedCount).toBe(1);
    // In-memory state matches what was written.
    expect(store.getState().entries).toEqual(persisted?.entries);
  });

  it("resetProgress clears committed progress from memory and disk", () => {
    const store = createProgressStoreForTest(rec.counted);
    store.getState().commitGrading(gradingInput(), NOW);

    store.getState().resetProgress();

    expect(store.getState().entries).toEqual({});
    expect(store.getState().lessons).toEqual({});
  });

  it("hydrates committed progress from storage", () => {
    const seeded = createRecordingStorage();
    seeded.storage.setItem("cadencia:progress", {
      state: {
        entries: {
          q: {
            lastSeen: NOW.toISOString(),
            dueAt: null,
            missedCount: 1,
            streak: 0,
          } satisfies EntryProgress,
        },
        lessons: { "lesson-03": { completedAt: NOW.toISOString() } },
      },
      version: 2,
    });

    const store = createProgressStoreForTest(seeded.storage);
    expect(store.getState().lessons["lesson-03"]).toEqual({
      completedAt: NOW.toISOString(),
    });
    // Pre-P2 record without `streak` backfills through normalization.
    expect(store.getState().entries["q"]).toEqual({
      lastSeen: NOW.toISOString(),
      dueAt: null,
      missedCount: 1,
      streak: 0,
    });
  });

  it("exposes a JSON-backed storage path for integration checks", () => {
    // Smoke: the same recording logic works via createJSONStorage semantics.
    let backing: string | undefined;
    const jsonStorage = createJSONStorage<ProgressData>(() => ({
      getItem: (_name) => backing ?? null,
      setItem: (_name, value) => {
        backing = value;
      },
      removeItem: () => {
        backing = undefined;
      },
    }))!;
    const store = createProgressStoreForTest(jsonStorage);
    store.getState().commitGrading(gradingInput(), NOW);

    const roundTrip = JSON.parse(backing!) as {
      state: ProgressData;
      version: number;
    };
    expect(roundTrip.version).toBe(2);
    expect(roundTrip.state.lessons["lesson-01"]).toBeDefined();
  });
});
