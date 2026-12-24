import {
  Fragment,
  memo,
  useMemo,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import type { Task, TaskPriority } from "@macrohard-todo/core";
import {
  dateToISO,
  dueDateLabel,
  formatSpanProgressLabel,
  formatTaskScheduleLabel,
  isEventTask,
  isTaskActiveOnDate,
  isTaskOverdueOnDate,
  primaryReminderAt,
  resolveTaskReminderTimestamps,
  stepProgress,
  taskPriority,
  todayISO,
  tomorrowISO,
} from "@macrohard-todo/core";
import { StarRating } from "../ui/StarRating";
import { useI18n } from "../../hooks/useI18n";
import { adjacentRow } from "../../utils/rowFocus";
import { useStore } from "../../store/useStore";
import {
  AttachIcon,
  BellIcon,
  CalendarCheckIcon,
  CalendarIcon,
  CheckIcon,
  CheckSmallIcon,
  HourglassIcon,
  NoteIcon,
  RepeatIcon,
  StarFilledIcon,
  StarOutlineIcon,
  SunIcon,
  SunriseIcon,
} from "../ui/icons";

export interface TaskRowProps {
  task: Task;
  selected: boolean;
  listName?: string;
  rowAccent?: string;
  hideMyDay?: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onToggleStar: () => void;
  onSetPriority?: (priority: TaskPriority) => void;
  onTagClick?: (tag: string) => void;
  /** 点击列表名时定位到任务所在位置（仅搜索结果提供） */
  onLocate?: () => void;
  batchMode?: boolean;
  batchChecked?: boolean;
  onToggleBatch?: () => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  setNodeRef?: (el: HTMLElement | null) => void;
  style?: CSSProperties;
  isDragging?: boolean;
  dragHandleProps?: Record<string, unknown>;
  rowDragProps?: Record<string, unknown>;
}

/**
 * 任务列表每次改动都会重新渲染。回调在这里固定下来（始终转给最新的那个），
 * 只有任务或显示状态真的变化的行才重画。
 */
export function TaskRow(props: TaskRowProps) {
  const latest = useRef(props);
  latest.current = props;
  const stable = useMemo(
    () => ({
      onSelect: () => latest.current.onSelect(),
      onToggle: () => latest.current.onToggle(),
      onToggleStar: () => latest.current.onToggleStar(),
      onSetPriority: (priority: TaskPriority) => latest.current.onSetPriority?.(priority),
      onTagClick: (tag: string) => latest.current.onTagClick?.(tag),
      onLocate: () => latest.current.onLocate?.(),
      onToggleBatch: () => latest.current.onToggleBatch?.(),
      onContextMenu: (event: ReactMouseEvent<HTMLDivElement>) =>
        latest.current.onContextMenu?.(event),
    }),
    [],
  );
  return (
    <TaskRowView
      {...props}
      {...stable}
      onSetPriority={props.onSetPriority && stable.onSetPriority}
      onLocate={props.onLocate && stable.onLocate}
      onToggleBatch={props.onToggleBatch && stable.onToggleBatch}
      today={todayISO()}
    />
  );
}

const TaskRowView = memo(function TaskRowView({
  task,
  selected,
  listName,
  rowAccent,
  hideMyDay,
  onSelect,
  onToggle,
  onToggleStar,
  onSetPriority,
  onTagClick,
  onLocate,
  batchMode,
  batchChecked,
  onToggleBatch,
  onContextMenu,
  setNodeRef,
  style,
  isDragging,
  dragHandleProps,
  rowDragProps,
  today,
}: TaskRowProps & { today: string }) {
  const { locale, t } = useI18n();
  const tomorrow = tomorrowISO(today);
  const { done, total } = stepProgress(task);
  const isEvent = isEventTask(task);
  const eventEnd = task.dueDate ?? task.startDate;
  const isPastEvent = isEvent && Boolean(eventEnd && eventEnd < today);
  const overdue = !task.completed && isTaskOverdueOnDate(task, today);
  const dueToday =
    !isEvent && !task.completed && !overdue && isTaskActiveOnDate(task, today);
  const scheduleLabel = formatTaskScheduleLabel(task, locale, today);
  const spanProgress =
    isEvent || !task.completed
      ? formatSpanProgressLabel(task, today, locale)
      : null;
  const overdueRecurring = overdue && Boolean(task.recurrence);
  const attachments = (task.attachments ?? []).filter((a) => !a.deletedAt).length;
  const reminderTimestamps = resolveTaskReminderTimestamps(task);
  const reminderCount = reminderTimestamps.length;
  const primaryReminderTs =
    reminderCount > 0 ? (primaryReminderAt(task) ?? reminderTimestamps[0]) : undefined;
  const hasNotes = Boolean(task.notes?.trim());

  const meta: { key: string; node: ReactNode }[] = [];
  if (!hideMyDay && task.myDay === today) {
    meta.push({
      key: "myday",
      node: (
        <span className="meta" title={t("view.myday")}>
          <SunIcon strokeWidth={1.6} />
          {t("view.myday")}
        </span>
      ),
    });
  } else if (!hideMyDay && task.myDay === tomorrow) {
    meta.push({
      key: "tomorrow",
      node: (
        <span className="meta" title={t("view.tomorrow")}>
          <SunriseIcon strokeWidth={1.6} />
          {t("view.tomorrow")}
        </span>
      ),
    });
  }
  if (listName) {
    meta.push({
      key: "list",
      node: onLocate ? (
        <button
          type="button"
          className="meta meta-list meta-locate"
          title={t("search.locate", { name: listName })}
          onClick={(e) => {
            e.stopPropagation();
            onLocate();
          }}
        >
          {listName}
        </button>
      ) : (
        <span className="meta meta-list" title={listName}>
          {listName}
        </span>
      ),
    });
  }
  if (!isEvent && total > 0) {
    meta.push({
      key: "steps",
      node: (
        <span className="meta" title={t("task.stepProgress", { done, total })}>
          {done === total ? <CheckSmallIcon strokeWidth={2.4} /> : null}
          <span>
            {done}/{total}
          </span>
        </span>
      ),
    });
  }
  if (scheduleLabel) {
    meta.push({
      key: "due",
      node: (
        <span
          className={`meta ${overdue ? "overdue" : dueToday ? "due-today" : ""}`}
        >
          <CalendarIcon strokeWidth={1.6} />
          <span>{scheduleLabel}</span>
          {task.recurrence && !isEvent ? (
            <RepeatIcon
              className="meta-repeat"
              strokeWidth={1.6}
              aria-label={t("task.repeating")}
            />
          ) : null}
        </span>
      ),
    });
  } else if (task.recurrence && !isEvent) {
    meta.push({
      key: "rep",
      node: (
        <span className="meta" title={t("task.repeating")}>
          <RepeatIcon strokeWidth={1.6} />
        </span>
      ),
    });
  }
  if (spanProgress) {
    meta.push({
      key: "spanProgress",
      node: (
        <span className="meta">
          <HourglassIcon strokeWidth={1.6} />
          <span>{spanProgress}</span>
        </span>
      ),
    });
  }
  if (reminderCount > 0) {
    const reminderDate =
      !scheduleLabel && primaryReminderTs != null
        ? dueDateLabel(dateToISO(new Date(primaryReminderTs)), locale)
        : null;
    meta.push({
      key: "reminder",
      node: (
        <span
          className="meta"
          title={
            primaryReminderTs != null
              ? `${t("date.reminder")}: ${dueDateLabel(dateToISO(new Date(primaryReminderTs)), locale)}`
              : t("date.reminder")
          }
        >
          <BellIcon strokeWidth={1.6} />
          {reminderDate ? (
            <span>{reminderDate}</span>
          ) : reminderCount > 1 ? (
            <span>{reminderCount}</span>
          ) : null}
        </span>
      ),
    });
  }
  if (attachments > 0) {
    meta.push({
      key: "att",
      node: (
        <span className="meta" title={t("task.attachmentsTooltip", { count: attachments })}>
          <AttachIcon strokeWidth={1.6} />
          {attachments > 1 ? attachments : null}
        </span>
      ),
    });
  }
  if (hasNotes) {
    const notesOnly = meta.length === 0;
    meta.push({
      key: "notes",
      node: (
        <span className="meta" title={t("task.hasNotes")}>
          <NoteIcon strokeWidth={1.6} />
          {notesOnly ? t("task.notes") : null}
        </span>
      ),
    });
  }
  if (task.tags && task.tags.length > 0) {
    for (const tag of task.tags) {
      meta.push({
        key: `tag:${tag}`,
        node: (
          <button
            type="button"
            className="row-tag-chip"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onTagClick?.(tag);
            }}
          >
            #{tag}
          </button>
        ),
      });
    }
  }

  const activate = batchMode && onToggleBatch ? onToggleBatch : onSelect;

  const onRowKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // 只处理焦点在行本身的按键，行内按钮保留各自的行为
    if (event.target !== event.currentTarget) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const row = event.currentTarget;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = adjacentRow(row, event.key === "ArrowDown" ? 1 : -1);
      if (!next) return;
      next.focus();
      // 详情面板开着时跟着切换任务
      if (!batchMode && useStore.getState().selectedTaskId) {
        useStore.getState().selectTask(next.dataset.taskId ?? null);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      activate();
    } else if (event.key === " ") {
      event.preventDefault();
      if (batchMode) {
        onToggleBatch?.();
        return;
      }
      if (isEvent) return;
      const fallback = adjacentRow(row, 1) ?? adjacentRow(row, -1);
      onToggle();
      // 完成后这一行会离开当前位置，把焦点留给相邻行
      requestAnimationFrame(() => {
        if (!row.isConnected) fallback?.focus();
      });
    }
  };

  return (
    <div
      ref={setNodeRef}
      tabIndex={0}
      role="group"
      aria-label={task.title}
      data-task-id={task.id}
      onKeyDown={onRowKeyDown}
      style={
        rowAccent
          ? ({ ...style, "--row-accent": rowAccent } as CSSProperties)
          : style
      }
      {...(rowDragProps ?? {})}
      className={`task-row ${selected || batchChecked ? "selected" : ""} ${
        rowAccent ? "has-accent-color" : ""
      } ${
        isDragging ? "dragging" : ""
      } ${rowDragProps ? "planner-draggable" : ""} ${
        overdueRecurring ? "overdue-recurring" : ""
      }`}
      onClick={activate}
      onContextMenu={onContextMenu}
    >
      {batchMode ? (
        <button
          type="button"
          className={`checkbox batch-checkbox ${batchChecked ? "checked" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleBatch?.();
          }}
          aria-label={t("batch.select")}
        >
          <CheckIcon />
        </button>
      ) : null}
      {!batchMode ? (
        <div
          className="drag-handle"
          title={t("task.dragReorder")}
          {...(dragHandleProps ?? {})}
          onClick={(e) => e.stopPropagation()}
        >
          <span style={{ letterSpacing: -3, fontSize: 13 }}>⋮⋮</span>
        </div>
      ) : null}
      {!batchMode ? (
        isEvent ? (
          <span className="task-event-icon" aria-hidden>
            {isPastEvent ? (
              <CalendarCheckIcon strokeWidth={1.6} />
            ) : (
              <CalendarIcon strokeWidth={1.6} />
            )}
          </span>
        ) : (
          <button
            className={`checkbox ${task.completed ? "checked" : ""}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            aria-label={task.completed ? t("task.uncomplete") : t("task.complete")}
          >
            <CheckIcon />
          </button>
        )
      ) : null}
      <div className="task-main">
        <div
          className={`task-title ${
            (!isEvent && task.completed) || isPastEvent ? "completed" : ""
          }`}
        >
          {task.title}
        </div>
        {meta.length > 0 ? (
          <div className="task-meta">
            {meta.map((item) => (
              <Fragment key={item.key}>{item.node}</Fragment>
            ))}
          </div>
        ) : null}
      </div>
      {onSetPriority ? (
        <div
          className="row-star-rating"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <StarRating
            value={taskPriority(task)}
            onChange={onSetPriority}
            size={13}
            compact
            ariaLabel={t("priority.label")}
          />
        </div>
      ) : (
        <button
          className={`icon-btn row-star ${task.importance === "high" ? "on" : ""}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleStar();
          }}
          aria-label={task.importance === "high" ? t("task.unmarkImportant") : t("task.markImportant")}
        >
          {task.importance === "high" ? (
            <StarFilledIcon size={18} />
          ) : (
            <StarOutlineIcon size={18} strokeWidth={1.5} />
          )}
        </button>
      )}
    </div>
  );
});
