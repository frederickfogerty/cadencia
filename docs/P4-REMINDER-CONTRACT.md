# P4 reminder feature contract (frontend ↔ native shell)

How the settings UI wires daily practice reminders through
`@capacitor/local-notifications` (ADR 0003). The native side ships nothing
custom — the plugin API is the whole surface. **Web platform:** the section
stays hidden (`Capacitor.isNativePlatform()` gate is already in place); the
plugin must never be invoked there.

## State model

Persisted in the existing settings store:

```ts
remindersEnabled: boolean   // default false
reminderTime: string        // "HH:mm", default "19:00"
```

The UI renders the section only when native. `remindersEnabled === true`
always implies a live scheduled notification; `false` implies none pending.
Keep this invariant true across permission loss (below).

## Plugin surface (typed suggestion)

```ts
import { LocalNotifications } from "@capacitor/local-notifications";
import { Capacitor } from "@capacitor/core";

const REMINDER_ID = 1001; // single fixed id — one reminder total

export async function syncReminder(enabled: boolean, time: string) {
  if (!Capacitor.isNativePlatform()) return;

  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== "granted") {
    // Only ever request as a direct result of the learner toggling ON.
    const req = await LocalNotifications.requestPermissions();
    if (req.display !== "granted") return { denied: true };
  }

  // Cancel-first keeps the invariant regardless of prior state.
  await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }] });
  if (!enabled) return { cancelled: true };

  const [h, m] = time.split(":").map(Number);
  await LocalNotifications.schedule({
    notifications: [{
      id: REMINDER_ID,
      title: "Cadencia",
      body: "Time for today's lesson.",
      schedule: { on: { hour: h, minute: m }, allowWhileIdle: true },
    }],
  });

  // Confirm success explicitly — verify it is really pending.
  const pending = await LocalNotifications.getPending();
  return { scheduled: pending.notifications.some(n => n.id === REMINDER_ID) };
}
```

## Rules

1. **Request permission ONLY on explicit enable** — never on app start.
2. **Denial** → show non-blocking explanation + recovery path (rule 3),
   keep `remindersEnabled = false`.
3. **Later system-level disablement**: permissions granted ≠ notifications
   enabled. Before showing the toggle as satisfied, and again on every app
   resume (`App.addListener("appStateChange", …)`), call
   `checkPermissions()` AND `LocalNotifications.areEnabled()`. If either is
   false while `remindersEnabled` is true, surface a persistent inline
   notice with recovery instructions ("iOS Settings → Notifications →
   Cadencia"). Do NOT silently flip the stored toggle off; do re-sync the
   schedule on next successful enable.
4. **Confirmations**: after enable → success confirmation only when the
   pending check (rule above) passes; after disable → cancellation
   confirmation. Time changes while enabled → re-run `syncReminder(true,
   newTime)` and confirm.
5. **Exactly one notification** (`REMINDER_ID`) — cancel-before-schedule
   makes every code path idempotent.
6. **No openSettings plugin**: opening iOS Settings programmatically needs
   another plugin; out of scope. Use instructional text + resume-time
   re-check instead.

## On-device verification (extends P0 checklist)

- Enable with permission prompt → confirm notification fires at set time
  (set time to ~2 min ahead during testing).
- Deny prompt → toggle stays off, explanation shown, no crash.
- Enable, then disable notifications system-level, background/foreground the
  app → inline recovery notice appears.
- Disable reminder → `getPending()` empty afterwards.
