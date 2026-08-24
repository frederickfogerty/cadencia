import { Capacitor } from "@capacitor/core";

/**
 * Daily reminder scheduling through the Capacitor shell
 * (docs/P4-REMINDER-CONTRACT.md, ADR 0003). The native surface is exactly the
 * @capacitor/local-notifications plugin API - nothing custom on the shell
 * side.
 *
 * Contract rules implemented here:
 * - request permission ONLY on an explicit enable attempt (never on app
 *   start, never on the disable path - the typed surface suggestion is
 *   tightened accordingly: disabling cancels without any permission
 *   round-trip, which cancel() does not need);
 * - exactly one notification (REMINDER_ID), cancel-before-schedule makes
 *   every path idempotent;
 * - success confirmation only after the pending check passes;
 * - resume-time re-check calls checkPermissions() AND areEnabled(); the
 *   caller decides whether to surface the recovery notice.
 *
 * The plugin modules are imported lazily: the web build never loads them and
 * the web runtime must keep booting without a Capacitor bridge
 * (Capacitor.isNativePlatform() gate).
 */

/** Single fixed notification id - one daily reminder total (contract rule 5). */
export const REMINDER_ID = 1001;

/** Parsed "HH:mm" time. */
export interface ReminderTimeParts {
  hour: number;
  minute: number;
}

/**
 * System-level health of local notifications, measured independently of the
 * stored toggle (contract rule 3: granted permission is not the same as
 * notifications being enabled).
 */
export interface ReminderSystemHealth {
  permissionGranted: boolean;
  notificationsEnabled: boolean;
}

/**
 * Result of one syncReminder call. Every code path resolves to exactly one
 * member; the UI never has to handle a thrown plugin error (these are folded
 * into `failed`).
 */
export type SyncReminderResult =
  | { denied: true }
  | { cancelled: true }
  | { scheduled: boolean }
  | { failed: true };

const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Strict "HH:mm" parser (24h). Rejects anything the native input can't produce. */
export function parseReminderTime(time: string): ReminderTimeParts | null {
  const match = REMINDER_TIME_PATTERN.exec(time);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/**
 * Recovery-notice decision for contract rule 3: while the stored toggle is ON,
 * any check where permission OR system-level enabledness is false must surface
 * the persistent inline notice. The stored toggle is never flipped here.
 */
export function reminderNeedsRecoveryNotice(
  enabled: boolean,
  health: ReminderSystemHealth,
): boolean {
  return enabled && !(health.permissionGranted && health.notificationsEnabled);
}

/**
 * Reconcile the persisted toggle with the device: cancel-first, then schedule
 * exactly one notification when `enabled`. Returns the outcome for the UI to
 * confirm (or explain) - the pending check gate decides `scheduled: true`.
 *
 * Web: no plugin is ever touched (invoking LocalNotifications on web is
 * unsupported); the section is hidden there anyway.
 */
export async function syncReminder(
  enabled: boolean,
  time: string,
): Promise<SyncReminderResult> {
  if (!Capacitor.isNativePlatform()) return { scheduled: false };

  const parsed = parseReminderTime(time);
  if (parsed === null) return { failed: true };

  const { LocalNotifications } = await import(
    "@capacitor/local-notifications"
  );

  try {
    // Only an explicit enable attempt may request permission (contract rule
    // 1); the disable path still cancels, which needs no permission.
    if (enabled) {
      const permission = await LocalNotifications.checkPermissions();
      if (permission.display !== "granted") {
        const requested = await LocalNotifications.requestPermissions();
        if (requested.display !== "granted") return { denied: true };
      }
    }

    // Cancel-first keeps the invariant (enabled => scheduled, disabled =>
    // none) regardless of any prior state (contract rule 5).
    await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] });
    if (!enabled) return { cancelled: true };

    await LocalNotifications.schedule({
      notifications: [
        {
          id: REMINDER_ID,
          title: "Cadencia",
          body: "Time for today's lesson.",
          schedule: {
            on: { hour: parsed.hour, minute: parsed.minute },
            allowWhileIdle: true,
          },
        },
      ],
    });

    // Confirm success explicitly - only a passing pending check is success.
    const pending = await LocalNotifications.getPending();
    return {
      scheduled: pending.notifications.some((n) => n.id === REMINDER_ID),
    };
  } catch {
    return { failed: true };
  }
}

/**
 * Rule 3 health check: permission state AND system-level enabledness, both
 * fresh. Throws on plugin failure; callers treat an unknown state as "no
 * notice" rather than risk a false alarm.
 */
export async function reminderSystemHealth(): Promise<ReminderSystemHealth> {
  if (!Capacitor.isNativePlatform()) {
    return { permissionGranted: false, notificationsEnabled: false };
  }
  const { LocalNotifications } = await import(
    "@capacitor/local-notifications"
  );
  const [permission, enabled] = await Promise.all([
    LocalNotifications.checkPermissions(),
    LocalNotifications.areEnabled(),
  ]);
  return {
    permissionGranted: permission.display === "granted",
    notificationsEnabled: enabled.value,
  };
}

/**
 * Re-run a callback every time the app resumes from the background (contract
 * rule 3 resume re-check). BOTH paths are attached unconditionally - the
 * native App plugin AND the WebView page-lifecycle events (visibilitychange
 * / pageshow) - because the page-lifecycle events fire on the same resume
 * transitions and keep the re-check working even before the native App
 * plugin is synced into the shell. Consequence: onResume may fire more than
 * once per foregrounding, so callbacks MUST be idempotent. Returns an
 * unsubscribe function.
 */
export function subscribeToResume(onResume: () => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  if (typeof document === "undefined") return () => {};

  let disposed = false;
  const unsubscribe: Array<() => void> = [];

  void import("@capacitor/app")
    .then(({ App }) =>
      App.addListener("appStateChange", (state) => {
        if (!disposed && state.isActive) onResume();
      }),
    )
    .then((handle) => {
      if (disposed) void handle.remove();
      else unsubscribe.push(() => void handle.remove());
    })
    .catch(() => {
      // Native App plugin not registered yet: the page-lifecycle listeners
      // below still cover every resume.
    });

  const onVisibilityChange = () => {
    if (!disposed && document.visibilityState === "visible") onResume();
  };
  const onPageShow = () => {
    if (!disposed) onResume();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pageshow", onPageShow);
  unsubscribe.push(() =>
    document.removeEventListener("visibilitychange", onVisibilityChange),
  );
  unsubscribe.push(() => window.removeEventListener("pageshow", onPageShow));

  return () => {
    disposed = true;
    for (const remove of unsubscribe) remove();
  };
}