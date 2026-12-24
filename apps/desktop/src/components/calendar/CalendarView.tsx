import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  DEFAULT_TIMEBLOCK_MINUTES,
  activeLists,
  activeTasks,
  addDaysISO,
  addMinutesToDateTime,
  buildCalendarAgendaSections,
  buildTaskTimeblock,
  buildWeekSpanLanes,
  calendarMonthGrid,
  calendarWeekDays,
  dateToISO,
  diffDateTimeMinutes,
  formatCalendarWeekRange,
  formatShortMonthDayWeekday,
  formatSpanProgressLabel,
  formatTaskScheduleLabel,
  formatYearMonth,
  getChineseDayBadge,
  getChineseDaySubLabel,
  getTaskSpanDays,
  groupTasksByCalendarDate,
  hasTaskTimeblock,
  isCalendarItemEnded,
  isEventTask,
  isRecurringOverdueOnDate,
  isSpanTask,
  isTaskAllDay,
  isTaskOverdueOnDate,
  isoToDate,
  listAccentColor,
  minutesToHHmm,
  normalizeTaskSchedule,
  resizeTaskTimeblock,
  resolveTaskReminderTimestamps,
  resolveWeekStartsOn,
  sanitizeTaskTimeblock,
  taskCalendarDate,
  taskToScheduleFields,
  timeblockDurationMinutes,
  todayISO,
  type CalendarAgendaSection,
  type CalendarDayCell,
  type ChineseDaySubLabel,
  type MessageKey,
  type Task,
} from "@macrohard-todo/core";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import {
  AttachIcon,
  BellIcon,
  CalendarCheckIcon,
  CalendarIcon,
  CheckSmallIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CompletedIcon,
  HourglassIcon,
  NoteIcon,
  RepeatIcon,
  StarFilledIcon,
  StarOutlineIcon,
} from "../ui/icons";
import {
  CalendarSpanBar,
  WeekTimelinePanel,
  resolveCalendarBarTime,
  type WeekDropPreview,
} from "./WeekTimelinePanel";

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

type CalendarMode = "month" | "week" | "agenda";

interface CalendarViewProps {
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  onSelectTask: (taskId: string) => void;
  onContextMenuTask: (task: Task, event: ReactMouseEvent<HTMLElement>) => void;
  listNames: Map<string, string>;
}

const MONTH_MAX_PILLS = 10;

function isMultiDaySpan(task: Task): boolean {
  return isSpanTask(task) && Boolean(task.dueDate && task.dueDate > task.startDate!);
}

export function CalendarView({
  selectedDate,
  onSelectDate,
  onSelectTask,
  onContextMenuTask,
  listNames,
}: CalendarViewProps) {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const selectedTaskId = useStore((s) => s.selectedTaskId);
  const toggleComplete = useStore((s) => s.toggleComplete);
  const toggleImportance = useStore((s) => s.toggleImportance);
  const updateTask = useStore((s) => s.updateTask);
  const setTaskTimeblock = useStore((s) => s.setTaskTimeblock);

  const today = todayISO();
  const isZh = locale === "zh-CN";
  const [mode, setMode] = useState<CalendarMode>("month");
  const [cursorISO, setCursorISO] = useState<string>(today);
  const [showEnded, setShowEnded] = useState(true);
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const [dropPreview, setDropPreview] = useState<WeekDropPreview | null>(null);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(() => isoToDate(today).getFullYear());
  const [showPastAgenda, setShowPastAgenda] = useState(false);
  const monthPickerRef = useRef<HTMLDivElement>(null);
  const monthGridRef = useRef<HTMLDivElement>(null);
  const agendaScrollRef = useRef<HTMLDivElement>(null);
  const [cellRowHeight, setCellRowHeight] = useState(110);

  const isDark =
    db.settings.theme === "dark" ||
    (db.settings.theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  const allLists = useMemo(() => activeLists(db), [db]);
  const listColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of allLists) {
      map.set(list.id, listAccentColor(list.theme, isDark));
    }
    return map;
  }, [allLists, isDark]);

  useEffect(() => {
    if (!monthPickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        monthPickerRef.current &&
        !monthPickerRef.current.contains(e.target as Node)
      ) {
        setMonthPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMonthPickerOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [monthPickerOpen]);

  const weekStartsOn = useMemo(
    () => resolveWeekStartsOn(db.settings.weekStartsOn),
    [db.settings.weekStartsOn],
  );

  const weekdayEntries = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const dow = (weekStartsOn + i) % 7;
        return {
          dow,
          isWeekend: dow === 0 || dow === 6,
          label: t(`weekday.full.${dow}` as MessageKey),
        };
      }),
    [weekStartsOn, t],
  );

  const cursorDate = useMemo(() => isoToDate(cursorISO), [cursorISO]);

  const monthCells = useMemo(
    () =>
      calendarMonthGrid(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        weekStartsOn,
      ),
    [cursorDate, weekStartsOn],
  );

  const monthWeekRows = useMemo(() => {
    const rows: CalendarDayCell[][] = [];
    for (let i = 0; i < monthCells.length; i += 7) {
      rows.push(monthCells.slice(i, i + 7));
    }
    return rows;
  }, [monthCells]);

  const weekRowCount = Math.max(1, monthWeekRows.length);

  useEffect(() => {
    if (mode !== "month") return;
    const el = monthGridRef.current;
    if (!el) return;
    const recompute = () => {
      const rowH = el.clientHeight / weekRowCount;
      if (rowH > 0) setCellRowHeight(rowH);
    };
    recompute();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(recompute);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode, weekRowCount]);

  const weekCells = useMemo(
    () => calendarWeekDays(cursorISO, weekStartsOn),
    [cursorISO, weekStartsOn],
  );

  const visibleTasks = useMemo(() => {
    return activeTasks(db).filter(
      (item) => showEnded || !isCalendarItemEnded(item, today),
    );
  }, [db, showEnded, today]);

  const tasksByDate = useMemo(() => {
    return groupTasksByCalendarDate(db, {
      includeCompleted: showEnded,
      includePastEvents: showEnded,
      includeTodos: true,
      today,
    });
  }, [db, showEnded, today]);

  const multiDayTasks = useMemo(
    () => visibleTasks.filter(isMultiDaySpan),
    [visibleTasks],
  );

  const agendaData = useMemo(
    () => buildCalendarAgendaSections(visibleTasks, today),
    [visibleTasks, today],
  );

  const periodTitle = useMemo(() => {
    if (mode === "agenda") {
      return t("calendar.agendaTitle");
    }
    if (mode === "month") {
      return formatYearMonth(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        locale,
      );
    }
    const first = isoToDate(weekCells[0].iso);
    const last = isoToDate(weekCells[6].iso);
    return formatCalendarWeekRange(first, last, locale);
  }, [mode, cursorDate, weekCells, locale]);

  const stepPeriod = (delta: number) => {
    if (mode === "month") {
      const next = new Date(
        cursorDate.getFullYear(),
        cursorDate.getMonth() + delta,
        1,
      );
      setCursorISO(dateToISO(next));
    } else {
      const next = addDaysISO(cursorISO, delta * 7);
      setCursorISO(next);
      onSelectDate(next);
    }
  };

  const jumpToday = () => {
    setCursorISO(today);
    onSelectDate(today);
    if (mode === "agenda" && agendaScrollRef.current) {
      agendaScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const resolveDraggedDuration = (task: Task): number => {
    if (!isEventTask(task)) {
      const tb = sanitizeTaskTimeblock(task.timeblock);
      return tb ? timeblockDurationMinutes(tb) : DEFAULT_TIMEBLOCK_MINUTES;
    }
    if (task.startDate && task.dueDate && task.startTime && task.dueTime) {
      return Math.max(
        30,
        diffDateTimeMinutes(
          task.startDate,
          task.startTime,
          task.dueDate,
          task.dueTime,
        ),
      );
    }
    return DEFAULT_TIMEBLOCK_MINUTES;
  };

  const handleDragStart = (event: DragStartEvent) => {
    const task = event.active.data.current?.task as Task | undefined;
    if (task) setDraggingTask(task);
    setDropPreview(null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const task = event.active.data.current?.task as Task | undefined;
    const overId = event.over ? String(event.over.id) : "";
    if (!task || !overId.startsWith("slot:")) {
      setDropPreview((prev) => (prev ? null : prev));
      return;
    }
    const [, targetISO, minStr] = overId.split(":");
    const startMinutes = Number(minStr);
    if (!targetISO || !Number.isFinite(startMinutes)) {
      setDropPreview(null);
      return;
    }
    const durationMinutes = resolveDraggedDuration(task);
    setDropPreview((prev) =>
      prev &&
      prev.iso === targetISO &&
      prev.startMinutes === startMinutes &&
      prev.durationMinutes === durationMinutes
        ? prev
        : { iso: targetISO, startMinutes, durationMinutes },
    );
  };

  const handleDragCancel = () => {
    setDraggingTask(null);
    setDropPreview(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setDraggingTask(null);
    setDropPreview(null);
    const overId = event.over ? String(event.over.id) : "";
    const task = event.active.data.current?.task as Task | undefined;
    if (!task) return;

    if (overId === "backlog:drop") {
      if (hasTaskTimeblock(task)) {
        setTaskTimeblock(task.id, null);
      }
      return;
    }

    if (overId.startsWith("day:")) {
      const targetISO = overId.slice(4);
      if (taskCalendarDate(task) === targetISO) return;
      if (hasTaskTimeblock(task) && task.timeblock) {
        setTaskTimeblock(task.id, {
          ...task.timeblock,
          date: targetISO,
        });
        onSelectDate(targetISO);
        return;
      }
      const base = taskToScheduleFields(task);
      if (isSpanTask(task)) {
        const spanDays = getTaskSpanDays(task);
        const next = normalizeTaskSchedule({
          ...base,
          startDate: targetISO,
          dueDate: addDaysISO(targetISO, spanDays),
        });
        updateTask(task.id, next);
      } else {
        const next = normalizeTaskSchedule({
          ...base,
          dueDate: targetISO,
        });
        updateTask(task.id, next);
      }
      onSelectDate(targetISO);
      return;
    }

    if (overId.startsWith("slot:")) {
      const [, targetISO, minStr] = overId.split(":");
      const startMinutes = Number(minStr);
      if (!targetISO || !Number.isFinite(startMinutes)) return;
      if (isEventTask(task)) {
        const newStartTime = minutesToHHmm(startMinutes);
        const base = taskToScheduleFields(task);
        const prevDuration = resolveDraggedDuration(task);
        const end = addMinutesToDateTime(targetISO, newStartTime, prevDuration);
        const next = normalizeTaskSchedule(
          {
            ...base,
            startDate: targetISO,
            startTime: newStartTime,
            dueDate: end.iso,
            dueTime: end.time,
            isAllDay: false,
          },
          base,
          { kind: "event" },
        );
        updateTask(task.id, next);
      } else {
        const duration = resolveDraggedDuration(task);
        setTaskTimeblock(
          task.id,
          buildTaskTimeblock(targetISO, startMinutes, duration),
        );
      }
      onSelectDate(targetISO);
    }
  };

  return (
    <div className="calendar-root">
      <div className="calendar-surface">
        <div className="calendar-toolbar">
          <div className="calendar-nav">
            <button
              type="button"
              className="cal-tool-btn cal-today-btn"
              onClick={jumpToday}
            >
              {t("calendar.today")}
            </button>
            {mode !== "agenda" ? (
              <>
                <button
                  type="button"
                  className="cal-tool-btn cal-nav-arrow"
                  aria-label={t("calendar.prev")}
                  onClick={() => stepPeriod(-1)}
                >
                  <ChevronLeftIcon size={16} />
                </button>
                <button
                  type="button"
                  className="cal-tool-btn cal-nav-arrow"
                  aria-label={t("calendar.next")}
                  onClick={() => stepPeriod(1)}
                >
                  <ChevronRightIcon size={16} />
                </button>
                <div className="cal-period-wrap" ref={monthPickerRef}>
                  <button
                    type="button"
                    className={`calendar-period-btn ${monthPickerOpen ? "open" : ""}`}
                    aria-expanded={monthPickerOpen}
                    onClick={() => {
                      if (!monthPickerOpen) {
                        setPickerYear(cursorDate.getFullYear());
                      }
                      setMonthPickerOpen((v) => !v);
                    }}
                  >
                    <span className="calendar-period-title">{periodTitle}</span>
                    <ChevronDownIcon size={14} className="cal-period-chevron" />
                  </button>
                  {monthPickerOpen ? (
                    <div className="cal-month-picker" role="dialog">
                      <div className="cal-mp-head">
                        <button
                          type="button"
                          className="cal-mp-nav"
                          aria-label={t("calendar.prev")}
                          onClick={() => setPickerYear((y) => y - 1)}
                        >
                          <ChevronLeftIcon size={14} />
                        </button>
                        <span className="cal-mp-year">
                          {isZh ? `${pickerYear}年` : String(pickerYear)}
                        </span>
                        <button
                          type="button"
                          className="cal-mp-nav"
                          aria-label={t("calendar.next")}
                          onClick={() => setPickerYear((y) => y + 1)}
                        >
                          <ChevronRightIcon size={14} />
                        </button>
                      </div>
                      <div className="cal-mp-grid">
                        {Array.from({ length: 12 }, (_, m) => {
                          const todayDate = isoToDate(today);
                          const isCurrentMonth =
                            pickerYear === todayDate.getFullYear() &&
                            m === todayDate.getMonth();
                          const isActive =
                            pickerYear === cursorDate.getFullYear() &&
                            m === cursorDate.getMonth();
                          return (
                            <button
                              key={m}
                              type="button"
                              className={`cal-mp-item ${isActive ? "active" : ""} ${
                                isCurrentMonth ? "today" : ""
                              }`}
                              onClick={() => {
                                const target = dateToISO(new Date(pickerYear, m, 1));
                                setCursorISO(target);
                                if (mode === "week") {
                                  onSelectDate(target);
                                }
                                setMonthPickerOpen(false);
                              }}
                            >
                              {isZh ? `${m + 1}月` : EN_MONTH_SHORT[m]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <span className="calendar-period-title cal-agenda-heading">
                {periodTitle}
              </span>
            )}
        </div>

        <div className="calendar-controls">
          <button
            type="button"
            className={`cal-tool-btn cal-ended-btn ${showEnded ? "active" : ""}`}
            aria-pressed={showEnded}
            title={
              showEnded
                ? t("calendar.hideEndedTitle")
                : t("calendar.showEndedTitle")
            }
            onClick={() => setShowEnded((v) => !v)}
          >
            <CompletedIcon size={14} strokeWidth={1.7} />
            <span>{t("calendar.endedToggle")}</span>
          </button>
          <div className="cal-mode-switch" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "month"}
              className={`cal-mode-tab ${mode === "month" ? "active" : ""}`}
              onClick={() => setMode("month")}
            >
              {t("calendar.month")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "week"}
              className={`cal-mode-tab ${mode === "week" ? "active" : ""}`}
              onClick={() => {
                setCursorISO(selectedDate);
                setMode("week");
              }}
            >
              {t("calendar.week")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "agenda"}
              className={`cal-mode-tab ${mode === "agenda" ? "active" : ""}`}
              onClick={() => {
                setMonthPickerOpen(false);
                setMode("agenda");
              }}
            >
              {t("calendar.agenda")}
            </button>
          </div>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        {mode === "agenda" ? (
          <div className="cal-agenda-scroll" ref={agendaScrollRef}>
            {agendaData.upcomingCount === 0 && agendaData.pastCount === 0 ? (
              <div className="cal-agenda-empty">
                <CalendarIcon size={36} strokeWidth={1.4} className="cal-agenda-empty-icon" />
                <div className="cal-agenda-empty-title">
                  {t("calendar.noUpcomingTasks")}
                </div>
              </div>
            ) : (
              <>
                {agendaData.upcoming.map((section) => (
                  <DesktopAgendaSection
                    key={section.date}
                    section={section}
                    today={today}
                    isZh={isZh}
                    locale={locale}
                    listNames={listNames}
                    listColorMap={listColorMap}
                    selectedTaskId={selectedTaskId}
                    onSelectDate={onSelectDate}
                    onSelectTask={onSelectTask}
                    onToggleComplete={toggleComplete}
                    onToggleStar={toggleImportance}
                    onContextMenuTask={onContextMenuTask}
                  />
                ))}
                {agendaData.pastCount > 0 ? (
                  <div className="cal-agenda-past-wrap">
                    <button
                      type="button"
                      className="cal-agenda-past-toggle"
                      aria-expanded={showPastAgenda || agendaData.upcomingCount === 0}
                      onClick={() => setShowPastAgenda((v) => !v)}
                    >
                      {showPastAgenda || agendaData.upcomingCount === 0 ? (
                        <ChevronDownIcon size={14} />
                      ) : (
                        <ChevronRightIcon size={14} />
                      )}
                      <span>{t("calendar.pastSection")}</span>
                      <span className="cal-agenda-past-count">{agendaData.pastCount}</span>
                    </button>
                    {showPastAgenda || agendaData.upcomingCount === 0
                      ? agendaData.past.map((section) => (
                          <DesktopAgendaSection
                            key={section.date}
                            section={section}
                            today={today}
                            isZh={isZh}
                            locale={locale}
                            listNames={listNames}
                            listColorMap={listColorMap}
                            selectedTaskId={selectedTaskId}
                            onSelectDate={onSelectDate}
                            onSelectTask={onSelectTask}
                            onToggleComplete={toggleComplete}
                            onToggleStar={toggleImportance}
                            onContextMenuTask={onContextMenuTask}
                          />
                        ))
                      : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : mode === "month" ? (
          <div className="cal-month-wrap">
            <div className="cal-weekday-row">
              {weekdayEntries.map((entry) => (
                <div
                  key={entry.dow}
                  className={`cal-weekday-head ${entry.isWeekend ? "weekend" : ""}`}
                >
                  {entry.label}
                </div>
              ))}
            </div>
            <div
              ref={monthGridRef}
              className="cal-month-rows"
              style={{
                gridTemplateRows: `repeat(${weekRowCount}, minmax(0, 1fr))`,
              }}
            >
              {monthWeekRows.map((rowCells) => {
                const rowDates = rowCells.map((c) => c.iso);
                const spanLanes = buildWeekSpanLanes(multiDayTasks, rowDates);
                const maxSpanLanes = Math.min(
                  3,
                  spanLanes.reduce((m, s) => Math.max(m, s.lane + 1), 0),
                );
                const visibleSpans = spanLanes.filter((s) => s.lane < maxSpanLanes);
                const spanTaskIds = new Set(visibleSpans.map((s) => s.task.id));
                return (
                  <div key={rowDates[0]} className="cal-month-week-row">
                    <div className="cal-month-week-cells">
                      {rowCells.map((cell, idx) => {
                        const allItems = tasksByDate.get(cell.iso) ?? [];
                        const singleDayItems = allItems.filter(
                          (item) => !spanTaskIds.has(item.id),
                        );
                        const badge = isZh ? getChineseDayBadge(cell.iso) : null;
                        const subLabel = isZh ? getChineseDaySubLabel(cell.iso) : null;
                        const isWeekend = weekdayEntries[idx]?.isWeekend ?? false;
                        return (
                          <CalendarDayCellBox
                            key={cell.iso}
                            cell={cell}
                            today={today}
                            selected={selectedDate === cell.iso}
                            isWeekend={isWeekend}
                            badge={badge}
                            subLabel={subLabel}
                            items={singleDayItems}
                            spanTopReserve={maxSpanLanes * 22}
                            rowHeight={cellRowHeight}
                            selectedTaskId={selectedTaskId}
                            onSelectDay={() => onSelectDate(cell.iso)}
                            onExpandDay={() => {
                              onSelectDate(cell.iso);
                              setCursorISO(cell.iso);
                              setMode("week");
                            }}
                            onSelectTask={onSelectTask}
                            listColorMap={listColorMap}
                            onToggleComplete={toggleComplete}
                            onContextMenuTask={onContextMenuTask}
                          />
                        );
                      })}
                    </div>
                    {visibleSpans.length > 0 ? (
                      <div className="cal-month-span-layer">
                        {visibleSpans.map((seg) => (
                          <CalendarSpanBar
                            key={`${seg.task.id}:${rowDates[0]}`}
                            segment={seg}
                            today={today}
                            listAccent={listColorMap.get(seg.task.listId)}
                            selected={selectedTaskId === seg.task.id}
                            onSelect={() => onSelectTask(seg.task.id)}
                            onToggleComplete={() => toggleComplete(seg.task.id)}
                            onContextMenu={(ev) => onContextMenuTask(seg.task, ev)}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <WeekTimelinePanel
            cursorISO={cursorISO}
            selectedDate={selectedDate}
            today={today}
            weekStartsOn={weekStartsOn}
            locale={locale}
            tasks={visibleTasks}
            selectedTaskId={selectedTaskId}
            listNames={listNames}
            listColorMap={listColorMap}
            dropPreview={dropPreview}
            onSelectDate={onSelectDate}
            onSelectTask={onSelectTask}
            onToggleComplete={toggleComplete}
            onContextMenuTask={onContextMenuTask}
            onResizeEnd={(block, nextEndMin) => {
              if (block.isTimeblock && block.task.timeblock) {
                setTaskTimeblock(
                  block.task.id,
                  resizeTaskTimeblock(block.task.timeblock, nextEndMin),
                );
              } else if (isEventTask(block.task)) {
                updateTask(block.task.id, {
                  dueTime: minutesToHHmm(Math.min(1439, nextEndMin)),
                });
              }
            }}
            onClearTimeblock={(taskId) => setTaskTimeblock(taskId, null)}
          />
        )}

        <DragOverlay dropAnimation={null}>
          {draggingTask ? (
            <div className="cal-pill cal-pill-overlay">
              <span className="cal-pill-title">{draggingTask.title}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      </div>
    </div>
  );
}

function CalendarTaskPill({
  task,
  today,
  selected,
  listName,
  listAccent,
  showListName,
  onSelect,
  onToggleComplete,
  onContextMenu,
}: {
  task: Task;
  today: string;
  selected: boolean;
  listName?: string;
  listAccent?: string;
  showListName?: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });
  const overdue = !isEventTask(task) && !task.completed && isTaskOverdueOnDate(task, today);
  const recurringOverdue = isRecurringOverdueOnDate(task, today);
  const isEvent = isEventTask(task);
  const tb = !isEvent ? sanitizeTaskTimeblock(task.timeblock) : undefined;
  const eventEnd = task.dueDate ?? task.startDate;
  const eventPast = isEvent && Boolean(eventEnd && eventEnd < today);
  const timeText = resolveCalendarBarTime(task, t("calendar.allDay"));

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`cal-pill ${selected ? "selected" : ""} ${
        !isEvent && task.completed ? "done" : ""
      } ${overdue && !tb ? "overdue" : ""} ${
        recurringOverdue ? "recurring-overdue" : ""
      } ${isEvent ? "event" : ""} ${tb ? "is-timeblock" : ""} ${
        eventPast ? "event-past" : ""
      } ${!isEvent && task.importance === "high" ? "important" : ""} ${
        isDragging ? "dragging" : ""
      }`}
      style={
        listAccent
          ? ({ ["--cal-item-accent" as string]: listAccent } as CSSProperties)
          : undefined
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
      <div className="cal-pill-body">
        <span className="cal-pill-title">{task.title}</span>
        {showListName && listName ? (
          <span className="cal-pill-sub">{listName}</span>
        ) : null}
      </div>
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
          <StarFilledIcon size={11} />
        </span>
      ) : null}
    </div>
  );
}

function CalendarDayCellBox({
  cell,
  today,
  selected,
  isWeekend,
  badge,
  subLabel,
  items,
  spanTopReserve,
  rowHeight,
  selectedTaskId,
  listColorMap,
  onSelectDay,
  onExpandDay,
  onSelectTask,
  onToggleComplete,
  onContextMenuTask,
}: {
  cell: CalendarDayCell;
  today: string;
  selected: boolean;
  isWeekend: boolean;
  badge: "holiday" | "makeup" | null;
  subLabel: ChineseDaySubLabel | null;
  items: Task[];
  spanTopReserve: number;
  rowHeight: number;
  selectedTaskId: string | null;
  listColorMap: Map<string, string>;
  onSelectDay: () => void;
  onExpandDay: () => void;
  onSelectTask: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onContextMenuTask: (task: Task, event: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { t } = useI18n();
  const { isOver, setNodeRef } = useDroppable({
    id: `day:${cell.iso}`,
    data: { iso: cell.iso },
  });
  const isToday = cell.iso === today;
  const visibleLimit = Math.max(
    1,
    Math.min(
      MONTH_MAX_PILLS,
      Math.floor((rowHeight - 33 - spanTopReserve) / 22),
    ),
  );
  const shown = items.slice(0, visibleLimit);
  const overflow = items.length - shown.length;

  return (
    <div
      ref={setNodeRef}
      className={`cal-cell ${cell.inMonth ? "" : "outside"} ${
        isWeekend ? "weekend" : ""
      } ${isToday ? "today" : ""} ${selected ? "selected" : ""} ${
        isOver ? "drop-over" : ""
      }`}
      onClick={onSelectDay}
    >
      <div className="cal-cell-head">
        <span className={`cal-day-num ${isToday ? "today" : ""}`}>
          {cell.day}
        </span>
        {badge ? (
          <span className={`cal-cn-badge ${badge}`}>
            {badge === "holiday"
              ? t("calendar.holidayBadge")
              : t("calendar.makeupBadge")}
          </span>
        ) : null}
        {subLabel ? (
          <span className={`cal-lunar-label ${subLabel.kind}`}>
            {subLabel.text}
          </span>
        ) : null}
      </div>

      <div
        className="cal-cell-items"
        style={spanTopReserve > 0 ? { paddingTop: `${spanTopReserve}px` } : undefined}
      >
        {shown.map((task, idx) => {
          const isLastWithMore = overflow > 0 && idx === shown.length - 1;
          const pill = (
            <CalendarTaskPill
              key={task.id}
              task={task}
              today={today}
              listAccent={listColorMap.get(task.listId)}
              selected={selectedTaskId === task.id}
              onSelect={() => onSelectTask(task.id)}
              onToggleComplete={() => onToggleComplete(task.id)}
              onContextMenu={(ev) => onContextMenuTask(task, ev)}
            />
          );
          if (!isLastWithMore) return pill;
          return (
            <div key={task.id} className="cal-pill-last-row">
              {pill}
              <button
                type="button"
                className="cal-more-chip"
                title={t("calendar.moreCount", { count: overflow })}
                aria-label={t("calendar.moreCount", { count: overflow })}
                onClick={(e) => {
                  e.stopPropagation();
                  onExpandDay();
                }}
              >
                +{overflow}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DesktopAgendaSection({
  section,
  today,
  isZh,
  locale,
  listNames,
  listColorMap,
  selectedTaskId,
  onSelectDate,
  onSelectTask,
  onToggleComplete,
  onToggleStar,
  onContextMenuTask,
}: {
  section: CalendarAgendaSection;
  today: string;
  isZh: boolean;
  locale: "zh-CN" | "en";
  listNames: Map<string, string>;
  listColorMap: Map<string, string>;
  selectedTaskId: string | null;
  onSelectDate: (iso: string) => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onToggleStar: (taskId: string) => void;
  onContextMenuTask: (task: Task, event: ReactMouseEvent<HTMLElement>) => void;
}) {
  const { t } = useI18n();
  const dateObj = isoToDate(section.date);
  const todayYear = isoToDate(today).getFullYear();
  const baseDateText = formatShortMonthDayWeekday(dateObj.getTime(), locale);
  const fullDateText =
    dateObj.getFullYear() !== todayYear
      ? isZh
        ? `${dateObj.getFullYear()}年${baseDateText}`
        : `${baseDateText}, ${dateObj.getFullYear()}`
      : baseDateText;
  const prefix = section.isToday
    ? t("calendar.today")
    : section.isTomorrow
      ? t("date.tomorrow")
      : null;
  const cnBadge = isZh ? getChineseDayBadge(section.date) : null;
  const cnSub = isZh ? getChineseDaySubLabel(section.date) : null;

  return (
    <section
      className={`cal-agenda-group ${section.isToday ? "today" : ""} ${
        section.isPast ? "past" : ""
      }`}
    >
      <div
        className="cal-agenda-date-head"
        onClick={() => onSelectDate(section.date)}
      >
        {prefix ? (
          <span
            className={`cal-agenda-day-pill ${section.isToday ? "today" : ""}`}
          >
            {prefix}
          </span>
        ) : null}
        <span className="cal-agenda-date-label">{fullDateText}</span>
        {cnSub ? (
          <span
            className={`cal-agenda-lunar ${cnSub.kind === "festival" ? "festival" : ""}`}
          >
            {cnSub.text}
          </span>
        ) : null}
        {cnBadge ? (
          <span
            className={`cal-cn-badge ${cnBadge === "holiday" ? "holiday" : "makeup"}`}
          >
            {t(
              cnBadge === "holiday"
                ? "calendar.holidayBadge"
                : "calendar.makeupBadge",
            )}
          </span>
        ) : null}
        <span className="cal-agenda-date-count">{section.tasks.length}</span>
      </div>

      <div className="cal-agenda-rows">
        {section.tasks.map((task) => {
          const isEvent = isEventTask(task);
          const allDay = isTaskAllDay(task);
          const eventPast =
            isEvent && Boolean((task.dueDate ?? task.startDate) && (task.dueDate ?? task.startDate)! < today);
          const tb = !isEvent ? sanitizeTaskTimeblock(task.timeblock) : undefined;
          const overdue =
            !isEvent && !tb && !task.completed && isTaskOverdueOnDate(task, today);
          const spanProgress =
            isEvent || !task.completed
              ? formatSpanProgressLabel(task, today, locale)
              : null;
          const rawScheduleLabel = formatTaskScheduleLabel(task, locale);
          // 单日日程时间与日期已在分组标题+左侧时间列完整展示，仅跨天日程或带不同截止日的待办显示副时间标签
          const scheduleLabel = isEvent
            ? isMultiDaySpan(task)
              ? rawScheduleLabel
              : null
            : tb
              ? rawScheduleLabel
              : task.dueDate && task.dueDate !== section.date
                ? rawScheduleLabel
                : null;
          const listName = listNames.get(task.listId);
          const listAccent = listColorMap.get(task.listId);
          const timeSlot = isEvent
            ? allDay
              ? t("calendar.allDay")
              : task.startTime && task.dueTime
                ? `${task.startTime}–${task.dueTime}`
                : task.startTime ?? task.dueTime ?? t("calendar.allDay")
            : tb
              ? `${tb.startTime}–${tb.endTime}`
              : task.dueTime ?? t("calendar.allDay");
          const reminderCount = resolveTaskReminderTimestamps(task).length;
          const attachments = (task.attachments ?? []).filter(
            (a) => !a.deletedAt,
          ).length;
          const hasNotes = Boolean(task.notes && task.notes.trim().length > 0);

          return (
            <div
              key={task.id}
              className={`cal-agenda-row ${isEvent ? "is-event" : "is-todo"} ${
                !isEvent && task.completed ? "done" : ""
              } ${eventPast ? "event-past" : ""} ${overdue ? "overdue" : ""} ${
                selectedTaskId === task.id ? "selected" : ""
              }`}
              style={
                listAccent
                  ? ({ ["--cal-item-accent" as string]: listAccent } as CSSProperties)
                  : undefined
              }
              onClick={() => {
                onSelectDate(section.date);
                onSelectTask(task.id);
              }}
              onContextMenu={(ev) => onContextMenuTask(task, ev)}
            >
              <div className="cal-agenda-lead">
                {isEvent ? (
                  <span
                    className={`cal-agenda-event-icon ${eventPast ? "past" : ""}`}
                    aria-hidden="true"
                  >
                    {eventPast ? (
                      <CalendarCheckIcon size={15} strokeWidth={1.6} />
                    ) : (
                      <CalendarIcon size={15} strokeWidth={1.6} />
                    )}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={`cal-pill-check ${task.completed ? "checked" : ""}`}
                    aria-label={
                      task.completed ? t("task.uncomplete") : t("task.complete")
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleComplete(task.id);
                    }}
                  >
                    {task.completed ? (
                      <CheckSmallIcon size={10} strokeWidth={3} />
                    ) : null}
                  </button>
                )}
              </div>

              <div className="cal-agenda-time-col">{timeSlot}</div>

              <div className="cal-agenda-body">
                <div className="cal-agenda-title">{task.title}</div>
                <div className="cal-agenda-meta">
                  {listName ? (
                    <span className="cal-agenda-list" title={listName}>
                      {listName}
                    </span>
                  ) : null}
                  {scheduleLabel ? (
                    <span className="cal-agenda-chip">
                      <span>{scheduleLabel}</span>
                      {task.recurrence && !isEvent ? (
                        <RepeatIcon size={12} className="cal-agenda-meta-icon" />
                      ) : null}
                    </span>
                  ) : task.recurrence && !isEvent ? (
                    <span className="cal-agenda-chip">
                      <RepeatIcon size={12} className="cal-agenda-meta-icon" />
                    </span>
                  ) : null}
                  {spanProgress ? (
                    <span className="cal-agenda-chip">
                      <HourglassIcon size={12} className="cal-agenda-meta-icon" />
                      <span>{spanProgress}</span>
                    </span>
                  ) : null}
                  {reminderCount > 0 ? (
                    <span className="cal-agenda-chip">
                      <BellIcon size={12} className="cal-agenda-meta-icon" />
                      {reminderCount > 1 ? <span>{reminderCount}</span> : null}
                    </span>
                  ) : null}
                  {attachments > 0 ? (
                    <span className="cal-agenda-chip">
                      <AttachIcon size={12} className="cal-agenda-meta-icon" />
                      {attachments > 1 ? <span>{attachments}</span> : null}
                    </span>
                  ) : null}
                  {hasNotes ? (
                    <span className="cal-agenda-chip">
                      <NoteIcon size={12} className="cal-agenda-meta-icon" />
                    </span>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                className={`icon-btn row-star ${task.importance === "high" ? "on" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleStar(task.id);
                }}
                aria-label={
                  task.importance === "high"
                    ? t("task.unmarkImportant")
                    : t("task.markImportant")
                }
              >
                {task.importance === "high" ? (
                  <StarFilledIcon size={16} />
                ) : (
                  <StarOutlineIcon size={16} strokeWidth={1.5} />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
