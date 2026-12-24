import {
  activeGroups,
  activeLists,
  activeTasks,
  buildNextTask,
  createTask as coreCreateTask,
  dateToISO,
  isEventTask,
  isTaskActiveOnDate,
  isTaskOverdueOnDate,
  matchesQuery,
  nextDateForTask,
  normalizeTaskSchedule,
  resolveTaskKind,
  sanitizeTaskReminders,
  taskById,
  todayISO,
  uid,
  type DB,
  type Step,
  type Task,
  type TaskGroup,
  type TaskKind,
  type TaskList,
  type TaskReminder,
} from "@macrohard-todo/core";
import { BridgeError } from "./errors";

/** Result of an operation, independent of the mutated document. */
export interface OperationResult<T> {
  result: T;
  summary: ChangeSummary;
}

/** Result of a mutator: the new document plus the operation summary. */
export interface MutationOutcome<T> extends OperationResult<T> {
  db: DB;
  /** Non-blocking advisories (e.g. reminder sync latency) for the caller. */
  warnings?: string[];
}

export interface ChangeSummary {
  /** Stable action identifier, e.g. `task.create`. */
  action: string;
  /** Tasks affected by the operation. */
  taskIds: string[];
  details?: Record<string, unknown>;
}

export type TaskFilterMode = "all" | "myDay" | "today" | "overdue" | "completed";

export interface TaskFilters {
  /** Defaults to `all` (active, incomplete tasks). */
  filter?: TaskFilterMode;
  listId?: string;
  /** Case-insensitive full-text search over title, notes, tags and steps. */
  search?: string;
}

export interface CreateTaskInput {
  listId: string;
  title: string;
  kind?: TaskKind;
  notes?: string;
  startDate?: string;
  startTime?: string;
  dueDate?: string;
  dueTime?: string;
  isAllDay?: boolean;
  reminders?: TaskReminder[];
  /** Epoch milliseconds. Reminder scheduling itself follows the app's settings. */
  reminderAt?: number;
  importance?: "normal" | "high";
  /**
   * `true` adds the task to My Day for today, a `YYYY-MM-DD` string pins a
   * specific day, and `null`/`false`/omitted leaves it out of My Day.
   */
  myDay?: string | boolean | null;
  steps?: Array<string | { title: string; completed?: boolean }>;
}

export interface TaskPatch {
  title?: string;
  notes?: string | null;
  startDate?: string | null;
  startTime?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  isAllDay?: boolean | null;
  reminders?: TaskReminder[] | null;
  reminderAt?: number | null;
  importance?: "normal" | "high";
  myDay?: string | null;
}

export interface StepPatch {
  title?: string;
  completed?: boolean;
}

export interface CreateListInput {
  name: string;
  /** Existing active group id to place the list in. */
  groupId?: string;
}

export interface CreateGroupInput {
  name: string;
}

/** Longest accepted list or group name. */
const MAX_STRUCTURE_NAME_LENGTH = 100;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const MUTABLE_TASK_FIELDS = [
  "title",
  "notes",
  "startDate",
  "startTime",
  "dueDate",
  "dueTime",
  "isAllDay",
  "reminders",
  "reminderAt",
  "importance",
  "myDay",
] as const;

function isMutableTaskField(key: string): boolean {
  return (MUTABLE_TASK_FIELDS as readonly string[]).includes(key);
}

function invalidInput(message: string): BridgeError {
  return new BridgeError("INVALID_INPUT", message);
}

function notFound(message: string): BridgeError {
  return new BridgeError("NOT_FOUND", message);
}

function requireTitle(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw invalidInput("Task and step titles must be non-empty strings.");
  }
  return value.trim();
}

function requireDate(value: string, field: string): string {
  if (!DATE_RE.test(value)) {
    throw invalidInput(`${field} must be a YYYY-MM-DD date string.`);
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw invalidInput(`${field} is not a real calendar date: ${value}.`);
  }
  return value;
}

function requireTime(value: string, field: string): string {
  if (!TIME_RE.test(value)) {
    throw invalidInput(`${field} must be a HH:mm time string.`);
  }
  return value;
}

function requireTimestamp(value: number, field: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw invalidInput(`${field} must be a positive epoch millisecond value.`);
  }
  return value;
}

function requireImportance(value: string): "normal" | "high" {
  if (value !== "normal" && value !== "high") {
    throw invalidInput('importance must be either "normal" or "high".');
  }
  return value;
}

function requireKind(value: unknown): TaskKind {
  if (value === undefined) return "todo";
  if (value !== "todo" && value !== "event") {
    throw invalidInput('kind must be either "todo" or "event".');
  }
  return value;
}

function requireTask(db: DB, id: string): Task {
  const task = taskById(db, id);
  if (!task || task.deletedAt) {
    throw notFound(`Task "${id}" was not found.`);
  }
  return task;
}

function requireActiveList(db: DB, id: string): TaskList {
  const list = activeLists(db).find((candidate) => candidate.id === id);
  if (!list) {
    throw notFound(`List "${id}" was not found or has been deleted.`);
  }
  return list;
}

function requireStructureName(value: unknown, kind: "List" | "Group"): string {
  if (typeof value !== "string" || !value.trim()) {
    throw invalidInput(`${kind} name must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_STRUCTURE_NAME_LENGTH) {
    throw invalidInput(
      `${kind} name must be ${MAX_STRUCTURE_NAME_LENGTH} characters or fewer.`,
    );
  }
  return trimmed;
}

function duplicateStructure(
  kind: "List" | "Group",
  name: string,
  existingId: string,
): BridgeError {
  return invalidInput(
    `${kind} "${name}" already exists (${existingId}). Choose a different name.`,
  );
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/**
 * Touch an entity with a monotonic timestamp.
 *
 * `Math.max(Date.now(), previous.updatedAt + 1)` guarantees two consecutive
 * writes to the same entity always produce increasing `updatedAt` values even
 * when the system clock is coarse or moves backwards.
 */
function touch<T extends { updatedAt: number; updatedBy?: string }>(
  entity: T,
  agentId: string,
  now = Date.now(),
): T {
  return {
    ...entity,
    updatedAt: Math.max(now, entity.updatedAt + 1),
    updatedBy: agentId,
  };
}

function replaceTask(db: DB, next: Task): DB {
  return {
    ...db,
    tasks: db.tasks.map((task) => (task.id === next.id ? next : task)),
  };
}

function resolveMyDay(value: CreateTaskInput["myDay"]): string | null {
  if (value === true) return todayISO();
  if (typeof value === "string") return requireDate(value, "myDay");
  return null;
}

function buildSteps(
  input: CreateTaskInput["steps"],
  agentId: string,
  now: number,
): Step[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    throw invalidInput("steps must be an array of titles or step objects.");
  }
  return input.map((entry, index) => {
    let title: unknown;
    let completed: unknown;
    if (typeof entry === "string") {
      title = entry;
      completed = false;
    } else if (typeof entry === "object" && entry !== null) {
      title = entry.title;
      completed = entry.completed ?? false;
    } else {
      throw invalidInput(
        `steps[${index}] must be a non-empty title string or an object with a title.`,
      );
    }
    if (typeof completed !== "boolean") {
      throw invalidInput(`steps[${index}].completed must be a boolean.`);
    }
    return {
      id: uid("step"),
      title: requireTitle(title),
      completed,
      order: index,
      updatedAt: now,
      updatedBy: agentId,
    };
  });
}

function applyTaskPatch(task: Task, patch: TaskPatch): Task {
  const next: Task = { ...task };
  if (patch.title !== undefined) next.title = requireTitle(patch.title);
  if (patch.notes !== undefined) next.notes = patch.notes === null ? undefined : patch.notes;
  const touchesSchedule =
    patch.startDate !== undefined ||
    patch.startTime !== undefined ||
    patch.dueDate !== undefined ||
    patch.dueTime !== undefined ||
    patch.isAllDay !== undefined ||
    patch.reminders !== undefined;

  if (patch.startDate !== undefined) {
    next.startDate =
      patch.startDate === null ? undefined : requireDate(patch.startDate, "startDate");
  }
  if (patch.startTime !== undefined) {
    next.startTime =
      patch.startTime === null ? undefined : requireTime(patch.startTime, "startTime");
  }
  if (patch.dueDate !== undefined) {
    next.dueDate = patch.dueDate === null ? undefined : requireDate(patch.dueDate, "dueDate");
  }
  if (patch.dueTime !== undefined) {
    next.dueTime = patch.dueTime === null ? undefined : requireTime(patch.dueTime, "dueTime");
  }
  if (patch.isAllDay !== undefined) {
    if (patch.isAllDay !== null && typeof patch.isAllDay !== "boolean") {
      throw invalidInput("isAllDay must be a boolean or null.");
    }
    next.isAllDay = patch.isAllDay === null ? undefined : patch.isAllDay;
  }
  if (patch.reminders !== undefined) {
    next.reminders =
      patch.reminders === null ? undefined : sanitizeTaskReminders(patch.reminders);
  }
  if (patch.reminderAt !== undefined) {
    next.reminderAt =
      patch.reminderAt === null ? undefined : requireTimestamp(patch.reminderAt, "reminderAt");
  }
  if (touchesSchedule) {
    // 类型创建后不可变：更新时按任务现有 kind 维护 todo ⇔ 无 startDate 的不变量
    const kind: TaskKind = task.kind === "event" ? "event" : "todo";
    if (
      kind === "todo" &&
      (typeof patch.startDate === "string" || typeof patch.startTime === "string")
    ) {
      throw invalidInput(
        'Todos cannot have a start date or start time; create an event instead.',
      );
    }
    if (kind === "event" && patch.startDate === null) {
      throw invalidInput(
        "Events require a start date; update startDate instead of clearing it.",
      );
    }
    const normalized = normalizeTaskSchedule(
      {
        startDate: next.startDate,
        startTime: next.startTime,
        dueDate: next.dueDate,
        dueTime: next.dueTime,
        isAllDay:
          patch.isAllDay !== undefined
            ? next.isAllDay
            : patch.startTime !== undefined || patch.dueTime !== undefined
              ? !(next.startTime || next.dueTime)
              : next.isAllDay,
        reminders: patch.reminders === null ? [] : next.reminders,
        reminderAt: next.reminderAt,
      },
      {
        startDate: task.startDate,
        startTime: task.startTime,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        isAllDay: task.isAllDay,
      },
      { kind },
    );
    next.startDate = normalized.startDate;
    next.startTime = normalized.startTime;
    next.dueDate = normalized.dueDate;
    next.dueTime = normalized.dueTime;
    next.isAllDay = normalized.isAllDay;
    next.reminders = normalized.reminders;
    if (patch.reminders !== undefined || (next.reminders && next.reminders.length > 0)) {
      next.reminderAt = normalized.reminderAt;
    }
  }
  if (patch.importance !== undefined) next.importance = requireImportance(patch.importance);
  if (patch.myDay !== undefined) {
    if (patch.myDay !== null && isEventTask(next)) {
      throw new BridgeError("INVALID_INPUT", "Events cannot be added to My Day.");
    }
    next.myDay = patch.myDay === null ? null : requireDate(patch.myDay, "myDay");
  }
  return next;
}

// ---------------------------------------------------------------------------
// Read operations
// ---------------------------------------------------------------------------

export function listLists(db: DB): OperationResult<TaskList[]> {
  const result = activeLists(db);
  return {
    result,
    summary: { action: "list.lists", taskIds: [], details: { count: result.length } },
  };
}

export function listGroups(db: DB): OperationResult<TaskGroup[]> {
  const result = activeGroups(db);
  return {
    result,
    summary: { action: "list.groups", taskIds: [], details: { count: result.length } },
  };
}

export function listTasks(db: DB, filters: TaskFilters = {}): OperationResult<Task[]> {
  const today = todayISO();
  const includeDueToday = db.settings.showDueTodayInMyDay !== false;
  const includeOverdue = db.settings.showOverdueInMyDay === true;
  const mode = filters.filter ?? "all";

  let result = db.tasks.filter((task) => !task.deletedAt);

  if (filters.listId) {
    const listId = filters.listId;
    result = result.filter((task) => task.listId === listId);
  }

  switch (mode) {
    case "completed":
      result = result
        .filter((task) => task.completed)
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
      break;
    case "myDay":
      result = result
        .filter(
          (task) =>
            !task.completed &&
            (task.myDay === today ||
              (includeDueToday && isTaskActiveOnDate(task, today)) ||
              (includeOverdue && isTaskOverdueOnDate(task, today))),
        )
        .sort((a, b) => a.order - b.order);
      break;
    case "today":
      result = result
        .filter((task) => !task.completed && isTaskActiveOnDate(task, today))
        .sort((a, b) => a.order - b.order);
      break;
    case "overdue":
      result = result
        .filter((task) => !task.completed && isTaskOverdueOnDate(task, today))
        .sort((a, b) => a.order - b.order);
      break;
    case "all":
      result = result.filter((task) => !task.completed).sort((a, b) => a.order - b.order);
      break;
  }

  const search = filters.search?.trim();
  if (search) {
    result = result.filter((task) => matchesQuery(task, search));
  }

  return {
    result,
    summary: {
      action: "task.list",
      taskIds: result.map((task) => task.id),
      details: { filter: mode, count: result.length },
    },
  };
}

export function getTask(db: DB, id: string): OperationResult<Task> {
  const task = requireTask(db, id);
  return { result: task, summary: { action: "task.get", taskIds: [task.id] } };
}

// ---------------------------------------------------------------------------
// List and group creation
//
// Structural changes are additive only: this scope deliberately has no rename
// or delete. Both mutators keep `settings`/`deviceId` untouched and append to
// the existing arrays so merge/reconcile behaves like the app's store.
// ---------------------------------------------------------------------------

export function createList(
  db: DB,
  input: CreateListInput,
  agentId: string,
): MutationOutcome<TaskList> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw invalidInput("createList input must be an object.");
  }
  const name = requireStructureName(input.name, "List");
  const existing = activeLists(db).find((list) => sameName(list.name, name));
  if (existing) throw duplicateStructure("List", name, existing.id);

  let groupId: string | undefined;
  if (input.groupId !== undefined) {
    if (typeof input.groupId !== "string" || !input.groupId.trim()) {
      throw invalidInput("groupId must be a non-empty string.");
    }
    const group = activeGroups(db).find((candidate) => candidate.id === input.groupId);
    if (!group) {
      throw notFound(`Group "${input.groupId}" was not found or has been deleted.`);
    }
    groupId = group.id;
  }

  const order = Math.max(-1, ...activeLists(db).map((list) => list.order)) + 1;
  const now = Date.now();
  const list: TaskList = {
    id: uid("list"),
    name,
    order,
    createdAt: now,
    updatedAt: now,
    updatedBy: agentId,
    ...(groupId !== undefined ? { groupId } : {}),
  };
  const nextDb: DB = { ...db, lists: [...db.lists, list] };

  return {
    db: nextDb,
    result: list,
    summary: {
      action: "list.create",
      taskIds: [],
      details: { listId: list.id, name: list.name, order, groupId },
    },
  };
}

export function createGroup(
  db: DB,
  input: CreateGroupInput,
  agentId: string,
): MutationOutcome<TaskGroup> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw invalidInput("createGroup input must be an object.");
  }
  const name = requireStructureName(input.name, "Group");
  const existing = activeGroups(db).find((group) => sameName(group.name, name));
  if (existing) throw duplicateStructure("Group", name, existing.id);

  const order = Math.max(-1, ...activeGroups(db).map((group) => group.order)) + 1;
  const now = Date.now();
  const group: TaskGroup = {
    id: uid("group"),
    name,
    order,
    createdAt: now,
    updatedAt: now,
    updatedBy: agentId,
  };
  const nextDb: DB = { ...db, groups: [...(db.groups ?? []), group] };

  return {
    db: nextDb,
    result: group,
    summary: {
      action: "group.create",
      taskIds: [],
      details: { groupId: group.id, name: group.name, order },
    },
  };
}

// ---------------------------------------------------------------------------
// Task mutations
// ---------------------------------------------------------------------------

export function createTask(
  db: DB,
  input: CreateTaskInput,
  agentId: string,
): MutationOutcome<Task> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw invalidInput("createTask input must be an object.");
  }
  const title = requireTitle(input.title);
  const list = requireActiveList(db, input.listId);
  const startDate =
    input.startDate !== undefined ? requireDate(input.startDate, "startDate") : undefined;
  const startTime =
    input.startTime !== undefined ? requireTime(input.startTime, "startTime") : undefined;
  const dueDate =
    input.dueDate !== undefined ? requireDate(input.dueDate, "dueDate") : undefined;
  const dueTime =
    input.dueTime !== undefined ? requireTime(input.dueTime, "dueTime") : undefined;
  if (input.isAllDay !== undefined && typeof input.isAllDay !== "boolean") {
    throw invalidInput("isAllDay must be a boolean.");
  }
  const reminders =
    input.reminders !== undefined ? sanitizeTaskReminders(input.reminders) : undefined;
  const reminderAt =
    input.reminderAt !== undefined
      ? requireTimestamp(input.reminderAt, "reminderAt")
      : undefined;
  const importance = requireImportance(input.importance ?? "normal");
  const kind: TaskKind =
    input.kind === undefined
      ? resolveTaskKind({ startDate })
      : requireKind(input.kind);
  if (kind === "todo" && (startDate !== undefined || startTime !== undefined)) {
    throw invalidInput(
      'Todos cannot have a start date or start time; use kind: "event".',
    );
  }
  let eventStartDate = startDate;
  if (kind === "event" && !eventStartDate) {
    eventStartDate = dueDate;
    if (!eventStartDate) {
      throw invalidInput("Events require startDate or dueDate.");
    }
  }
  const myDay = kind === "event" ? null : resolveMyDay(input.myDay);

  const normalizedSchedule = normalizeTaskSchedule(
    {
      startDate: kind === "event" ? eventStartDate : undefined,
      startTime: kind === "event" ? startTime : undefined,
      dueDate,
      dueTime,
      isAllDay: input.isAllDay,
      reminders,
      reminderAt,
    },
    undefined,
    { kind },
  );

  const siblingOrders = activeTasks(db)
    .filter((task) => task.listId === list.id)
    .map((task) => task.order);
  const order =
    siblingOrders.length === 0
      ? 0
      : db.settings.addTasksOnTop
        ? Math.min(...siblingOrders) - 1
        : Math.max(...siblingOrders) + 1;

  const now = Date.now();
  const steps = buildSteps(input.steps, agentId, now);
  const base = coreCreateTask(db.deviceId, {
    listId: list.id,
    title,
    kind,
    notes: input.notes,
    startDate: normalizedSchedule.startDate,
    startTime: normalizedSchedule.startTime,
    dueDate: normalizedSchedule.dueDate,
    dueTime: normalizedSchedule.dueTime,
    isAllDay: normalizedSchedule.isAllDay,
    reminders: normalizedSchedule.reminders,
    reminderAt: normalizedSchedule.reminderAt,
    importance,
    myDay,
    order,
    steps,
  });
  const task: Task = { ...base, updatedBy: agentId };
  const nextDb: DB = { ...db, tasks: [...db.tasks, task] };

  return {
    db: nextDb,
    result: task,
    summary: {
      action: "task.create",
      taskIds: [task.id],
      details: { listId: list.id, order, stepCount: steps.length },
    },
  };
}

export function updateTask(
  db: DB,
  id: string,
  patch: TaskPatch,
  agentId: string,
): MutationOutcome<Task> {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) {
    throw invalidInput("updateTask patch must be an object.");
  }
  const task = requireTask(db, id);
  for (const key of Object.keys(patch)) {
    if (!isMutableTaskField(key)) {
      throw invalidInput(
        `Field "${key}" cannot be changed through updateTask. Use completeTask, moveTask or the step operations instead.`,
      );
    }
  }
  const updated = touch(applyTaskPatch(task, patch), agentId);
  return {
    db: replaceTask(db, updated),
    result: updated,
    summary: {
      action: "task.update",
      taskIds: [updated.id],
      details: { fields: Object.keys(patch) },
    },
  };
}

export function completeTask(
  db: DB,
  id: string,
  completed: boolean,
  agentId: string,
): MutationOutcome<Task> {
  const task = requireTask(db, id);
  // 日程没有完成语义：忽略完成切换
  if (isEventTask(task)) {
    return {
      db,
      result: task,
      summary: {
        action: "task.update",
        taskIds: [task.id],
        details: { kind: "event" },
      },
    };
  }
  const now = Date.now();

  // Match the app's toggleComplete: completing a recurring task creates the
  // next occurrence, unless it already exists. Uncompleting never removes it.
  let nextTask: Task | null = null;
  if (completed && !task.completed) {
    const nextDate = nextDateForTask(task, dateToISO(new Date(now)));
    if (nextDate) {
      const key = `${task.seriesId ?? task.id}:${nextDate}`;
      const exists = db.tasks.some(
        (candidate) => !candidate.deletedAt && candidate.occurrenceKey === key,
      );
      if (!exists) {
        nextTask = touch(buildNextTask(db.deviceId, task, nextDate), agentId, now);
      }
    }
  }

  const updated = touch(
    {
      ...task,
      completed,
      completedAt: completed ? now : undefined,
    },
    agentId,
    now,
  );
  const tasks = nextTask
    ? [...db.tasks.map((candidate) => (candidate.id === id ? updated : candidate)), nextTask]
    : db.tasks.map((candidate) => (candidate.id === id ? updated : candidate));

  return {
    db: { ...db, tasks },
    result: updated,
    summary: {
      action: completed ? "task.complete" : "task.uncomplete",
      taskIds: nextTask ? [updated.id, nextTask.id] : [updated.id],
      details: nextTask
        ? { nextOccurrenceId: nextTask.id, nextDueDate: nextTask.dueDate }
        : undefined,
    },
  };
}

export function deleteTask(db: DB, id: string, agentId: string): MutationOutcome<Task> {
  const task = requireTask(db, id);
  const now = Date.now();
  const updated = touch({ ...task, deletedAt: now }, agentId, now);
  return {
    db: replaceTask(db, updated),
    result: updated,
    summary: { action: "task.delete", taskIds: [updated.id] },
  };
}

export function setMyDay(
  db: DB,
  id: string,
  date: string | null,
  agentId: string,
): MutationOutcome<Task> {
  const task = requireTask(db, id);
  if (date !== null && isEventTask(task)) {
    throw new BridgeError("INVALID_INPUT", "Events cannot be added to My Day.");
  }
  const myDay = date === null ? null : requireDate(date, "myDay");
  const updated = touch({ ...task, myDay }, agentId);
  return {
    db: replaceTask(db, updated),
    result: updated,
    summary: {
      action: "task.setMyDay",
      taskIds: [updated.id],
      details: { myDay },
    },
  };
}

export function moveTask(
  db: DB,
  id: string,
  listId: string,
  agentId: string,
): MutationOutcome<Task> {
  const task = requireTask(db, id);
  const list = requireActiveList(db, listId);
  const siblingOrders = activeTasks(db)
    .filter((candidate) => candidate.listId === list.id && candidate.id !== task.id)
    .map((candidate) => candidate.order);
  const order = Math.max(-1, ...siblingOrders) + 1;
  const now = Date.now();
  const orderUpdatedAt = Math.max(now, (task.orderUpdatedAt ?? 0) + 1);
  const updated = touch(
    {
      ...task,
      listId: list.id,
      order,
      orderUpdatedAt,
      orderUpdatedBy: agentId,
    },
    agentId,
    now,
  );
  return {
    db: replaceTask(db, updated),
    result: updated,
    summary: {
      action: "task.move",
      taskIds: [updated.id],
      details: { fromListId: task.listId, toListId: list.id, order },
    },
  };
}

// ---------------------------------------------------------------------------
// Step mutations (steps are embedded in their parent task)
// ---------------------------------------------------------------------------

export function addStep(
  db: DB,
  taskId: string,
  title: string,
  agentId: string,
): MutationOutcome<Step> {
  const task = requireTask(db, taskId);
  const trimmed = requireTitle(title);
  const now = Date.now();
  const activeOrders = task.steps
    .filter((step) => !step.deletedAt)
    .map((step) => step.order);
  const order = activeOrders.length === 0 ? 0 : Math.max(...activeOrders) + 1;
  const step: Step = {
    id: uid("step"),
    title: trimmed,
    completed: false,
    order,
    updatedAt: now,
    updatedBy: agentId,
  };
  const updatedTask = touch(
    { ...task, steps: [...task.steps, step] },
    agentId,
    now,
  );
  return {
    db: replaceTask(db, updatedTask),
    result: step,
    summary: {
      action: "step.add",
      taskIds: [task.id],
      details: { stepId: step.id, order },
    },
  };
}

export function updateStep(
  db: DB,
  taskId: string,
  stepId: string,
  patch: StepPatch,
  agentId: string,
): MutationOutcome<Step> {
  const task = requireTask(db, taskId);
  const step = task.steps.find((candidate) => candidate.id === stepId && !candidate.deletedAt);
  if (!step) {
    throw notFound(`Step "${stepId}" was not found on task "${taskId}".`);
  }
  if (patch.title !== undefined && typeof patch.title !== "string") {
    throw invalidInput("Step title must be a string.");
  }
  if (patch.completed !== undefined && typeof patch.completed !== "boolean") {
    throw invalidInput("Step completed must be a boolean.");
  }

  const now = Date.now();
  const nextStep = touch(
    {
      ...step,
      title: patch.title !== undefined ? requireTitle(patch.title) : step.title,
      completed: patch.completed !== undefined ? patch.completed : step.completed,
    },
    agentId,
    now,
  );
  const updatedTask = touch(
    {
      ...task,
      steps: task.steps.map((candidate) =>
        candidate.id === stepId ? nextStep : candidate,
      ),
    },
    agentId,
    now,
  );
  return {
    db: replaceTask(db, updatedTask),
    result: nextStep,
    summary: {
      action: "step.update",
      taskIds: [task.id],
      details: { stepId: nextStep.id },
    },
  };
}

export function toggleStep(
  db: DB,
  taskId: string,
  stepId: string,
  agentId: string,
): MutationOutcome<Step> {
  const task = requireTask(db, taskId);
  const step = task.steps.find((candidate) => candidate.id === stepId && !candidate.deletedAt);
  if (!step) {
    throw notFound(`Step "${stepId}" was not found on task "${taskId}".`);
  }
  return updateStep(db, taskId, stepId, { completed: !step.completed }, agentId);
}

export function deleteStep(
  db: DB,
  taskId: string,
  stepId: string,
  agentId: string,
): MutationOutcome<Step> {
  const task = requireTask(db, taskId);
  const step = task.steps.find((candidate) => candidate.id === stepId && !candidate.deletedAt);
  if (!step) {
    throw notFound(`Step "${stepId}" was not found on task "${taskId}".`);
  }
  const now = Date.now();
  const nextStep = touch({ ...step, deletedAt: now }, agentId, now);
  const updatedTask = touch(
    {
      ...task,
      steps: task.steps.map((candidate) =>
        candidate.id === stepId ? nextStep : candidate,
      ),
    },
    agentId,
    now,
  );
  return {
    db: replaceTask(db, updatedTask),
    result: nextStep,
    summary: {
      action: "step.delete",
      taskIds: [task.id],
      details: { stepId: nextStep.id },
    },
  };
}
