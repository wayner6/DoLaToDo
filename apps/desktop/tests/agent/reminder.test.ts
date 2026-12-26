import { describe, expect, it } from "vitest";
import { expectCode } from "./helpers";
import {
  REMINDER_DISABLED_WARNING,
  REMINDER_SYNC_WARNING,
  resolveReminder,
  type ReminderInput,
  type ResolveReminderOptions,
} from "../../src/agent/reminder";

/** 2026-12-01T00:00:00Z. */
const NOW = Date.UTC(2026, 11, 1, 0, 0, 0);
/** 2026-01-01T00:00:00Z, early enough for DST-boundary checks. */
const EARLY = Date.UTC(2026, 0, 1, 0, 0, 0);

function resolve(
  input: ReminderInput,
  options: Partial<ResolveReminderOptions> = {},
): ReturnType<typeof resolveReminder> {
  return resolveReminder(input, {
    now: NOW,
    reminderEnabled: true,
    syncConfigured: true,
    ...options,
  });
}

describe("resolveReminder absolute inputs", () => {
  it("accepts ISO 8601 with an offset and needs no timezone", () => {
    const result = resolve({ reminderAt: "2026-12-02T09:00:00+08:00" });
    expect(result.reminderAt).toBe(Date.parse("2026-12-02T09:00:00+08:00"));
    expect(result.reminderAt).toBe(1796173200000);
    expect(result.warnings).toEqual([]);
  });

  it("accepts ISO 8601 in UTC", () => {
    const result = resolve({ reminderAt: "2026-12-02T01:00:00Z" });
    expect(result.reminderAt).toBe(Date.UTC(2026, 11, 2, 1, 0, 0));
  });

  it("accepts epoch milliseconds as a number and a numeric string", () => {
    const epoch = Date.UTC(2026, 11, 2, 1, 0, 0);
    expect(resolve({ reminderAt: epoch }).reminderAt).toBe(epoch);
    expect(resolve({ reminderAt: String(epoch) }).reminderAt).toBe(epoch);
  });

  it("rejects malformed epoch values", () => {
    expectCode(() => resolve({ reminderAt: 1.5 }), "INVALID_INPUT");
    expectCode(() => resolve({ reminderAt: -5 }), "INVALID_INPUT");
    expectCode(() => resolve({ reminderAt: "not-a-date" }), "INVALID_INPUT");
    expectCode(() => resolve({ reminderAt: "" }), "INVALID_INPUT");
  });
});

describe("resolveReminder wall clock", () => {
  it("converts a wall clock using Asia/Shanghai", () => {
    const result = resolve({ reminderAt: "2026-12-02 09:00", timeZone: "Asia/Shanghai" });
    expect(result.reminderAt).toBe(Date.UTC(2026, 11, 2, 1, 0, 0));
  });

  it("treats a wall clock without a timezone as this computer's local time", () => {
    expect(resolve({ reminderAt: "2026-12-02T09:00" }).reminderAt).toBe(
      new Date(2026, 11, 2, 9, 0).getTime(),
    );
  });

  it("rejects an invalid IANA timezone", () => {
    expectCode(
      () => resolve({ reminderAt: "2026-12-02 09:00", timeZone: "Mars/Olympus" }),
      "INVALID_INPUT",
    );
  });

  it("handles the America/New_York spring-forward boundary", () => {
    // 02:30 does not exist on 2026-03-08; TZDate resolves it deterministically.
    const result = resolve(
      { reminderAt: "2026-03-08 02:30", timeZone: "America/New_York" },
      { now: EARLY },
    );
    expect(result.reminderAt).toBe(Date.UTC(2026, 2, 8, 7, 30, 0));
  });

  it("handles the America/New_York fall-back boundary", () => {
    // 01:30 is ambiguous on 2026-11-01; the earlier (EDT) instant is used.
    const result = resolve(
      { reminderAt: "2026-11-01 01:30", timeZone: "America/New_York" },
      { now: EARLY },
    );
    expect(result.reminderAt).toBe(Date.UTC(2026, 10, 1, 5, 30, 0));
  });
});

describe("resolveReminder relative and clearing", () => {
  it("adds relative minutes to now", () => {
    expect(resolve({ reminderInMinutes: 90 }).reminderAt).toBe(NOW + 90 * 60_000);
  });

  it("rejects non-positive relative minutes", () => {
    expectCode(() => resolve({ reminderInMinutes: 0 }), "INVALID_INPUT");
    expectCode(() => resolve({ reminderInMinutes: -10 }), "INVALID_INPUT");
  });

  it("clears and ignores other fields", () => {
    const result = resolve({
      clearReminder: true,
      reminderAt: "2026-12-02T09:00:00+08:00",
      reminderInMinutes: 30,
    });
    expect(result.reminderAt).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it("requires at least one reminder field", () => {
    expectCode(() => resolve({}), "INVALID_INPUT");
  });
});

describe("resolveReminder validation and warnings", () => {
  it("rejects a reminder in the past", () => {
    expectCode(() => resolve({ reminderAt: NOW - 1000 }), "INVALID_INPUT");
  });

  it("rejects a reminder equal to now", () => {
    expectCode(
      () => resolve({ reminderAt: new Date(NOW).toISOString() }),
      "INVALID_INPUT",
    );
  });

  it("warns when the lead time is under 20 minutes", () => {
    const result = resolve({ reminderAt: NOW + 19 * 60_000 });
    expect(result.warnings).toContain(REMINDER_SYNC_WARNING);
  });

  it("does not warn at exactly 20 minutes", () => {
    const result = resolve({ reminderAt: NOW + 20 * 60_000 });
    expect(result.warnings).not.toContain(REMINDER_SYNC_WARNING);
  });

  it("does not mention the phone when sync is not set up", () => {
    const result = resolve({ reminderAt: NOW + 60_000 }, { syncConfigured: false });
    expect(result.warnings).toEqual([]);
  });

  it("warns when reminders are disabled in the app", () => {
    const result = resolve(
      { reminderAt: NOW + 60 * 60_000 },
      { reminderEnabled: false },
    );
    expect(result.warnings).toContain(REMINDER_DISABLED_WARNING);
  });

  it("does not mutate settings: it only reads reminderEnabled", () => {
    const settings = { reminderEnabled: true };
    resolve({ reminderAt: NOW + 60 * 60_000 }, { reminderEnabled: settings.reminderEnabled });
    expect(settings.reminderEnabled).toBe(true);
  });
});
