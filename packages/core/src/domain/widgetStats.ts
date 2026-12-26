import { addDaysISO, dateToISO } from "./dates";
import type { Task } from "./model";

export interface WidgetDayCompletion {
  iso: string;
  count: number;
}

export interface WidgetCompletionStats {
  /** 从最早到最近，长度 = days */
  days: WidgetDayCompletion[];
  total: number;
  today: number;
  /** 日均完成数（保留 1 位小数） */
  average: number;
  /** 完成数最多的一天；并列取最近的一天 */
  best: WidgetDayCompletion | null;
}

/**
 * 桌面小组件「近 N 天完成统计」：按本地日期聚合 `completedAt`。
 * 纯函数，便于单测与跨端复用（PC 小组件 / 移动端快照）。
 */
export function buildCompletionStats(
  tasks: readonly Task[],
  now: Date = new Date(),
  days = 30,
): WidgetCompletionStats {
  const span = Math.max(1, Math.floor(days));
  const endISO = dateToISO(now);
  const startISO = addDaysISO(endISO, -(span - 1));
  const counts = new Map<string, number>();

  for (const task of tasks) {
    if (task.deletedAt || !task.completedAt) continue;
    const iso = dateToISO(new Date(task.completedAt));
    if (iso < startISO || iso > endISO) continue;
    counts.set(iso, (counts.get(iso) ?? 0) + 1);
  }

  const list: WidgetDayCompletion[] = [];
  let total = 0;
  for (let i = 0; i < span; i += 1) {
    const iso = addDaysISO(startISO, i);
    const count = counts.get(iso) ?? 0;
    total += count;
    list.push({ iso, count });
  }

  let best: WidgetDayCompletion | null = null;
  for (const day of list) {
    if (day.count > 0 && (!best || day.count >= best.count)) best = day;
  }

  return {
    days: list,
    total,
    today: counts.get(endISO) ?? 0,
    average: Math.round((total / span) * 10) / 10,
    best,
  };
}

export interface WidgetTimelineBuckets {
  /** 有具体时间的任务，按 dueTime 升序 */
  timed: Task[];
  /** 未设置时间的任务，按手动顺序 */
  allDay: Task[];
}

/** 今日时间轴分桶：有时间按开始/截止时间排序，全天或无时间归入「全天」 */
export function buildTimelineBuckets(tasks: readonly Task[]): WidgetTimelineBuckets {
  const timed: Task[] = [];
  const allDay: Task[] = [];
  for (const task of tasks) {
    const time = task.isAllDay ? undefined : task.dueTime;
    if (time) timed.push(task);
    else allDay.push(task);
  }
  timed.sort(
    (a, b) =>
      (a.dueTime ?? "").localeCompare(b.dueTime ?? "") ||
      a.order - b.order,
  );
  allDay.sort((a, b) => a.order - b.order);
  return { timed, allDay };
}
