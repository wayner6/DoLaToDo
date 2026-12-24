import Papa from "papaparse";
import { t } from "../i18n";
import {
  DEFAULT_LIST_ID,
  activeLists,
  activeTasks,
  createStep,
  createTask,
  displayListName,
  nowMs,
  taskPriority,
  uid,
  type DB,
  type Task,
  type TaskReminder,
} from "./model";
import { dateToISO } from "./dates";
import { fromRRule, toRRule } from "./recurrence";
import {
  isEventTask,
  isValidISODate,
  normalizeTaskSchedule,
  sanitizeTaskReminders,
  sanitizeTaskTimeblock,
} from "./schedule";

const YES = ["是", "true", "yes", "1"];

/** 多个值放进一格：用 " | " 分隔，值里的 \ 和 | 用反斜杠转义 */
function joinCell(parts: string[]): string {
  return parts.map((part) => part.replace(/[\\|]/g, "\\$&")).join(" | ");
}

/** 只认 `\\` 和 `\|` 两种转义，其余反斜杠原样保留，因此旧版导出的文件也能读 */
function splitCell(raw: string): string[] {
  const parts = [""];
  for (const token of raw.match(/\\[\\|]|[\s\S]/g) ?? []) {
    if (token === "|") parts.push("");
    else parts[parts.length - 1] += token.length === 2 && token[0] === "\\" ? token[1] : token;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** 相对提醒写成 -30m、-1d 09:00（负数为提前），绝对提醒写成本地时间 */
function reminderToText(reminder: TaskReminder): string {
  if (reminder.kind === "offset") return `${reminder.minutes}m`;
  if (reminder.kind === "dayOffset") return `${reminder.days}d ${reminder.time}`;
  const at = new Date(reminder.at);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dateToISO(at)} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function reminderFromText(text: string): TaskReminder | null {
  const offset = text.match(/^(-?\d+)m$/);
  if (offset) return { kind: "offset", minutes: Number(offset[1]) };
  const day = text.match(/^(-?\d+)d (\d{2}:\d{2})$/);
  if (day) return { kind: "dayOffset", days: Number(day[1]), time: day[2] };
  const absolute = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/);
  if (!absolute) return null;
  const at = new Date(`${absolute[1]}T${absolute[2]}:00`).getTime();
  return Number.isNaN(at) ? null : { kind: "absolute", at };
}

function taskReminders(task: Task): TaskReminder[] {
  if (task.reminders?.length) return task.reminders;
  return task.reminderAt ? [{ kind: "absolute", at: task.reminderAt }] : [];
}

export function tasksToCsv(db: DB): string {
  const listById = new Map(db.lists.map((l) => [l.id, l]));
  const yes = t("common.yes");
  const rows = activeTasks(db).map((task) => {
    const list = listById.get(task.listId);
    const isEvent = isEventTask(task);
    const tb = !isEvent ? sanitizeTaskTimeblock(task.timeblock) : undefined;
    return {
      [t("csv.list")]: list ? displayListName(list) : "",
      [t("csv.kind")]: t(isEvent ? "task.kind.event" : "task.kind.todo"),
      [t("csv.title")]: task.title,
      [t("csv.notes")]: task.notes ?? "",
      [t("csv.startDate")]: task.startDate ?? "",
      [t("csv.startTime")]: task.startTime ?? "",
      [t("csv.dueDate")]: task.dueDate ?? "",
      [t("csv.dueTime")]: task.dueTime ?? "",
      [t("csv.allDay")]: isEvent && task.isAllDay ? yes : "",
      [t("csv.timeblock")]: tb ? `${tb.date} ${tb.startTime}-${tb.endTime}` : "",
      [t("csv.important")]: task.importance === "high" ? yes : "",
      [t("csv.priority")]: String(taskPriority(task)),
      [t("csv.completed")]: !isEvent && task.completed ? yes : "",
      [t("csv.tags")]: joinCell(task.tags ?? []),
      [t("csv.recurrence")]: task.recurrence ? toRRule(task.recurrence) : "",
      [t("csv.reminders")]: joinCell(taskReminders(task).map(reminderToText)),
      [t("csv.steps")]: joinCell(
        task.steps
          .filter((s) => !s.deletedAt)
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map((s) => `${s.completed ? "[x]" : "[ ]"} ${s.title}`),
      ),
    };
  });
  return "\uFEFF" + Papa.unparse(rows);
}

export interface CsvImportPlan {
  db: DB;
  /** 实际会写入的条数 */
  added: number;
  /** 与现有任务的列表、标题、日期都相同的条数 */
  duplicates: number;
}

/** 解析 CSV 并算出导入后的数据，不写盘；预览和真正导入用同一份逻辑 */
export function planCsvImport(
  db: DB,
  text: string,
  options: { skipDuplicates?: boolean } = {},
): CsvImportPlan {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
  });
  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(t("csv.parseError", { msg: parsed.errors[0].message }));
  }
  const now = nowMs();
  const lists = [...db.lists];
  const tasks = [...db.tasks];

  const findOrCreateList = (name: string): string => {
    const target = name.trim();
    // 导出写的是显示名，默认列表要能按中英文显示名认回来，否则会多出一个同名列表
    const defaultNames = ["", "任务", "Tasks", t("list.defaultName", undefined, "zh-CN"), t("list.defaultName", undefined, "en")];
    if (defaultNames.includes(target)) {
      const def = lists.find((l) => l.id === DEFAULT_LIST_ID && !l.deletedAt);
      if (def) return def.id;
    }
    const finalName = target || t("list.defaultName");
    const existing = lists.find((l) => !l.deletedAt && l.name === finalName);
    if (existing) return existing.id;
    const id = uid("list");
    lists.push({
      id,
      name: finalName,
      order: activeLists({ ...db, lists }).length,
      createdAt: now,
      updatedAt: now,
      updatedBy: db.deviceId,
    });
    return id;
  };

  const duplicateKey = (task: Pick<Task, "listId" | "title" | "startDate" | "dueDate">) =>
    JSON.stringify([task.listId, task.title.trim(), task.startDate ?? "", task.dueDate ?? ""]);
  // 只和导入前已有的任务比；文件内部的同名任务可能本来就是两条
  const existingKeys = new Set(activeTasks(db).map(duplicateKey));

  let added = 0;
  let duplicates = 0;
  for (const row of parsed.data) {
    const cell = (...names: string[]) => {
      for (const name of names) if (row[name] !== undefined) return row[name].trim();
      return "";
    };
    const dateCell = (...names: string[]) => {
      const raw = cell(...names);
      return isValidISODate(raw) ? raw : undefined;
    };
    const timeCell = (...names: string[]) => {
      const raw = cell(...names);
      return /^\d{2}:\d{2}$/.test(raw) ? raw : undefined;
    };
    const isYes = (raw: string) => YES.includes(raw.toLowerCase());

    const title = cell("标题", "Title", "title");
    if (!title) continue;
    const kindRaw = cell("类型", "Kind", "kind").toLowerCase();
    const startDate = dateCell("开始日期", "Start Date", "startDate");
    const startTime = timeCell("开始时间", "Start Time", "startTime");
    const dueDate = dateCell("截止日期", "Due Date", "due");
    const dueTime = timeCell("截止时间", "Due Time", "dueTime");
    const isEvent =
      kindRaw === "event" || kindRaw === "日程" || (kindRaw === "" && Boolean(startDate));
    const allDayRaw = cell("全天", "All Day", "allDay");
    const tbMatch = !isEvent
      ? cell("专注时段", "Focus Timeblock", "timeblock").match(
          /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})[-–](\d{2}:\d{2})$/,
        )
      : null;
    const importantRaw = cell("重要", "Important", "important").toLowerCase();
    const important = isYes(importantRaw) || importantRaw === "high";
    const priorityRaw = cell("优先级", "Priority", "priority");
    const completed = !isEvent && isYes(cell("已完成", "Completed", "completed"));
    const tags = [...new Set(splitCell(cell("标签", "Tags", "tags")))];
    const reminders = sanitizeTaskReminders(
      splitCell(cell("提醒", "Reminders", "reminders"))
        .map(reminderFromText)
        .filter((r): r is TaskReminder => r !== null),
    );

    const schedule = normalizeTaskSchedule(
      {
        startDate: isEvent ? (startDate ?? dueDate) : undefined,
        startTime: isEvent ? startTime : undefined,
        dueDate: isEvent ? (dueDate ?? startDate) : dueDate,
        dueTime,
        isAllDay: isEvent
          ? allDayRaw
            ? isYes(allDayRaw)
            : !startTime && !dueTime
          : undefined,
        recurrence: fromRRule(cell("重复规则", "Recurrence", "recurrence")) ?? undefined,
        reminders,
      },
      undefined,
      { kind: isEvent ? "event" : "todo", now },
    );

    const listId = findOrCreateList(cell("列表", "List", "list"));
    if (existingKeys.has(duplicateKey({ listId, title, ...schedule }))) {
      duplicates += 1;
      if (options.skipDuplicates) continue;
    }

    const steps = splitCell(cell("步骤", "Steps", "steps")).map((part, index) => ({
      ...createStep(db.deviceId, part.replace(/^\[[ x]\]\s*/i, ""), index),
      completed: /^\[x\]/i.test(part),
    }));
    const order =
      Math.max(
        -1,
        ...tasks.filter((task) => task.listId === listId && !task.deletedAt).map((task) => task.order),
      ) + 1;
    tasks.push(
      createTask(db.deviceId, {
        listId,
        kind: isEvent ? "event" : "todo",
        title,
        notes: cell("备注", "Notes", "notes") || undefined,
        ...schedule,
        timeblock: tbMatch
          ? sanitizeTaskTimeblock({ date: tbMatch[1], startTime: tbMatch[2], endTime: tbMatch[3] })
          : undefined,
        importance: important ? "high" : "normal",
        priority: /^[0-5]$/.test(priorityRaw) ? (Number(priorityRaw) as Task["priority"]) : undefined,
        completed,
        completedAt: completed ? now : undefined,
        tags: tags.length > 0 ? tags : undefined,
        steps,
        order,
      }),
    );
    added += 1;
  }
  return { db: { ...db, lists, tasks }, added, duplicates };
}
