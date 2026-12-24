import { useDeferredValue, useMemo, useState } from "react";
import { globalSearch, type DB, type MessageKey, type Task } from "@macrohard-todo/core";
import { useI18n } from "../../hooks/useI18n";
import { TaskRow, type TaskRowProps } from "../task/TaskRow";
import { SectionHeader } from "./SectionHeader";

const PAGE = 100;

/** 全局搜索结果：跨列表，按未完成 / 已完成 / 日程分组 */
export function SearchResults({
  db,
  query,
  rowProps,
}: {
  db: DB;
  query: string;
  rowProps: (task: Task) => TaskRowProps;
}) {
  const { t } = useI18n();
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => globalSearch(db, deferredQuery), [db, deferredQuery]);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [limits, setLimits] = useState<Record<string, number>>({});

  const sections: { key: string; titleKey: MessageKey; tasks: Task[] }[] = [
    { key: "open", titleKey: "search.open", tasks: results.open },
    { key: "completed", titleKey: "section.completed", tasks: results.completed },
    { key: "events", titleKey: "task.kind.event", tasks: results.events },
  ];

  if (sections.every((s) => s.tasks.length === 0)) {
    return (
      <div className="task-scroll">
        <div className="empty-state">
          <div className="empty-inner">
            <div className="big">{t("search.empty")}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="task-scroll">
      {sections
        .filter((s) => s.tasks.length > 0)
        .map(({ key, titleKey, tasks }) => {
          const hidden = collapsed.includes(key);
          const limit = limits[key] ?? PAGE;
          return (
            <div key={key} className="section-block">
              <SectionHeader
                title={t(titleKey)}
                count={tasks.length}
                collapsed={hidden}
                onToggle={() =>
                  setCollapsed((prev) =>
                    hidden ? prev.filter((k) => k !== key) : [...prev, key],
                  )
                }
              />
              {hidden
                ? null
                : tasks
                    .slice(0, limit)
                    .map((task) => <TaskRow key={task.id} {...rowProps(task)} />)}
              {!hidden && tasks.length > limit ? (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setLimits((prev) => ({ ...prev, [key]: limit + PAGE }))}
                >
                  {t("search.more", { count: tasks.length - limit })}
                </button>
              ) : null}
            </div>
          );
        })}
    </div>
  );
}
