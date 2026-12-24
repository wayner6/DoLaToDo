import type { Task } from "./model";
import { isEventTask, resolveTaskReminderTimestamps } from "./schedule";

/** 到点后这么久以内仍按正常提醒弹出，更早的算错过 */
export const REMINDER_LATE_MS = 10 * 60_000;
/** 「稍后提醒」的间隔 */
export const REMINDER_SNOOZE_MS = 10 * 60_000;
const DELIVERED_KEEP_MS = 24 * 60 * 60_000;

/** 只存在本机的提醒进度，不参与同步 */
export interface ReminderState {
  /** 上次检查的时间；电脑睡眠或软件未开期间的提醒都在它之后 */
  lastCheckedAt: number;
  /** 已经弹过的提醒：`任务id@时间` → 时间 */
  delivered: Record<string, number>;
  /** 稍后提醒：任务id → 再次提醒的时间 */
  snoozed: Record<string, number>;
}

export interface ReminderCheck {
  /** 现在该弹的 */
  due: Task[];
  /** 睡眠或关闭期间错过的，合并成一条提示 */
  missed: Task[];
  state: ReminderState;
}

export function parseReminderState(raw: string | null, now: number): ReminderState {
  const fresh: ReminderState = { lastCheckedAt: now, delivered: {}, snoozed: {} };
  if (!raw) return fresh;
  try {
    const value = JSON.parse(raw) as Partial<ReminderState> | null;
    if (typeof value?.lastCheckedAt !== "number") return fresh;
    return {
      // 系统时间被调回去时从现在重新算
      lastCheckedAt: Math.min(value.lastCheckedAt, now),
      delivered: value.delivered ?? {},
      snoozed: value.snoozed ?? {},
    };
  } catch {
    return fresh;
  }
}

/** 找出从上次检查到现在应当提醒的任务。导入或同步进来的旧提醒早于上次检查，不会被当成错过 */
export function checkReminders(
  tasks: Task[],
  state: ReminderState,
  now: number,
): ReminderCheck {
  const recent = now - REMINDER_LATE_MS;
  const due = new Map<string, Task>();
  const missed = new Map<string, Task>();
  const delivered: Record<string, number> = {};
  for (const [key, stamp] of Object.entries(state.delivered)) {
    if (stamp > now - DELIVERED_KEEP_MS) delivered[key] = stamp;
  }
  const snoozed: Record<string, number> = {};

  for (const task of tasks) {
    if (task.deletedAt || (!isEventTask(task) && task.completed)) continue;
    const later = state.snoozed[task.id];
    if (later !== undefined) {
      if (later <= now) due.set(task.id, task);
      else snoozed[task.id] = later;
    }
    if (!task.reminderAt && !task.reminders?.length) continue;
    for (const stamp of resolveTaskReminderTimestamps(task)) {
      if (stamp > now) continue;
      const key = `${task.id}@${stamp}`;
      if (key in state.delivered) continue;
      if (stamp > recent) due.set(task.id, task);
      else if (stamp > state.lastCheckedAt) missed.set(task.id, task);
      else continue;
      delivered[key] = stamp;
    }
  }
  for (const id of due.keys()) missed.delete(id);
  return {
    due: [...due.values()],
    missed: [...missed.values()],
    state: { lastCheckedAt: now, delivered, snoozed },
  };
}
