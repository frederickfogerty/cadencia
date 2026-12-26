import { describe, expect, it } from "vitest";
import type { PersistStorage, StorageValue } from "zustand/middleware";

import {
  createSettingsStoreForTest,
  DEFAULT_REMINDER_TIME,
  type SettingsState,
} from "./settings-store";

/**
 * Settings store persistence (docs/P4-REMINDER-CONTRACT.md): the reminder
 * toggle and time survive restarts, defaults match the contract
 * (off, "19:00"), and v1 data (the P3 stub's `reminderTime: string | null`)
 * migrates to the v2 shape without ever enabling reminders.
 */

type PersistedSettings = Pick<
  SettingsState,
  "remindersEnabled" | "reminderTime" | "skipIntroduction" | "showWords"
>;

function createRecordingStorage<T>() {
  let raw: string | null = null;
  const storage: PersistStorage<T> = {
    getItem: (_name) =>
      raw === null ? null : (JSON.parse(raw) as never),
    setItem: (_name, value: StorageValue<T>) => {
      raw = JSON.stringify(value);
    },
    removeItem: () => {
      raw = null;
    },
  };
  return {
    storage,
    persistedState: (): T | null =>
      raw === null ? null : (JSON.parse(raw).state as T),
    seed: (state: unknown, version: number) => {
      raw = JSON.stringify({ state, version });
    },
  };
}

describe("settings store", () => {
  it("defaults to reminders off at the contract time 19:00", () => {
    const rec = createRecordingStorage<PersistedSettings>();
    const store = createSettingsStoreForTest(rec.storage);
    expect(store.getState().remindersEnabled).toBe(false);
    expect(store.getState().reminderTime).toBe(DEFAULT_REMINDER_TIME);
    expect(store.getState().reminderTime).toBe("19:00");
  });

  it("persists exactly the reminder and playback choices", () => {
    const rec = createRecordingStorage<PersistedSettings>();
    const store = createSettingsStoreForTest(rec.storage);
    store.getState().setRemindersEnabled(true);
    store.getState().setReminderTime("08:30");
    store.getState().setSkipIntroduction(true);
    store.getState().setShowWords(true);
    expect(rec.persistedState()).toEqual({
      remindersEnabled: true,
      reminderTime: "08:30",
      skipIntroduction: true,
      showWords: true,
    });
  });

  it("migrates v1 null time to the contract default, reminders off", () => {
    const rec = createRecordingStorage<PersistedSettings>();
    rec.seed({ reminderTime: null }, 1);
    const store = createSettingsStoreForTest(rec.storage);
    expect(store.getState().remindersEnabled).toBe(false);
    expect(store.getState().reminderTime).toBe("19:00");
  });

  it("migrates a v1 string time over but never enables reminders", () => {
    const rec = createRecordingStorage<PersistedSettings>();
    rec.seed({ reminderTime: "08:30" }, 1);
    const store = createSettingsStoreForTest(rec.storage);
    expect(store.getState().remindersEnabled).toBe(false);
    expect(store.getState().reminderTime).toBe("08:30");
  });

  it("adopts already-migrated v2 state as-is", () => {
    const rec = createRecordingStorage<PersistedSettings>();
    rec.seed({ remindersEnabled: true, reminderTime: "21:15" }, 2);
    const store = createSettingsStoreForTest(rec.storage);
    expect(store.getState().remindersEnabled).toBe(true);
    expect(store.getState().reminderTime).toBe("21:15");
    // Saved before these settings existed.
    expect(store.getState().skipIntroduction).toBe(false);
    expect(store.getState().showWords).toBe(false);
  });
});