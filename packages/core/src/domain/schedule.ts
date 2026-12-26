import {
  addDaysISO,
  combineDateTime,
  dateToISO,
  daysBetweenISO,
  dueDateLabel,
  nowHHmm,
  reminderLabel,
  todayISO,
} from "./dates";
import type { RecurrenceRule, Task, TaskReminder, TaskTimeblock } from "./model";
import { getActiveLocale, type Locale } from "../i18n";

export interface TaskScheduleFields {
  dueDate?: string;
  dueTime?: string;
  isAllDay?: boolean;
  reminders?: TaskReminder[];
  reminderAt?: number;
  recurrence?: RecurrenceRule;
}

export const ALL_DAY_REMINDER_PRESETS: readonly TaskReminder[] = [
  { kind: "dayOffset", days: 0, time: "09:00" },
  { kind: "dayOffset", days: -1, time: "09:00" },
  { kind: "dayOffset", days: -2, time: "09:00" },
  { kind: "dayOffset", days: -7, time: "09:00" },
];

export const TIMED_REMINDER_PRESETS: readonly TaskReminder[] = [
  { kind: "offset", minutes: 0 },
  { kind: "offset", minutes: -10 },
  { kind: "offset", minutes: -60 },
  { kind: "offset", minutes: -1440 },
];

/** 选了具体时间时默认加上的提醒 */
const ON_TIME_REMINDER: TaskReminder = { kind: "offset", minutes: 0 };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidISODate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return (
    dt.getFullYear() === y &&
    dt.getMonth() === m - 1 &&
    dt.getDate() === d
  );
}

export function isValidHHmm(value: unknown): value is string {
  return typeof value === "string" && HHMM_RE.test(value);
}

export function hhmmToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToHHmm(totalMinutes: number): string {
  const normalized = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function diffDateTimeMinutes(
  startDate: string,
  startTime: string,
  endDate: string,
  endTime: string,
): number {
  return (
    daysBetweenISO(startDate, endDate) * 1440 +
    (hhmmToMinutes(endTime) - hhmmToMinutes(startTime))
  );
}

export function defaultNextHourHHmm(now: Date = new Date()): string {
  const hour = now.getHours();
  // 23 点以后没有下一个整点，取当天最后一刻
  return hour === 23 ? "23:59" : `${String(hour + 1).padStart(2, "0")}:00`;
}

export function isTaskAllDay(
  task: Pick<Task, "isAllDay" | "dueTime">,
): boolean {
  if (typeof task.isAllDay === "boolean") return task.isAllDay;
  return !isValidHHmm(task.dueTime);
}

export function reminderKey(r: TaskReminder): string {
  switch (r.kind) {
    case "offset":
      return `offset:${Math.round(r.minutes)}`;
    case "dayOffset":
      return `dayOffset:${Math.round(r.days)}:${r.time}`;
    case "absolute":
      return `absolute:${Math.round(r.at)}`;
  }
}

export function sanitizeTaskReminders(
  raw: unknown,
): TaskReminder[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: TaskReminder[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    let clean: TaskReminder | null = null;
    if (
      obj.kind === "offset" &&
      typeof obj.minutes === "number" &&
      Number.isFinite(obj.minutes)
    ) {
      clean = { kind: "offset", minutes: Math.round(obj.minutes) };
    } else if (
      obj.kind === "dayOffset" &&
      typeof obj.days === "number" &&
      Number.isFinite(obj.days) &&
      isValidHHmm(obj.time)
    ) {
      clean = {
        kind: "dayOffset",
        days: Math.round(obj.days),
        time: obj.time,
      };
    } else if (
      obj.kind === "absolute" &&
      typeof obj.at === "number" &&
      Number.isFinite(obj.at) &&
      obj.at > 0
    ) {
      clean = { kind: "absolute", at: Math.round(obj.at) };
    }
    if (!clean) continue;
    const key = reminderKey(clean);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.length > 0 ? out : undefined;
}

/** 相对提醒以截止日期和时间为准 */
export function getReminderAnchor(
  task: Pick<Task, "dueDate" | "dueTime" | "isAllDay">,
): { date: string; time?: string } | null {
  const allDay = isTaskAllDay(task);
  if (isValidISODate(task.dueDate)) {
    return {
      date: task.dueDate,
      time: allDay ? undefined : (isValidHHmm(task.dueTime) ? task.dueTime : undefined),
    };
  }
  return null;
}

export function resolveReminderTimestamp(
  reminder: TaskReminder,
  task: Pick<Task, "dueDate" | "dueTime" | "isAllDay">,
): number | null {
  if (reminder.kind === "absolute") {
    return Number.isFinite(reminder.at) ? reminder.at : null;
  }
  const anchor = getReminderAnchor(task);
  if (!anchor) return null;
  if (reminder.kind === "dayOffset") {
    const targetDate = addDaysISO(anchor.date, reminder.days);
    const dt = combineDateTime(targetDate, reminder.time);
    return dt ? dt.getTime() : null;
  }
  const dt = combineDateTime(anchor.date, anchor.time ?? "09:00");
  if (!dt) return null;
  return dt.getTime() + reminder.minutes * 60_000;
}

/** 解析任务所有有效提醒时间戳（升序去重）；无 reminders 数组时兼容读取 reminderAt */
export function resolveTaskReminderTimestamps(
  task: Pick<
    Task,
    "dueDate" | "dueTime" | "isAllDay" | "reminders" | "reminderAt"
  >,
): number[] {
  const set = new Set<number>();
  if (task.reminders && task.reminders.length > 0) {
    for (const r of task.reminders) {
      const ts = resolveReminderTimestamp(r, task);
      if (ts !== null && Number.isFinite(ts)) set.add(ts);
    }
  } else if (typeof task.reminderAt === "number" && Number.isFinite(task.reminderAt)) {
    set.add(task.reminderAt);
  }
  return [...set].sort((a, b) => a - b);
}

/** 计算回写到 reminderAt 的主提醒时间戳（优先最早未过期，否则最早一条） */
export function primaryReminderAt(
  task: Pick<
    Task,
    "dueDate" | "dueTime" | "isAllDay" | "reminders" | "reminderAt"
  >,
  now = Date.now(),
): number | undefined {
  const stamps = resolveTaskReminderTimestamps(task);
  if (stamps.length === 0) return undefined;
  return stamps.find((ts) => ts > now) ?? stamps[0];
}

/**
 * 归一化并校验日期字段：
 * - 全天模式自动清空 dueTime
 * - 没有日期时清掉相对提醒和重复规则
 * - 自动同步主提醒时间戳 reminderAt
 */
export function normalizeTaskSchedule(
  input: TaskScheduleFields,
  options?: { now?: number },
): TaskScheduleFields {
  const dueDate = isValidISODate(input.dueDate) ? input.dueDate : undefined;
  const isAllDay = input.isAllDay === true || !isValidHHmm(input.dueTime);
  const dueTime = !isAllDay && isValidHHmm(input.dueTime) ? input.dueTime : undefined;

  const filteredReminders = sanitizeTaskReminders(input.reminders)?.filter((r) => {
    if (r.kind === "absolute") return true;
    if (!dueDate) return false;
    return !(isAllDay && r.kind === "offset");
  });
  const reminders = filteredReminders?.length ? filteredReminders : undefined;

  const schedule: TaskScheduleFields = {
    dueDate,
    dueTime,
    isAllDay,
    reminders,
    reminderAt:
      typeof input.reminderAt === "number" && Number.isFinite(input.reminderAt)
        ? input.reminderAt
        : undefined,
    recurrence: dueDate ? input.recurrence : undefined,
  };
  if (reminders) {
    schedule.reminderAt = primaryReminderAt(schedule, options?.now);
  } else if (input.reminders !== undefined) {
    // 显式清空 reminders 数组（或所有相对提醒被过滤）时同步清空 reminderAt
    schedule.reminderAt = undefined;
  }
  return schedule;
}

/** 新待办的日期和时间；有具体时间就默认准时提醒 */
export function newTaskSchedule(
  dueDate: string | undefined,
  dueTime?: string,
): TaskScheduleFields {
  return normalizeTaskSchedule({
    dueDate,
    dueTime,
    reminders: dueDate && isValidHHmm(dueTime) ? [ON_TIME_REMINDER] : undefined,
  });
}

/**
 * 设置或去掉具体时间，并联动提醒：
 * - 加上时间时，没有提醒就默认准时提醒
 * - 去掉时间时，准时提醒一起去掉，提前量换算成按天提醒
 */
export function toggleScheduleAllDay(
  cur: TaskScheduleFields,
  nextAllDay: boolean,
  today = todayISO(),
  now: Date = new Date(),
): TaskScheduleFields {
  const curAllDay = isTaskAllDay(cur);
  if (curAllDay === nextAllDay) {
    return normalizeTaskSchedule({ ...cur, isAllDay: nextAllDay }, {
      now: now.getTime(),
    });
  }

  const existingReminders = sanitizeTaskReminders(cur.reminders);

  let mappedReminders: TaskReminder[] | undefined;
  if (existingReminders) {
    const kept = nextAllDay
      ? existingReminders.filter((r) => reminderKey(r) !== reminderKey(ON_TIME_REMINDER))
      : existingReminders;
    const converted: TaskReminder[] = kept.map((r) => {
      if (r.kind === "absolute") return r;
      if (nextAllDay) {
        if (r.kind === "dayOffset") return r;
        const absMin = Math.abs(r.minutes);
        if (r.minutes <= -1440) {
          const days = -Math.max(1, Math.round(absMin / 1440));
          return { kind: "dayOffset", days, time: "09:00" };
        }
        return { kind: "dayOffset", days: 0, time: "09:00" };
      }
      if (r.kind === "offset") return r;
      if (r.days === 0) return { kind: "offset", minutes: 0 };
      if (r.days === -1) return { kind: "offset", minutes: -1440 };
      return r;
    });
    // 空数组才会清掉旧的 reminderAt
    mappedReminders = sanitizeTaskReminders(converted) ?? [];
  }

  if (nextAllDay) {
    return normalizeTaskSchedule(
      {
        ...cur,
        dueTime: undefined,
        isAllDay: true,
        reminders: mappedReminders,
      },
      { now: now.getTime() },
    );
  }

  // 全天关闭 -> 补默认时间
  const dueDate = isValidISODate(cur.dueDate) ? cur.dueDate : today;
  return normalizeTaskSchedule(
    {
      ...cur,
      dueDate,
      dueTime: dueDate === today ? defaultNextHourHHmm(now) : "09:00",
      isAllDay: false,
      reminders:
        mappedReminders ?? (cur.reminderAt ? undefined : [ON_TIME_REMINDER]),
    },
    { now: now.getTime() },
  );
}

/** 清除面板所有日期、提醒与重复配置 */
export function clearTaskSchedule(): TaskScheduleFields {
  return {
    dueDate: undefined,
    dueTime: undefined,
    isAllDay: true,
    reminders: undefined,
    reminderAt: undefined,
    recurrence: undefined,
  };
}

/**
 * 清除待办截止日期（方案 B：弱依附）：
 * - 清空日期、时间与强依附于日期的重复规则
 * - 清空失去锚点的相对提醒（dayOffset / offset），保留用户独立设置的绝对提醒
 */
export function clearTaskDueDate(
  cur: TaskScheduleFields,
  now = Date.now(),
): TaskScheduleFields {
  const sanitized = sanitizeTaskReminders(cur.reminders);
  if (sanitized !== undefined) {
    const abs = sanitized.filter((r) => r.kind === "absolute");
    return normalizeTaskSchedule(
      {
        dueDate: undefined,
        dueTime: undefined,
        isAllDay: true,
        reminders: abs,
        reminderAt: undefined,
        recurrence: undefined,
      },
      { now },
    );
  }
  // 兼容旧数据：仅存在独立 reminderAt 时予以保留
  const legacyAt =
    typeof cur.reminderAt === "number" && Number.isFinite(cur.reminderAt)
      ? cur.reminderAt
      : undefined;
  return {
    dueDate: undefined,
    dueTime: undefined,
    isAllDay: true,
    reminders: legacyAt !== undefined ? [{ kind: "absolute", at: legacyAt }] : undefined,
    reminderAt: legacyAt,
    recurrence: undefined,
  };
}

/** 判断任务在指定日期是否到期 */
export function isTaskActiveOnDate(
  task: Pick<Task, "dueDate">,
  dateISO: string,
): boolean {
  return task.dueDate === dateISO;
}

/** 判断任务是否已逾期；全天任务当天不算逾期 */
export function isTaskOverdueOnDate(
  task: Pick<Task, "dueDate" | "dueTime" | "isAllDay">,
  today = todayISO(),
  nowTime = nowHHmm(),
): boolean {
  if (!isValidISODate(task.dueDate)) return false;
  if (task.dueDate < today) return true;
  if (task.dueDate > today) return false;
  if (isTaskAllDay(task)) return false;
  if (!isValidHHmm(task.dueTime)) return false;
  return task.dueTime < nowTime;
}

/** 重复任务是否在指定日期处于逾期状态（已完成的不判逾期） */
export function isRecurringOverdueOnDate(
  task: Pick<
    Task,
    | "recurrence"
    | "completed"
    | "dueDate"
    | "dueTime"
    | "isAllDay"
   
   
  >,
  today = todayISO(),
  nowTime = nowHHmm(),
): boolean {
  if (!task.recurrence || task.completed) return false;
  return isTaskOverdueOnDate(task, today, nowTime);
}

/** 任务行上的日期标签 */
export function formatTaskScheduleLabel(
  task: Pick<Task, "dueDate" | "dueTime" | "isAllDay">,
  locale?: Locale,
  today = todayISO(),
): string {
  const loc = locale ?? getActiveLocale();
  const allDay = isTaskAllDay(task);

  if (!isValidISODate(task.dueDate)) return "";
  const base = dueDateLabel(task.dueDate, loc);
  if (!allDay && isValidHHmm(task.dueTime)) {
    return `${base} ${task.dueTime}`;
  }
  return base;
}

/** 人类可读的单条提醒描述 */
export function describeTaskReminder(
  reminder: TaskReminder,
  locale?: Locale,
): string {
  const loc = locale ?? getActiveLocale();
  const isZh = loc === "zh-CN";
  if (reminder.kind === "absolute") {
    return reminderLabel(reminder.at, loc);
  }
  if (reminder.kind === "dayOffset") {
    if (reminder.days === 0) {
      return isZh ? `当天 ${reminder.time}` : `On the day ${reminder.time}`;
    }
    const abs = Math.abs(reminder.days);
    if (reminder.days < 0) {
      return isZh
        ? `提前 ${abs} 天 ${reminder.time}`
        : `${abs}d before ${reminder.time}`;
    }
    return isZh
      ? `延后 ${abs} 天 ${reminder.time}`
      : `${abs}d after ${reminder.time}`;
  }
  const m = reminder.minutes;
  if (m === 0) return isZh ? "准时" : "On time";
  const abs = Math.abs(m);
  if (abs % 1440 === 0) {
    const d = abs / 1440;
    return isZh ? `提前 ${d} 天` : `${d}d before`;
  }
  if (abs % 60 === 0) {
    const h = abs / 60;
    return isZh ? `提前 ${h} 小时` : `${h}h before`;
  }
  return isZh ? `提前 ${abs} 分钟` : `${abs}m before`;
}

/** 一组提醒的简短描述；没有时显示「不提醒」 */
export function describeTaskReminders(
  reminders: readonly TaskReminder[] | undefined,
  locale?: Locale,
): string {
  const isZh = (locale ?? getActiveLocale()) === "zh-CN";
  if (!reminders?.length) return isZh ? "不提醒" : "No reminder";
  if (reminders.length === 1) return describeTaskReminder(reminders[0], locale);
  return isZh ? `${reminders.length} 个提醒` : `${reminders.length} reminders`;
}

/** 勾选或取消一条提醒。只有默认的「准时」时改选别的，是替换而不是再加一条 */
export function toggleTaskReminder(
  reminders: readonly TaskReminder[] | undefined,
  target: TaskReminder,
): TaskReminder[] {
  const key = reminderKey(target);
  const rest = (reminders ?? []).filter((r) => reminderKey(r) !== key);
  if (rest.length < (reminders ?? []).length) return rest;
  const onlyDefault =
    rest.length === 1 && reminderKey(rest[0]) === reminderKey(ON_TIME_REMINDER);
  return onlyDefault ? [target] : [...rest, target];
}

/** 从旧任务平滑构造编辑态日期对象（兼容仅存在 reminderAt 的旧任务） */
export function taskToScheduleFields(task: Task): TaskScheduleFields {
  const reminders =
    task.reminders && task.reminders.length > 0
      ? task.reminders
      : task.reminderAt
        ? [{ kind: "absolute" as const, at: task.reminderAt }]
        : undefined;
  return {
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    isAllDay: isTaskAllDay(task),
    reminders,
    reminderAt: task.reminderAt,
    recurrence: task.recurrence,
  };
}

export const DEFAULT_TIMEBLOCK_MINUTES = 60;
export const MIN_TIMEBLOCK_MINUTES = 15;

/** 校验并归一化待办时间块；非法值返回 undefined */
export function sanitizeTaskTimeblock(
  raw: unknown,
): TaskTimeblock | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Partial<TaskTimeblock>;
  if (
    !isValidISODate(candidate.date) ||
    !isValidHHmm(candidate.startTime) ||
    !isValidHHmm(candidate.endTime)
  ) {
    return undefined;
  }
  const startMin = hhmmToMinutes(candidate.startTime);
  const endMin = hhmmToMinutes(candidate.endTime);
  if (endMin <= startMin) return undefined;
  return {
    date: candidate.date,
    startTime: candidate.startTime,
    endTime: candidate.endTime,
  };
}

/** 是否为带有有效计划时间块的待办 */
export function hasTaskTimeblock(
  task: Pick<Task, "timeblock">,
): boolean {
  return Boolean(sanitizeTaskTimeblock(task.timeblock));
}

/** 按 15 分钟刻度对齐并构造合法的时间块（默认 60 分钟，不越过当日 23:59） */
export function buildTaskTimeblock(
  date: string,
  startMinutesRaw: number,
  durationMinutes: number = DEFAULT_TIMEBLOCK_MINUTES,
): TaskTimeblock {
  const safeDuration = Math.max(
    MIN_TIMEBLOCK_MINUTES,
    Math.min(1439, Math.round(durationMinutes / 15) * 15 || DEFAULT_TIMEBLOCK_MINUTES),
  );
  const snappedStart = Math.round(startMinutesRaw / 15) * 15;
  const maxStart = Math.max(0, 1440 - safeDuration);
  const startMin = Math.max(0, Math.min(maxStart, snappedStart));
  const endMin = Math.min(1439, Math.max(startMin + MIN_TIMEBLOCK_MINUTES, startMin + safeDuration));
  return {
    date,
    startTime: minutesToHHmm(startMin),
    endTime: minutesToHHmm(endMin),
  };
}

/** 计算时间块时长（分钟） */
export function timeblockDurationMinutes(tb: TaskTimeblock): number {
  const diff = hhmmToMinutes(tb.endTime) - hhmmToMinutes(tb.startTime);
  return Math.max(MIN_TIMEBLOCK_MINUTES, diff);
}

/** 调整时间块结束时刻（按 15 分钟步进，最短 15 分钟，最晚 23:59） */
export function resizeTaskTimeblock(
  tb: TaskTimeblock,
  nextEndMinutesRaw: number,
): TaskTimeblock {
  const startMin = hhmmToMinutes(tb.startTime);
  const snappedEnd = Math.round(nextEndMinutesRaw / 15) * 15;
  const clampedEnd = Math.max(
    startMin + MIN_TIMEBLOCK_MINUTES,
    Math.min(1439, snappedEnd),
  );
  return {
    date: tb.date,
    startTime: tb.startTime,
    endTime: minutesToHHmm(clampedEnd),
  };
}

/** 格式化时间块区间（如 "14:00–15:00"） */
export function formatTimeblockTimeRange(tb: TaskTimeblock): string {
  return `${tb.startTime}–${tb.endTime}`;
}

/** 计算给定日期所在本地日期的 ISO（用于将 completedAt 转成按完成日期重复的基准日） */
export function timestampToLocalISO(ts: number): string {
  return dateToISO(new Date(ts));
}
