import { scrubPurgedTask, type DB, type Task } from "./model";
import { dateToISO } from "./dates";
import { buildNextTask, nextOccurrenceForTask } from "./recurrence";
import { isEventTask } from "./schedule";

export interface CompletionOutcome {
  db: DB;
  /** 操作后的任务；找不到任务时为 undefined */
  task?: Task;
  /** 完成重复任务时新生成的下一次实例 */
  nextTask?: Task;
  /** 撤销完成时一并移除的、未被改动过的下一次实例 */
  removedTask?: Task;
  /** false 表示什么都没做（日程、已处于目标状态、任务不存在） */
  changed: boolean;
}

function occurrenceKey(task: Task, dateISO: string): string {
  return `${task.seriesId ?? task.id}:${dateISO}`;
}

/** 自动生成后内容从未改动过；拖拽只写 orderUpdatedAt，不算改动 */
function isUntouchedOccurrence(task: Task): boolean {
  return !task.deletedAt && !task.completed && task.updatedAt === task.createdAt;
}

/** 完成 / 撤销完成一个待办。应用内单个、批量操作和 agent-bridge 共用，保证行为一致。 */
export function completeTaskInDb(
  db: DB,
  id: string,
  completed: boolean,
  actorId: string,
  now: number,
): CompletionOutcome {
  const task = db.tasks.find((t) => t.id === id && !t.deletedAt);
  // 日程没有完成语义；已处于目标状态时不重写 completedAt
  if (!task || isEventTask(task) || task.completed === completed) {
    return { db, task, changed: false };
  }

  const updated: Task = {
    ...task,
    completed,
    completedAt: completed ? now : undefined,
    updatedAt: Math.max(now, task.updatedAt + 1),
    updatedBy: actorId,
  };

  if (completed) {
    const next = nextOccurrenceForTask(
      task,
      dateToISO(new Date(now)),
      db.settings?.recurrenceCatchUp,
    );
    const key = next ? occurrenceKey(task, next.date) : undefined;
    const exists = db.tasks.some((t) => !t.deletedAt && t.occurrenceKey === key);
    const nextTask =
      next && !exists ? buildNextTask(actorId, task, next.date, next.index) : undefined;
    const tasks = db.tasks.map((t) => (t.id === id ? updated : t));
    if (nextTask) tasks.push(nextTask);
    return { db: { ...db, tasks }, task: updated, nextTask, changed: true };
  }

  // 「按完成日期」的规则要用当初的完成日推算，才能找到当时生成的那一条
  // 完成之后设置可能改过，两种推算方式都找一遍
  const completedDate = dateToISO(new Date(task.completedAt ?? now));
  const keys = [false, true].flatMap((catchUp) => {
    const next = nextOccurrenceForTask(task, completedDate, catchUp);
    return next ? [occurrenceKey(task, next.date)] : [];
  });
  const generated = db.tasks.find(
    (t) =>
      t.occurrenceKey !== undefined &&
      keys.includes(t.occurrenceKey) &&
      t.id !== id &&
      isUntouchedOccurrence(t),
  );
  // 直接标记 purged：未改动过的实例没有可找回的内容，不必出现在回收站
  const removedTask =
    generated &&
    scrubPurgedTask({
      ...generated,
      deletedAt: now,
      updatedAt: Math.max(now, generated.updatedAt + 1),
      updatedBy: actorId,
    });
  return {
    db: {
      ...db,
      tasks: db.tasks.map((t) =>
        t.id === id ? updated : removedTask && t.id === removedTask.id ? removedTask : t,
      ),
    },
    task: updated,
    removedTask,
    changed: true,
  };
}
