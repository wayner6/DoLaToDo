import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  buildDayTimeBlocks,
  buildWeekSpanLanes,
  calendarWeekDays,
  formatCalendarWeekRange,
  getChineseDayBadge,
  getChineseDaySubLabel,
  isEventTask,
  isRecurringOverdueOnDate,
  isSpanTask,
  isTaskAllDay,
  isTaskOverdueOnDate,
  isoToDate,
  minutesToHHmm,
  partitionWeekCalendarTasks,
  sanitizeTaskTimeblock,
  type CalendarSpanSegment,
  type CalendarTimeBlock,
  type Locale,
  type MessageKey,
  type Task,
  type WeekStartDay,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";
import {
  CalendarCheckIcon,
  CalendarIcon,
  CheckSmallIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseSmallIcon,
  RepeatIcon,
  StarFilledIcon,
} from "../ui/icons";

const EN_MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const WEEK_HOUR_HEIGHT = 60;
export const WEEK_SLOT_MINUTES = 30;
const SLOT_HEIGHT = WEEK_HOUR_HEIGHT / (60 / WEEK_SLOT_MINUTES);
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const HALF_HOUR_SLOTS = Array.from(
  { length: 48 },
  (_, i) => i * WEEK_SLOT_MINUTES,
);

function isMultiDaySpan(task: Task): boolean {
  return (
    isSpanTask(task) && Boolean(task.dueDate && task.dueDate > task.startDate!)
  );
}

/** 统一日历条时间前缀：有具体时间显示 HH:mm，否则显示「全天」 */
export function resolveCalendarBarTime(
  task: Task,
  allDayLabel: string,
): string {
  if (isEventTask(task)) {
    if (isTaskAllDay(task)) return allDayLabel;
    return task.startTime ?? task.dueTime ?? allDayLabel;
  }
  const tb = sanitizeTaskTimeblock(task.timeblock);
  if (tb) return tb.startTime;
  return task.dueTime ?? allDayLabel;
}

export interface WeekDropPreview {
  iso: string;
  startMinutes: number;
  durationMinutes: number;
}

export interface WeekTimelinePanelProps {
  cursorISO: string;
  selectedDate: string;
  today: string;
  weekStartsOn: WeekStartDay;
  locale: Locale;
  tasks: readonly Task[];
  selectedTaskId: string | null;
  listNames: Map<string, string>;
  listColorMap: Map<string, string>;
  dropPreview: WeekDropPreview | null;
  onSelectDate: (iso: string) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onContextMenuTask: (task: Task, event: ReactMouseEvent<HTMLElement>) => void;
  onResizeEnd: (block: CalendarTimeBlock, nextEndMinutes: number) => void;
  onClearTimeblock: (taskId: string) => void;
  /** 嵌入清单分栏排期时启用紧凑周切换顶栏与关闭按钮 */
  compactToolbar?: {
    onStepWeek: (delta: number) => void;
    onJumpToday: () => void;
    onClose: () => void;
  };
}

export function WeekTimelinePanel({
  cursorISO,
  selectedDate,
  today,
  weekStartsOn,
  locale,
  tasks,
  selectedTaskId,
  listNames,
  listColorMap,
  dropPreview,
  onSelectDate,
  onSelectTask,
  onToggleComplete,
  onContextMenuTask,
  onResizeEnd,
  onClearTimeblock,
  compactToolbar,
}: WeekTimelinePanelProps) {
  const { t } = useI18n();
  const isZh = locale === "zh-CN";
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  });

  useEffect(() => {
    const el = timelineScrollRef.current;
    if (el) {
      el.scrollTop = Math.max(0, 8 * WEEK_HOUR_HEIGHT - 24);
    }
    const timer = setInterval(() => {
      const n = new Date();
      setNowMinutes(n.getHours() * 60 + n.getMinutes());
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  const weekCells = calendarWeekDays(cursorISO, weekStartsOn);
  const weekDates = weekCells.map((c) => c.iso);
  const weekdayEntries = Array.from({ length: 7 }, (_, i) => {
    const dow = (weekStartsOn + i) % 7;
    return {
      dow,
      label: t(`weekday.full.${dow}` as MessageKey),
      isWeekend: dow === 0 || dow === 6,
    };
  });

  const { allDayOrMulti, singleDayTimed } = partitionWeekCalendarTasks(tasks);
  const weekAllDayLanes = buildWeekSpanLanes(allDayOrMulti, weekDates);
  const weekAllDayLaneCount = weekAllDayLanes.reduce(
    (m, s) => Math.max(m, s.lane + 1),
    0,
  );
  const periodTitle = formatCalendarWeekRange(
    isoToDate(weekCells[0].iso),
    isoToDate(weekCells[6].iso),
    locale,
  );

  return (
    <div className={`cal-week-shell ${compactToolbar ? "compact-planner" : ""}`}>
      {compactToolbar ? (
        <div className="cal-planner-bar">
          <span className="cal-planner-title">{periodTitle}</span>
          <div className="cal-planner-bar-right">
            <div className="cal-planner-nav-group">
              <button
                type="button"
                className="cal-tool-btn cal-nav-arrow"
                aria-label={t("calendar.prev")}
                onClick={() => compactToolbar.onStepWeek(-1)}
              >
                <ChevronLeftIcon size={15} />
              </button>
              <button
                type="button"
                className="cal-tool-btn"
                onClick={compactToolbar.onJumpToday}
              >
                {t("calendar.today")}
              </button>
              <button
                type="button"
                className="cal-tool-btn cal-nav-arrow"
                aria-label={t("calendar.next")}
                onClick={() => compactToolbar.onStepWeek(1)}
              >
                <ChevronRightIcon size={15} />
              </button>
            </div>
            <button
              type="button"
              className="icon-btn cal-planner-close"
              aria-label={t("common.close")}
              onClick={compactToolbar.onClose}
            >
              <CloseSmallIcon size={16} />
            </button>
          </div>
        </div>
      ) : null}

      <div className="cal-week-top-header">
        <div className="cal-week-gutter" />
        {weekCells.map((cell, idx) => {
          const badge = isZh ? getChineseDayBadge(cell.iso) : null;
          const subLabel = isZh ? getChineseDaySubLabel(cell.iso) : null;
          const entry = weekdayEntries[idx];
          const isToday = cell.iso === today;
          const dayText =
            cell.day === 1
              ? isZh
                ? `${cell.month + 1}月1日`
                : `${EN_MONTH_SHORT[cell.month]} 1`
              : String(cell.day);
          return (
            <div
              key={cell.iso}
              className={`cal-week-head ${entry?.isWeekend ? "weekend" : ""} ${
                isToday ? "today" : ""
              } ${selectedDate === cell.iso ? "selected" : ""}`}
              onClick={() => onSelectDate(cell.iso)}
            >
              <div className="cal-week-head-top">
                <span className="cal-week-wd">{entry?.label ?? ""}</span>
                {!compactToolbar && subLabel ? (
                  <span className={`cal-lunar-label ${subLabel.kind}`}>
                    {subLabel.text}
                  </span>
                ) : null}
              </div>
              <div className="cal-week-head-bottom">
                <span
                  className={`cal-day-num ${isToday ? "today" : ""} ${
                    cell.day === 1 ? "month-start" : ""
                  }`}
                >
                  {dayText}
                </span>
                {badge ? (
                  <span className={`cal-cn-badge ${badge}`}>
                    {badge === "holiday"
                      ? t("calendar.holidayBadge")
                      : t("calendar.makeupBadge")}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="cal-week-allday-row">
        <div className="cal-week-gutter cal-week-allday-label">
          {t("calendar.allDay")}
        </div>
        <div className="cal-week-allday-grid">
          <div className="cal-week-allday-drop-cols">
            {weekCells.map((cell) => (
              <WeekAllDayDropCol
                key={cell.iso}
                iso={cell.iso}
                selected={selectedDate === cell.iso}
                onSelect={() => onSelectDate(cell.iso)}
              />
            ))}
          </div>
          <div
            className="cal-week-allday-lanes"
            style={{
              minHeight: `${Math.max(30, weekAllDayLaneCount * 24 + 6)}px`,
            }}
          >
            {weekAllDayLanes.map((seg) => (
              <CalendarSpanBar
                key={`wd:${seg.task.id}`}
                segment={seg}
                today={today}
                listAccent={listColorMap.get(seg.task.listId)}
                selected={selectedTaskId === seg.task.id}
                onSelect={() => onSelectTask(seg.task.id)}
                onToggleComplete={() => onToggleComplete(seg.task.id)}
                onContextMenu={(ev) => onContextMenuTask(seg.task, ev)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="cal-week-timeline-scroll" ref={timelineScrollRef}>
        <div
          className="cal-week-timeline-inner"
          style={{ height: `${24 * WEEK_HOUR_HEIGHT}px` }}
        >
          <div className="cal-week-time-axis">
            {HOURS.map((h) => (
              <div
                key={h}
                className="cal-week-axis-hour"
                style={{
                  height: `${WEEK_HOUR_HEIGHT}px`,
                  transform: h === 0 ? "translateY(2px)" : undefined,
                  position: h === 23 ? "relative" : undefined,
                }}
              >
                {`${String(h).padStart(2, "0")}:00`}
                {h === 23 ? (
                  <span
                    style={{
                      position: "absolute",
                      right: 6,
                      bottom: 2,
                      fontSize: "10.5px",
                      color: "var(--text-tertiary)",
                    }}
                  >
                    24:00
                  </span>
                ) : null}
              </div>
            ))}
          </div>
          <div className="cal-week-time-cols">
            {weekCells.map((cell, idx) => {
              const blocks = buildDayTimeBlocks(singleDayTimed, cell.iso);
              const isWeekend = weekdayEntries[idx]?.isWeekend ?? false;
              const isToday = cell.iso === today;
              const colPreview =
                dropPreview && dropPreview.iso === cell.iso
                  ? dropPreview
                  : null;
              return (
                <div
                  key={cell.iso}
                  className={`cal-week-day-track ${isWeekend ? "weekend" : ""} ${
                    selectedDate === cell.iso ? "selected" : ""
                  }`}
                  onClick={() => onSelectDate(cell.iso)}
                >
                  {HALF_HOUR_SLOTS.map((startMin) => (
                    <WeekHalfHourDropSlot
                      key={startMin}
                      iso={cell.iso}
                      startMinutes={startMin}
                    />
                  ))}
                  {colPreview ? (
                    <div
                      className="cal-week-drop-preview"
                      style={{
                        top: `${(colPreview.startMinutes / 60) * WEEK_HOUR_HEIGHT}px`,
                        height: `${Math.max(
                          22,
                          (colPreview.durationMinutes / 60) * WEEK_HOUR_HEIGHT,
                        )}px`,
                      }}
                    >
                      <span>
                        {minutesToHHmm(colPreview.startMinutes)}–
                        {minutesToHHmm(
                          Math.min(
                            1439,
                            colPreview.startMinutes +
                              colPreview.durationMinutes,
                          ),
                        )}
                      </span>
                    </div>
                  ) : null}
                  {isToday ? (
                    <div
                      className="cal-week-now-line"
                      title={`${String(Math.floor(nowMinutes / 60)).padStart(2, "0")}:${String(nowMinutes % 60).padStart(2, "0")}`}
                      style={{
                        top: `${(nowMinutes / 60) * WEEK_HOUR_HEIGHT}px`,
                      }}
                    >
                      <span className="cal-week-now-badge">
                        {`${String(Math.floor(nowMinutes / 60)).padStart(2, "0")}:${String(nowMinutes % 60).padStart(2, "0")}`}
                      </span>
                    </div>
                  ) : null}
                  {blocks.map((block) => (
                    <CalendarTimeBlockCard
                      key={`${block.task.id}:${cell.iso}`}
                      block={block}
                      today={today}
                      listName={listNames.get(block.task.listId)}
                      listAccent={listColorMap.get(block.task.listId)}
                      selected={selectedTaskId === block.task.id}
                      onSelect={() => onSelectTask(block.task.id)}
                      onToggleComplete={() => onToggleComplete(block.task.id)}
                      onContextMenu={(ev) => onContextMenuTask(block.task, ev)}
                      onResizeEnd={(nextEndMin) => onResizeEnd(block, nextEndMin)}
                      onClearTimeblock={
                        block.isTimeblock
                          ? () => onClearTimeblock(block.task.id)
                          : undefined
                      }
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CalendarSpanBar({
  segment,
  today,
  listAccent,
  selected,
  onSelect,
  onToggleComplete,
  onContextMenu,
}: {
  segment: CalendarSpanSegment;
  today: string;
  listAccent?: string;
  selected: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { t } = useI18n();
  const { task } = segment;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `span:${task.id}:${segment.startCol}:${segment.lane}`,
    data: { task },
  });
  const overdue = !isEventTask(task) && !task.completed && isTaskOverdueOnDate(task, today);
  const recurringOverdue = isRecurringOverdueOnDate(task, today);
  const isEvent = isEventTask(task);
  const eventEnd = task.dueDate ?? task.startDate;
  const eventPast = isEvent && Boolean(eventEnd && eventEnd < today);
  const timeText = resolveCalendarBarTime(task, t("calendar.allDay"));

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`cal-span-bar ${selected ? "selected" : ""} ${
        !isEvent && task.completed ? "done" : ""
      } ${overdue ? "overdue" : ""} ${
        recurringOverdue ? "recurring-overdue" : ""
      } ${isEvent ? "event" : ""} ${eventPast ? "event-past" : ""} ${
        segment.continuesBefore ? "cont-left" : ""
      } ${segment.continuesAfter ? "cont-right" : ""} ${
        isDragging ? "dragging" : ""
      }`}
      style={
        {
          gridColumn: `${segment.startCol + 1} / span ${segment.spanCols}`,
          gridRow: segment.lane + 1,
          ...(listAccent ? { ["--cal-item-accent" as string]: listAccent } : {}),
        } as CSSProperties
      }
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e);
      }}
    >
      {isEvent ? (
        <span
          className={`cal-pill-event-icon ${eventPast ? "past" : ""}`}
          aria-hidden="true"
        >
          {eventPast ? (
            <CalendarCheckIcon size={12} strokeWidth={1.8} />
          ) : (
            <CalendarIcon size={12} strokeWidth={1.8} />
          )}
        </span>
      ) : (
        <button
          type="button"
          className={`cal-pill-check ${task.completed ? "checked" : ""}`}
          aria-label={task.completed ? t("task.uncomplete") : t("task.complete")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete();
          }}
        >
          {task.completed ? <CheckSmallIcon size={10} strokeWidth={3} /> : null}
        </button>
      )}
      <span className="cal-pill-time">{timeText}</span>
      <span className="cal-span-title">{task.title}</span>
      {task.recurrence && !isEvent ? (
        <span
          className="cal-pill-repeat"
          role="img"
          title={t("task.repeating")}
          aria-label={t("task.repeating")}
        >
          <RepeatIcon size={11} strokeWidth={2.2} />
        </span>
      ) : null}
      {!isEvent && task.importance === "high" && !task.completed ? (
        <span className="cal-pill-star" aria-hidden>
          <StarFilledIcon size={10} />
        </span>
      ) : null}
    </div>
  );
}

function WeekAllDayDropCol({
  iso,
  selected,
  onSelect,
}: {
  iso: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `day:${iso}`,
    data: { iso },
  });
  return (
    <div
      ref={setNodeRef}
      className={`cal-week-allday-col ${selected ? "selected" : ""} ${
        isOver ? "drop-over" : ""
      }`}
      onClick={onSelect}
    />
  );
}

function WeekHalfHourDropSlot({
  iso,
  startMinutes,
}: {
  iso: string;
  startMinutes: number;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `slot:${iso}:${startMinutes}`,
    data: { iso, startMinutes },
  });
  const isHourBoundary = startMinutes % 60 === 0;
  return (
    <div
      ref={setNodeRef}
      className={`cal-week-half-slot ${isHourBoundary ? "hour-start" : "half-hour"} ${
        isOver ? "drop-over" : ""
      }`}
      style={{ height: `${SLOT_HEIGHT}px` }}
    />
  );
}

function CalendarTimeBlockCard({
  block,
  today,
  listName,
  listAccent,
  selected,
  onSelect,
  onToggleComplete,
  onContextMenu,
  onResizeEnd,
  onClearTimeblock,
}: {
  block: CalendarTimeBlock;
  today: string;
  listName?: string;
  listAccent?: string;
  selected: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onResizeEnd?: (nextEndMinutes: number) => void;
  onClearTimeblock?: () => void;
}) {
  const { t } = useI18n();
  const { task } = block;
  const [resizingEndMin, setResizingEndMin] = useState<number | null>(null);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `block:${task.id}:${block.startMinutes}`,
    data: { task },
    disabled: resizingEndMin !== null,
  });
  const overdue = !task.completed && isTaskOverdueOnDate(task, today);
  const recurringOverdue = isRecurringOverdueOnDate(task, today);
  const isEvent = isEventTask(task);
  const eventPast = isEvent && Boolean(task.dueDate && task.dueDate < today);
  const canResize =
    Boolean(onResizeEnd) &&
    (block.isTimeblock || (isEvent && !isMultiDaySpan(task)));
  const effectiveEnd = resizingEndMin ?? block.endMinutes;
  const top = (block.startMinutes / 60) * WEEK_HOUR_HEIGHT;
  const height = Math.max(
    22,
    ((effectiveEnd - block.startMinutes) / 60) * WEEK_HOUR_HEIGHT,
  );
  const widthPct = 100 / block.totalColumns;
  const leftPct = block.column * widthPct;
  const timeRange =
    resizingEndMin !== null
      ? `${minutesToHHmm(block.startMinutes)}–${minutesToHHmm(Math.min(1439, resizingEndMin))}`
      : block.isTimeblock && task.timeblock
        ? `${task.timeblock.startTime}–${task.timeblock.endTime}`
        : task.startTime && task.dueTime
          ? `${task.startTime}–${task.dueTime}`
          : (task.startTime ?? task.dueTime ?? "");

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canResize || !onResizeEnd) return;
    e.stopPropagation();
    e.preventDefault();
    const startY = e.clientY;
    const baseEnd = block.endMinutes;
    let latestEnd = baseEnd;
    setResizingEndMin(baseEnd);

    const onMove = (ev: PointerEvent) => {
      const deltaMinutes = ((ev.clientY - startY) / WEEK_HOUR_HEIGHT) * 60;
      const snapped = Math.round((baseEnd + deltaMinutes) / 15) * 15;
      latestEnd = Math.max(block.startMinutes + 15, Math.min(1439, snapped));
      setResizingEndMin(latestEnd);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setResizingEndMin(null);
      if (latestEnd !== baseEnd) {
        onResizeEnd(latestEnd);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`cal-time-block ${selected ? "selected" : ""} ${
        !isEvent && task.completed ? "done" : ""
      } ${overdue && !block.isTimeblock ? "overdue" : ""} ${
        recurringOverdue ? "recurring-overdue" : ""
      } ${isEvent ? "event" : ""} ${block.isTimeblock ? "is-timeblock" : ""} ${
        eventPast ? "event-past" : ""
      } ${isDragging ? "dragging" : ""} ${resizingEndMin !== null ? "resizing" : ""}`}
      style={
        {
          top: `${top}px`,
          height: `${height}px`,
          left: `calc(${leftPct}% + 2px)`,
          width: `calc(${widthPct}% - 4px)`,
          ...(listAccent ? { ["--cal-item-accent" as string]: listAccent } : {}),
        } as CSSProperties
      }
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e);
      }}
    >
      {onClearTimeblock ? (
        <button
          type="button"
          className="cal-time-block-clear"
          title={t("calendar.timeblockClear")}
          aria-label={t("calendar.timeblockClear")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClearTimeblock();
          }}
        >
          <CloseSmallIcon size={11} strokeWidth={2.2} />
        </button>
      ) : null}
      <div className="cal-time-block-inner">
        {isEvent ? (
          <span
            className={`cal-pill-event-icon ${eventPast ? "past" : ""}`}
            aria-hidden="true"
          >
            {eventPast ? (
              <CalendarCheckIcon size={12} strokeWidth={1.8} />
            ) : (
              <CalendarIcon size={12} strokeWidth={1.8} />
            )}
          </span>
        ) : (
          <button
            type="button"
            className={`cal-pill-check ${task.completed ? "checked" : ""}`}
            aria-label={task.completed ? t("task.uncomplete") : t("task.complete")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete();
            }}
          >
            {task.completed ? <CheckSmallIcon size={10} strokeWidth={3} /> : null}
          </button>
        )}
        <div className="cal-time-block-body">
          <span
            className={`cal-time-block-title ${height >= 54 ? "multiline" : ""}`}
          >
            {task.title}
          </span>
          {height >= 36 ? (
            <div className="cal-time-block-meta">
              <span>{timeRange}</span>
              {task.recurrence && !isEvent ? (
                <span
                  className="cal-time-block-repeat"
                  role="img"
                  title={t("task.repeating")}
                  aria-label={t("task.repeating")}
                >
                  <RepeatIcon size={10} strokeWidth={2.2} />
                </span>
              ) : null}
              {listName ? (
                <span className="cal-time-block-list">· {listName}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {canResize ? (
        <div
          className="cal-time-resize-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("calendar.timeblockResizeAria")}
          onPointerDown={handleResizePointerDown}
          onClick={(e) => e.stopPropagation()}
        />
      ) : null}
    </div>
  );
}
