import { addDaysISO, dateToISO, daysBetweenISO, isoToDate, todayISO } from "./dates";
import { activeTasks, type DB, type Task, type WeekStartDay } from "./model";
import { getActiveLocale, type Locale } from "../i18n";
import {
  hasTaskTimeblock,
  hhmmToMinutes,
  isTaskAllDay,
  isValidHHmm,
  isValidISODate,
  sanitizeTaskTimeblock,
} from "./schedule";

const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface CalendarDayCell {
  iso: string;
  year: number;
  month: number; // 0-11
  day: number;
  inMonth: boolean;
}

/** 日历中任务的生效起始日期：有时间块的取计划日期，否则取截止/提醒日期 */
export function taskCalendarDate(task: Task): string | undefined {
  const tb = sanitizeTaskTimeblock(task.timeblock);
  if (tb) return tb.date;
  if (isValidISODate(task.dueDate)) return task.dueDate;
  if (task.reminderAt != null) return dateToISO(new Date(task.reminderAt));
  return undefined;
}

/** 日历中任务的起止日期区间（单日任务 start === end） */
export function taskCalendarRange(
  task: Task,
): { start: string; end: string } | null {
  const tb = sanitizeTaskTimeblock(task.timeblock);
  if (tb) return { start: tb.date, end: tb.date };
  if (isValidISODate(task.dueDate)) {
    return { start: task.dueDate, end: task.dueDate };
  }
  if (task.reminderAt != null) {
    const d = dateToISO(new Date(task.reminderAt));
    return { start: d, end: d };
  }
  return null;
}

/** 生成某个月的完整日历网格（按周起始日对齐，35 或 42 格） */
export function calendarMonthGrid(
  year: number,
  monthZeroBased: number,
  weekStartsOn: WeekStartDay,
): CalendarDayCell[] {
  const first = new Date(year, monthZeroBased, 1);
  const offset = (first.getDay() - weekStartsOn + 7) % 7;
  const daysInMonth = new Date(year, monthZeroBased + 1, 0).getDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, monthZeroBased, 1 - offset + i);
    cells.push({
      iso: dateToISO(d),
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      inMonth: d.getFullYear() === year && d.getMonth() === monthZeroBased,
    });
  }
  return cells;
}

/** 生成包含 anchorISO 的完整 7 天周视图序列（按周起始日对齐） */
export function calendarWeekDays(
  anchorISO: string,
  weekStartsOn: WeekStartDay,
): CalendarDayCell[] {
  const anchor = isoToDate(anchorISO);
  const offset = (anchor.getDay() - weekStartsOn + 7) % 7;
  const weekStartISO = addDaysISO(anchorISO, -offset);
  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < 7; i++) {
    const iso = addDaysISO(weekStartISO, i);
    const d = isoToDate(iso);
    cells.push({
      iso,
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      inMonth: true,
    });
  }
  return cells;
}

function compareCalendarTasks(a: Task, b: Task): number {
  if (a.completed !== b.completed) return a.completed ? 1 : -1;
  const aTb = sanitizeTaskTimeblock(a.timeblock);
  const bTb = sanitizeTaskTimeblock(b.timeblock);
  const aAllDay = !aTb && isTaskAllDay(a);
  const bAllDay = !bTb && isTaskAllDay(b);
  const aTime = aTb
    ? aTb.startTime
    : aAllDay
      ? undefined
      : a.dueTime;
  const bTime = bTb
    ? bTb.startTime
    : bAllDay
      ? undefined
      : b.dueTime;
  if (aTime && bTime && aTime !== bTime) {
    return aTime.localeCompare(bTime);
  }
  if (aTime && !bTime) return -1;
  if (!aTime && bTime) return 1;
  if (a.importance !== b.importance) {
    return a.importance === "high" ? -1 : 1;
  }
  return a.order - b.order;
}

/** 按日期聚合有排期任务（支持按清单 ID 集合过滤） */
export function groupTasksByCalendarDate(
  db: DB,
  options?: {
    includeCompleted?: boolean;
    listIds?: readonly string[] | ReadonlySet<string>;
  },
): Map<string, Task[]> {
  const includeCompleted = options?.includeCompleted ?? true;
  const listFilter =
    options?.listIds === undefined
      ? null
      : options.listIds instanceof Set
        ? options.listIds
        : new Set(options.listIds);
  const map = new Map<string, Task[]>();
  for (const task of activeTasks(db)) {
    if (listFilter && !listFilter.has(task.listId)) continue;
    if (!includeCompleted && task.completed) continue;
    const date = taskCalendarDate(task);
    if (!date) continue;
    const list = map.get(date);
    if (list) list.push(task);
    else map.set(date, [task]);
  }
  for (const list of map.values()) {
    list.sort(compareCalendarTasks);
  }
  return map;
}

export interface CalendarSpanSegment {
  task: Task;
  lane: number;
  startCol: number; // 0..6
  spanCols: number; // 1..7
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * 为 7 天周行计算跨天/全天横幅条的不重叠泳道布局（供月视图每行和周视图顶部全天区复用）。
 * 调用方可传入已过滤好的跨天任务或全天任务集合。
 */
export function buildWeekSpanLanes(
  tasks: readonly Task[],
  weekDates: readonly string[],
): CalendarSpanSegment[] {
  if (weekDates.length === 0) return [];
  const weekStart = weekDates[0];
  const weekEnd = weekDates[weekDates.length - 1];
  const colCount = weekDates.length;

  interface Candidate {
    task: Task;
    startCol: number;
    endCol: number;
    continuesBefore: boolean;
    continuesAfter: boolean;
  }

  const candidates: Candidate[] = [];
  for (const task of tasks) {
    const range = taskCalendarRange(task);
    if (!range) continue;
    if (range.end < weekStart || range.start > weekEnd) continue;
    const clampedStart = range.start < weekStart ? weekStart : range.start;
    const clampedEnd = range.end > weekEnd ? weekEnd : range.end;
    const startCol = Math.max(0, Math.min(colCount - 1, daysBetweenISO(weekStart, clampedStart)));
    const endCol = Math.max(startCol, Math.min(colCount - 1, daysBetweenISO(weekStart, clampedEnd)));
    candidates.push({
      task,
      startCol,
      endCol,
      continuesBefore: range.start < weekStart,
      continuesAfter: range.end > weekEnd,
    });
  }

  candidates.sort((a, b) => {
    if (a.startCol !== b.startCol) return a.startCol - b.startCol;
    const lenDiff = b.endCol - b.startCol - (a.endCol - a.startCol);
    if (lenDiff !== 0) return lenDiff;
    return compareCalendarTasks(a.task, b.task);
  });

  // laneEnd[lane] 记录该泳道已占用的最大列索引
  const laneEnds: number[] = [];
  const segments: CalendarSpanSegment[] = [];

  for (const cand of candidates) {
    let assignedLane = -1;
    for (let lane = 0; lane < laneEnds.length; lane += 1) {
      if (laneEnds[lane] < cand.startCol) {
        assignedLane = lane;
        laneEnds[lane] = cand.endCol;
        break;
      }
    }
    if (assignedLane === -1) {
      assignedLane = laneEnds.length;
      laneEnds.push(cand.endCol);
    }
    segments.push({
      task: cand.task,
      lane: assignedLane,
      startCol: cand.startCol,
      spanCols: cand.endCol - cand.startCol + 1,
      continuesBefore: cand.continuesBefore,
      continuesAfter: cand.continuesAfter,
    });
  }

  return segments;
}

export interface CalendarTimeBlock {
  task: Task;
  startMinutes: number; // 0..1439
  endMinutes: number;   // > startMinutes, <= 1440
  column: number;       // 0..totalColumns-1
  totalColumns: number;
  /** 是否来源于待办的独立时间块（Timeblock） */
  isTimeblock: boolean;
}

/**
 * 将周视图可见任务互斥拆分为：
 * - `allDayOrMulti`：没有时间的待办（展示在顶部全天区）
 * - `singleDayTimed`：有时间或已排时间块的待办（展示在下方小时时间轴）
 */
export function partitionWeekCalendarTasks(tasks: readonly Task[]): {
  allDayOrMulti: Task[];
  singleDayTimed: Task[];
} {
  const allDayOrMulti: Task[] = [];
  const singleDayTimed: Task[] = [];
  for (const task of tasks) {
    if (hasTaskTimeblock(task)) {
      singleDayTimed.push(task);
      continue;
    }
    if (isTaskAllDay(task)) {
      allDayOrMulti.push(task);
    } else {
      singleDayTimed.push(task);
    }
  }
  return { allDayOrMulti, singleDayTimed };
}

/** 为单日非全天任务（含待办 Timeblock）计算小时时间块坐标与并排重叠列排布 */
export function buildDayTimeBlocks(
  tasks: readonly Task[],
  dateISO: string,
): CalendarTimeBlock[] {
  interface RawBlock {
    task: Task;
    startMinutes: number;
    endMinutes: number;
    isTimeblock: boolean;
  }

  const raw: RawBlock[] = [];
  for (const task of tasks) {
    const tb = sanitizeTaskTimeblock(task.timeblock);
    if (tb) {
      if (tb.date !== dateISO) continue;
      const startMin = hhmmToMinutes(tb.startTime);
      const endMin = Math.max(startMin + 15, hhmmToMinutes(tb.endTime));
      raw.push({
        task,
        startMinutes: startMin,
        endMinutes: Math.min(1440, endMin),
        isTimeblock: true,
      });
      continue;
    }
    if (isTaskAllDay(task)) continue;
    if (taskCalendarDate(task) !== dateISO || !isValidHHmm(task.dueTime)) continue;
    const startMin = hhmmToMinutes(task.dueTime);
    const endMin = Math.min(1440, startMin + 30);
    raw.push({
      task,
      startMinutes: startMin,
      endMinutes: Math.max(startMin + 15, endMin),
      isTimeblock: false,
    });
  }

  if (raw.length === 0) return [];
  raw.sort(
    (a, b) =>
      a.startMinutes - b.startMinutes ||
      b.endMinutes - a.endMinutes ||
      a.task.order - b.task.order,
  );

  // 将互相重叠的块分组为 cluster，每组内做贪心分列
  const result: CalendarTimeBlock[] = [];
  let cluster: RawBlock[] = [];
  let clusterMaxEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colEnds: number[] = [];
    const placed: { raw: RawBlock; col: number }[] = [];
    for (const item of cluster) {
      let col = colEnds.findIndex((end) => end <= item.startMinutes);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMinutes);
      } else {
        colEnds[col] = item.endMinutes;
      }
      placed.push({ raw: item, col });
    }
    const totalColumns = Math.max(1, colEnds.length);
    for (const p of placed) {
      result.push({
        task: p.raw.task,
        startMinutes: p.raw.startMinutes,
        endMinutes: p.raw.endMinutes,
        column: p.col,
        totalColumns,
        isTimeblock: p.raw.isTimeblock,
      });
    }
    cluster = [];
    clusterMaxEnd = -1;
  };

  for (const item of raw) {
    if (cluster.length > 0 && item.startMinutes >= clusterMaxEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterMaxEnd = Math.max(clusterMaxEnd, item.endMinutes);
  }
  flushCluster();

  return result;
}

/** 格式化日历周视图顶部日期范围：`2026年12月7日 – 12月13日` / `Dec 7 – 13, 2026` */
export function formatCalendarWeekRange(
  start: Date,
  end: Date,
  locale?: Locale,
): string {
  const loc = locale ?? getActiveLocale();
  const sy = start.getFullYear();
  const sm = start.getMonth();
  const sd = start.getDate();
  const ey = end.getFullYear();
  const em = end.getMonth();
  const ed = end.getDate();

  if (loc === "zh-CN") {
    if (sy !== ey) {
      return `${sy}年${sm + 1}月${sd}日 – ${ey}年${em + 1}月${ed}日`;
    }
    return `${sy}年${sm + 1}月${sd}日 – ${em + 1}月${ed}日`;
  }

  if (sy !== ey) {
    return `${EN_MONTHS_SHORT[sm]} ${sd}, ${sy} – ${EN_MONTHS_SHORT[em]} ${ed}, ${ey}`;
  }
  if (sm === em) {
    return `${EN_MONTHS_SHORT[sm]} ${sd} – ${ed}, ${sy}`;
  }
  return `${EN_MONTHS_SHORT[sm]} ${sd} – ${EN_MONTHS_SHORT[em]} ${ed}, ${sy}`;
}

export interface CalendarAgendaSection {
  /** 分组日期 YYYY-MM-DD */
  date: string;
  isToday: boolean;
  isTomorrow: boolean;
  isPast: boolean;
  tasks: Task[];
}

/**
 * 将日历上的待办按日期聚合成连续议程列表（供桌面端与移动端日历「列表」模式共享）。
 * 返回拆分好的 `upcoming`（含今天，日期升序）与 `past`（今天之前，日期降序，便于折叠展示）。
 */
export function buildCalendarAgendaSections(
  tasks: readonly Task[],
  today = todayISO(),
): {
  upcoming: CalendarAgendaSection[];
  past: CalendarAgendaSection[];
  upcomingCount: number;
  pastCount: number;
} {
  const tomorrow = addDaysISO(today, 1);
  const byDate = new Map<string, Task[]>();

  for (const task of tasks) {
    const date = taskCalendarDate(task);
    if (!date) continue;
    const bucket = byDate.get(date);
    if (bucket) bucket.push(task);
    else byDate.set(date, [task]);
  }

  const upcoming: CalendarAgendaSection[] = [];
  const past: CalendarAgendaSection[] = [];
  let upcomingCount = 0;
  let pastCount = 0;

  for (const [date, items] of byDate.entries()) {
    items.sort(compareCalendarTasks);
    const section: CalendarAgendaSection = {
      date,
      isToday: date === today,
      isTomorrow: date === tomorrow,
      isPast: date < today,
      tasks: items,
    };
    if (date < today) {
      past.push(section);
      pastCount += items.length;
    } else {
      upcoming.push(section);
      upcomingCount += items.length;
    }
  }

  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  past.sort((a, b) => b.date.localeCompare(a.date));

  return { upcoming, past, upcomingCount, pastCount };
}
