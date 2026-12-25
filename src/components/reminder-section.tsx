import {
  BellSimple,
  CheckCircle,
  WarningCircle,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  reminderNeedsRecoveryNotice,
  reminderSystemHealth,
  subscribeToResume,
  syncReminder,
  type ReminderSystemHealth,
} from "@/lib/reminders";
import { useSettingsStore } from "@/stores/settings-store";

/**
 * Daily reminder settings (docs/P4-REMINDER-CONTRACT.md), rendered only when
 * the Capacitor shell is present (the page gates on
 * Capacitor.isNativePlatform()). The contract state machine lives in
 * src/lib/reminders.ts; this component owns the UI wiring:
 *
 * - toggle ON requests permission, persists only after the pending check
 *   confirms, and shows an aria-live confirmation;
 * - toggle OFF cancels and confirms;
 * - time changes while enabled re-run syncReminder(true, newTime);
 * - permission denial shows an inline explanation (toggle stays off);
 * - system-level disablement while the toggle is ON shows a persistent
 *   recovery notice (checked on mount and on every app resume); the stored
 *   toggle is never flipped silently.
 */

type ReminderUiStatus =
  | { kind: "idle" }
  | { kind: "working"; action: "on" | "off" | "time" }
  | { kind: "scheduled"; time: string }
  | { kind: "cancelled" }
  | { kind: "denied"; context: "enable" | "time" }
  | { kind: "failed" };

const RECOVERY_COPY =
  "Notifications are turned off for Cadencia in your phone's settings. Turn them " +
  "back on at Settings → Notifications → Cadencia. Your reminder stays on " +
  "and will resume working once notifications are allowed.";

function statusView(status: ReminderUiStatus): {
  icon: ReactNode;
  text: string;
} | null {
  switch (status.kind) {
    case "idle":
      return null;
    case "working":
      return {
        icon: (
          <BellSimple size={20} weight="bold" aria-hidden className="shrink-0" />
        ),
        text:
          status.action === "on"
            ? "Setting your daily reminder\u2026"
            : status.action === "off"
              ? "Turning off your daily reminder\u2026"
              : "Updating your reminder time\u2026",
      };
    case "scheduled":
      return {
        icon: (
          <CheckCircle size={20} weight="bold" aria-hidden className="shrink-0" />
        ),
        text: `Daily reminder set for ${status.time}.`,
      };
    case "cancelled":
      return {
        icon: (
          <CheckCircle size={20} weight="bold" aria-hidden className="shrink-0" />
        ),
        text: "Daily reminder turned off. Nothing is scheduled.",
      };
    case "denied":
      return {
        icon: (
          <WarningCircle size={20} weight="bold" aria-hidden className="shrink-0" />
        ),
        text:
          status.context === "enable"
            ? "Notifications are off for Cadencia, so the reminder wasn't " +
              "scheduled. Turn them on in Settings → Notifications → " +
              "Cadencia, then switch the reminder on again."
            : "Notifications are off for Cadencia, so the time couldn't be " +
              "updated. Turn them on in Settings → Notifications → " +
              "Cadencia.",
      };
    case "failed":
      return {
        icon: (
          <WarningCircle size={20} weight="bold" aria-hidden className="shrink-0" />
        ),
        text: "Couldn't update the reminder. Try again.",
      };
  }
}

export function ReminderSection() {
  const remindersEnabled = useSettingsStore((s) => s.remindersEnabled);
  const reminderTime = useSettingsStore((s) => s.reminderTime);
  const setRemindersEnabled = useSettingsStore((s) => s.setRemindersEnabled);
  const setReminderTime = useSettingsStore((s) => s.setReminderTime);

  const [status, setStatus] = useState<ReminderUiStatus>({ kind: "idle" });
  const [health, setHealth] = useState<ReminderSystemHealth | null>(null);

  const working = status.kind === "working";

  /** Rule 3: fresh checkPermissions() + areEnabled() (unknown = no notice). */
  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await reminderSystemHealth());
    } catch {
      setHealth(null);
    }
  }, []);

  // Mount check ("before showing the toggle as satisfied") + resume re-check.
  useEffect(() => {
    void refreshHealth();
    return subscribeToResume(() => {
      void refreshHealth();
    });
  }, [refreshHealth]);

  // Persistent rule-3 notice: toggle ON in the store, system no longer
  // delivers. The stored value is never flipped here.
  const showRecoveryNotice =
    health !== null &&
    reminderNeedsRecoveryNotice(remindersEnabled, health);

  const handleToggle = async (next: boolean) => {
    if (working) return;
    const time = useSettingsStore.getState().reminderTime;
    setStatus({ kind: "working", action: next ? "on" : "off" });
    const result = await syncReminder(next, time);
    if (next) {
      if ("denied" in result) {
        // Rule 2: keep remindersEnabled false, explain inline.
        setStatus({ kind: "denied", context: "enable" });
      } else if ("scheduled" in result && result.scheduled) {
        // Rule 4: success confirmation only after the pending check passes.
        setRemindersEnabled(true);
        setReminderTime(time);
        setStatus({ kind: "scheduled", time });
        void refreshHealth();
      } else {
        setStatus({ kind: "failed" });
      }
    } else if ("cancelled" in result) {
      setRemindersEnabled(false);
      setStatus({ kind: "cancelled" });
    } else {
      setStatus({ kind: "failed" });
    }
  };

  const handleTimeChange = async (time: string) => {
    if (working) return;
    const store = useSettingsStore.getState();
    if (!store.remindersEnabled) {
      // Off: persist only, no confirmation needed.
      setReminderTime(time);
      setStatus({ kind: "idle" });
      return;
    }
    const oldTime = store.reminderTime;
    // On: re-run syncReminder(true, newTime) and confirm (contract rule 4).
    setStatus({ kind: "working", action: "time" });
    const result = await syncReminder(true, time);
    if ("scheduled" in result && result.scheduled) {
      setReminderTime(time);
      setStatus({ kind: "scheduled", time });
      void refreshHealth();
    } else if ("denied" in result) {
      // Permission check runs BEFORE any cancel in syncReminder, so the old
      // schedule is untouched and the stored state still matches reality.
      setStatus({ kind: "denied", context: "time" });
    } else {
      // The failed sync may already have cancelled the old schedule (and the
      // pending check did not confirm the new one), so the store's
      // `enabled === true` would claim a live notification that may not
      // exist. Contract invariant: restore the previous schedule first; if
      // THAT also fails, flip the toggle off so persisted state matches the
      // device. Either way the failure is surfaced.
      const restored = await syncReminder(true, oldTime);
      if (!("scheduled" in restored && restored.scheduled)) {
        setRemindersEnabled(false);
      }
      setStatus({ kind: "failed" });
      void refreshHealth();
    }
  };

  const view = statusView(status);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Daily reminder</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-gutter">
        <div className="flex items-center justify-between gap-base">
          <div className="flex min-w-0 flex-col gap-1">
            <label
              htmlFor="reminder-toggle"
              className="flex items-center gap-2 font-semibold"
            >
              <BellSimple size={20} weight="bold" aria-hidden className="shrink-0" />
              Daily reminders
            </label>
            <p
              id="reminder-toggle-hint"
              className="text-muted-foreground"
            >
              A daily nudge to practice at the time you choose.
            </p>
          </div>
          <Switch
            id="reminder-toggle"
            aria-describedby="reminder-toggle-hint"
            checked={remindersEnabled}
            disabled={working}
            onCheckedChange={(next) => {
              void handleToggle(next);
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="reminder-time" className="font-semibold">
            Reminder time
          </label>
          <input
            id="reminder-time"
            type="time"
            value={reminderTime}
            disabled={working}
            onChange={(event) => {
              void handleTimeChange(event.target.value);
            }}
            // iOS sizes its native time control by itself and ignores the
            // width, so appearance-none is what keeps it inside the card.
            className="h-14 w-full min-w-0 appearance-none rounded-lg border-2 border-input bg-background px-4 text-heading text-foreground [&::-webkit-date-and-time-value]:text-left"
          />
        </div>

        {showRecoveryNotice ? (
          <p role="status" className="flex items-start gap-2">
            <WarningCircle
              size={20}
              weight="bold"
              aria-hidden
              className="mt-0.5 shrink-0"
            />
            {RECOVERY_COPY}
          </p>
        ) : null}
        {view !== null ? (
          <p role="status" className="flex items-start gap-2">
            {view.icon}
            {view.text}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}