import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Settings stub. Reminder controls are surfaced by the Capacitor shell in P4
 * (ADR 0003); offline/download management lands in P3. Shape may grow then —
 * bump the persist `version` and add a migrate function at that point.
 */
interface SettingsState {
  /** Local reminder time as "HH:MM" (24h), or null while reminders are unset. */
  reminderTime: string | null;
  setReminderTime: (time: string | null) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      reminderTime: null,
      setReminderTime: (reminderTime) => set({ reminderTime }),
    }),
    {
      name: "cadencia:settings",
      version: 1,
    },
  ),
);
