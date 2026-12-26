import { daysBetweenISO } from "./dates";
import type { Task, TaskReminder } from "./model";
import { diffDateTimeMinutes, isValidHHmm, isValidISODate, sanitizeTaskTimeblock } from "./schedule";

/** v0.8.1 及以前的“日程”：不能勾选，用 startDate/startTime 到 dueDate/dueTime 表示起止 */
type LegacyTask = Omit<Task, "kind"> & { kind?: string; startDate?: string; startTime?: string };

/** 在这之前就结束的日程视为已完成，否则升级后会全部变成逾期待办。用固定日期，各设备转换结果才一致 */
const EVENTS_RETIRED_ON = "2026-12-26";

/** 读入旧数据时的转换：日程变成待办，去掉已取消的“我的一天”标记 */
export function convertLegacyTask(task: Task): Task {
  if (!("myDay" in task)) return convertLegacyEvent(task);
  const { myDay: _removed, ...rest } = task as Task & { myDay?: unknown };
  return convertLegacyEvent(rest);
}

/**
 * 把旧日程转成待办。结果只取决于输入，也不改 updatedAt：
 * 每台设备各自转换后内容相同，不会来回上传。
 */
function convertLegacyEvent(task: Task): Task {
  const { startDate, startTime, ...rest } = task as LegacyTask;
  if (rest.kind !== "event" && !startDate && !startTime) return task;
  const start = isValidISODate(startDate) ? startDate : rest.dueDate;
  // 日程从来不能重复，旧版读取时也会丢掉这条规则
  const base: Task = { ...rest, kind: "todo", recurrence: rest.kind === "event" ? undefined : rest.recurrence };
  if ((rest.kind !== "event" && !isValidISODate(startDate)) || !isValidISODate(start)) return base;

  const end = isValidISODate(rest.dueDate) && rest.dueDate > start ? rest.dueDate : start;
  const allDay = rest.isAllDay ?? (!isValidHHmm(startTime) && !isValidHHmm(rest.dueTime));
  const from = isValidHHmm(startTime) ? startTime : "09:00";
  const to = isValidHHmm(rest.dueTime) ? rest.dueTime : "10:00";
  const ended = end < EVENTS_RETIRED_ON;
  const done = ended
    ? { completed: true, completedAt: Date.parse(`${end}T12:00:00Z`) }
    : { completed: false, completedAt: undefined };

  if (end === start) {
    // 提醒原来以开始时间为准，截止时间取开始时间，提醒时刻就不变
    return {
      ...base,
      ...done,
      dueDate: start,
      dueTime: allDay ? undefined : from,
      isAllDay: allDay,
      timeblock: allDay
        ? undefined
        : sanitizeTaskTimeblock({ date: start, startTime: from, endTime: to }),
    };
  }

  // 跨天日程：截止日期取最后一天，原来的起止写进备注，相对提醒按跨度前移
  const span = daysBetweenISO(start, end);
  const minutes = allDay ? span * 1440 : diffDateTimeMinutes(start, from, end, to);
  const range = allDay ? `${start} – ${end}` : `${start} ${from} – ${end} ${to}`;
  return {
    ...base,
    ...done,
    dueDate: end,
    dueTime: allDay ? undefined : to,
    isAllDay: allDay,
    timeblock: undefined,
    notes: rest.notes?.trim() ? `${range}\n\n${rest.notes}` : range,
    reminders: rest.reminders?.map((r): TaskReminder => {
      if (r.kind === "offset") return { ...r, minutes: r.minutes - minutes };
      return r.kind === "dayOffset" ? { ...r, days: r.days - span } : r;
    }),
  };
}
