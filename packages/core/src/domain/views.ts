import { matchesQuery } from "./search";
import { getActiveLocale, t, type Locale } from "../i18n";
import {
  SMART_VIEWS,
  activeGroups,
  activeLists,
  activeTasks,
  displayListName,
  taskPriority,
  trashedTasks,
  type DB,
  type SmartViewId,
  type SortKey,
  type Task,
  type TaskGroup,
  type TaskList,
} from "./model";
import {
  addDaysISO,
  dateToISO,
  todayISO,
} from "./dates";
import {
  isTaskActiveOnDate,
  isTaskAllDay,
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

/** 启动时进入的页面。已删除的列表、认不出的页面都回到待办页。 */
export function resolveStartupView(db: DB): View {
  const { startupView, lastViewKey } = db.settings;
  const key = startupView === "last" ? (lastViewKey ?? "") : `smart:${startupView ?? "all"}`;
  if (key.startsWith("list:")) {
    const id = key.slice(5);
    if (db.lists.some((l) => l.id === id && !l.deletedAt)) return { type: "list", id };
  }
  const smartId = SMART_VIEWS.find((id) => key === `smart:${id}`);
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

/** 统一提取用于「按时间排序」的日期与时间：截止日期与提醒日期一视同仁，都设时取更早者 */
function effectiveSortDateTime(task: Task): { date: string; time: string } {
  const schedDate = task.dueDate;
  const sched = schedDate
    ? {
        date: schedDate,
        time: isTaskAllDay(task)
          ? "99:99"
          : (task.dueTime ?? "99:99"),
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

export function tasksForView(db: DB, view: View): Task[] {
  const all = activeTasks(db);
  if (view.type === "list") {
    return all
      .filter((t) => t.listId === view.id && !t.completed)
      .sort((a, b) => a.order - b.order);
  }
  switch (view.id) {
    case "important":
      return all
        .filter((t) => !t.completed && taskPriority(t) > 0)
        .sort(
          (a, b) =>
            taskPriority(b) - taskPriority(a) || a.order - b.order,
        );
    case "calendar":
      return all
        .filter(
          (t) =>
            (!t.completed &&
              (t.dueDate || t.reminderAt || (t.reminders?.length ?? 0) > 0)),
        )
        .sort((a, b) => compareDueDate(a, b) || a.order - b.order);
    case "completed":
      return all
        .filter((t) => t.completed)
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    case "tags":
      return all
        .filter((t) => !t.completed && (t.tags?.length ?? 0) > 0)
        .sort((a, b) => a.order - b.order);
    case "trash":
      return trashedTasks(db);
    case "all":
    default:
      return all
        .filter((t) => !t.completed)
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
}

/** 跨列表搜索未删除的任务；未完成按日期（无日期在后），已完成按完成时间倒序 */
export function globalSearch(db: DB, query: string): SearchGroups {
  const groups: SearchGroups = { open: [], completed: [] };
  if (!query.trim()) return groups;
  for (const task of activeTasks(db)) {
    if (!matchesQuery(task, query)) continue;
    if (task.completed) groups.completed.push(task);
    else groups.open.push(task);
  }
  const due = (task: Task) => task.dueDate ?? "9999";
  groups.open.sort(
    (a, b) =>
      due(a).localeCompare(due(b)) || b.updatedAt - a.updatedAt,
  );
  groups.completed.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  return groups;
}

/** 视图内的任务分组（待办 / 已完成页按列表分组） */
export interface TaskSection {
  /** list:<id> | overdue | today | tomorrow | next5 | later */
  key: string;
  /** 组标题；全部/已完成为列表原始名称（保留开头 emoji） */
  title: string;
  /** 已按当前视图排序 */
  tasks: Task[];
}

function byCompletedAtDesc(a: Task, b: Task): number {
  return (b.completedAt ?? 0) - (a.completedAt ?? 0);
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
 * 平铺视图（列表 / 优先级）底部的「已完成」区默认折叠；
 * 待办 / 已完成页的列表分组默认展开。
 */
export function defaultCollapsedSections(viewKey: string): string[] {
  return viewKey.startsWith("list:") ||
    viewKey === "smart:important"
    ? ["completed"]
    : [];
}

/** 底部「已完成 N」区；返回 [] 表示该视图不显示已完成区 */
export function completedTasksForView(db: DB, view: View): Task[] {
  const all = activeTasks(db);
  if (view.type === "list") {
    return all
      .filter((t) => t.listId === view.id && t.completed)
      .sort(byCompletedAtDesc);
  }
  switch (view.id) {
    case "important":
      return all
        .filter((t) => t.completed && taskPriority(t) > 0)
        .sort(byCompletedAtDesc);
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
 * 桌面小组件列表分组：待办页复用应用侧分组；
 * 其余平铺视图按「逾期 / 今天 / 明天 / 更晚 / 无日期」分桶，便于小组件呈现信息层级。
 */
export function widgetTaskSections(
  db: DB,
  view: View,
  tasks: Task[],
  locale?: Locale,
): TaskSection[] {
  if (view.type === "smart" && view.id === "all") {
    return sectionsForView(db, view, tasks, locale);
  }
  if (view.type === "smart" && view.id === "completed") return [];

  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const buckets: Record<
    "overdue" | "today" | "tomorrow" | "later" | "noDate",
    Task[]
  > = { overdue: [], today: [], tomorrow: [], later: [], noDate: [] };

  for (const task of tasks) {
    // 已过截止日期的归入逾期
    if (isValidISODate(task.dueDate) && task.dueDate < today) {
      buckets.overdue.push(task);
      continue;
    }
    if (isTaskActiveOnDate(task, today)) {
      buckets.today.push(task);
      continue;
    }
    const date = task.dueDate;
    if (!date) buckets.noDate.push(task);
    else if (date < today) buckets.overdue.push(task);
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

export function smartCounts(db: DB): Record<SmartViewId, number> {
  const all = activeTasks(db);
  const openTodos = all.filter((t) => !t.completed);
  return {
    important: openTodos.filter((t) => taskPriority(t) > 0).length,
    // 日历入口不显示数量
    calendar: 0,
    tags: tagCounts(db).length,
    all: openTodos.length,
    completed: all.filter((t) => t.completed).length,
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
    if (task.completed || !task.tags?.length) continue;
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
    if (!t.completed) {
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
    case "important":
      return { title: t("view.important", undefined, locale) };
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
