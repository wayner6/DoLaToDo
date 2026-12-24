import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useI18n } from "../../hooks/useI18n";
import { useSystemDark } from "../../hooks/useSystemDark";
import { useStore } from "../../store/useStore";
import {
  DEFAULT_LIST_ID,
  DEFAULT_TIMEBLOCK_MINUTES,
  THEME_COLORS,
  activeLists,
  activeTasks,
  addDaysISO,
  addMinutesToDateTime,
  buildCalendarAgendaSections,
  buildTaskTimeblock,
  diffDateTimeMinutes,
  displayListName,
  dueDateLabel,
  eventsForView,
  formatDateHeader,
  formatShortMonthDayWeekday,
  getChineseDaySubLabel,
  getTaskSpanDays,
  hasTaskTimeblock,
  isEventTask,
  isSpanTask,
  isoToDate,
  listAccentColor,
  minutesToHHmm,
  normalizeTaskSchedule,
  presetTone,
  resizeTaskTimeblock,
  resolveWeekStartsOn,
  sanitizeTaskTimeblock,
  shiftEventStartDate,
  taskCalendarDate,
  taskCalendarRange,
  taskToScheduleFields,
  timeblockDurationMinutes,
  todayISO,
  tomorrowISO,
  viewSupportsKindSwitch,
  type ListTheme,
  type MessageKey,
  type Task,
  type TaskKind,
  type TaskPriority,
} from "@macrohard-todo/core";
import {
  completedTasksForView,
  defaultCollapsedSections,
  headerInfo,
  searchTasks,
  sectionsForView,
  sortTasks,
  tagCounts,
  tasksForView,
  viewKey,
  type View,
} from "@macrohard-todo/core";
import {
  resolveThemeBackground,
  smartTheme,
  themeAccent,
  themeFallback,
} from "../../theme/themes";
import { splitLeadingEmoji } from "@macrohard-todo/core";
import { QuickAdd } from "../task/QuickAdd";
import { GlassSelect } from "../ui/GlassSelect";
import { ArrowUpDown, ListChecks, Search } from "lucide-react";
import { StarRating } from "../ui/StarRating";
import { TagGlobe3D } from "../ui/TagGlobe3D";
import { CalendarView } from "../calendar/CalendarView";
import {
  WeekTimelinePanel,
  type WeekDropPreview,
} from "../calendar/WeekTimelinePanel";
import { revealTaskRow } from "../../utils/rowFocus";
import { SearchResults } from "./SearchResults";
import { SectionHeader } from "./SectionHeader";
import { TaskRow } from "../task/TaskRow";
import { TaskContextMenu } from "../task/TaskContextMenu";
import { DateTimePicker } from "../ui/DateTimePicker";
import { SuggestionPanel } from "./SuggestionPanel";
import { ViewMenu } from "./ViewMenu";
import {
  AllIcon,
  CalendarDaysIcon,
  CalendarIcon,
  CalendarRangeIcon,
  CompletedIcon,
  HomeIcon,
  LightbulbIcon,
  ListLinesIcon,
  MenuIcon,
  MoreIcon,
  StarOutlineIcon,
  SunIcon,
  SunriseIcon,
  TagIcon,
  TrashIcon,
} from "../ui/icons";

const SMART_TITLE_ICONS = {
  myday: SunIcon,
  tomorrow: SunriseIcon,
  important: StarOutlineIcon,
  planned: CalendarIcon,
  calendar: CalendarDaysIcon,
  tags: TagIcon,
  all: AllIcon,
  completed: CompletedIcon,
  trash: TrashIcon,
} as const;

const BATCH_DELETE_CONFIRM_ABOVE = 5;

export function MainPane({
  onOpenSidebar,
  narrow,
}: {
  onOpenSidebar?: () => void;
  narrow?: boolean;
}) {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const query = useStore((s) => s.query);
  const pendingRolloverTaskIds = useStore((s) => s.pendingRolloverTaskIds);
  const acceptMyDayRollover = useStore((s) => s.acceptMyDayRollover);
  const dismissMyDayRollover = useStore((s) => s.dismissMyDayRollover);
  const selectedTaskId = useStore((s) => s.selectedTaskId);
  const selectTask = useStore((s) => s.selectTask);
  const toggleComplete = useStore((s) => s.toggleComplete);
  const toggleImportance = useStore((s) => s.toggleImportance);
  const setTaskPriority = useStore((s) => s.setTaskPriority);
  const restoreTask = useStore((s) => s.restoreTask);
  const purgeTask = useStore((s) => s.purgeTask);
  const emptyTrash = useStore((s) => s.emptyTrash);
  const batchComplete = useStore((s) => s.batchComplete);
  const batchMoveToList = useStore((s) => s.batchMoveToList);
  const batchDelete = useStore((s) => s.batchDelete);
  const batchSetPriority = useStore((s) => s.batchSetPriority);
  const updateTask = useStore((s) => s.updateTask);
  const setTaskTimeblock = useStore((s) => s.setTaskTimeblock);
  const reorderTasks = useStore((s) => s.reorderTasks);
  const ensureAttachment = useStore((s) => s.ensureAttachment);
  const focusQuickAdd = useStore((s) => s.focusQuickAdd);
  const setSort = useStore((s) => s.setSort);
  const renameList = useStore((s) => s.renameList);
  const deleteList = useStore((s) => s.deleteList);
  const confirmDelete = useStore((s) => s.confirmDelete);
  const toggleSection = useStore((s) => s.toggleSection);

  const [bgUrl, setBgUrl] = useState<string | undefined>();
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [skipSuggestAnim, setSkipSuggestAnim] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [calendarDate, setCalendarDate] = useState(() => todayISO());
  const [calendarQuickKind, setCalendarQuickKind] = useState<TaskKind>("event");
  const [kindTab, setKindTab] = useState<TaskKind>("todo");
  const [batchMode, setBatchMode] = useState(false);
  const [batchIds, setBatchIds] = useState<Set<string>>(() => new Set());
  const [batchMoveOpen, setBatchMoveOpen] = useState(false);
  const batchMoveRef = useRef<HTMLDivElement | null>(null);
  const isTrash = view.type === "smart" && view.id === "trash";
  const isTags = view.type === "smart" && view.id === "tags";
  const [tagViewMode, setTagViewMode] = useState<"wall" | "globe">("wall");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const pendingTagRef = useRef<string | null>(null);

  const allTagItems = useMemo(() => tagCounts(db), [db]);

  const toggleSelectedTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
  };

  useEffect(() => {
    setBatchMode(false);
    setBatchIds(new Set());
    setBatchMoveOpen(false);
    if (view.type === "smart" && view.id === "tags") {
      if (pendingTagRef.current) {
        setSelectedTags([pendingTagRef.current]);
        pendingTagRef.current = null;
      }
    } else {
      setSelectedTags([]);
    }
  }, [view]);

  useEffect(() => {
    if (!batchMoveOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (batchMoveRef.current?.contains(e.target as Node)) return;
      setBatchMoveOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [batchMoveOpen]);

  const toggleBatchId = (id: string) => {
    setBatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const [showPastEvents, setShowPastEvents] = useState<boolean | null>(null);
  const [weekPlannerOpen, setWeekPlannerOpen] = useState(false);
  const [skipPlannerAnim, setSkipPlannerAnim] = useState(false);
  const weekPlannerOpenRef = useRef(false);
  weekPlannerOpenRef.current = weekPlannerOpen;
  const returnToPlannerRef = useRef(false);
  const prevSelectedTaskIdRef = useRef<string | null>(selectedTaskId);
  const prevViewKeyRef = useRef(viewKey(view));
  const [plannerCursorISO, setPlannerCursorISO] = useState(() => todayISO());
  const [plannerSelectedDate, setPlannerSelectedDate] = useState(() => todayISO());
  const [plannerDraggingTask, setPlannerDraggingTask] = useState<Task | null>(null);
  const [plannerDropPreview, setPlannerDropPreview] =
    useState<WeekDropPreview | null>(null);
  const [taskMenu, setTaskMenu] = useState<{
    taskId: string;
    x: number;
    y: number;
  } | null>(null);
  const [datePickerTarget, setDatePickerTarget] = useState<{
    taskId: string;
    x: number;
    y: number;
  } | null>(null);
  const renameCancelled = useRef(false);

  const listNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of activeLists(db)) {
      const name = displayListName(list, locale);
      const display = splitLeadingEmoji(name);
      map.set(
        list.id,
        display.emoji
          ? display.text
            ? `${display.emoji} ${display.text}`
            : display.emoji
          : name,
      );
    }
    return map;
  }, [db, locale]);

  const sort = db.settings.sortBy?.[viewKey(view)] ?? "manual";
  const allForView = useMemo(() => tasksForView(db, view), [db, view]);
  const sorted = useMemo(() => sortTasks(allForView, sort), [allForView, sort]);
  const visible = useMemo(
    () => (isTrash ? searchTasks(sorted, query) : sorted),
    [sorted, query, isTrash],
  );
  /** 回收站里只筛选回收站，其余页面都是全局搜索 */
  const searching = Boolean(query.trim()) && !isTrash;
  const info = headerInfo(db, view, locale);
  const systemDark = useSystemDark();
  const isDark =
    db.settings.theme === "dark" ||
    (db.settings.theme === "system" && systemDark);

  const listColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of activeLists(db)) {
      map.set(list.id, listAccentColor(list.theme, isDark));
    }
    return map;
  }, [db, isDark]);

  const isMyDay = view.type === "smart" && view.id === "myday";
  const isTomorrow = view.type === "smart" && view.id === "tomorrow";
  const isCalendar = view.type === "smart" && view.id === "calendar";
  const isCompleted = view.type === "smart" && view.id === "completed";
  const supportsKindSwitch = false;
  void viewSupportsKindSwitch;
  const isEventTab = supportsKindSwitch && kindTab === "event";
  const canOpenWeekPlanner = !isCalendar && !isCompleted && !isEventTab;
  const plannerVisible = weekPlannerOpen && canOpenWeekPlanner && !selectedTaskId;
  const SmartTitleIcon =
    view.type === "smart" ? SMART_TITLE_ICONS[view.id] : null;

  const plannerTasks = useMemo(() => {
    if (!plannerVisible) return [];
    return activeTasks(db).filter((item) => taskCalendarRange(item) !== null);
  }, [db, plannerVisible]);

  const weekStartsOn = useMemo(
    () => resolveWeekStartsOn(db.settings.weekStartsOn),
    [db.settings.weekStartsOn],
  );

  const resolvePlannerDuration = (task: Task): number => {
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

  const handlePlannerDragStart = (event: DragStartEvent) => {
    const task = event.active.data.current?.task as Task | undefined;
    if (task) setPlannerDraggingTask(task);
    setPlannerDropPreview(null);
  };

  const handlePlannerDragOver = (event: DragOverEvent) => {
    const task = event.active.data.current?.task as Task | undefined;
    const overId = event.over ? String(event.over.id) : "";
    if (!task || !overId.startsWith("slot:")) {
      setPlannerDropPreview((prev) => (prev ? null : prev));
      return;
    }
    const [, targetISO, minStr] = overId.split(":");
    const startMinutes = Number(minStr);
    if (!targetISO || !Number.isFinite(startMinutes)) {
      setPlannerDropPreview(null);
      return;
    }
    const durationMinutes = resolvePlannerDuration(task);
    setPlannerDropPreview((prev) =>
      prev &&
      prev.iso === targetISO &&
      prev.startMinutes === startMinutes &&
      prev.durationMinutes === durationMinutes
        ? prev
        : { iso: targetISO, startMinutes, durationMinutes },
    );
  };

  const handlePlannerDragCancel = () => {
    setPlannerDraggingTask(null);
    setPlannerDropPreview(null);
  };

  const handlePlannerDragEnd = (event: DragEndEvent) => {
    setPlannerDraggingTask(null);
    setPlannerDropPreview(null);
    const overId = event.over ? String(event.over.id) : "";
    const task = event.active.data.current?.task as Task | undefined;
    if (!task) return;

    if (overId === "list:unschedule") {
      if (hasTaskTimeblock(task)) {
        setTaskTimeblock(task.id, null);
      }
      return;
    }

    if (overId.startsWith("day:")) {
      const targetISO = overId.slice(4);
      if (taskCalendarDate(task) === targetISO) return;
      if (hasTaskTimeblock(task) && task.timeblock) {
        setTaskTimeblock(task.id, { ...task.timeblock, date: targetISO });
        setPlannerSelectedDate(targetISO);
        return;
      }
      const base = taskToScheduleFields(task);
      if (isSpanTask(task)) {
        const spanDays = getTaskSpanDays(task);
        updateTask(
          task.id,
          normalizeTaskSchedule({
            ...base,
            startDate: targetISO,
            dueDate: addDaysISO(targetISO, spanDays),
          }),
        );
      } else {
        updateTask(
          task.id,
          normalizeTaskSchedule({
            ...base,
            dueDate: targetISO,
          }),
        );
      }
      setPlannerSelectedDate(targetISO);
      return;
    }

    if (overId.startsWith("slot:")) {
      const [, targetISO, minStr] = overId.split(":");
      const startMinutes = Number(minStr);
      if (!targetISO || !Number.isFinite(startMinutes)) return;
      if (isEventTask(task)) {
        const newStartTime = minutesToHHmm(startMinutes);
        const base = taskToScheduleFields(task);
        const prevDuration = resolvePlannerDuration(task);
        const end = addMinutesToDateTime(targetISO, newStartTime, prevDuration);
        updateTask(
          task.id,
          normalizeTaskSchedule(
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
          ),
        );
      } else {
        const duration = resolvePlannerDuration(task);
        setTaskTimeblock(
          task.id,
          buildTaskTimeblock(targetISO, startMinutes, duration),
        );
      }
      setPlannerSelectedDate(targetISO);
    }
  };

  const today = todayISO();
  const viewEvents = useMemo(
    () =>
      supportsKindSwitch
        ? eventsForView(db, view, today)
        : [],
    [db, view, supportsKindSwitch, today],
  );
  const eventTabCount = useMemo(() => {
    if (isCompleted) return viewEvents.length;
    return viewEvents.filter((t) => {
      const endDate = t.dueDate ?? t.startDate;
      return Boolean(endDate && endDate >= today);
    }).length;
  }, [isCompleted, viewEvents, today]);
  const eventAgenda = useMemo(
    () =>
      isEventTab ? buildCalendarAgendaSections(viewEvents, today) : null,
    [isEventTab, viewEvents, today],
  );

  const groupedView =
    view.type === "smart" &&
    (view.id === "all" || view.id === "completed" || view.id === "planned");
  const sectionCount =
    view.type === "smart" && (view.id === "all" || view.id === "planned");
  const sectionListName = view.type === "smart" && view.id === "planned";
  const collapsed =
    db.settings.collapsedSections?.[viewKey(view)] ??
    defaultCollapsedSections(viewKey(view));

  const sections = useMemo(
    () => (groupedView ? sectionsForView(db, view, visible, locale) : []),
    [db, view, visible, groupedView, locale],
  );

  const completedTasks = useMemo(
    () => completedTasksForView(db, view),
    [db, view],
  );

  const targetListId =
    view.type === "list" ? view.id : DEFAULT_LIST_ID;

  const sortable = view.type === "list" && sort === "manual";
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    if (!sortable || view.type !== "list") return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = visible.map((t) => t.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = [...ids];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    reorderTasks(view.id, next);
  };

  const subtitle = isMyDay
    ? formatDateHeader(new Date(), locale)
    : isTomorrow
      ? formatDateHeader(isoToDate(tomorrowISO()), locale)
      : "";

  const explicitListAccentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of activeLists(db)) {
      if (list.theme?.accent) {
        map.set(list.id, list.theme.accent);
      }
    }
    return map;
  }, [db]);

  const rowProps = (task: Task, withListName = view.type === "smart") => ({
    task,
    selected: task.id === selectedTaskId,
    listName: withListName ? listNames.get(task.listId) : undefined,
    rowAccent: task.accentColor ?? explicitListAccentMap.get(task.listId),
    hideMyDay: isMyDay || isTomorrow,
    onSelect: () => {
      setSkipSuggestAnim(false);
      setSuggestOpen(false);
      if (plannerVisible) {
        setSkipPlannerAnim(true);
        returnToPlannerRef.current = true;
      } else {
        setSkipPlannerAnim(false);
        returnToPlannerRef.current = false;
      }
      setWeekPlannerOpen(false);
      selectTask(task.id === selectedTaskId ? null : task.id);
    },
    onToggle: () => toggleComplete(task.id),
    onToggleStar: () => toggleImportance(task.id),
    onSetPriority: (priority: TaskPriority) => setTaskPriority(task.id, priority),
    onTagClick: (tag: string) => {
      if (view.type === "smart" && view.id === "tags") {
        setSelectedTags([tag]);
      } else {
        pendingTagRef.current = tag;
        setView({ type: "smart", id: "tags" });
      }
    },
    batchMode,
    batchChecked: batchIds.has(task.id),
    onToggleBatch: () => toggleBatchId(task.id),
    onContextMenu: (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDatePickerTarget(null);
      setTaskMenu({ taskId: task.id, x: event.clientX, y: event.clientY });
    },
  });

  /** 从搜索结果跳到任务所在的列表；日程不在列表里显示，跳到日历当天 */
  const locateTask = (task: Task) => {
    if (isEventTask(task)) {
      setCalendarDate(task.startDate ?? task.dueDate ?? todayISO());
      setView({ type: "smart", id: "calendar" });
    } else {
      const key = viewKey({ type: "list", id: task.listId });
      const folded = db.settings.collapsedSections?.[key] ?? defaultCollapsedSections(key);
      if (task.completed && folded.includes("completed")) toggleSection(key, "completed");
      setView({ type: "list", id: task.listId });
    }
    selectTask(task.id);
    requestAnimationFrame(() => revealTaskRow(task.id));
  };

  const listForTheme = useMemo(
    () =>
      view.type === "list"
        ? db.lists.find((l) => l.id === view.id && !l.deletedAt)
        : undefined,
    [db, view],
  );

  const theme: ListTheme | undefined =
    view.type === "list" ? listForTheme?.theme : smartTheme(db, view.id);
  // 自定义列表：名称开头的 emoji 作为标题图标，其余作为标题文字
  const listNameDisplay =
    view.type === "list" ? splitLeadingEmoji(info.title) : null;
  const titleEmoji =
    view.type === "list" && view.id !== DEFAULT_LIST_ID
      ? listNameDisplay?.emoji ?? theme?.emoji
      : undefined;
  const titleText =
    listNameDisplay?.emoji && listNameDisplay.text
      ? listNameDisplay.text
      : info.title;
  const themeKey = JSON.stringify(theme ?? null);
  const hasBanner = Boolean(theme?.preset || theme?.image || theme?.color);
  const themePhoto = Boolean(theme?.preset || theme?.image);
  const themeColorLight = theme?.color
    ? (THEME_COLORS.find((c) => c.value === theme.color)?.light ?? false)
    : false;
  const artLight = Boolean(
    theme?.preset && presetTone(theme.preset) === "light",
  );

  useEffect(() => {
    let alive = true;
    if (!theme || !(theme.preset || theme.image)) {
      setBgUrl(undefined);
      return;
    }
    resolveThemeBackground(theme, ensureAttachment).then((url) => {
      if (alive) setBgUrl(url);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey, ensureAttachment]);

  useEffect(() => {
    const currentViewKey = viewKey(view);
    const viewChanged = prevViewKeyRef.current !== currentViewKey;
    prevViewKeyRef.current = currentViewKey;

    const prevTask = prevSelectedTaskIdRef.current;
    prevSelectedTaskIdRef.current = selectedTaskId;

    if (viewChanged) {
      returnToPlannerRef.current = false;
      return;
    }

    if (selectedTaskId) {
      setWeekPlannerOpen(false);
    } else if (prevTask && returnToPlannerRef.current && canOpenWeekPlanner) {
      returnToPlannerRef.current = false;
      setWeekPlannerOpen(true);
    }
  }, [selectedTaskId, view, canOpenWeekPlanner]);

  useEffect(() => {
    if (!canOpenWeekPlanner) {
      returnToPlannerRef.current = false;
      setWeekPlannerOpen(false);
    }
  }, [canOpenWeekPlanner]);

  useEffect(() => {
    setSkipSuggestAnim(false);
    setSkipPlannerAnim(false);
    setSuggestOpen(
      (isMyDay || isTomorrow) && !narrow && !weekPlannerOpenRef.current,
    );
    setMenuOpen(false);
    setRenaming(false);
    setTaskMenu(null);
    setDatePickerTarget(null);
    setKindTab("todo");
    setShowPastEvents(null);
  }, [view, isMyDay, isTomorrow, narrow]);

  const startRename = () => {
    if (view.type !== "list") return;
    renameCancelled.current = false;
    setRenameValue(info.title);
    setRenaming(true);
  };

  const cancelRename = () => {
    renameCancelled.current = true;
    setRenaming(false);
  };

  const commitRename = () => {
    setRenaming(false);
    if (renameCancelled.current) {
      renameCancelled.current = false;
      return;
    }
    if (view.type !== "list") return;
    const trimmed = renameValue.trim();
    if (trimmed) renameList(view.id, trimmed);
  };

  const suggestVisible =
    suggestOpen && (isMyDay || isTomorrow) && !selectedTaskId && !plannerVisible;

  const actions = (
    <>
      {isMyDay || isTomorrow ? (
        <div
          className="myday-day-switch"
          role="tablist"
          aria-label={t("view.myday")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={isMyDay}
            className={`myday-day-tab ${isMyDay ? "active" : ""}`}
            onClick={() => setView({ type: "smart", id: "myday" })}
          >
            {t("section.today")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isTomorrow}
            className={`myday-day-tab ${isTomorrow ? "active" : ""}`}
            onClick={() => setView({ type: "smart", id: "tomorrow" })}
          >
            {t("view.tomorrow")}
          </button>
        </div>
      ) : supportsKindSwitch ? (
        <div
          className="myday-day-switch"
          role="tablist"
          aria-label={t("task.kind.todo")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isEventTab}
            className={`myday-day-tab ${!isEventTab ? "active" : ""}`}
            onClick={() => setKindTab("todo")}
          >
            <span>{t("task.kind.todo")}</span>
            {visible.length > 0 ? (
              <span className="kind-tab-count">{visible.length}</span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isEventTab}
            className={`myday-day-tab ${isEventTab ? "active" : ""}`}
            onClick={() => setKindTab("event")}
          >
            <span>{t("task.kind.event")}</span>
            {eventTabCount > 0 ? (
              <span className="kind-tab-count">{eventTabCount}</span>
            ) : null}
          </button>
        </div>
      ) : null}
      {canOpenWeekPlanner ? (
        <button
          type="button"
          className={`icon-btn ${plannerVisible ? "active" : ""}`}
          onClick={() => {
            returnToPlannerRef.current = false;
            setSkipPlannerAnim(false);
            if (plannerVisible) {
              setWeekPlannerOpen(false);
            } else {
              setSuggestOpen(false);
              selectTask(null);
              setPlannerCursorISO(today);
              setPlannerSelectedDate(today);
              setWeekPlannerOpen(true);
            }
          }}
          title={t("calendar.weekPlanner")}
          aria-label={t("calendar.weekPlanner")}
          aria-pressed={plannerVisible}
        >
          <CalendarRangeIcon size={18} strokeWidth={1.5} />
        </button>
      ) : null}
      {isMyDay || isTomorrow ? (
        <button
          className={`icon-btn ${suggestVisible ? "active" : ""}`}
          onClick={() => {
            setSkipSuggestAnim(false);
            setSkipPlannerAnim(false);
            returnToPlannerRef.current = false;
            if (suggestVisible) {
              setSuggestOpen(false);
            } else {
              setWeekPlannerOpen(false);
              selectTask(null);
              setSuggestOpen(true);
            }
          }}
          title={t("task.suggestions")}
        >
          <LightbulbIcon />
        </button>
      ) : null}
      <div className="menu-wrap">
        <button
          className={`icon-btn ${menuOpen ? "active" : ""}`}
          title={t("sort.by")}
          aria-label={t("sort.by")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <ArrowUpDown size={16} strokeWidth={1.7} />
        </button>
        {menuOpen ? (
          <ViewMenu
            view={view}
            list={listForTheme}
            sort={sort}
            canDelete={view.type === "list" && view.id !== DEFAULT_LIST_ID}
            fixed={view.type === "list" && view.id === DEFAULT_LIST_ID}
            bgUrl={bgUrl}
            onSort={(key) => {
              setSort(viewKey(view), key);
              setMenuOpen(false);
            }}
            onRename={() => {
              startRename();
              setMenuOpen(false);
            }}
            onDelete={() => {
              setMenuOpen(false);
              if (view.type !== "list") return;
              const listId = view.id;
              const listName = listForTheme?.name ?? info.title;
              confirmDelete({
                title: t("list.deleteTitle"),
                message: t("list.deleteMessage", { name: listName }),
                confirmLabel: t("common.delete"),
                danger: true,
                onConfirm: () => deleteList(listId),
              });
            }}
            onClose={() => setMenuOpen(false)}
          />
        ) : null}
      </div>
    </>
  );

  const mainStyle = undefined;

  const accent = themeAccent(theme);
  const accentStyle = accent
    ? ({
        "--theme-accent-light": accent.base,
        "--theme-accent-hover-light": accent.hover,
        "--theme-accent-dark": accent.darkBase,
        "--theme-accent-hover-dark": accent.darkHover,
      } as CSSProperties)
    : undefined;
  const paneStyle =
    mainStyle || accentStyle
      ? { ...(mainStyle ?? {}), ...(accentStyle ?? {}) }
      : undefined;

  const mainElement = (
    <main
      className={`main ${isCalendar ? "calendar-page" : ""} ${
        plannerVisible ? "planner-open" : ""
      } ${hasBanner ? "on-image" : ""} ${
        themePhoto ? "on-photo" : ""
      } ${theme?.color ? "on-color" : ""} ${
        themeColorLight ? "on-light" : ""
      } ${artLight ? "on-art-light" : ""}`}
      style={paneStyle}
    >
      <div className="main-header">
        {onOpenSidebar ? (
          <button
            type="button"
            className="mobile-sidebar-toggle"
            aria-label={t("desktop.openSidebar")}
            onClick={onOpenSidebar}
          >
            <MenuIcon size={20} strokeWidth={1.5} />
          </button>
        ) : null}
        <div className="header-text">
          <div
            className={`main-title ${
              renaming && view.type === "list" ? "renaming" : ""
            }`}
          >
            <span className="header-title-icon">
              {searching ? (
                <Search size={24} strokeWidth={1.5} />
              ) : view.type === "smart" ? (
                SmartTitleIcon ? (
                  <SmartTitleIcon size={24} strokeWidth={1.5} />
                ) : null
              ) : view.id === DEFAULT_LIST_ID ? (
                <HomeIcon size={24} strokeWidth={1.5} />
              ) : titleEmoji ? (
                <span className="header-emoji">{titleEmoji}</span>
              ) : (
                <ListLinesIcon size={24} strokeWidth={1.5} />
              )}
            </span>
            {searching ? (
              t("search.title")
            ) : renaming && view.type === "list" ? (
              <input
                className="title-input"
                autoFocus
                value={renameValue}
                aria-label={t("list.nameLabel")}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitRename();
                  } else if (e.key === "Escape") {
                    e.stopPropagation();
                    cancelRename();
                  }
                }}
              />
            ) : (
              titleText
            )}
          </div>
          {subtitle ? <div className="main-subtitle">{subtitle}</div> : null}
        </div>
        <div className="header-actions">
          {isTrash && visible.length > 0 ? (
            <button
              type="button"
              className="header-pill-btn danger"
              onClick={() =>
                confirmDelete({
                  title: t("trash.emptyAll"),
                  message: t("trash.emptyConfirm"),
                  confirmLabel: t("trash.emptyAll"),
                  danger: true,
                  onConfirm: () => emptyTrash(),
                })
              }
            >
              {t("trash.emptyAll")}
            </button>
          ) : null}
          {!searching && isTags && allTagItems.length > 0 ? (
            <div className="tags-mode-seg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tagViewMode === "wall"}
                className={`tags-mode-btn ${tagViewMode === "wall" ? "active" : ""}`}
                onClick={() => setTagViewMode("wall")}
              >
                {t("tags.wallMode")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tagViewMode === "globe"}
                className={`tags-mode-btn ${tagViewMode === "globe" ? "active" : ""}`}
                onClick={() => setTagViewMode("globe")}
              >
                {t("tags.globeMode")}
              </button>
            </div>
          ) : null}
          {!searching && !isCalendar && !isTrash && !isTags ? (
            batchMode ? (
              <button
                type="button"
                className="header-pill-btn active"
                onClick={() => {
                  setBatchMode(false);
                  setBatchIds(new Set());
                }}
              >
                {t("batch.exit")}
              </button>
            ) : (
              <button
                type="button"
                className="icon-btn"
                title={t("batch.select")}
                aria-label={t("batch.select")}
                onClick={() => setBatchMode(true)}
              >
                <ListChecks size={17} strokeWidth={1.7} />
              </button>
            )
          ) : null}
          {!searching && !isTrash && !isTags ? actions : null}
        </div>
      </div>

      {searching ? (
        <SearchResults
          db={db}
          query={query}
          rowProps={(task) => ({
            ...rowProps(task, true),
            batchMode: false,
            hideMyDay: true,
            onLocate: () => locateTask(task),
          })}
        />
      ) : isTags ? (
        <div className="task-scroll">
          {allTagItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">{t("tags.empty")}</div>
              <div className="empty-sub">{t("tags.emptyHint")}</div>
            </div>
          ) : (
            <>
              <div className="tags-panel">
                {tagViewMode === "globe" ? (
                  <TagGlobe3D
                    tags={allTagItems}
                    selectedTags={selectedTags}
                    onToggleTag={toggleSelectedTag}
                    hint={t("tags.globeHint")}
                  />
                ) : (
                  <div className="tags-wall">
                    <button
                      type="button"
                      className={`tag-wall-pill ${selectedTags.length === 0 ? "active" : ""}`}
                      onClick={() => setSelectedTags([])}
                    >
                      <span>{t("tags.all")}</span>
                      <span className="tag-wall-count">{visible.length}</span>
                    </button>
                    {allTagItems.map((item) => {
                      const active = selectedTags.includes(item.tag);
                      return (
                        <button
                          key={item.tag}
                          type="button"
                          className={`tag-wall-pill ${active ? "active" : ""}`}
                          onClick={() => toggleSelectedTag(item.tag)}
                        >
                          <span>#{item.tag}</span>
                          <span className="tag-wall-count">{item.count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {selectedTags.length > 0 ? (
                  <div className="tags-active-bar">
                    <div className="tags-active-chips">
                      {selectedTags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          className="tag-wall-pill active"
                          onClick={() => toggleSelectedTag(tag)}
                        >
                          <span>#{tag}</span>
                          <span aria-hidden>×</span>
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="tags-clear-btn"
                      onClick={() => setSelectedTags([])}
                    >
                      {t("tags.clearFilter")}
                    </button>
                  </div>
                ) : null}
              </div>

              {(() => {
                const filtered =
                  selectedTags.length === 0
                    ? visible
                    : visible.filter((task) =>
                        selectedTags.every((tag) => task.tags?.includes(tag)),
                      );
                if (filtered.length === 0) {
                  return (
                    <div className="empty-state">
                      <div className="empty-title">{t("tags.empty")}</div>
                    </div>
                  );
                }
                return (
                  <div className="task-list">
                    {filtered.map((task) => (
                      <TaskRow key={task.id} {...rowProps(task, true)} />
                    ))}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      ) : isTrash ? (
        <div className="task-scroll">
          {visible.length === 0 ? (
            <div className="empty-state">
              <div className="empty-inner">
                <div className="big">{t("trash.empty")}</div>
                <div>{t("trash.emptyDesc")}</div>
              </div>
            </div>
          ) : (
            visible.map((task) => {
              const deletedStr = task.deletedAt
                ? new Date(task.deletedAt).toLocaleDateString(locale)
                : "";
              return (
                <div key={task.id} className="task-row trash-row">
                  <div className="task-main">
                    <div className="task-title">{task.title}</div>
                    <div className="task-meta">
                      {listNames.get(task.listId) ? (
                        <span className="meta">{listNames.get(task.listId)}</span>
                      ) : null}
                      {deletedStr ? (
                        <span className="meta">{deletedStr}</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="trash-row-actions">
                    <button
                      type="button"
                      className="trash-action-btn primary"
                      onClick={() => restoreTask(task.id)}
                    >
                      {t("trash.restore")}
                    </button>
                    <button
                      type="button"
                      className="trash-action-btn danger"
                      onClick={() => purgeTask(task.id)}
                    >
                      {t("trash.purge")}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : isCalendar ? (
        <CalendarView
          selectedDate={calendarDate}
          onSelectDate={setCalendarDate}
          onSelectTask={(taskId) => {
            setSkipSuggestAnim(false);
            setSuggestOpen(false);
            returnToPlannerRef.current = false;
            setWeekPlannerOpen(false);
            selectTask(taskId === selectedTaskId ? null : taskId);
          }}
          onContextMenuTask={(task, event) => {
            setDatePickerTarget(null);
            setTaskMenu({
              taskId: task.id,
              x: event.clientX,
              y: event.clientY,
            });
          }}
          listNames={listNames}
        />
      ) : (() => {
        const listScroll = (
          <div
            className="task-scroll"
            onScroll={() => {
              if (taskMenu) setTaskMenu(null);
            }}
          >
            {isMyDay && pendingRolloverTaskIds.length > 0 ? (
              <div className="rollover-banner" role="status">
                <span className="rollover-banner-text">
                  {t("task.rolloverPrompt", {
                    count: pendingRolloverTaskIds.length,
                  })}
                </span>
                <div className="rollover-banner-actions">
                  <button
                    type="button"
                    className="rollover-btn primary"
                    onClick={() => acceptMyDayRollover()}
                  >
                    {t("task.rolloverAccept")}
                  </button>
                  <button
                    type="button"
                    className="rollover-btn"
                    onClick={() => dismissMyDayRollover()}
                  >
                    {t("task.rolloverDismiss")}
                  </button>
                </div>
              </div>
            ) : null}
            {isEventTab && eventAgenda ? (
              eventAgenda.upcomingCount === 0 && eventAgenda.pastCount === 0 ? (
                <div className="empty-state">
                  <div className="empty-inner">
                    <div className="empty-art" aria-hidden>
                      <EmptyIllustration
                        view={{
                          type: "smart",
                          id: isCompleted ? "completed" : "calendar",
                        }}
                      />
                    </div>
                    <div className="big">
                      {t(
                        isCompleted
                          ? "empty.completedEventsTitle"
                          : "calendar.noUpcomingEvents",
                      )}
                    </div>
                    <div>
                      {t(
                        isCompleted
                          ? "empty.completedEventsHint"
                          : "task.addEventPlaceholder",
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {(isCompleted ? eventAgenda.past : eventAgenda.upcoming).map(
                    (section) => {
                      const dateObj = isoToDate(section.date);
                      const todayYear = isoToDate(today).getFullYear();
                      const baseDate = formatShortMonthDayWeekday(
                        dateObj.getTime(),
                        locale,
                      );
                      const dateLabel =
                        dateObj.getFullYear() !== todayYear
                          ? locale === "zh-CN"
                            ? `${dateObj.getFullYear()}年${baseDate}`
                            : `${baseDate}, ${dateObj.getFullYear()}`
                          : baseDate;
                      const prefix = section.isToday
                        ? `${t("calendar.today")} · `
                        : section.isTomorrow
                          ? `${t("date.tomorrow")} · `
                          : "";
                      const lunar =
                        locale === "zh-CN"
                          ? getChineseDaySubLabel(section.date)
                          : null;
                      const sectionTitle = `${prefix}${dateLabel}${
                        lunar ? ` · ${lunar.text}` : ""
                      }`;
                      const secKey = `ev:${section.date}`;
                      const isCollapsed = collapsed.includes(secKey);
                      return (
                        <div key={section.date} className="section-block">
                          <SectionHeader
                            title={sectionTitle}
                            count={section.tasks.length}
                            collapsed={isCollapsed}
                            onToggle={() => toggleSection(viewKey(view), secKey)}
                          />
                          {!isCollapsed
                            ? section.tasks.map((task) => (
                                <TaskRow
                                  key={task.id}
                                  {...rowProps(task, view.type === "smart")}
                                />
                              ))
                            : null}
                        </div>
                      );
                    },
                  )}
                  {!isCompleted && eventAgenda.pastCount > 0 ? (() => {
                    const pastExpanded =
                      showPastEvents ?? eventAgenda.upcomingCount === 0;
                    return (
                      <div className="section-block">
                        <SectionHeader
                          title={t("calendar.pastSection")}
                          count={eventAgenda.pastCount}
                          collapsed={!pastExpanded}
                          onToggle={() => setShowPastEvents(!pastExpanded)}
                        />
                        {pastExpanded
                          ? eventAgenda.past.flatMap((section) =>
                              section.tasks.map((task) => (
                                <TaskRow
                                  key={task.id}
                                  {...rowProps(task, view.type === "smart")}
                                />
                              )),
                            )
                          : null}
                      </div>
                    );
                  })() : null}
                </>
              )
            ) : groupedView ? (
              sections.map((section) => {
                const isCollapsed = collapsed.includes(section.key);
                return (
                  <div key={section.key} className="section-block">
                    <SectionHeader
                      title={section.title}
                      count={sectionCount ? section.tasks.length : undefined}
                      collapsed={isCollapsed}
                      onToggle={() => toggleSection(viewKey(view), section.key)}
                    />
                    {!isCollapsed
                      ? section.tasks.map((task) =>
                          plannerVisible && !isEventTask(task) && !task.completed ? (
                            <PlannerDraggableTaskRow
                              key={task.id}
                              {...rowProps(task, sectionListName)}
                            />
                          ) : (
                            <TaskRow
                              key={task.id}
                              {...rowProps(task, sectionListName)}
                            />
                          ),
                        )
                      : null}
                  </div>
                );
              })
            ) : (
              (() => {
                const isDayView = isMyDay || isTomorrow;
                const dayEvents =
                  isDayView && !plannerVisible ? visible.filter(isEventTask) : [];
                const flatTodos = isDayView
                  ? visible.filter((item) => !isEventTask(item))
                  : visible;
                const showTasksHeader = dayEvents.length > 0 && flatTodos.length > 0;
                const tasksCollapsed = showTasksHeader && collapsed.includes("tasks");
                return (
                  <>
                    {dayEvents.length > 0 ? (
                      <div className="section-block">
                        <SectionHeader
                          title={t(
                            isTomorrow
                              ? "section.tomorrowEvents"
                              : "section.todayEvents",
                          )}
                          count={dayEvents.length}
                          collapsed={collapsed.includes("events")}
                          onToggle={() => toggleSection(viewKey(view), "events")}
                        />
                        {!collapsed.includes("events")
                          ? dayEvents.map((task) => (
                              <TaskRow key={task.id} {...rowProps(task)} />
                            ))
                          : null}
                      </div>
                    ) : null}
                    <div className={showTasksHeader ? "section-block" : undefined}>
                      {showTasksHeader ? (
                        <SectionHeader
                          title={t(
                            isTomorrow
                              ? "section.tomorrowTasks"
                              : "section.todayTasks",
                          )}
                          count={flatTodos.length}
                          collapsed={tasksCollapsed}
                          onToggle={() => toggleSection(viewKey(view), "tasks")}
                        />
                      ) : null}
                      {!tasksCollapsed ? (
                        plannerVisible ? (
                          flatTodos.map((task) => (
                            <PlannerDraggableTaskRow
                              key={task.id}
                              {...rowProps(task)}
                            />
                          ))
                        ) : (
                          <DndContext
                            sensors={sensors}
                            collisionDetection={closestCenter}
                            onDragEnd={onDragEnd}
                          >
                            <SortableContext
                              items={flatTodos.map((item) => item.id)}
                              strategy={verticalListSortingStrategy}
                            >
                              {flatTodos.map((task) =>
                                sortable ? (
                                  <SortableTaskRow
                                    key={task.id}
                                    {...rowProps(task)}
                                  />
                                ) : (
                                  <TaskRow key={task.id} {...rowProps(task)} />
                                ),
                              )}
                            </SortableContext>
                          </DndContext>
                        )
                      ) : null}
                    </div>
                  </>
                );
              })()
            )}

            {(() => {
              const displayedCount =
                plannerVisible && (isMyDay || isTomorrow)
                  ? visible.filter((item) => !isEventTask(item)).length
                  : visible.length;
              if (!isEventTab && isMyDay && displayedCount === 0) {
                return <WelcomeCard onAdd={() => focusQuickAdd()} />;
              }
              if (!isEventTab && displayedCount === 0) {
                return (
                  <div className="empty-state">
                    <div className="empty-inner">
                      <div className="empty-art" aria-hidden>
                        <EmptyIllustration view={view} />
                      </div>
                      <div className="big">
                        {t(emptyTitleKey(view.type === "smart" ? view.id : "list"))}
                      </div>
                      <div>
                        {t(emptyHintKey(view.type === "smart" ? view.id : "list"))}
                      </div>
                    </div>
                  </div>
                );
              }
              return null;
            })()}

            {!isEventTab && completedTasks.length > 0 ? (
              <div className="section-block">
                <SectionHeader
                  title={t("section.completed")}
                  count={completedTasks.length}
                  collapsed={collapsed.includes("completed")}
                  onToggle={() => toggleSection(viewKey(view), "completed")}
                />
                {!collapsed.includes("completed")
                  ? completedTasks.map((task) => (
                      <TaskRow key={task.id} {...rowProps(task)} />
                    ))
                  : null}
              </div>
            ) : null}
          </div>
        );

        const quickAddBar =
          !isCompleted && !batchMode ? (
            <QuickAdd
            listId={targetListId}
            kind={isEventTab ? "event" : "todo"}
            myDay={isTomorrow ? tomorrowISO() : isMyDay}
            important={view.type === "smart" && view.id === "important"}
            dueToday={view.type === "smart" && view.id === "planned"}
          />
        ) : null;

        if (!plannerVisible) {
          return (
            <>
              {listScroll}
              {batchMode ? (
                <div className="batch-bar">
                  <span className="batch-bar-count">
                    {t("batch.selected", { count: batchIds.size })}
                  </span>
                  <button
                    type="button"
                    className="batch-bar-btn"
                    onClick={() => {
                      const allIds = visible.map((item) => item.id);
                      setBatchIds(
                        batchIds.size === allIds.length
                          ? new Set()
                          : new Set(allIds),
                      );
                    }}
                  >
                    {t("batch.selectAll")}
                  </button>
                  <button
                    type="button"
                    className="batch-bar-btn"
                    disabled={batchIds.size === 0}
                    onClick={() => {
                      batchComplete([...batchIds], true);
                      setBatchIds(new Set());
                    }}
                  >
                    {t("batch.complete")}
                  </button>
                  <div className="batch-bar-priority" title={t("batch.priority")}>
                    <StarRating
                      value={0}
                      onChange={(stars) => {
                        if (batchIds.size === 0) return;
                        batchSetPriority([...batchIds], stars);
                        setBatchIds(new Set());
                      }}
                      size={13}
                      compact
                    />
                  </div>
                  <div className="batch-bar-move" ref={batchMoveRef}>
                    <button
                      type="button"
                      className={`batch-bar-btn ${batchMoveOpen ? "active" : ""}`}
                      disabled={batchIds.size === 0}
                      onClick={() => setBatchMoveOpen((v) => !v)}
                    >
                      {t("batch.move")}
                    </button>
                    {batchMoveOpen ? (
                      <div className="batch-move-menu" role="menu">
                        {activeLists(db).map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            role="menuitem"
                            className="batch-move-item"
                            onClick={() => {
                              batchMoveToList([...batchIds], l.id);
                              setBatchIds(new Set());
                              setBatchMoveOpen(false);
                            }}
                          >
                            {displayListName(l, locale)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="batch-bar-btn danger"
                    disabled={batchIds.size === 0}
                    onClick={() => {
                      const ids = [...batchIds];
                      const remove = () => {
                        batchDelete(ids);
                        setBatchIds(new Set());
                      };
                      // 少量删除可以直接撤销，数量多时再确认
                      if (ids.length <= BATCH_DELETE_CONFIRM_ABOVE) {
                        remove();
                        return;
                      }
                      confirmDelete({
                        title: t("batch.deleteTitle"),
                        message: t("batch.deleteMessage", { count: ids.length }),
                        confirmLabel: t("common.delete"),
                        danger: true,
                        onConfirm: remove,
                      });
                    }}
                  >
                    {t("batch.delete")}
                  </button>
                </div>
              ) : (
                quickAddBar
              )}
            </>
          );
        }

        return (
          <PlannerListDropCol
            draggingTimeblock={Boolean(
              plannerDraggingTask && hasTaskTimeblock(plannerDraggingTask),
            )}
          >
            {listScroll}
            {quickAddBar}
          </PlannerListDropCol>
        );
      })()}

      {isCalendar ? (
        <QuickAdd
          listId={targetListId}
          kind="todo"
          myDay={false}
          important={false}
          dueToday={false}
          defaultDueDate={calendarDate}
          placeholder={t("calendar.addTodoForDate", {
            date: dueDateLabel(calendarDate, locale),
          })}
        />
      ) : null}
    </main>
  );

  return (
    <>
    {plannerVisible ? (
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handlePlannerDragStart}
        onDragOver={handlePlannerDragOver}
        onDragEnd={handlePlannerDragEnd}
        onDragCancel={handlePlannerDragCancel}
      >
        {mainElement}
        <aside
          className={`planner-panel ${skipPlannerAnim ? "no-anim" : ""}`}
          aria-label={t("calendar.weekPlanner")}
        >
          <WeekTimelinePanel
            cursorISO={plannerCursorISO}
            selectedDate={plannerSelectedDate}
            today={today}
            weekStartsOn={weekStartsOn}
            locale={locale}
            tasks={plannerTasks}
            selectedTaskId={selectedTaskId}
            listNames={listNames}
            listColorMap={listColorMap}
            dropPreview={plannerDropPreview}
            onSelectDate={setPlannerSelectedDate}
            onSelectTask={(taskId) => {
              setSkipSuggestAnim(false);
              setSuggestOpen(false);
              setSkipPlannerAnim(true);
              returnToPlannerRef.current = true;
              setWeekPlannerOpen(false);
              selectTask(taskId === selectedTaskId ? null : taskId);
            }}
            onToggleComplete={toggleComplete}
            onContextMenuTask={(task, event) => {
              setDatePickerTarget(null);
              setTaskMenu({
                taskId: task.id,
                x: event.clientX,
                y: event.clientY,
              });
            }}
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
            compactToolbar={{
              onStepWeek: (delta) => {
                const next = addDaysISO(plannerCursorISO, delta * 7);
                setPlannerCursorISO(next);
                setPlannerSelectedDate(next);
              },
              onJumpToday: () => {
                setPlannerCursorISO(today);
                setPlannerSelectedDate(today);
              },
              onClose: () => {
                setSkipPlannerAnim(false);
                setWeekPlannerOpen(false);
              },
            }}
          />
        </aside>
        <DragOverlay dropAnimation={null}>
          {plannerDraggingTask ? (
            <div className="cal-pill cal-pill-overlay">
              <span className="cal-pill-title">
                {plannerDraggingTask.title}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    ) : (
      mainElement
    )}

    {suggestVisible ? (
      <SuggestionPanel
        target={isTomorrow ? "tomorrow" : "myday"}
        noAnim={skipSuggestAnim}
        onClose={() => {
          setSkipSuggestAnim(false);
          setSuggestOpen(false);
        }}
        onOpenTask={(id) => {
          setSkipSuggestAnim(true);
          selectTask(id);
        }}
      />
    ) : null}

    {(() => {
      if (!taskMenu) return null;
      const target = db.tasks.find(
        (t) => t.id === taskMenu.taskId && !t.deletedAt,
      );
      if (!target) return null;
      return (
        <TaskContextMenu
          task={target}
          x={taskMenu.x}
          y={taskMenu.y}
          onClose={() => setTaskMenu(null)}
          onPickDate={(t, px, py) =>
            setDatePickerTarget({ taskId: t.id, x: px, y: py })
          }
        />
      );
    })()}

    {(() => {
      if (!datePickerTarget) return null;
      const target = db.tasks.find(
        (t) => t.id === datePickerTarget.taskId && !t.deletedAt,
      );
      if (!target) return null;
      const left = Math.max(
        8,
        Math.min(datePickerTarget.x, window.innerWidth - 300),
      );
      const top = Math.max(
        8,
        Math.min(datePickerTarget.y, window.innerHeight - 360),
      );
      const targetIsEvent = isEventTask(target);
      return createPortal(
        <div className="date-picker-portal" style={{ left, top }}>
          <DateTimePicker
            initialDate={
              targetIsEvent
                ? (target.startDate ?? target.dueDate)
                : target.dueDate
            }
            withTime={false}
            onCancel={() => setDatePickerTarget(null)}
            onSave={(date) => {
              if (targetIsEvent) {
                updateTask(target.id, shiftEventStartDate(target, date));
              } else {
                updateTask(target.id, { dueDate: date, dueTime: undefined });
              }
              setDatePickerTarget(null);
            }}
          />
        </div>,
        document.body,
      );
    })()}

    </>
  );
}

function WelcomeCard({ onAdd }: { onAdd: () => void }) {
  const { t } = useI18n();
  return (
    <div className="welcome-wrap">
      <div className="welcome-card">
        <div className="welcome-art" aria-hidden>
          <svg width="96" height="84" viewBox="0 0 96 84">
            <rect x="14" y="18" width="56" height="56" rx="7" fill="#ffffff" />
            <path
              d="M14 25a7 7 0 0 1 7-7h42a7 7 0 0 1 7 7v11H14V25Z"
              fill="#3b82f6"
            />
            <rect x="26" y="10" width="6" height="14" rx="3" fill="#1d4ed8" />
            <rect x="52" y="10" width="6" height="14" rx="3" fill="#1d4ed8" />
            <rect x="24" y="44" width="36" height="4" rx="2" fill="#cbd5e1" />
            <rect x="24" y="54" width="26" height="4" rx="2" fill="#e2e8f0" />
            <circle cx="76" cy="20" r="12" fill="#facc15" />
            <g stroke="#facc15" strokeWidth={3} strokeLinecap="round">
              <path d="M76 2v-4M76 42v-4M58 20h-4M98 20h-4M63 7l-3-3M89 33l3 3M89 7l3-3M63 33l-3 3" />
            </g>
          </svg>
        </div>
        <div className="welcome-title">{t("task.emptyMyDayTitle")}</div>
        <div className="welcome-text">{t("task.emptyMyDayDesc")}</div>
        <button className="welcome-btn" onClick={onAdd}>
          {t("task.addToMyDayCta")}
        </button>
      </div>
    </div>
  );
}

function EmptyIllustration({ view }: { view: View }) {
  const Icon =
    view.type === "smart"
      ? SMART_TITLE_ICONS[view.id]
      : view.id === DEFAULT_LIST_ID
        ? HomeIcon
        : ListLinesIcon;
  const accent =
    view.type === "smart"
      ? view.id === "myday"
        ? "var(--accent)"
        : view.id === "all" || view.id === "completed"
          ? "var(--smart-red)"
          : "var(--text-secondary)"
      : view.id === DEFAULT_LIST_ID
        ? "var(--text-secondary)"
        : "var(--accent)";
  return (
    <div className="empty-illustration">
      <div className="empty-paper">
        <div className="empty-paper-bar" style={{ background: accent }} />
        <div className="empty-paper-line" />
        <div className="empty-paper-line short" />
      </div>
      <div className="empty-badge" style={{ color: accent }}>
        <Icon size={22} strokeWidth={1.5} />
      </div>
      <span className="empty-spark spark-a" style={{ background: accent }} />
      <span className="empty-spark spark-b" style={{ background: accent }} />
    </div>
  );
}

function SortableTaskRow(
  props: ComponentProps<typeof TaskRow>,
) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.task.id });
  const transformCss = CSS.Transform.toString(transform);
  const style = useMemo(
    () => ({ transform: transformCss, transition }),
    [transformCss, transition],
  );
  const dragHandleProps = useMemo(
    () => ({ ...attributes, ...listeners }),
    [attributes, listeners],
  );
  return (
    <TaskRow
      {...props}
      setNodeRef={setNodeRef}
      style={style}
      isDragging={isDragging}
      dragHandleProps={dragHandleProps}
    />
  );
}

function PlannerDraggableTaskRow(props: ComponentProps<typeof TaskRow>) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `planner:${props.task.id}`,
    data: { task: props.task },
  });
  return (
    <TaskRow
      {...props}
      setNodeRef={setNodeRef}
      isDragging={isDragging}
      rowDragProps={{ ...attributes, ...listeners }}
    />
  );
}

function PlannerListDropCol({
  draggingTimeblock,
  children,
}: {
  draggingTimeblock: boolean;
  children: ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: "list:unschedule",
  });
  return (
    <div
      ref={setNodeRef}
      className={`main-planner-list-col ${
        draggingTimeblock && isOver ? "drop-remove-over" : ""
      }`}
    >
      {children}
    </div>
  );
}

function emptyTitleKey(id: string): MessageKey {
  switch (id) {
    case "myday":
      return "empty.mydayTitle";
    case "tomorrow":
      return "task.emptyTomorrowTitle";
    case "important":
      return "empty.importantTitle";
    case "planned":
      return "empty.plannedTitle";
    case "completed":
      return "empty.completedTitle";
    case "all":
      return "empty.allTitle";
    default:
      return "empty.listTitle";
  }
}

function emptyHintKey(id: string): MessageKey {
  switch (id) {
    case "myday":
      return "empty.mydayHint";
    case "tomorrow":
      return "task.emptyTomorrowDesc";
    case "important":
      return "task.emptyImportant";
    case "planned":
      return "task.emptyPlanned";
    case "completed":
      return "empty.completedHint";
    case "all":
      return "empty.allHint";
    default:
      return "empty.listHint";
  }
}
