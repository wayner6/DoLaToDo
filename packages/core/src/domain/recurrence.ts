import { createStep, nowMs, uid, type RecurrenceRule, type Task, type TaskReminder } from "./model";
import { addDaysISO, dateToISO, daysBetweenISO, isoToDate, todayISO } from "./dates";
import { isChineseStatutoryWorkday } from "./cnHolidays";
import { getActiveLocale, type Locale } from "../i18n";
import {
  getTaskSpanDays,
  isSpanTask,
  isValidISODate,
  primaryReminderAt,
} from "./schedule";

export const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"];
const EN_WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getWeekdayNames(locale?: Locale): string[] {
  const loc = locale ?? getActiveLocale();
  return loc === "zh-CN" ? WEEKDAY_NAMES : EN_WEEKDAY_NAMES;
}

/** 根据当前实例的日期与规则，返回下一次发生的日期（YYYY-MM-DD）；已结束返回 null */
export function nextOccurrence(currentISO: string, rule: RecurrenceRule): string | null {
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const index = rule.occurrenceIndex ?? 1;
  if (rule.totalOccurrences && index >= rule.totalOccurrences) return null;

  const start = isoToDate(currentISO);
  let next: Date | null = null;

  switch (rule.freq) {
    case "daily": {
      const d = new Date(start);
      d.setDate(d.getDate() + interval);
      next = d;
      break;
    }
    case "weekly": {
      const days = rule.byWeekday && rule.byWeekday.length > 0 ? rule.byWeekday : [start.getDay()];
      const baseWeekStart = new Date(start);
      baseWeekStart.setDate(start.getDate() - start.getDay());
      const limit = Math.min(7 * interval * 53, 3660);
      for (let i = 1; i <= limit; i++) {
        const cand = new Date(start);
        cand.setDate(start.getDate() + i);
        if (!days.includes(cand.getDay())) continue;
        const candWeek = new Date(cand);
        candWeek.setDate(cand.getDate() - cand.getDay());
        const weekDiff = Math.round(
          (candWeek.getTime() - baseWeekStart.getTime()) / (7 * 86400000),
        );
        if (weekDiff % interval !== 0) continue;
        next = cand;
        break;
      }
      break;
    }
    case "monthly": {
      const day = rule.anchorDay ?? start.getDate();
      const target = new Date(start.getFullYear(), start.getMonth() + interval, 1);
      const lastDay = new Date(
        target.getFullYear(),
        target.getMonth() + 1,
        0,
      ).getDate();
      target.setDate(Math.min(day, lastDay));
      next = target;
      break;
    }
    case "yearly": {
      const month = rule.anchorMonth ?? start.getMonth();
      const day = rule.anchorDay ?? start.getDate();
      const target = new Date(start.getFullYear() + interval, month, 1);
      const lastDay = new Date(
        target.getFullYear(),
        target.getMonth() + 1,
        0,
      ).getDate();
      target.setDate(Math.min(day, lastDay));
      next = target;
      break;
    }
    case "cn_workday": {
      let remaining = interval;
      const limit = Math.min(interval * 14 + 366, 3660);
      for (let i = 1; i <= limit; i++) {
        const cand = new Date(start);
        cand.setDate(start.getDate() + i);
        if (isChineseStatutoryWorkday(dateToISO(cand))) {
          remaining -= 1;
          if (remaining === 0) {
            next = cand;
            break;
          }
        }
      }
      break;
    }
  }

  if (!next) return null;
  const nextISO = dateToISO(next);
  if (rule.endDate && nextISO > rule.endDate) return null;
  return nextISO;
}

export interface NextOccurrence {
  date: string;
  /** 是系列中的第几次；跳过的日期也占次数，与 RRULE 的 COUNT 一致 */
  index: number;
}

function findOccurrenceOnOrAfter(
  currentISO: string,
  rule: RecurrenceRule,
  minISO: string,
): NextOccurrence | null {
  let cursor = currentISO;
  let occIndex = rule.occurrenceIndex ?? 1;
  for (let index = 0; index < 10000; index += 1) {
    const next = nextOccurrence(cursor, { ...rule, occurrenceIndex: occIndex });
    if (!next) return null;
    occIndex += 1;
    if (next >= minISO) return { date: next, index: occIndex };
    cursor = next;
  }
  return null;
}

/** 从 currentISO 起按规则向后找第一个 >= minISO 的日期；用于逾期任务的「跳转到当前任务」 */
export function nextOccurrenceOnOrAfter(
  currentISO: string,
  rule: RecurrenceRule,
  minISO: string,
): string | null {
  return findOccurrenceOnOrAfter(currentISO, rule, minISO)?.date ?? null;
}

/** 完成一个重复任务时，生成下一次实例（不修改原任务）；段状任务自动保留时间跨度 */
export function buildNextTask(
  deviceId: string,
  task: Task,
  nextISO: string,
  occurrenceIndex = (task.recurrence?.occurrenceIndex ?? 1) + 1,
): Task {
  const now = nowMs();
  const seriesId = task.seriesId ?? task.id;
  const steps = task.steps
    .filter((s) => !s.deletedAt)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s, i) => createStep(deviceId, s.title, i));

  const span = isSpanTask(task);
  const oldAnchorISO = span ? task.startDate! : (task.dueDate ?? nextISO);
  const spanDays = span ? getTaskSpanDays(task) : 0;
  const nextStartDate = span ? nextISO : undefined;
  const nextDueDate = span ? addDaysISO(nextISO, spanDays) : nextISO;
  const dayDelta = daysBetweenISO(oldAnchorISO, nextISO);

  let nextReminders: TaskReminder[] | undefined;
  if (task.reminders && task.reminders.length > 0) {
    nextReminders = task.reminders.map((r) => {
      if (r.kind !== "absolute") return { ...r };
      const rem = new Date(r.at);
      rem.setDate(rem.getDate() + dayDelta);
      return { kind: "absolute", at: rem.getTime() };
    });
  }

  let reminderAt: number | undefined;
  if (nextReminders && nextReminders.length > 0) {
    reminderAt = primaryReminderAt(
      {
        startDate: nextStartDate,
        startTime: task.startTime,
        dueDate: nextDueDate,
        dueTime: task.dueTime,
        isAllDay: task.isAllDay,
        reminders: nextReminders,
      },
      now,
    );
  } else if (task.reminderAt) {
    const rem = new Date(task.reminderAt);
    const remISO = dateToISO(rem);
    const offset = isValidISODate(oldAnchorISO)
      ? daysBetweenISO(oldAnchorISO, remISO)
      : 0;
    const d = isoToDate(nextISO);
    d.setDate(d.getDate() + offset);
    d.setHours(rem.getHours(), rem.getMinutes(), 0, 0);
    reminderAt = d.getTime();
  }

  return {
    ...task,
    id: uid("task"),
    completed: false,
    completedAt: undefined,
    createdAt: now,
    updatedAt: now,
    updatedBy: deviceId,
    startDate: nextStartDate,
    dueDate: nextDueDate,
    // 专注时段是单次执行的临时排块，新周期不继承旧日期的时间块（避免重复实例堆叠在旧时段）
    timeblock: undefined,
    reminders: nextReminders,
    reminderAt,
    myDay: null,
    steps,
    // 附件沿用同一份文件，避免重复占用空间
    seriesId,
    occurrenceKey: `${seriesId}:${nextISO}`,
    recurrence: task.recurrence
      ? { ...task.recurrence, occurrenceIndex }
      : undefined,
    order: task.order,
    sourceId: undefined,
  };
}

/**
 * 任务完成时应生成的下一次（点状为新 dueDate，段状为新 startDate）；系列已结束返回 null。
 * 默认跳过已经过去的日期，落在完成当天或之后；`catchUp` 为真时只前进一次，逐次补做。
 */
export function nextOccurrenceForTask(
  task: Task,
  completedDateISO = todayISO(),
  catchUp = false,
): NextOccurrence | null {
  if (!task.recurrence) return null;
  const basis = task.recurrence.basis ?? "schedule";
  const anchor =
    basis === "completion"
      ? completedDateISO
      : (task.startDate ?? task.dueDate ?? todayISO());
  // 跨天任务只要还没结束就不算过去
  const earliest = isSpanTask(task)
    ? addDaysISO(completedDateISO, -getTaskSpanDays(task))
    : completedDateISO;
  return findOccurrenceOnOrAfter(anchor, task.recurrence, catchUp ? "" : earliest);
}

/**
 * 改日期后处理每月/每年规则的锚点。
 * 默认视为用户换了日期，锚点跟着新日期走；`keep` 表示只改本次（推迟、程序推算），锚点留在原日期。
 * 日期没变、或 patch 里明确给了锚点时不动，避免 31 日在短月被固定成 28 日。
 */
export function anchorAfterDateChange(
  prev: Task,
  next: Task,
  options: { patchedRule?: RecurrenceRule; keep?: boolean } = {},
): Task {
  const rule = next.recurrence;
  if (!rule || (rule.freq !== "monthly" && rule.freq !== "yearly")) return next;
  if (options.patchedRule?.anchorDay !== undefined) return next;
  const before = prev.startDate ?? prev.dueDate;
  const after = next.startDate ?? next.dueDate;
  if (!after || after === before) return next;
  if (options.keep && (rule.anchorDay !== undefined || !before)) return next;
  const date = isoToDate(options.keep ? before! : after);
  return {
    ...next,
    recurrence: {
      ...rule,
      anchorDay: date.getDate(),
      anchorMonth: rule.freq === "yearly" ? date.getMonth() : undefined,
    },
  };
}

const RRULE_DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

/** 将 RecurrenceRule 序列化为兼容 RFC 5545 的 RRULE 字符串（cn_workday 使用扩展标记） */
export function toRRule(rule: RecurrenceRule): string {
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const parts: string[] = [];
  if (rule.freq === "cn_workday") {
    parts.push("FREQ=DAILY", "X-MHT-FREQ=CN_WORKDAY");
  } else {
    parts.push(`FREQ=${rule.freq.toUpperCase()}`);
  }
  if (interval > 1) parts.push(`INTERVAL=${interval}`);
  if (rule.freq === "weekly" && rule.byWeekday && rule.byWeekday.length > 0) {
    const byDay = rule.byWeekday
      .filter((d) => d >= 0 && d <= 6)
      .map((d) => RRULE_DAYS[d]);
    if (byDay.length > 0) parts.push(`BYDAY=${byDay.join(",")}`);
  }
  if (rule.endDate && isValidISODate(rule.endDate)) {
    parts.push(`UNTIL=${rule.endDate.replace(/-/g, "")}`);
  }
  if (rule.totalOccurrences && rule.totalOccurrences > 0) {
    parts.push(`COUNT=${Math.floor(rule.totalOccurrences)}`);
  }
  if (rule.basis === "completion") {
    parts.push("X-MHT-BASIS=COMPLETION");
  }
  if (rule.anchorDay !== undefined) parts.push(`X-MHT-ANCHOR-DAY=${rule.anchorDay}`);
  if (rule.anchorMonth !== undefined) parts.push(`X-MHT-ANCHOR-MONTH=${rule.anchorMonth + 1}`);
  if (rule.occurrenceIndex !== undefined) parts.push(`X-MHT-INDEX=${rule.occurrenceIndex}`);
  return parts.join(";");
}

/** 从 RFC 5545 RRULE 字符串解析为 RecurrenceRule；无法识别返回 null */
export function fromRRule(raw: string): RecurrenceRule | null {
  const text = raw.trim().replace(/^RRULE:/i, "");
  if (!text) return null;
  const kv = new Map<string, string>();
  for (const part of text.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    kv.set(part.slice(0, idx).toUpperCase(), part.slice(idx + 1).toUpperCase());
  }
  const customFreq = kv.get("X-MHT-FREQ");
  const freqRaw = kv.get("FREQ");
  let freq: RecurrenceRule["freq"] | null = null;
  if (customFreq === "CN_WORKDAY") freq = "cn_workday";
  else if (freqRaw === "DAILY") freq = "daily";
  else if (freqRaw === "WEEKLY") freq = "weekly";
  else if (freqRaw === "MONTHLY") freq = "monthly";
  else if (freqRaw === "YEARLY") freq = "yearly";
  if (!freq) return null;

  const intervalNum = Number(kv.get("INTERVAL") ?? "1");
  const interval = Number.isFinite(intervalNum) && intervalNum >= 1 ? Math.floor(intervalNum) : 1;

  const rule: RecurrenceRule = { freq, interval };
  const byDayRaw = kv.get("BYDAY");
  if (byDayRaw && freq === "weekly") {
    const days = byDayRaw
      .split(",")
      .map((tok) => RRULE_DAYS.indexOf(tok as (typeof RRULE_DAYS)[number]))
      .filter((d) => d >= 0);
    if (days.length > 0) rule.byWeekday = days;
  }
  const untilRaw = kv.get("UNTIL");
  if (untilRaw && /^\d{8}/.test(untilRaw)) {
    const iso = `${untilRaw.slice(0, 4)}-${untilRaw.slice(4, 6)}-${untilRaw.slice(6, 8)}`;
    if (isValidISODate(iso)) rule.endDate = iso;
  }
  const countRaw = kv.get("COUNT");
  if (countRaw) {
    const n = Number(countRaw);
    if (Number.isFinite(n) && n >= 1) rule.totalOccurrences = Math.floor(n);
  }
  if (kv.get("X-MHT-BASIS") === "COMPLETION") {
    rule.basis = "completion";
  }
  const intIn = (key: string, min: number, max: number): number | undefined => {
    const n = Number(kv.get(key) || NaN);
    return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
  };
  const anchorDay = intIn("X-MHT-ANCHOR-DAY", 1, 31);
  if (anchorDay !== undefined) rule.anchorDay = anchorDay;
  const anchorMonth = intIn("X-MHT-ANCHOR-MONTH", 1, 12);
  if (anchorMonth !== undefined) rule.anchorMonth = anchorMonth - 1;
  const index = intIn("X-MHT-INDEX", 0, 1_000_000);
  if (index !== undefined) rule.occurrenceIndex = index;
  return rule;
}

export function describeRecurrence(rule: RecurrenceRule, locale?: Locale): string {
  const loc = locale ?? getActiveLocale();
  const interval = Math.max(1, rule.interval || 1);
  const isWorkdays =
    rule.freq === "weekly" &&
    interval === 1 &&
    rule.byWeekday?.length === 5 &&
    [1, 2, 3, 4, 5].every((day) => rule.byWeekday!.includes(day));

  if (loc === "zh-CN") {
    if (rule.freq === "cn_workday") {
      return interval === 1 ? "法定工作日" : `每 ${interval} 个法定工作日`;
    }
    if (isWorkdays) return "工作日";
    const unit =
      rule.freq === "daily"
        ? "天"
        : rule.freq === "weekly"
          ? "周"
          : rule.freq === "monthly"
            ? "个月"
            : "年";
    const every = interval === 1 ? `每${unit}` : `每 ${interval} ${unit}`;
    if (rule.freq === "weekly" && rule.byWeekday?.length) {
      const days = rule.byWeekday.map((d) => `周${WEEKDAY_NAMES[d]}`).join("、");
      return `${every} ${days}`;
    }
    return every;
  }

  if (rule.freq === "cn_workday") {
    return interval === 1 ? "CN workdays" : `Every ${interval} CN workdays`;
  }
  if (isWorkdays) return "Weekdays";
  const singular =
    rule.freq === "daily"
      ? "Daily"
      : rule.freq === "weekly"
        ? "Weekly"
        : rule.freq === "monthly"
          ? "Monthly"
          : "Yearly";
  const pluralUnit =
    rule.freq === "daily"
      ? "days"
      : rule.freq === "weekly"
        ? "weeks"
        : rule.freq === "monthly"
          ? "months"
          : "years";
  const every = interval === 1 ? singular : `Every ${interval} ${pluralUnit}`;
  if (rule.freq === "weekly" && rule.byWeekday?.length) {
    const days = rule.byWeekday.map((d) => EN_WEEKDAY_NAMES[d]).join(", ");
    return `${every} on ${days}`;
  }
  return every;
}
