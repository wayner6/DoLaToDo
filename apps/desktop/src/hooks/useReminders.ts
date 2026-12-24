import { useCallback, useEffect, useRef, useState } from "react";
import {
  isPermissionGranted,
  onAction,
  registerActionTypes,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import {
  REMINDER_SNOOZE_MS,
  checkReminders,
  createLogger,
  displayListName,
  formatLogError,
  formatTaskScheduleLabel,
  isEventTask,
  parseReminderState,
  type ReminderState,
  type Task,
} from "@macrohard-todo/core";
import { api } from "../adapter/api";
import { useStore } from "../store/useStore";
import { useI18n } from "./useI18n";

const log = createLogger("desktop.reminders");
const STATE_KEY = "mht-reminder-state";
const CHECK_INTERVAL_MS = 30_000;
/** 发现错过的提醒后先等同步完成：可能已经在手机上处理过了 */
const MISSED_GRACE_MS = 15_000;
const TODO_ACTIONS = "todo-reminder";

export interface ReminderItem {
  taskId: string;
  missed: boolean;
}

/** 定时检查提醒、发系统通知，并返回还没有处理的提醒供应用内卡片显示 */
export function useReminders(ready: boolean) {
  const { locale, t } = useI18n();
  const [items, setItems] = useState<ReminderItem[]>([]);
  const state = useRef<ReminderState | null>(null);
  const notifiedTasks = useRef(new Map<number, string | null>());

  const saveState = useCallback((next: ReminderState) => {
    state.current = next;
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(next));
    } catch (err) {
      log.warn("Save reminder state failed", { error: formatLogError(err) });
    }
  }, []);

  const dismiss = useCallback((taskId?: string) => {
    setItems((prev) => (taskId ? prev.filter((i) => i.taskId !== taskId) : []));
  }, []);

  const open = useCallback(
    (taskId: string | null) => {
      const st = useStore.getState();
      void api.showMainWindow().catch((err) => {
        log.warn("Show window from reminder failed", { error: formatLogError(err) });
      });
      if (!taskId) return;
      st.closeSettings();
      st.selectTask(taskId);
      dismiss(taskId);
    },
    [dismiss],
  );

  const complete = useCallback(
    (taskId: string) => {
      const st = useStore.getState();
      const task = st.db.tasks.find((x) => x.id === taskId);
      if (task && !task.completed && !task.deletedAt) st.toggleComplete(taskId);
      dismiss(taskId);
    },
    [dismiss],
  );

  const snooze = useCallback(
    (taskId: string) => {
      if (state.current) {
        saveState({
          ...state.current,
          snoozed: { ...state.current.snoozed, [taskId]: Date.now() + REMINDER_SNOOZE_MS },
        });
      }
      dismiss(taskId);
    },
    [dismiss, saveState],
  );

  // 系统通知上的点击和按钮。Windows 只在弹窗还显示时上报，进了操作中心就收不到，所以应用内另有卡片
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    let stop: (() => void) | undefined;
    void (async () => {
      await registerActionTypes([
        {
          id: TODO_ACTIONS,
          actions: [
            { id: "complete", title: t("reminder.complete") },
            { id: "snooze", title: t("reminder.snooze") },
          ],
        },
      ]);
      const listener = await onAction(({ actionId, notification }) => {
        const taskId = notifiedTasks.current.get(notification?.id ?? 0);
        if (taskId === undefined) return;
        if (taskId && actionId === "complete") complete(taskId);
        else if (taskId && actionId === "snooze") snooze(taskId);
        else open(taskId);
      });
      stop = () => void listener.unregister();
      if (!alive) stop();
    })().catch((err) => {
      log.warn("Notification actions unavailable", { error: formatLogError(err) });
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, [ready, t, complete, snooze, open]);

  useEffect(() => {
    if (!ready) return;
    let requested = false;
    let missedSince = 0;
    let missedTimer: ReturnType<typeof setTimeout> | undefined;

    const notify = async (title: string, body: string, task: Task | null) => {
      try {
        // 每次都重新查询，运行中途才授权也能生效；只主动请求一次
        let granted = await isPermissionGranted();
        if (!granted && !requested) {
          requested = true;
          granted = (await requestPermission()) === "granted";
        }
        if (!granted) return;
        const id = Math.floor(Math.random() * 2_000_000_000) + 1;
        notifiedTasks.current.set(id, task?.id ?? null);
        sendNotification({
          id,
          title,
          body,
          actionTypeId: task && !isEventTask(task) ? TODO_ACTIONS : undefined,
        });
      } catch (err) {
        log.warn("Send notification failed", { error: formatLogError(err) });
      }
    };

    const check = () => {
      const st = useStore.getState();
      const now = Date.now();
      state.current ??= parseReminderState(localStorage.getItem(STATE_KEY), now);
      const result = checkReminders(st.db.tasks, state.current, now);
      if (!st.db.settings.reminderEnabled) {
        // 关闭期间照常推进，重新打开时不会补报一堆旧提醒
        saveState(result.state);
        return;
      }
      if (result.missed.length > 0 && now - missedSince < MISSED_GRACE_MS) return;
      if (result.missed.length > 0 && missedSince === 0) {
        missedSince = now;
        void st.autoSync();
        missedTimer = setTimeout(check, MISSED_GRACE_MS);
        return;
      }
      missedSince = 0;
      saveState(result.state);

      const lists = new Map(st.db.lists.map((l) => [l.id, l]));
      for (const task of result.due) {
        const list = displayListName(
          lists.get(task.listId) ?? { id: task.listId, name: "" },
          locale,
        );
        const schedule = formatTaskScheduleLabel(task, locale);
        void notify(task.title, schedule ? `${list} · ${schedule}` : list, task);
      }
      if (result.missed.length > 0) {
        void notify(
          t("reminder.missed", { count: result.missed.length }),
          result.missed.slice(0, 3).map((task) => task.title).join(" · "),
          null,
        );
      }
      if (result.due.length + result.missed.length > 0) {
        const added = [
          ...result.due.map((task) => ({ taskId: task.id, missed: false })),
          ...result.missed.map((task) => ({ taskId: task.id, missed: true })),
        ];
        setItems((prev) => [
          ...added,
          ...prev.filter((i) => !added.some((a) => a.taskId === i.taskId)),
        ]);
      }
    };

    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    // 唤醒后定时器可能要等一会儿才恢复，窗口重新可见时立即补查
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      clearTimeout(missedTimer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [ready, locale, t, saveState]);

  return { items, open, complete, snooze, dismiss };
}
