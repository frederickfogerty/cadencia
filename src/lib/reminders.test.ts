import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  parseReminderTime,
  REMINDER_ID,
  reminderNeedsRecoveryNotice,
  reminderSystemHealth,
  syncReminder,
  type ReminderSystemHealth,
  type SyncReminderResult,
} from "./reminders";

/**
 * P4 reminder decision logic (docs/P4-REMINDER-CONTRACT.md): permission
 * paths, the disablement recovery state machine, and idempotent
 * cancel-before-schedule rescheduling. The @capacitor modules are mocked so
 * every branch of syncReminder / reminderSystemHealth is exercised without a
 * device.
 */

const coreMock = vi.hoisted(() => ({
  isNativePlatform: (): boolean => false,
}));

const pluginMock = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  cancel: vi.fn(),
  schedule: vi.fn(),
  getPending: vi.fn(),
  areEnabled: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({ Capacitor: coreMock }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: pluginMock,
}));

const granted = { display: "granted" };
const denied = { display: "denied" };
const prompt = { display: "prompt" };

const scheduledNotification = (id: number) => [{ id, title: "t", body: "b" }];

function pendingWith(id = REMINDER_ID) {
  return { notifications: scheduledNotification(id) };
}

describe("parseReminderTime", () => {
  it("parses valid 24h times", () => {
    expect(parseReminderTime("19:00")).toEqual({ hour: 19, minute: 0 });
    expect(parseReminderTime("07:05")).toEqual({ hour: 7, minute: 5 });
    expect(parseReminderTime("00:00")).toEqual({ hour: 0, minute: 0 });
    expect(parseReminderTime("23:59")).toEqual({ hour: 23, minute: 59 });
  });

  it("rejects malformed times", () => {
    for (const bad of ["", "25:00", "19:60", "7:5", "7:05", "19:0", "abc", "19-00"]) {
      expect(parseReminderTime(bad)).toBeNull();
    }
  });
});

describe("syncReminder", () => {
  beforeEach(() => {
    coreMock.isNativePlatform = () => true;
    pluginMock.checkPermissions.mockReset().mockResolvedValue(granted);
    pluginMock.requestPermissions.mockReset();
    pluginMock.cancel.mockReset().mockResolvedValue(undefined);
    pluginMock.schedule.mockReset().mockResolvedValue({ notifications: [{ id: REMINDER_ID }] });
    pluginMock.getPending.mockReset().mockResolvedValue(pendingWith());
    pluginMock.areEnabled.mockReset().mockResolvedValue({ value: true });
  });

  it("never touches the plugin on web", async () => {
    coreMock.isNativePlatform = () => false;
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ scheduled: false });
    expect(pluginMock.checkPermissions).not.toHaveBeenCalled();
    expect(pluginMock.requestPermissions).not.toHaveBeenCalled();
    expect(pluginMock.cancel).not.toHaveBeenCalled();
    expect(pluginMock.schedule).not.toHaveBeenCalled();
  });

  it("schedules without requesting when permission is already granted", async () => {
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ scheduled: true });
    expect(pluginMock.checkPermissions).toHaveBeenCalledTimes(1);
    expect(pluginMock.requestPermissions).not.toHaveBeenCalled();
  });

  it("requests permission on enable when not granted, then schedules after grant", async () => {
    pluginMock.checkPermissions.mockResolvedValue(prompt);
    pluginMock.requestPermissions.mockResolvedValue(granted);
    const result = await syncReminder(true, "08:30");
    expect(result).toEqual({ scheduled: true });
    expect(pluginMock.requestPermissions).toHaveBeenCalledTimes(1);
    expect(pluginMock.cancel).toHaveBeenCalledWith({
      notifications: [{ id: REMINDER_ID }],
    });
    expect(pluginMock.schedule).toHaveBeenCalledWith({
      notifications: [
        {
          id: REMINDER_ID,
          title: "Cadencia",
          body: "Time for today's lesson.",
          schedule: { on: { hour: 8, minute: 30 }, allowWhileIdle: true },
        },
      ],
    });
  });

  it("returns denied when the permission request is refused and schedules nothing", async () => {
    pluginMock.checkPermissions.mockResolvedValue(prompt);
    pluginMock.requestPermissions.mockResolvedValue(denied);
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ denied: true });
    expect(pluginMock.cancel).not.toHaveBeenCalled();
    expect(pluginMock.schedule).not.toHaveBeenCalled();
  });

  it("returns denied when permission is already denied and never re-requests twice", async () => {
    pluginMock.checkPermissions.mockResolvedValue(denied);
    pluginMock.requestPermissions.mockResolvedValue(denied);
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ denied: true });
    // One request attempt max; the OS never re-prompts after a refusal.
    expect(pluginMock.requestPermissions).toHaveBeenCalledTimes(1);
  });

  it("disables without any permission round-trip and confirms cancellation", async () => {
    // Even with a hostile permission state, disabling must cancel (rule 1:
    // request permission ONLY on explicit enable; cancel needs none).
    pluginMock.checkPermissions.mockResolvedValue(denied);
    const result = await syncReminder(false, "19:00");
    expect(result).toEqual({ cancelled: true });
    expect(pluginMock.checkPermissions).not.toHaveBeenCalled();
    expect(pluginMock.requestPermissions).not.toHaveBeenCalled();
    expect(pluginMock.cancel).toHaveBeenCalledTimes(1);
    expect(pluginMock.schedule).not.toHaveBeenCalled();
  });

  it("re-schedules idempotently - cancel-before-schedule on every enable", async () => {
    await syncReminder(true, "19:00");
    await syncReminder(true, "20:15");
    expect(pluginMock.cancel).toHaveBeenCalledTimes(2);
    expect(pluginMock.schedule).toHaveBeenCalledTimes(2);
    expect(pluginMock.schedule).toHaveBeenLastCalledWith(
      expect.objectContaining({
        notifications: [
          expect.objectContaining({
            id: REMINDER_ID,
            schedule: { on: { hour: 20, minute: 15 }, allowWhileIdle: true },
          }),
        ],
      }),
    );
  });

  it("reports scheduled:false when the pending check does not see the reminder", async () => {
    pluginMock.getPending.mockResolvedValue({ notifications: [] });
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ scheduled: false });
  });

  it("reports scheduled:false when a different id is pending", async () => {
    pluginMock.getPending.mockResolvedValue(pendingWith(999));
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ scheduled: false });
  });

  it("rejects malformed times without touching the schedule", async () => {
    const result = await syncReminder(true, "25:99");
    expect(result).toEqual({ failed: true });
    expect(pluginMock.checkPermissions).not.toHaveBeenCalled();
    expect(pluginMock.cancel).not.toHaveBeenCalled();
    expect(pluginMock.schedule).not.toHaveBeenCalled();
  });

  it("folds plugin failures into failed instead of throwing", async () => {
    pluginMock.schedule.mockRejectedValue(new Error("bridge down"));
    const result = await syncReminder(true, "19:00");
    expect(result).toEqual({ failed: true });
  });

  it("folds cancel failures on disable into failed", async () => {
    pluginMock.cancel.mockRejectedValue(new Error("bridge down"));
    const result = await syncReminder(false, "19:00");
    expect(result).toEqual({ failed: true });
  });

  describe("totality (typed contract)", () => {
    const isSingleMemberOutcome = (result: SyncReminderResult): boolean =>
      Object.keys(result).length === 1;

    it("resolves to exactly one outcome member for every toggle/permission/time input", async () => {
      // The full decision matrix syncReminder can face: enable/disable x
      // granted/prompted/denied permissions x valid/invalid clock times. The
      // function must NEVER throw and must always resolve to a single-member
      // outcome the UI can switch on - any new shape or a thrown plugin error
      // would break that surface.
      const grantedStates = [granted, prompt, denied];
      for (const enabled of [true, false]) {
        for (const permission of grantedStates) {
          pluginMock.checkPermissions.mockResolvedValue(permission);
          pluginMock.requestPermissions.mockResolvedValue(granted); // if asked, say yes
          for (const time of ["19:00", "07:05", "25:99", "", "abc"]) {
            const result = await syncReminder(enabled, time);
            // Bounds the surface: exactly one member, and it is a known one.
            expect(isSingleMemberOutcome(result)).toBe(true);
            if ("failed" in result || "denied" in result || "cancelled" in result) {
              continue;
            }
            expect("scheduled" in result).toBe(true);
          }
        }
      }
    });

    it("never throws a raw plugin error out of any branch", async () => {
      // Hostile bridge: every plugin call rejects. Even then syncReminder must
      // fold the failure into a single-member { failed: true } outcome instead
      // of leaking an exception to the UI.
      pluginMock.checkPermissions.mockRejectedValue(new Error("bridge down"));
      pluginMock.requestPermissions.mockRejectedValue(new Error("bridge down"));
      pluginMock.cancel.mockRejectedValue(new Error("bridge down"));
      pluginMock.schedule.mockRejectedValue(new Error("bridge down"));

      const outcomes = [
        await syncReminder(true, "19:00"),
        await syncReminder(false, "19:00"),
      ];
      for (const outcome of outcomes) {
        expect(outcome).toEqual({ failed: true });
      }
    });
  });
});

describe("reminderSystemHealth", () => {
  beforeEach(() => {
    coreMock.isNativePlatform = () => true;
    pluginMock.checkPermissions.mockReset().mockResolvedValue(granted);
    pluginMock.areEnabled.mockReset().mockResolvedValue({ value: true });
  });

  it("is healthy only when permission AND system-level enabledness hold", async () => {
    const healthy = await reminderSystemHealth();
    expect(healthy).toEqual({ permissionGranted: true, notificationsEnabled: true });
  });

  it("reports permission loss (rule 3: granted permission can be revoked)", async () => {
    pluginMock.checkPermissions.mockResolvedValue(denied);
    expect(await reminderSystemHealth()).toEqual({
      permissionGranted: false,
      notificationsEnabled: true,
    });
  });

  it("reports system-level disablement even with granted permission", async () => {
    pluginMock.areEnabled.mockResolvedValue({ value: false });
    expect(await reminderSystemHealth()).toEqual({
      permissionGranted: true,
      notificationsEnabled: false,
    });
  });

  it("calls both checks - checkPermissions AND areEnabled - on every resume check", async () => {
    await reminderSystemHealth();
    expect(pluginMock.checkPermissions).toHaveBeenCalledTimes(1);
    expect(pluginMock.areEnabled).toHaveBeenCalledTimes(1);
  });

  it("reports unhealthy on web without plugin calls", async () => {
    coreMock.isNativePlatform = () => false;
    expect(await reminderSystemHealth()).toEqual({
      permissionGranted: false,
      notificationsEnabled: false,
    });
    expect(pluginMock.checkPermissions).not.toHaveBeenCalled();
    expect(pluginMock.areEnabled).not.toHaveBeenCalled();
  });
});

describe("reminderNeedsRecoveryNotice (disablement recovery state machine)", () => {
  const healthy: ReminderSystemHealth = {
    permissionGranted: true,
    notificationsEnabled: true,
  };
  const permissionRevoked: ReminderSystemHealth = {
    permissionGranted: false,
    notificationsEnabled: true,
  };
  const systemDisabled: ReminderSystemHealth = {
    permissionGranted: true,
    notificationsEnabled: false,
  };
  const bothBroken: ReminderSystemHealth = {
    permissionGranted: false,
    notificationsEnabled: false,
  };

  it("never surfaces a notice while the toggle is off", () => {
    for (const health of [healthy, permissionRevoked, systemDisabled, bothBroken]) {
      expect(reminderNeedsRecoveryNotice(false, health)).toBe(false);
    }
  });

  it("stays quiet when everything is healthy", () => {
    expect(reminderNeedsRecoveryNotice(true, healthy)).toBe(false);
  });

  it("requires the notice when notifications are disabled system-level while the toggle is on", () => {
    expect(reminderNeedsRecoveryNotice(true, systemDisabled)).toBe(true);
    expect(reminderNeedsRecoveryNotice(true, permissionRevoked)).toBe(true);
    expect(reminderNeedsRecoveryNotice(true, bothBroken)).toBe(true);
  });
});
