import { dueDateLabel, isOverdue, todayISO } from "../domain/dates";
import { resolveLocale, type Locale } from "../i18n";
import { activeLists, activeTasks, displayListName, type DB } from "../domain/model";
import { myDayTheme, themeAccent } from "../theme/themes";
import { sortTasks } from "../domain/views";
import {
  buildCompletionStats,
  type WidgetCompletionStats,
} from "../domain/widgetStats";

export interface WidgetTaskItem {
  id: string;
  title: string;
  listId: string;
  listName: string;
  important: boolean;
  dueDate?: string;
  dueLabel?: string;
  overdue: boolean;
  stepsTotal: number;
  stepsDone: number;
}

export interface WidgetListOption {
  id: string;
  name: string;
}

/** 供 Android / iOS「我的一天」桌面小组件直接渲染的轻量快照 */
export interface MyDayWidgetSnapshot {
  version: 1;
  dateISO: string;
  updatedAt: number;
  accentColor: string;
  locale: Locale;
  myDayCount: number;
  overdueCount: number;
  items: WidgetTaskItem[];
  /** 供组件配置页选择目标清单 */
  lists: WidgetListOption[];
  /** 近 30 天完成统计（移动端统计型小组件直接读取） */
  stats: WidgetCompletionStats;
}

export function buildMyDayWidgetSnapshot(
  db: DB,
  options?: { today?: string; maxItems?: number; now?: number; locale?: Locale },
): MyDayWidgetSnapshot {
  const today = options?.today ?? todayISO();
  const maxItems = options?.maxItems ?? 8;
  const locale = options?.locale ?? resolveLocale(db.settings.language);
  const listById = new Map(activeLists(db).map((l) => [l.id, l]));

  const active = activeTasks(db)
    .filter((t) => !t.completed)
    .sort((a, b) => a.order - b.order);

  const sort = db.settings.sortBy?.["smart:all"] ?? "manual";
  const sortedMyDay = sortTasks(active, sort);

  const isTaskOverdue = (dueDate?: string, dueTime?: string): boolean => {
    if (!dueDate) return false;
    if (dueDate < today) return true;
    return dueDate === today && Boolean(dueTime) && isOverdue(dueDate, dueTime);
  };

  const overdueCount = active.filter((t) =>
    isTaskOverdue(t.dueDate, t.dueTime),
  ).length;

  const accent = themeAccent(myDayTheme(db))?.base ?? "#2564cf";
  const now = options?.now ?? Date.now();

  return {
    version: 1,
    dateISO: today,
    updatedAt: now,
    accentColor: accent,
    locale,
    myDayCount: sortedMyDay.length,
    overdueCount,
    lists: activeLists(db).map((list) => ({
      id: list.id,
      name: displayListName(list, locale),
    })),
    items: sortedMyDay.slice(0, maxItems).map((t) => {
      const steps = t.steps.filter((s) => !s.deletedAt);
      const label = dueDateLabel(t.dueDate, locale);
      const overdue = isTaskOverdue(t.dueDate, t.dueTime);
      const list = listById.get(t.listId);
      return {
        id: t.id,
        title: t.title,
        listId: t.listId,
        listName: list ? displayListName(list, locale) : displayListName({ id: t.listId, name: "" }, locale),
        important: t.importance === "high",
        dueDate: t.dueDate,
        dueLabel: label || undefined,
        overdue,
        stepsTotal: steps.length,
        stepsDone: steps.filter((s) => s.completed).length,
      };
    }),
    stats: buildCompletionStats(db.tasks, new Date(now), 30),
  };
}
