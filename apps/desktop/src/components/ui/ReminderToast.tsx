import { displayListName, formatTaskScheduleLabel, isEventTask } from "@macrohard-todo/core";
import { useI18n } from "../../hooks/useI18n";
import { useReminders } from "../../hooks/useReminders";
import { useStore } from "../../store/useStore";
import { CloseSmallIcon } from "./icons";

const VISIBLE_ITEMS = 5;

/** 右上角的提醒卡片：系统通知消失后仍留着，直到用户处理 */
export function ReminderToast({ ready }: { ready: boolean }) {
  const { locale, t } = useI18n();
  const tasks = useStore((s) => s.db.tasks);
  const lists = useStore((s) => s.db.lists);
  const { items, open, complete, snooze, dismiss } = useReminders(ready);

  // 在别处完成或删掉的任务不再提示
  const shown = items.flatMap((item) => {
    const task = tasks.find((x) => x.id === item.taskId);
    if (!task || task.deletedAt || (!isEventTask(task) && task.completed)) return [];
    return [{ task, missed: item.missed }];
  });
  if (shown.length === 0) return null;
  const allMissed = shown.every((item) => item.missed);

  return (
    <section className="reminder-toast" role="alert" aria-label={t("reminder.title")}>
      <header>
        <strong>
          {allMissed ? t("reminder.missed", { count: shown.length }) : t("reminder.title")}
        </strong>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 22, height: 22 }}
          aria-label={t("settings.closeNotice")}
          onClick={() => dismiss()}
        >
          <CloseSmallIcon size={12} />
        </button>
      </header>
      {shown.slice(0, VISIBLE_ITEMS).map(({ task, missed }) => {
        const list = displayListName(
          lists.find((l) => l.id === task.listId) ?? { id: task.listId, name: "" },
          locale,
        );
        const schedule = formatTaskScheduleLabel(task, locale);
        return (
          <div className="reminder-toast-item" key={task.id}>
            <button type="button" className="reminder-toast-open" onClick={() => open(task.id)}>
              <span>{task.title}</span>
              <small>
                {[missed && !allMissed ? t("reminder.missedTag") : "", list, schedule]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </button>
            <div className="reminder-toast-actions">
              {isEventTask(task) ? null : (
                <button type="button" onClick={() => complete(task.id)}>
                  {t("reminder.complete")}
                </button>
              )}
              <button type="button" onClick={() => snooze(task.id)}>
                {t("reminder.snooze")}
              </button>
            </div>
          </div>
        );
      })}
      {shown.length > VISIBLE_ITEMS ? (
        <small>{t("reminder.more", { count: shown.length - VISIBLE_ITEMS })}</small>
      ) : null}
    </section>
  );
}
