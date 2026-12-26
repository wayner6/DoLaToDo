/**
 * Turn the reminder forms an agent may send into epoch milliseconds:
 *
 * - ISO 8601 with an explicit offset or `Z`
 * - epoch milliseconds as a number or numeric string
 * - wall clock `YYYY-MM-DD HH:mm` / `YYYY-MM-DDTHH:mm`, local unless `timeZone` is given
 * - minutes from now (`reminderInMinutes`), or `clearReminder: true`
 *
 * Wall clocks go through `TZDate` so DST boundaries follow the IANA database.
 */
import { TZDate } from "@date-fns/tz";
import { AgentError } from "./errors";

/** Input accepted by every reminder-aware surface. */
export interface ReminderInput {
  /** ISO 8601 with offset/Z, epoch ms (number or numeric string), or wall clock. */
  reminderAt?: string | number;
  /** Relative lead time in minutes; must be positive. */
  reminderInMinutes?: number;
  /** Clear the existing reminder. Takes precedence over the other fields. */
  clearReminder?: boolean;
  /** IANA timezone for wall-clock values. Defaults to this computer's timezone. */
  timeZone?: string;
}

export interface ResolvedReminder {
  /** Epoch milliseconds, or `null` when the reminder should be cleared. */
  reminderAt: number | null;
  /** Non-blocking advisories for the caller to surface to the user. */
  warnings: string[];
}

export interface ResolveReminderOptions {
  /** Current epoch milliseconds; injected so tests are deterministic. */
  now: number;
  reminderEnabled: boolean;
  /** Only synced phones can miss a reminder that is due very soon. */
  syncConfigured: boolean;
}

/** Reminders closer than this are likely to miss the phone's sync window. */
export const REMINDER_LEAD_TIME_MS = 20 * 60_000;

export const REMINDER_SYNC_WARNING =
  "This reminder is less than 20 minutes away; the phone may not sync and schedule it in time.";
export const REMINDER_DISABLED_WARNING =
  "Reminders are disabled in the app, so this reminder will not be scheduled.";

const WALL_CLOCK_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const OFFSET_RE = /[zZ]$|[+-]\d{2}:?\d{2}$/;
const NUMERIC_RE = /^\d+$/;

function invalidInput(message: string): AgentError {
  return new AgentError("INVALID_INPUT", message);
}

function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function requireEpoch(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw invalidInput("reminderAt must be a positive epoch millisecond value.");
  }
  return value;
}

function requireRealWallClock(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): void {
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    throw invalidInput("reminderAt is not a valid wall-clock date and time.");
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw invalidInput("reminderAt is not a real calendar date.");
  }
}

function wallClockToEpoch(value: string, timeZone: string): number {
  const match = WALL_CLOCK_RE.exec(value.trim());
  if (!match) {
    throw invalidInput(
      `Invalid reminderAt "${value}". Use an ISO timestamp with an offset, epoch milliseconds, or YYYY-MM-DD HH:mm.`,
    );
  }
  const [, year, month, day, hour, minute, second] = match;
  const parts = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: second === undefined ? 0 : Number(second),
  };
  requireRealWallClock(
    parts.year,
    parts.month,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return new TZDate(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    0,
    timeZone,
  ).getTime();
}

function resolveAbsolute(value: string | number, timeZone: string): number {
  if (typeof value === "number") {
    return requireEpoch(value);
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    throw invalidInput("reminderAt must not be empty.");
  }
  if (NUMERIC_RE.test(trimmed)) {
    return requireEpoch(Number(trimmed));
  }
  if (OFFSET_RE.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    if (Number.isNaN(parsed)) {
      throw invalidInput(
        `Invalid reminderAt "${value}". Use an ISO 8601 timestamp with an offset, e.g. 2026-12-02T09:00:00+08:00.`,
      );
    }
    return requireEpoch(parsed);
  }
  if (WALL_CLOCK_RE.test(trimmed)) {
    if (!isValidTimeZone(timeZone)) {
      throw invalidInput(
        `"${timeZone}" is not a valid IANA time zone. Use a name such as Asia/Shanghai or America/New_York.`,
      );
    }
    return requireEpoch(wallClockToEpoch(trimmed, timeZone));
  }
  throw invalidInput(
    `Invalid reminderAt "${value}". Use an ISO timestamp with an offset, epoch milliseconds, or YYYY-MM-DD HH:mm.`,
  );
}

/**
 * Normalise a reminder input into an epoch millisecond value plus warnings.
 *
 * Precedence mirrors the product design: an explicit clear wins, then a relative
 * lead time, then an absolute timestamp. Past timestamps are rejected.
 */
export function resolveReminder(
  input: ReminderInput,
  options: ResolveReminderOptions,
): ResolvedReminder {
  if (input === null || typeof input !== "object") {
    throw invalidInput("Reminder input must be an object.");
  }

  if (input.clearReminder) {
    return { reminderAt: null, warnings: [] };
  }

  let reminderAt: number;
  if (input.reminderInMinutes !== undefined) {
    const minutes = input.reminderInMinutes;
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw invalidInput("reminderInMinutes must be a positive number.");
    }
    const delta = Math.round(minutes * 60_000);
    if (!Number.isSafeInteger(delta) || delta <= 0) {
      throw invalidInput("reminderInMinutes is out of range.");
    }
    reminderAt = requireEpoch(options.now + delta);
  } else if (input.reminderAt !== undefined) {
    reminderAt = resolveAbsolute(
      input.reminderAt,
      input.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  } else {
    throw invalidInput(
      "A reminder value is required. Provide reminderAt, reminderInMinutes or clearReminder.",
    );
  }

  if (reminderAt <= options.now) {
    throw invalidInput(
      `The reminder time ${new Date(reminderAt).toISOString()} is in the past. Reminders must be in the future.`,
    );
  }

  const warnings: string[] = [];
  if (options.syncConfigured && reminderAt - options.now < REMINDER_LEAD_TIME_MS) {
    warnings.push(REMINDER_SYNC_WARNING);
  }
  if (!options.reminderEnabled) {
    warnings.push(REMINDER_DISABLED_WARNING);
  }

  return { reminderAt, warnings };
}
