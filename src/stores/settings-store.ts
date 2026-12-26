import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type PersistStorage,
} from "zustand/middleware";

/**
 * Settings (docs/P4-REMINDER-CONTRACT.md). Reminder preferences are the
 * persisted half of the contract state model:
 *
 *   remindersEnabled: boolean   // default false
 *   reminderTime: string        // "HH:mm", default "19:00"
 *
 * Invariant (kept by src/lib/reminders.ts syncReminder): `remindersEnabled ===
 * true` always implies a live scheduled notification; `false` implies none
 * pending. The store itself never flips the toggle - only the UI after a
 * confirmed sync outcome does.
 *
 * Also persisted: `skipIntroduction` and `showWords`, default false.
 *
 * Persist key "cadencia:settings", version 2 (v1 carried a single
 * `reminderTime: string | null` from the P3 stub, which no UI ever wrote).
 */

/** Contract default reminder time ("HH:mm", 24h). */
export const DEFAULT_REMINDER_TIME = "19:00";

export interface SettingsState {
  /** Whether a daily local notification is scheduled (see invariant above). */
  remindersEnabled: boolean;
  /** Daily reminder time as "HH:mm" (24h). */
  reminderTime: string;
  /** Start every lesson at its first word, without the spoken instructions. */
  skipIntroduction: boolean;
  /** Show the word being taught while a lesson plays. */
  showWords: boolean;
  setRemindersEnabled: (enabled: boolean) => void;
  setReminderTime: (time: string) => void;
  setSkipIntroduction: (skip: boolean) => void;
  setShowWords: (show: boolean) => void;
}

type PersistedSettings = Pick<
  SettingsState,
  "remindersEnabled" | "reminderTime" | "skipIntroduction" | "showWords"
>;

type SettingsStore = ReturnType<typeof buildSettingsStore>;

function buildSettingsStore(storage?: PersistStorage<PersistedSettings>) {
  return create<SettingsState>()(
    persist(
      (set) => ({
        remindersEnabled: false,
        reminderTime: DEFAULT_REMINDER_TIME,
        skipIntroduction: false,
        showWords: false,
        setRemindersEnabled: (remindersEnabled) => set({ remindersEnabled }),
        setReminderTime: (reminderTime) => set({ reminderTime }),
        setSkipIntroduction: (skipIntroduction) => set({ skipIntroduction }),
        setShowWords: (showWords) => set({ showWords }),
      }),
      {
        name: "cadencia:settings",
        version: 2,
        migrate: (persisted, version) => {
          // v1 (P3 stub) persisted only `reminderTime: string | null`; no UI
          // could ever set it, so reminders were never on. Map the time over
          // when present, else the contract default.
          if (version < 2) {
            const old = persisted as { reminderTime?: unknown };
            return {
              remindersEnabled: false,
              skipIntroduction: false,
              showWords: false,
              reminderTime:
                typeof old.reminderTime === "string"
                  ? old.reminderTime
                  : DEFAULT_REMINDER_TIME,
            };
          }
          return persisted as PersistedSettings;
        },
        // Injectable so unit tests can assert exactly what is persisted.
        // Undefined outside browsers (tests/SSR): persist degrades to memory.
        storage:
          storage ??
          (typeof localStorage === "undefined"
            ? undefined
            : createJSONStorage<PersistedSettings>(() => localStorage)),
        partialize: (state): PersistedSettings => ({
          remindersEnabled: state.remindersEnabled,
          reminderTime: state.reminderTime,
          skipIntroduction: state.skipIntroduction,
          showWords: state.showWords,
        }),
      },
    ),
  );
}

export const useSettingsStore = buildSettingsStore();

/** Test seam: a fresh store backed by the given storage. */
export function createSettingsStoreForTest(
  storage: PersistStorage<PersistedSettings>,
): SettingsStore {
  return buildSettingsStore(storage);
}