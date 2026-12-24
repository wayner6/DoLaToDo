import { matchesQuery } from "./search";
import { getActiveLocale, t, type Locale } from "../i18n";
import {
  activeGroups,
  activeLists,
  activeTasks,
  displayListName,
  taskById,
  taskPriority,
  trashedTasks,
  type DB,
  type Settings,
  type SmartViewId,
  type SortKey,
  type Task,
  type TaskGroup,
  type TaskList,
  type ToggleableSmartViewId,
} from "./model";
import {
  addDaysISO,
  dateToISO,
  isoToDate,
  todayISO,
  tomorrowISO,
} from "./dates";
import {
  isEventTask,
  isTaskActiveOnDate,
  isTaskAllDay,
  isTaskOverdueOnDate,
  isValidISODate,
} from "./schedule";

export type View =
  | { type: "smart"; id: SmartViewId }
  | { type: "list"; id: string };

/** 排序选项，顺序与 To Do 一致 */
export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "importance", label: "重要" },
  { key: "due", label: "截止日期" },
  { key: "added", label: "已添加" },
  { key: "alpha", label: "字母顺序" },
  { key: "manual", label: "我的顺序" },
];

export function getSortOptions(locale?: Locale): { key: SortKey; label: string }[] {
  return [
    { key: "importance", label: t("sort.importance", undefined, locale) },
    { key: "due", label: t("sort.due", undefined, locale) },
    { key: "added", label: t("sort.added", undefined, locale) },
    { key: "alpha", label: t("sort.alpha", undefined, locale) },
    { key: "manual", label: t("sort.manual", undefined, locale) },
  ];
}

/** 视图在 settings.sortBy 中的键 */
export function viewKey(view: View): string {
  return `${view.type}:${view.id}`;
}

const RESTORABLE_SMART_VIEWS: readonly SmartViewId[] = [
  "important",
  "calendar",
  "all",
  "tags",
  "completed",
  "trash",
];

/** 启动时进入的页面。已移除的「我的一天 / 明天 / 计划内」、已删除的列表都回到待办页。 */
export function resolveStartupView(db: DB): View {
  const { startupView, lastViewKey } = db.settings;
  const key = startupView === "last" ? (lastViewKey ?? "") : `smart:${startupView ?? "all"}`;
  if (key.startsWith("list:")) {
    const id = key.slice(5);
    if (db.lists.some((l) => l.id === id && !l.deletedAt)) return { type: "list", id };
  }
  const smartId = RESTORABLE_SMART_VIEWS.find((id) => key === `smart:${id}`);
  return { type: "smart", id: smartId ?? "all" };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function reminderDateTime(task: Task): { date: string; time: string } | null {
  let ts: number | undefined =
    typeof task.reminderAt === "number" && Number.isFinite(task.reminderAt)
      ? task.reminderAt
      : undefined;
  if (Array.isArray(task.reminders)) {
    for (const r of task.reminders) {
      if (r.kind === "absolute" && typeof r.at === "number" && Number.isFinite(r.at)) {
        if (ts === undefined || r.at < ts) ts = r.at;
      }
    }
  }
  if (ts === undefined) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: dateToISO(d),
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  };
}

/** 统一提取用于「按时间排序」的日期与时间：截止/日程日期与提醒日期一视同仁，都设时取更早者 */
function effectiveSortDateTime(task: Task): { date: string; time: string } {
  const schedDate = task.startDate ?? task.dueDate;
  const sched = schedDate
    ? {
        date: schedDate,
        time: isTaskAllDay(task)
          ? "99:99"
          : (task.startTime ?? task.dueTime ?? "99:99"),
      }
    : null;
  const rem = reminderDateTime(task);

  if (sched && rem) {
    if (rem.date < sched.date) return rem;
    if (rem.date > sched.date) return sched;
    return rem.time < sched.time ? rem : sched;
  }
  return sched ?? rem ?? { date: "9999-99-99", time: "99:99" };
}

/** 比较排期/提醒日期：升序，无日期视为最大值 */
function compareDueDate(a: Task, b: Task): number {
  const dtA = effectiveSortDateTime(a);
  const dtB = effectiveSortDateTime(b);
  if (dtA.date !== dtB.date) return dtA.date < dtB.date ? -1 : 1;
  if (dtA.time !== dtB.time) return dtA.time < dtB.time ? -1 : 1;
  return 0;
}

/** 稳定排序：相同比较结果保持 tasksForView 的原始顺序 */
export function sortTasks(tasks: Task[], sort: SortKey): Task[] {
  if (sort === "manual" || tasks.length < 2) return tasks.slice();
  const indexed = tasks.map((task, index) => ({ task, index }));
  indexed.sort((a, b) => {
    const diff = compareBySort(a.task, b.task, sort);
    return diff !== 0 ? diff : a.index - b.index;
  });
  return indexed.map((item) => item.task);
}

function compareBySort(a: Task, b: Task, sort: SortKey): number {
  switch (sort) {
    case "importance": {
      return taskPriority(b) - taskPriority(a);
    }
    case "due": {
      const dtA = effectiveSortDateTime(a);
      const dtB = effectiveSortDateTime(b);
      if (dtA.date !== dtB.date) return dtA.date < dtB.date ? -1 : 1;
      if (dtA.time !== dtB.time) return dtA.time < dtB.time ? -1 : 1;
      return 0;
    }
    case "added":
      return a.createdAt - b.createdAt;
    case "alpha":
      return a.title.localeCompare(b.title, getActiveLocale(), {
        sensitivity: "base",
        numeric: true,
      });
    case "manual":
    default:
      return 0;
  }
}

export interface MyDayOptions {
  includeDueToday?: boolean;
  includeOverdue?: boolean;
}

export function myDayOptionsFromSettings(
  settings: Pick<Settings, "showDueTodayInMyDay" | "showOverdueInMyDay">,
): MyDayOptions {
  return {
    includeDueToday: settings.showDueTodayInMyDay ?? true,
    includeOverdue: settings.showOverdueInMyDay ?? false,
  };
}

/** 判断任务是否属于「我的一天」：日程仅在当天生效时显示；待办支持手动加入、今日到期或未完成已逾期 */
export function isTaskInMyDay(
  task: Task,
  today = todayISO(),
  options: boolean | MyDayOptions = true,
): boolean {
  if (isEventTask(task)) return isTaskActiveOnDate(task, today);
  const includeDueToday =
    typeof options === "boolean" ? options : (options.includeDueToday ?? true);
  const includeOverdue =
    typeof options === "boolean" ? false : (options.includeOverdue ?? false);
  if (task.myDay === today) return true;
  if (includeDueToday && isTaskActiveOnDate(task, today)) return true;
  if (
    includeOverdue &&
    !task.completed &&
    Boolean(task.dueDate && task.dueDate < today)
  ) {
    return true;
  }
  return false;
}

/** 判断任务是否属于「明天」规划视图：日程仅在明天生效时显示；待办支持手动加入或明天到期 */
export function isTaskInTomorrow(
  task: Task,
  tomorrow = tomorrowISO(),
  includeDueTomorrow = true,
): boolean {
  if (isEventTask(task)) return isTaskActiveOnDate(task, tomorrow);
  return task.myDay === tomorrow || (includeDueTomorrow && isTaskActiveOnDate(task, tomorrow));
}

/** 返回满足顺延条件的历史未完成 My Day 任务（支持跨周末/休假 + 水位线保护） */
export function eligibleMyDayRolloverTasks(
  db: DB,
  today = todayISO(),
): Task[] {
  const mode = db.settings.myDayRollover ?? "off";
  if (mode === "off") return [];
  const watermark = db.settings.myDayRolloverWatermark;
  if (watermark && watermark >= today) return [];
  const myDayOpts = myDayOptionsFromSettings(db.settings);
  return activeTasks(db)
    .filter(
      (t) =>
        !isEventTask(t) &&
        !t.completed &&
        Boolean(t.myDay) &&
        t.myDay! < today &&
        (!watermark || t.myDay! >= watermark) &&
        !isTaskInMyDay(t, today, myDayOpts),
    )
    .sort((a, b) => a.order - b.order);
}

/** 侧栏智能列表是否显示（兼顾逐项开关与“自动隐藏空列表”，当前激活视图保持可见） */
export function isSmartViewVisible(
  db: DB,
  id: ToggleableSmartViewId,
  counts: Record<SmartViewId, number>,
  activeView?: View,
): boolean {
  if (db.settings.smartListVisibility?.[id] === false) return false;
  if (db.settings.autoHideEmptySmartLists && (counts[id] ?? 0) === 0) {
    if (activeView?.type === "smart" && activeView.id === id) return true;
    return false;
  }
  return true;
}

export function tasksForView(db: DB, view: View): Task[] {
  const all = activeTasks(db);
  if (view.type === "list") {
    return all
      .filter((t) => !isEventTask(t) && t.listId === view.id && !t.completed)
      .sort((a, b) => a.order - b.order);
  }
  switch (view.id) {
    case "myday": {
      const today = todayISO();
      const myDayOpts = myDayOptionsFromSettings(db.settings);
      return all
        .filter((t) => !t.completed && isTaskInMyDay(t, today, myDayOpts))
        .sort((a, b) => a.order - b.order);
    }
    case "tomorrow": {
      const tomorrow = tomorrowISO();
      const includeDueTomorrow = db.settings.showDueTodayInMyDay ?? true;
      return all
        .filter((t) => !t.completed && isTaskInTomorrow(t, tomorrow, includeDueTomorrow))
        .sort((a, b) => a.order - b.order);
    }
    case "important":
      return all
        .filter((t) => !isEventTask(t) && !t.completed && taskPriority(t) > 0)
        .sort(
          (a, b) =>
            taskPriority(b) - taskPriority(a) || a.order - b.order,
        );
    case "planned":
      return all
        .filter(
          (t) =>
            !isEventTask(t) &&
            !t.completed &&
            (t.dueDate || t.reminderAt || (t.reminders?.length ?? 0) > 0),
        )
        .sort((a, b) => compareDueDate(a, b) || a.order - b.order);
    case "calendar":
      return all
        .filter(
          (t) =>
            isEventTask(t) ||
            (!t.completed &&
              (t.startDate || t.dueDate || t.reminderAt || (t.reminders?.length ?? 0) > 0)),
        )
        .sort((a, b) => compareDueDate(a, b) || a.order - b.order);
    case "completed":
      return all
        .filter((t) => !isEventTask(t) && t.completed)
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    case "tags":
      return all
        .filter((t) => !isEventTask(t) && !t.completed && (t.tags?.length ?? 0) > 0)
        .sort((a, b) => a.order - b.order);
    case "trash":
      return trashedTasks(db);
    case "all":
    default:
      return all
        .filter((t) => !isEventTask(t) && !t.completed)
        .sort((a, b) => a.order - b.order);
  }
}

export function searchTasks(tasks: Task[], query: string): Task[] {
  if (!query.trim()) return tasks;
  return tasks.filter((t) => matchesQuery(t, query));
}

export interface SearchGroups {
  open: Task[];
  completed: Task[];
  events: Task[];
}

/** 跨列表搜索未删除的任务；未完成按日期（无日期在后），已完成按完成时间倒序，日程未结束的在前 */
export function globalSearch(db: DB, query: string, today = todayISO()): SearchGroups {
  const groups: SearchGroups = { open: [], completed: [], events: [] };
  if (!query.trim()) return groups;
  for (const task of activeTasks(db)) {
    if (!matchesQuery(task, query)) continue;
    if (isEventTask(task)) groups.events.push(task);
    else if (task.completed) groups.completed.push(task);
    else groups.open.push(task);
  }
  const start = (task: Task) => task.startDate ?? task.dueDate ?? "9999";
  const end = (task: Task) => task.dueDate ?? task.startDate ?? "9999";
  groups.open.sort(
    (a, b) =>
      (end(a) < end(b) ? -1 : end(a) > end(b) ? 1 : 0) || b.updatedAt - a.updatedAt,
  );
  groups.completed.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  groups.events.sort((a, b) => {
    const endedA = end(a) < today;
    if (endedA !== end(b) < today) return endedA ? 1 : -1;
    const order = start(a) < start(b) ? -1 : start(a) > start(b) ? 1 : 0;
    return endedA ? -order : order;
  });
  return groups;
}

/**
 * 判断视图是否支持「待办 | 日程」并排切换：
 * - 自定义清单与默认「任务」清单、`smart:important`、`smart:planned`、`smart:all`、`smart:completed` 均支持；
 * - 「我的一天 / 明天」已内置对称「今日日程 / 今日任务」分组与今天/明天切换；
 * - 「日历」本身是时间看板，底部快捷添加已提供「待办 | 日程」切换。
 */
export function viewSupportsKindSwitch(view: View): boolean {
  if (view.type === "list") return true;
  return (
    view.id === "important" ||
    view.id === "planned" ||
    view.id === "all" ||
    view.id === "completed"
  );
}

/** 返回指定视图下可见的日程（`kind === "event"`）；「计划内」返回未结束日程，「已完成」返回已过去日程（按结束日降序） */
export function eventsForView(
  db: DB,
  view: View,
  today = todayISO(),
): Task[] {
  if (!viewSupportsKindSwitch(view)) return [];
  const allEvents = activeTasks(db).filter(isEventTask);
  let filtered: Task[];
  if (view.type === "list") {
    filtered = allEvents.filter((t) => t.listId === view.id);
  } else if (view.id === "important") {
    filtered = allEvents.filter((t) => t.importance === "high");
  } else if (view.id === "planned") {
    filtered = allEvents.filter((t) => {
      const endDate = t.dueDate ?? t.startDate;
      return Boolean(endDate && endDate >= today);
    });
  } else if (view.id === "completed") {
    filtered = allEvents.filter((t) => {
      const endDate = t.dueDate ?? t.startDate;
      return Boolean(endDate && endDate < today);
    });
    return filtered.sort((a, b) => {
      const endA = a.dueDate ?? a.startDate ?? "";
      const endB = b.dueDate ?? b.startDate ?? "";
      if (endA !== endB) return endB.localeCompare(endA);
      const startA = a.startDate ?? "";
      const startB = b.startDate ?? "";
      if (startA !== startB) return startB.localeCompare(startA);
      const timeA = isTaskAllDay(a) ? "99:99" : (a.startTime ?? a.dueTime ?? "99:99");
      const timeB = isTaskAllDay(b) ? "99:99" : (b.startTime ?? b.dueTime ?? "99:99");
      if (timeA !== timeB) return timeA < timeB ? -1 : 1;
      return a.order - b.order;
    });
  } else {
    filtered = allEvents;
  }
  return filtered.sort((a, b) => {
    const byDate = compareDueDate(a, b);
    if (byDate !== 0) return byDate;
    const timeA = isTaskAllDay(a) ? "99:99" : (a.startTime ?? a.dueTime ?? "99:99");
    const timeB = isTaskAllDay(b) ? "99:99" : (b.startTime ?? b.dueTime ?? "99:99");
    if (timeA !== timeB) return timeA < timeB ? -1 : 1;
    return a.order - b.order;
  });
}

/** 视图内的任务分组（计划内日期桶 / 全部与已完成按列表分组） */
export interface TaskSection {
  /** list:<id> | overdue | today | tomorrow | next5 | later */
  key: string;
  /** 组标题；全部/已完成为列表原始名称（保留开头 emoji） */
  title: string;
  /** 已按当前视图排序 */
  tasks: Task[];
}

export type PlannedBucketKey = "overdue" | "today" | "tomorrow" | "next5" | "later";

/** 计划内任务的生效日期：段状优先 startDate，点状优先 dueDate，否则取提醒时间的日期 */
function effectiveDate(task: Task): string | undefined {
  if (isValidISODate(task.startDate)) return task.startDate;
  if (isValidISODate(task.dueDate)) return task.dueDate;
  if (task.reminderAt != null) return dateToISO(new Date(task.reminderAt));
  return undefined;
}

/** 计划内日期桶：跨天进行中归入「今天」，已过结束日归入「逾期」 */
export function plannedBucketKey(
  task: Task,
  today: string,
  tomorrow: string,
  next5End: string,
): PlannedBucketKey {
  if (isEventTask(task)) {
    const eventDate = effectiveDate(task);
    if (!eventDate) return "later";
    if (eventDate <= today) return "today";
    if (eventDate === tomorrow) return "tomorrow";
    if (eventDate <= next5End) return "next5";
    return "later";
  }
  if (isValidISODate(task.dueDate) && task.dueDate < today) return "overdue";
  if (isTaskActiveOnDate(task, today)) return "today";
  const date = effectiveDate(task);
  if (!date) return "later";
  if (date < today) return "overdue";
  if (date === today) return "today";
  if (date === tomorrow) return "tomorrow";
  if (date <= next5End) return "next5";
  return "later";
}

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
];
const EN_WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** 计划内「接下来 5 天」标题：M月d日 周X – M月d日 周X / Tue, Dec 1 – Sat, Dec 5 */
export function plannedRangeTitle(start: Date, end: Date, locale?: Locale): string {
  const loc = locale ?? getActiveLocale();
  if (loc === "zh-CN") {
    const label = (d: Date) =>
      `${d.getMonth() + 1}月${d.getDate()}日 周${"日一二三四五六"[d.getDay()]}`;
    return `${label(start)} – ${label(end)}`;
  }
  const label = (d: Date) =>
    `${EN_WEEKDAYS_SHORT[d.getDay()]}, ${EN_MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  return `${label(start)} – ${label(end)}`;
}

function byCompletedAtDesc(a: Task, b: Task): number {
  return (b.completedAt ?? 0) - (a.completedAt ?? 0);
}

function plannedSections(
  db: DB,
  view: View,
  tasks: Task[],
  locale?: Locale,
): TaskSection[] {
  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const next5End = addDaysISO(today, 6);
  const sort = db.settings.sortBy?.[viewKey(view)] ?? "manual";

  const buckets = new Map<PlannedBucketKey, Task[]>();
  for (const task of tasks) {
    // 日程不进入计划内视图（计划内为纯待办时间轴）
    if (isEventTask(task)) continue;
    const key = plannedBucketKey(task, today, tomorrow, next5End);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(task);
    else buckets.set(key, [task]);
  }

  const order: { key: PlannedBucketKey; title: string }[] = [
    { key: "overdue", title: t("section.overdue", undefined, locale) },
    { key: "today", title: t("section.today", undefined, locale) },
    { key: "tomorrow", title: t("section.tomorrow", undefined, locale) },
    {
      key: "next5",
      title: plannedRangeTitle(
        isoToDate(addDaysISO(today, 2)),
        isoToDate(next5End),
        locale,
      ),
    },
    { key: "later", title: t("section.later", undefined, locale) },
  ];

  const sections: TaskSection[] = [];
  for (const { key, title } of order) {
    const bucket = buckets.get(key);
    if (!bucket || bucket.length === 0) continue;
    sections.push({ key, title, tasks: sortTasks(bucket, sort) });
  }
  return sections;
}

/** 按侧栏顺序把任务按列表分组；找不到所属列表的任务直接跳过 */
function listTaskSections(
  db: DB,
  view: View,
  tasks: Task[],
  completed: boolean,
  locale?: Locale,
): TaskSection[] {
  const lists = activeLists(db);
  const byId = new Map(lists.map((list) => [list.id, list]));
  const order = listSections(lists, activeGroups(db)).flatMap((s) => s.ids);
  const sort = db.settings.sortBy?.[viewKey(view)] ?? "manual";

  const buckets = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!byId.has(task.listId)) continue;
    const bucket = buckets.get(task.listId);
    if (bucket) bucket.push(task);
    else buckets.set(task.listId, [task]);
  }

  const sections: TaskSection[] = [];
  for (const id of order) {
    const bucket = buckets.get(id);
    if (!bucket || bucket.length === 0) continue;
    sections.push({
      key: `list:${id}`,
      title: displayListName(byId.get(id), locale),
      tasks: completed
        ? bucket.slice().sort(byCompletedAtDesc)
        : sortTasks(bucket, sort),
    });
  }
  return sections;
}

/** 需要分组的视图返回分组；平铺视图返回 [] */
export function sectionsForView(
  db: DB,
  view: View,
  tasks: Task[],
  locale?: Locale,
): TaskSection[] {
  if (view.type !== "smart") return [];
  switch (view.id) {
    case "planned":
      return plannedSections(db, view, tasks, locale);
    case "all":
      return listTaskSections(db, view, tasks, false, locale);
    case "completed":
      return listTaskSections(db, view, tasks, true, locale);
    default:
      return [];
  }
}

/**
 * 视图分组的默认折叠状态（本地未记录时使用）。
 * 平铺视图（列表 / 我的一天 / 重要）底部的「已完成」区默认折叠，与旧行为一致；
 * 计划内 / 全部 / 已完成的列表或日期分组默认展开。
 */
export function defaultCollapsedSections(viewKey: string): string[] {
  return viewKey.startsWith("list:") ||
    viewKey === "smart:myday" ||
    viewKey === "smart:tomorrow" ||
    viewKey === "smart:important"
    ? ["completed"]
    : [];
}

/** 底部「已完成 N」区；返回 [] 表示该视图不显示已完成区 */
export function completedTasksForView(db: DB, view: View): Task[] {
  const all = activeTasks(db);
  if (view.type === "list") {
    return all
      .filter((t) => !isEventTask(t) && t.listId === view.id && t.completed)
      .sort(byCompletedAtDesc);
  }
  switch (view.id) {
    case "myday": {
      const today = todayISO();
      const myDayOpts = myDayOptionsFromSettings(db.settings);
      return all
        .filter(
          (t) =>
            !isEventTask(t) && t.completed && isTaskInMyDay(t, today, myDayOpts),
        )
        .sort(byCompletedAtDesc);
    }
    case "tomorrow": {
      const tomorrow = tomorrowISO();
      const includeDueTomorrow = db.settings.showDueTodayInMyDay ?? true;
      return all
        .filter(
          (t) =>
            !isEventTask(t) &&
            t.completed &&
            isTaskInTomorrow(t, tomorrow, includeDueTomorrow),
        )
        .sort(byCompletedAtDesc);
    }
    case "important":
      return all
        .filter((t) => !isEventTask(t) && t.completed && taskPriority(t) > 0)
        .sort(byCompletedAtDesc);
    case "planned":
    case "calendar":
    case "all":
    case "tags":
    case "completed":
    case "trash":
    default:
      return [];
  }
}

/**
 * 桌面小组件列表分组：计划内 / 全部复用应用侧分组；
 * 其余平铺视图按「逾期 / 今天 / 明天 / 更晚 / 无日期」分桶，便于小组件呈现信息层级。
 */
export function widgetTaskSections(
  db: DB,
  view: View,
  tasks: Task[],
  locale?: Locale,
): TaskSection[] {
  if (view.type === "smart" && (view.id === "planned" || view.id === "all")) {
    return sectionsForView(db, view, tasks, locale);
  }
  if (view.type === "smart" && view.id === "completed") return [];

  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const fallbackDate =
    view.type === "smart" && view.id === "myday"
      ? today
      : view.type === "smart" && view.id === "tomorrow"
        ? tomorrow
        : undefined;
  const buckets: Record<
    "overdue" | "today" | "tomorrow" | "later" | "noDate",
    Task[]
  > = { overdue: [], today: [], tomorrow: [], later: [], noDate: [] };

  for (const task of tasks) {
    // 跨天进行中归入今天；已过结束日的待办归入逾期（日程永不逾期）
    if (!isEventTask(task) && isValidISODate(task.dueDate) && task.dueDate < today) {
      buckets.overdue.push(task);
      continue;
    }
    if (isTaskActiveOnDate(task, today)) {
      buckets.today.push(task);
      continue;
    }
    // 「我的一天 / 明天」中手动加入但无截止日期的任务，应归入对应日期桶
    const date = task.startDate ?? task.dueDate ?? fallbackDate;
    if (!date) buckets.noDate.push(task);
    else if (!isEventTask(task) && date < today) buckets.overdue.push(task);
    else if (date === today) buckets.today.push(task);
    else if (date === tomorrow) buckets.tomorrow.push(task);
    else buckets.later.push(task);
  }

  const sort = db.settings.sortBy?.[viewKey(view)] ?? "manual";
  const order: { key: keyof typeof buckets; title: string }[] = [
    { key: "overdue", title: t("section.overdue", undefined, locale) },
    { key: "today", title: t("section.today", undefined, locale) },
    { key: "tomorrow", title: t("section.tomorrow", undefined, locale) },
    { key: "later", title: t("section.later", undefined, locale) },
    { key: "noDate", title: t("widget.noDate", undefined, locale) },
  ];

  const sections: TaskSection[] = [];
  for (const { key, title } of order) {
    const bucket = buckets[key];
    if (bucket.length === 0) continue;
    sections.push({ key, title, tasks: sortTasks(bucket, sort) });
  }
  return sections;
}

function isUpcomingEvent(task: Task, today: string): boolean {
  if (!isEventTask(task)) return false;
  const endDate = task.dueDate ?? task.startDate;
  return Boolean(endDate && endDate >= today);
}

export function smartCounts(db: DB): Record<SmartViewId, number> {
  const all = activeTasks(db);
  const today = todayISO();
  const tomorrow = tomorrowISO(today);
  const myDayOpts = myDayOptionsFromSettings(db.settings);
  const includeDueTomorrow = db.settings.showDueTodayInMyDay ?? true;
  const openTodos = all.filter((t) => !isEventTask(t) && !t.completed);
  return {
    myday: all.filter((t) => !t.completed && isTaskInMyDay(t, today, myDayOpts))
      .length,
    tomorrow: all.filter(
      (t) => !t.completed && isTaskInTomorrow(t, tomorrow, includeDueTomorrow),
    ).length,
    // 这些页面只显示待办，计数也只数待办；日程只计入日历
    important: openTodos.filter((t) => taskPriority(t) > 0).length,
    planned: openTodos.filter((t) =>
      Boolean(t.dueDate || t.reminderAt || (t.reminders?.length ?? 0) > 0),
    ).length,
    calendar: all.filter((t) => isUpcomingEvent(t, today)).length,
    tags: tagCounts(db).length,
    all: openTodos.length,
    completed: all.filter((t) => !isEventTask(t) && t.completed).length,
    trash: trashedTasks(db).length,
  };
}

export interface TagCountItem {
  tag: string;
  count: number;
}

/** 聚合所有未完成待办上的标签及出现次数（按频次降序、名称升序） */
export function tagCounts(db: DB): TagCountItem[] {
  const counts = new Map<string, number>();
  for (const task of activeTasks(db)) {
    if (isEventTask(task) || task.completed || !task.tags?.length) continue;
    const seen = new Set<string>();
    for (const raw of task.tags) {
      const tag = raw.trim();
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function listCounts(db: DB): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const t of activeTasks(db)) {
    if (!isEventTask(t) && !t.completed) {
      counts[t.listId] = (counts[t.listId] ?? 0) + 1;
    }
  }
  return counts;
}

/** 侧栏分组区块：未分组在最前，其后按分组创建顺序排列 */
export interface ListSection {
  key: string;
  groupId?: string;
  ids: string[];
}

export const UNGROUPED_SECTION_KEY = "ungrouped";

export function listSections(
  lists: TaskList[],
  groups: TaskGroup[],
): ListSection[] {
  const known = new Set(groups.map((g) => g.id));
  const ungrouped: string[] = [];
  const byGroup = new Map<string, string[]>();
  for (const group of groups) byGroup.set(group.id, []);
  for (const list of lists) {
    if (list.groupId && known.has(list.groupId)) {
      const bucket = byGroup.get(list.groupId);
      if (bucket) bucket.push(list.id);
    } else {
      ungrouped.push(list.id);
    }
  }
  return [
    { key: UNGROUPED_SECTION_KEY, groupId: undefined, ids: ungrouped },
    ...groups.map((group) => ({
      key: group.id,
      groupId: group.id,
      ids: byGroup.get(group.id) ?? [],
    })),
  ];
}

/**
 * 计算拖拽后的分组区块顺序。
 * `overId` 为列表 id 时插入到该列表位置；为 `group:<key>` 时追加到该分组末尾。
 * 返回新的区块数组，找不到目标时返回 null。
 */
export function moveList(
  sections: ListSection[],
  activeId: string,
  overId: string,
): ListSection[] | null {
  const next = sections.map((section) => ({ ...section, ids: [...section.ids] }));
  const source = next.find((section) => section.ids.includes(activeId));
  if (!source) return null;

  const isGroupDrop = overId.startsWith("group:");
  const target = isGroupDrop
    ? next.find((section) => section.key === overId.slice("group:".length))
    : next.find((section) => section.ids.includes(overId));
  if (!target) return null;

  if (source === target) {
    const fromIdx = target.ids.indexOf(activeId);
    const toIdx = isGroupDrop ? target.ids.length - 1 : target.ids.indexOf(overId);
    if (fromIdx < 0 || toIdx < 0) return null;
    const [moved] = target.ids.splice(fromIdx, 1);
    target.ids.splice(toIdx, 0, moved);
  } else {
    const fromIdx = source.ids.indexOf(activeId);
    if (fromIdx < 0) return null;
    const [moved] = source.ids.splice(fromIdx, 1);
    if (isGroupDrop) {
      target.ids.push(moved);
    } else {
      const toIdx = target.ids.indexOf(overId);
      target.ids.splice(toIdx < 0 ? target.ids.length : toIdx, 0, moved);
    }
  }
  return next;
}

/**
 * 计算拖拽后的分组顺序：把 `activeId` 移到 `overId` 所在位置（与 arrayMove 一致）。
 * 任一 id 不存在或二者相同时返回 null。
 */
export function moveGroupId(
  orderedIds: string[],
  activeId: string,
  overId: string,
): string[] | null {
  if (activeId === overId) return null;
  const from = orderedIds.indexOf(activeId);
  const to = orderedIds.indexOf(overId);
  if (from < 0 || to < 0) return null;
  const next = orderedIds.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** 我的一天建议：昨天未完成 + 今天到期，排除已在 My Day 中的任务 */
export function myDaySuggestions(db: DB): Task[] {
  const today = todayISO();
  const myDayOpts = myDayOptionsFromSettings(db.settings);
  return activeTasks(db)
    .filter(
      (t) =>
        !isEventTask(t) &&
        !t.completed &&
        !isTaskInMyDay(t, today, myDayOpts) &&
        (isTaskActiveOnDate(t, today) || isTaskOverdueOnDate(t, today)),
    )
    .sort((a, b) => compareDueDate(a, b) || a.order - b.order);
}

export function headerInfo(
  db: DB,
  view: View,
  locale?: Locale,
): { title: string; subtitle?: string } {
  if (view.type === "list") {
    const list = db.lists.find((l) => l.id === view.id && !l.deletedAt);
    return { title: displayListName(list, locale) };
  }
  switch (view.id) {
    case "myday":
      return { title: t("view.myday", undefined, locale), subtitle: todayISO() };
    case "tomorrow":
      return { title: t("view.tomorrow", undefined, locale), subtitle: tomorrowISO() };
    case "important":
      return { title: t("view.important", undefined, locale) };
    case "planned":
      return { title: t("view.planned", undefined, locale) };
    case "calendar":
      return { title: t("view.calendar", undefined, locale) };
    case "tags":
      return { title: t("view.tags", undefined, locale) };
    case "completed":
      return { title: t("view.completed", undefined, locale) };
    case "trash":
      return {
        title: t("view.trash", undefined, locale),
        subtitle: t("trash.subtitle", undefined, locale),
      };
    case "all":
    default:
      return { title: t("view.all", undefined, locale) };
  }
}

export function stepProgress(task: Task | undefined): { done: number; total: number } {
  if (!task) return { done: 0, total: 0 };
  const steps = task.steps.filter((s) => !s.deletedAt);
  return { done: steps.filter((s) => s.completed).length, total: steps.length };
}

export interface SuggestionGroup {
  title: string;
  tasks: Task[];
}

/** 「我的一天」右侧建议：按逾期、今天、稍后、最近添加、其他分组 */
export function myDaySuggestionGroups(db: DB, locale?: Locale): SuggestionGroup[] {
  const today = todayISO();
  const myDayOpts = myDayOptionsFromSettings(db.settings);
  const all = activeTasks(db).filter(
    (t) => !isEventTask(t) && !t.completed && !isTaskInMyDay(t, today, myDayOpts),
  );
  const used = new Set<string>();

  const take = (pred: (t: Task) => boolean, limit = 30): Task[] => {
    const out: Task[] = [];
    for (const task of all) {
      if (out.length >= limit) break;
      if (used.has(task.id) || !pred(task)) continue;
      used.add(task.id);
      out.push(task);
    }
    return out;
  };

  const overdue = take((t) => Boolean(t.dueDate && t.dueDate < today));
  const dueToday = take((t) => t.dueDate === today);
  const later = take((t) => Boolean(t.dueDate && t.dueDate > today));
  const recent = take((t) => !t.dueDate && t.createdAt > Date.now() - 14 * 86400000);
  const rest = take(() => true, 20);

  return [
    { title: t("section.overdue", undefined, locale), tasks: overdue },
    { title: t("section.dueToday", undefined, locale), tasks: dueToday },
    { title: t("section.laterShort", undefined, locale), tasks: later },
    { title: t("section.recent", undefined, locale), tasks: recent },
    { title: t("section.otherTasks", undefined, locale), tasks: rest },
  ].filter((group) => group.tasks.length > 0);
}

/** 「明天」右侧建议：排除已在明天中的任务，按逾期、今天、明天到期、稍后、最近添加、其他分组 */
export function tomorrowSuggestionGroups(db: DB, locale?: Locale): SuggestionGroup[] {
  const today = todayISO();
  const tomorrow = tomorrowISO();
  const includeDueTomorrow = db.settings.showDueTodayInMyDay ?? true;
  const all = activeTasks(db).filter(
    (t) =>
      !isEventTask(t) &&
      !t.completed &&
      !isTaskInTomorrow(t, tomorrow, includeDueTomorrow),
  );
  const used = new Set<string>();

  const take = (pred: (t: Task) => boolean, limit = 30): Task[] => {
    const out: Task[] = [];
    for (const task of all) {
      if (out.length >= limit) break;
      if (used.has(task.id) || !pred(task)) continue;
      used.add(task.id);
      out.push(task);
    }
    return out;
  };

  const overdue = take((t) => Boolean(t.dueDate && t.dueDate < today));
  const todayItems = take(
    (t) => t.dueDate === today || t.myDay === today,
  );
  const dueTomorrow = take((t) => t.dueDate === tomorrow);
  const later = take((t) => Boolean(t.dueDate && t.dueDate > tomorrow));
  const recent = take((t) => !t.dueDate && t.createdAt > Date.now() - 14 * 86400000);
  const rest = take(() => true, 20);

  return [
    { title: t("section.overdue", undefined, locale), tasks: overdue },
    { title: t("section.today", undefined, locale), tasks: todayItems },
    { title: t("section.tomorrow", undefined, locale), tasks: dueTomorrow },
    { title: t("section.laterShort", undefined, locale), tasks: later },
    { title: t("section.recent", undefined, locale), tasks: recent },
    { title: t("section.otherTasks", undefined, locale), tasks: rest },
  ].filter((group) => group.tasks.length > 0);
}
