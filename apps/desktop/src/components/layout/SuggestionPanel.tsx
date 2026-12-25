import { useMemo } from "react";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { activeLists, displayListName, type Task } from "@dolatodo/core";
import {
  myDaySuggestionGroups,
  stepProgress,
  tomorrowSuggestionGroups,
} from "@dolatodo/core";
import { splitLeadingEmoji } from "@dolatodo/core";
import { dueDateLabel, todayISO, tomorrowISO } from "@dolatodo/core";
import { CloseIcon, PlusIcon } from "../ui/icons";

export function SuggestionPanel({
  target = "myday",
  noAnim,
  onClose,
  onOpenTask,
}: {
  target?: "myday" | "tomorrow";
  noAnim?: boolean;
  onClose: () => void;
  onOpenTask: (id: string) => void;
}) {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const setMyDay = useStore((s) => s.setMyDay);
  const toggleComplete = useStore((s) => s.toggleComplete);

  const isTomorrow = target === "tomorrow";
  const groups = useMemo(
    () =>
      isTomorrow
        ? tomorrowSuggestionGroups(db, locale)
        : myDaySuggestionGroups(db, locale),
    [db, locale, isTomorrow],
  );
  const listNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of activeLists(db)) {
      const name = displayListName(list, locale);
      const display = splitLeadingEmoji(name);
      map.set(list.id, display.emoji ? display.text || display.emoji : name);
    }
    return map;
  }, [db, locale]);

  return (
    <aside className={`suggest-panel ${noAnim ? "no-anim" : ""}`}>
      <div className="suggest-head">
        <div className="suggest-head-title">{t("task.suggestions")}</div>
        <span className="spacer" />
        <button className="icon-btn" onClick={onClose} title={t("task.suggestionsClose")}>
          <CloseIcon />
        </button>
      </div>
      <div className="suggest-scroll">
        {groups.length === 0 ? (
          <div className="empty-state">
            <div className="empty-inner">
              <div className="big">{t("task.suggestionsEmptyTitle")}</div>
              <div>{t("task.suggestionsEmptyDesc")}</div>
            </div>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.title} className="suggest-group">
              <div className="suggest-group-title">{group.title}</div>
              {group.tasks.map((task) => (
                <SuggestionRow
                  key={task.id}
                  task={task}
                  listName={listNames.get(task.listId) ?? ""}
                  addLabel={
                    isTomorrow
                      ? t("task.addToTomorrow")
                      : t("task.suggestionsAdd")
                  }
                  onOpen={() => onOpenTask(task.id)}
                  onAdd={() =>
                    setMyDay(task.id, isTomorrow ? tomorrowISO() : todayISO())
                  }
                  onComplete={() => toggleComplete(task.id)}
                />
              ))}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}

function SuggestionRow({
  task,
  listName,
  addLabel,
  onOpen,
  onAdd,
  onComplete,
}: {
  task: Task;
  listName: string;
  addLabel: string;
  onOpen: () => void;
  onAdd: () => void;
  onComplete: () => void;
}) {
  const { locale, t } = useI18n();
  const { done, total } = stepProgress(task);
  const today = todayISO();
  const overdue = Boolean(task.dueDate && task.dueDate < today);

  return (
    <div className="suggest-row" onClick={onOpen}>
      <button
        className="suggest-circle"
        onClick={(e) => {
          e.stopPropagation();
          onComplete();
        }}
        title={t("task.complete")}
        aria-label={t("task.complete")}
      />
      <div className="suggest-main">
        <div className="suggest-title">{task.title}</div>
        <div className="suggest-meta">
          <span>{listName}</span>
          {total > 0 ? (
            <span>· {t("task.stepProgress", { done, total })}</span>
          ) : null}
          {task.dueDate ? (
            <span className={overdue ? "overdue" : ""}>
              · {dueDateLabel(task.dueDate, locale)}
            </span>
          ) : null}
        </div>
      </div>
      <button
        className="icon-btn suggest-add"
        onClick={(e) => {
          e.stopPropagation();
          onAdd();
        }}
        title={addLabel}
        aria-label={addLabel}
      >
        <PlusIcon />
      </button>
    </div>
  );
}
