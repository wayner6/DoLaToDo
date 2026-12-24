import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import {
  DEFAULT_LIST_ID,
  activeLists,
  buildCompletionStats,
  buildTimelineBuckets,
  calendarMonthGrid,
  completedTasksForView,
  createLogger,
  dateToISO,
  displayListName,
  dueDateLabel,
  eventsForView,
  formatLogError,
  formatTaskScheduleLabel,
  formatYearMonth,
  getChineseDayBadge,
  getChineseDaySubLabel,
  getSortOptions,
  groupTasksByCalendarDate,
  isEventTask,
  isoToDate,
  normalizeDb,
  normalizeDesktopWidgetSettings,
  resolveDesktopWidgetTheme,
  resolveLocale,
  resolveWeekStartsOn,
  setActiveLocale,
  sortTasks,
  t,
  tasksForView,
  todayISO,
  viewSupportsKindSwitch,
  widgetTaskSections,
  type DB,
  type DesktopWidgetDisplayMode,
  type DesktopWidgetPinMode,
  type DesktopWidgetSizePreset,
  type DesktopWidgetThemeMode,
  type Locale,
  type MessageKey,
  type SortKey,
  type Task,
  type TaskPriority,
} from "@macrohard-todo/core";
import { api } from "../../adapter/api";
import {
  CalendarDaysIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  ListLinesIcon,
  LockIcon,
  OpenIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  SlidersIcon,
  SortIcon,
  StarFilledIcon,
  StarOutlineIcon,
  UnlockIcon,
  QuickAddIcon,
} from "../ui/icons";
import { GlassSelect } from "../ui/GlassSelect";
import { StarRating } from "../ui/StarRating";
import {
  WIDGET_EVENT_ACTION,
  WIDGET_EVENT_REQUEST_STATE,
  WIDGET_EVENT_STATE,
  parseWidgetViewKey,
  type WidgetActionPayload,
  type WidgetStatePayload,
} from "./widgetProtocol";

const PIN_CYCLE: DesktopWidgetPinMode[] = ["normal", "top", "bottom"];
const SIZE_PRESETS: DesktopWidgetSizePreset[] = [
  "compact",
  "standard",
  "large",
];
const THEME_MODES: DesktopWidgetThemeMode[] = [
  "follow",
  "light",
  "dark",
];

const widgetLog = createLogger("desktop.widget");

function sendAction(action: WidgetActionPayload) {
  return emitTo("main", WIDGET_EVENT_ACTION, action).catch((err) => {
    widgetLog.debug("emit widget action failed", {
      type: action.type,
      error: formatLogError(err),
    });
    if (action.type === "closeWidget") {
      void api.closeWidgetWindow().catch((closeErr) => {
        widgetLog.debug("fallback closeWidgetWindow failed", {
          error: formatLogError(closeErr),
        });
      });
    }
  });
}

export function DesktopWidget() {
  const [payload, setPayload] = useState<WidgetStatePayload | null>(null);
  const [draft, setDraft] = useState("");
  const [draftListId, setDraftListId] = useState<string>(DEFAULT_LIST_ID);
  const [draftPriority, setDraftPriority] = useState<TaskPriority>(0);
  const [addExpanded, setAddExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortWrapRef = useRef<HTMLDivElement | null>(null);
  const addWrapRef = useRef<HTMLDivElement | null>(null);
  const [calCursorISO, setCalCursorISO] = useState<string>(() => todayISO());
  const [selectedCalDate, setSelectedCalDate] = useState<string>(() =>
    todayISO(),
  );
  const [completedOpen, setCompletedOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [roomy, setRoomy] = useState(true);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.window = "widget";
    const sysDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = sysDark ? "dark" : "light";

    let unlisten: (() => void) | undefined;
    let active = true;

    const applyPayload = (data: WidgetStatePayload) => {
      if (!active) return;
      setActiveLocale(data.locale);
      document.documentElement.dataset.theme = data.resolvedTheme;
      document.documentElement.lang = data.locale;
      setPayload(data);
    };

    // 首帧只读兜底加载（不落盘），保证即使在事件到达前也能立刻渲染任务列表
    void api
      .loadDb()
      .then((res) => {
        if (!active || !res.db) return;
        const dbNorm = normalizeDb(res.db);
        const loc = resolveLocale(dbNorm.settings.language);
        const dark =
          dbNorm.settings.theme === "dark" ||
          (dbNorm.settings.theme === "system" && sysDark);
        setPayload((prev) => {
          if (prev) return prev;
          setActiveLocale(loc);
          document.documentElement.dataset.theme = dark ? "dark" : "light";
          document.documentElement.lang = loc;
          return {
            db: dbNorm,
            resolvedTheme: dark ? "dark" : "light",
            locale: loc,
          };
        });
      })
      .catch((err) => {
        widgetLog.debug("widget fallback loadDb failed", {
          error: formatLogError(err),
        });
      });

    void listen<WidgetStatePayload>(WIDGET_EVENT_STATE, (event) => {
      applyPayload(event.payload);
    })
      .then((fn) => {
        if (!active) {
          fn();
          return;
        }
        unlisten = fn;
        void emitTo("main", WIDGET_EVENT_REQUEST_STATE, {}).catch((err) => {
          widgetLog.debug("request widget state failed", {
            error: formatLogError(err),
          });
        });
      })
      .catch((err) => {
        widgetLog.debug("listen widget state failed", {
          error: formatLogError(err),
        });
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  // 夜间主题与统计跨天需要分钟级刷新
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!shellRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      setRoomy(width >= 300);
    });
    observer.observe(shellRef.current);
    return () => observer.disconnect();
  }, []);

  const db: DB | null = payload?.db ?? null;
  const locale: Locale = payload?.locale ?? "zh-CN";
  const isZh = locale === "zh-CN";
  const prefs = useMemo(
    () => normalizeDesktopWidgetSettings(db?.settings.desktopWidget),
    [db?.settings.desktopWidget],
  );
  const mode = (
    prefs.displayMode === "calendar" ? "calendar" : "list"
  ) as DesktopWidgetDisplayMode;
  const appTheme = payload?.resolvedTheme ?? "light";
  const resolvedTheme = resolveDesktopWidgetTheme(
    prefs.themeMode,
    appTheme,
    now,
  );

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme, locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.backdrop = db?.settings.glassBackdrop ?? "mist";
    root.dataset.glass = db?.settings.glassIntensity ?? "balanced";
    root.dataset.density = db?.settings.uiDensity ?? "comfortable";
    root.dataset.accent = db?.settings.accentColor ?? "sapphire";
    root.dataset.fontSize = db?.settings.fontSize ?? "medium";
  }, [
    db?.settings.glassBackdrop,
    db?.settings.glassIntensity,
    db?.settings.uiDensity,
    db?.settings.accentColor,
    db?.settings.fontSize,
  ]);

  const lists = useMemo(() => (db ? activeLists(db) : []), [db]);
  const effectiveViewKey = useMemo(() => {
    if (!db) return "smart:all";
    if (
      prefs.viewKey === "smart:myday" ||
      prefs.viewKey === "smart:tomorrow" ||
      prefs.viewKey === "smart:planned"
    ) {
      return "smart:all";
    }
    if (prefs.viewKey.startsWith("list:")) {
      const id = prefs.viewKey.slice(5);
      if (!lists.some((l) => l.id === id)) return "smart:all";
    }
    return prefs.viewKey;
  }, [db, prefs.viewKey, lists]);

  const view = useMemo(
    () => parseWidgetViewKey(effectiveViewKey),
    [effectiveViewKey],
  );

  const sortKey = db?.settings.sortBy?.[effectiveViewKey] ?? "manual";

  const today = todayISO();

  const listTasks = useMemo(() => {
    if (!db) return [];
    const todos = sortTasks(tasksForView(db, view), sortKey);
    if (!viewSupportsKindSwitch(view)) return todos;
    const upcomingEvents = eventsForView(db, view, today).filter((t) => {
      const endDate = t.dueDate ?? t.startDate;
      return Boolean(endDate && endDate >= today);
    });
    return [...upcomingEvents, ...todos];
  }, [db, view, sortKey, today]);

  const sections = useMemo(() => {
    if (!db) return [];
    return widgetTaskSections(db, view, listTasks, locale);
  }, [db, view, listTasks, locale]);

  const completedTasks = useMemo(() => {
    if (!db || !prefs.showCompleted) return [];
    return completedTasksForView(db, view);
  }, [db, view, prefs.showCompleted]);

  const timelineBuckets = useMemo(() => {
    if (!db) return { timed: [], allDay: [] };
    const allTasks = tasksForView(db, { type: "smart", id: "all" });
    const todayTasks = allTasks.filter(
      (task) =>
        task.dueDate === today ||
        task.startDate === today ||
        (!task.dueDate && !task.startDate),
    );
    return buildTimelineBuckets(todayTasks);
  }, [db, today]);

  const completionStats = useMemo(
    () => buildCompletionStats(db?.tasks ?? [], now, 30),
    [db, now],
  );

  const weekStartsOn = useMemo(
    () => resolveWeekStartsOn(db?.settings.weekStartsOn),
    [db?.settings.weekStartsOn],
  );

  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        t(`weekday.short.${(weekStartsOn + i) % 7}` as MessageKey, undefined, locale),
      ),
    [weekStartsOn, locale],
  );

  const calCursorDate = useMemo(() => isoToDate(calCursorISO), [calCursorISO]);

  const monthCells = useMemo(
    () =>
      calendarMonthGrid(
        calCursorDate.getFullYear(),
        calCursorDate.getMonth(),
        weekStartsOn,
      ),
    [calCursorDate, weekStartsOn],
  );

  const tasksByDate = useMemo(() => {
    if (!db || mode !== "calendar") return new Map<string, Task[]>();
    return groupTasksByCalendarDate(db, { includeCompleted: false });
  }, [db, mode]);

  const selectedDayTasks = useMemo(
    () => tasksByDate.get(selectedCalDate) ?? [],
    [tasksByDate, selectedCalDate],
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(
      calCursorDate.getFullYear(),
      calCursorDate.getMonth() + delta,
      1,
    );
    setCalCursorISO(dateToISO(next));
  };

  const jumpToToday = () => {
    setCalCursorISO(today);
    setSelectedCalDate(today);
  };

  const updatePrefs = (patch: Partial<typeof prefs>) => {
    sendAction({ type: "updatePrefs", patch });
  };

  const cyclePinMode = () => {
    const idx = PIN_CYCLE.indexOf(prefs.pinMode);
    updatePrefs({ pinMode: PIN_CYCLE[(idx + 1) % PIN_CYCLE.length] });
  };

  const toggleLocked = () => updatePrefs({ locked: !prefs.locked });

  const toggleMode = () => {
    updatePrefs({ displayMode: mode === "calendar" ? "list" : "calendar" });
  };

  const resetDraft = () => {
    setDraft("");
    setDraftPriority(0);
    setAddExpanded(false);
  };

  useEffect(() => {
    setDraftListId(view.type === "list" ? view.id : DEFAULT_LIST_ID);
  }, [view]);

  useLayoutEffect(() => {
    const el = draftInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 110)}px`;
  }, [draft, mode, addExpanded]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!sortWrapRef.current?.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (!addExpanded) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (addWrapRef.current?.contains(target)) return;
      if (target.closest(".glass-select-menu")) return;
      if (!draft.trim()) {
        setAddExpanded(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [addExpanded, draft]);

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const priority = draftPriority > 0 ? draftPriority : undefined;
    const targetListId = lists.some((l) => l.id === draftListId)
      ? draftListId
      : DEFAULT_LIST_ID;
    if (mode === "calendar") {
      sendAction({
        type: "addTask",
        listId: targetListId,
        title: trimmed,
        dueDate: selectedCalDate,
        priority,
        important: Boolean(priority),
      });
      resetDraft();
      return;
    }
    if (mode === "timeline") {
      sendAction({
        type: "addTask",
        listId: targetListId,
        title: trimmed,
        dueDate: today,
        priority,
        important: Boolean(priority),
      });
      resetDraft();
      return;
    }
    if (mode === "quickadd") {
      sendAction({
        type: "addTask",
        listId: targetListId,
        title: trimmed,
        priority,
        important: Boolean(priority),
      });
      resetDraft();
      return;
    }
    sendAction({
      type: "addTask",
      listId: targetListId,
      title: trimmed,
      priority,
      important:
        Boolean(priority) || (view.type === "smart" && view.id === "important"),
    });
    resetDraft();
  };

  const pinTitle =
    prefs.pinMode === "top"
      ? t("widget.pinTop", undefined, locale)
      : prefs.pinMode === "bottom"
        ? t("widget.pinBottom", undefined, locale)
        : t("widget.pinNormal", undefined, locale);

  const modeTitle =
    mode === "calendar"
      ? t("widget.modeList", undefined, locale)
      : t("widget.modeCalendar", undefined, locale);

  const ultraTransparent = prefs.opacity < 0.35;
  const fullyTransparent = prefs.opacity <= 0.05;

  const shellClasses = [
    "widget-shell",
    `widget-mode-${mode}`,
    roomy ? "density-roomy" : "density-compact",
    prefs.locked ? "locked" : "",
    settingsOpen ? "controls-pinned" : "",
    ultraTransparent ? "ultra-transparent" : "",
    fullyTransparent ? "fully-transparent" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const cardStyle = {
    "--widget-opacity": String(prefs.opacity),
  } as CSSProperties;

  const activeOpenViewKey = mode === "calendar" ? "smart:calendar" : effectiveViewKey;

  const activeTasksCount =
    mode === "calendar"
      ? selectedDayTasks.length
      : mode === "timeline"
        ? timelineBuckets.timed.length + timelineBuckets.allDay.length
        : listTasks.length;

  const modeLabel = (value: DesktopWidgetDisplayMode) => {
    switch (value) {
      case "calendar":
        return t("widget.modeCalendarShort", undefined, locale);
      case "timeline":
        return t("widget.modeTimelineShort", undefined, locale);
      case "stats":
        return t("widget.modeStatsShort", undefined, locale);
      case "quickadd":
        return t("widget.modeQuickAddShort", undefined, locale);
      case "list":
      default:
        return t("widget.modeListShort", undefined, locale);
    }
  };

  const sizeLabel = (value: DesktopWidgetSizePreset) => {
    switch (value) {
      case "compact":
        return t("widget.sizeCompact", undefined, locale);
      case "large":
        return t("widget.sizeLarge", undefined, locale);
      case "custom":
        return t("widget.sizeCustom", undefined, locale);
      case "standard":
      default:
        return t("widget.sizeStandard", undefined, locale);
    }
  };

  const themeLabel = (value: DesktopWidgetThemeMode) => {
    switch (value) {
      case "light":
        return t("widget.themeLight", undefined, locale);
      case "dark":
        return t("widget.themeDark", undefined, locale);
      case "follow":
      default:
        return t("widget.themeFollow", undefined, locale);
    }
  };

  const renderSegmented = <T extends string,>(
    options: readonly T[],
    value: T,
    label: (option: T) => string,
    onPick: (option: T) => void,
  ) => (
    <div className="widget-seg">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className={`widget-seg-btn ${option === value ? "active" : ""}`}
          onClick={() => onPick(option)}
        >
          {label(option)}
        </button>
      ))}
    </div>
  );

  const openTask = (taskId: string) => {
    sendAction({
      type: "openMain",
      viewKey: activeOpenViewKey,
      taskId,
    });
    void api.showMainWindow().catch(() => {});
  };

  const renderTaskRow = (task: Task, showMeta = true) => {
    const isEvent = isEventTask(task);
    const overdue = !isEvent && Boolean(task.dueDate && task.dueDate < today);
    let metaLabel: string | null = null;
    if (isEvent) {
      metaLabel = formatTaskScheduleLabel(task, locale);
    } else if (task.dueDate) {
      metaLabel = task.dueTime
        ? `${dueDateLabel(task.dueDate, locale)} ${task.dueTime}`
        : dueDateLabel(task.dueDate, locale);
    } else if (
      typeof task.reminderAt === "number" &&
      Number.isFinite(task.reminderAt)
    ) {
      const d = new Date(task.reminderAt);
      if (!Number.isNaN(d.getTime())) {
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        metaLabel = `${dueDateLabel(dateToISO(d), locale)} ${hh}:${mm}`;
      }
    }
    return (
      <div
        key={task.id}
        className={`widget-task-row ${isEvent ? "is-event" : ""}`}
        onClick={() => openTask(task.id)}
      >
        {isEvent ? (
          <span className="widget-event-icon" aria-hidden="true">
            <CalendarDaysIcon size={14} strokeWidth={1.7} />
          </span>
        ) : (
          <button
            type="button"
            className="widget-check-btn"
            aria-label={t("task.complete", undefined, locale)}
            onClick={(e) => {
              e.stopPropagation();
              sendAction({ type: "toggleComplete", id: task.id });
            }}
          >
            <CheckIcon size={11} strokeWidth={2.5} />
          </button>
        )}
        <div className="widget-task-main">
          <div className="widget-task-title">{task.title}</div>
          {roomy && showMeta && metaLabel ? (
            <div className={`widget-task-due ${overdue ? "overdue" : ""}`}>
              {metaLabel}
            </div>
          ) : null}
        </div>
        {roomy && showMeta ? (
          <button
            type="button"
            className={`widget-star-btn ${
              task.importance === "high" ? "active" : ""
            }`}
            aria-label={
              task.importance === "high"
                ? t("task.unmarkImportant", undefined, locale)
                : t("task.markImportant", undefined, locale)
            }
            onClick={(e) => {
              e.stopPropagation();
              sendAction({ type: "toggleImportance", id: task.id });
            }}
          >
            {task.importance === "high" ? (
              <StarFilledIcon size={14} />
            ) : (
              <StarOutlineIcon size={14} />
            )}
          </button>
        ) : null}
      </div>
    );
  };

  const renderSection = (key: string, title: string, tasks: Task[]): ReactNode => (
    <div className="widget-section" key={key}>
      <div className="widget-section-head">
        <span className="widget-section-title">{title}</span>
        <span className="widget-section-count">{tasks.length}</span>
      </div>
      {tasks.map((task) => renderTaskRow(task))}
    </div>
  );

  const emptyLabel = () => {
    if (mode === "calendar") return t("calendar.noTasksOnDay", undefined, locale);
    if (mode === "timeline") return t("widget.empty", undefined, locale);
    return t("widget.empty", undefined, locale);
  };

  const statsMax = Math.max(
    1,
    ...completionStats.days.map((day) => day.count),
  );

  return (
    <div
      className={shellClasses}
      style={cardStyle}
      ref={shellRef}
      onContextMenu={(e) => {
        e.preventDefault();
        setSettingsOpen(true);
      }}
    >
      <header
        className="widget-header"
        data-tauri-drag-region={prefs.locked ? undefined : ""}
      >
        {mode === "list" ? (
          <GlassSelect
            className="widget-view-select"
            ariaLabel={t("widget.selectList", undefined, locale)}
            value={effectiveViewKey}
            onChange={(value) => updatePrefs({ viewKey: value })}
            options={[
              { value: "smart:all", label: t("view.all", undefined, locale) },
              {
                value: "smart:important",
                label: t("view.important", undefined, locale),
              },
              ...lists.map((list) => ({
                value: `list:${list.id}`,
                label: displayListName(list, locale),
              })),
            ]}
          />
        ) : mode === "calendar" ? (
          <div
            className="widget-cal-title"
            data-tauri-drag-region={prefs.locked ? undefined : ""}
          >
            {formatYearMonth(
              calCursorDate.getFullYear(),
              calCursorDate.getMonth(),
              locale,
            )}
          </div>
        ) : (
          <div className="widget-title-block">
            <span className="widget-cal-title">
              {mode === "timeline"
                ? t("widget.todayTasks", undefined, locale)
                : mode === "stats"
                  ? t("widget.statsTitle", undefined, locale)
                  : t("widget.modeQuickAddShort", undefined, locale)}
            </span>
            <span className="widget-header-count">
              {mode === "stats"
                ? t("widget.taskCount", { count: completionStats.total }, locale)
                : t("widget.taskCount", { count: activeTasksCount }, locale)}
            </span>
          </div>
        )}

        <div className="widget-actions">
          {mode === "list" || mode === "calendar" ? (
            <button
              type="button"
              className={`widget-icon-btn ${mode === "calendar" ? "active" : ""}`}
              title={modeTitle}
              aria-label={modeTitle}
              onClick={toggleMode}
            >
              {mode === "calendar" ? (
                <ListLinesIcon size={14} />
              ) : (
                <CalendarDaysIcon size={14} />
              )}
            </button>
          ) : null}
          <div className="widget-sort-wrap" ref={sortWrapRef}>
            <button
              type="button"
              className={`widget-icon-btn ${sortMenuOpen || sortKey !== "manual" ? "active" : ""}`}
              title={t("sort.label", undefined, locale)}
              aria-label={t("sort.label", undefined, locale)}
              aria-expanded={sortMenuOpen}
              onClick={() => {
                setSortMenuOpen((v) => !v);
                setSettingsOpen(false);
              }}
            >
              <SortIcon size={14} />
            </button>
            {sortMenuOpen ? (
              <div className="widget-sort-menu" role="menu">
                {getSortOptions(locale).map((opt) => {
                  const active = opt.key === sortKey;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className={`widget-sort-item ${active ? "active" : ""}`}
                      onClick={() => {
                        sendAction({
                          type: "setSort",
                          viewKey: effectiveViewKey,
                          sort: opt.key,
                        });
                        setSortMenuOpen(false);
                      }}
                    >
                      <span className="widget-sort-check">
                        {active ? <CheckIcon size={13} strokeWidth={2.3} /> : null}
                      </span>
                      <span className="widget-sort-label">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className={`widget-icon-btn ${settingsOpen ? "active" : ""}`}
            title={t("widget.settings", undefined, locale)}
            aria-label={t("widget.settings", undefined, locale)}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setSortMenuOpen(false);
            }}
          >
            <SlidersIcon size={14} />
          </button>
          <button
            type="button"
            className="widget-icon-btn"
            title={t("widget.openMain", undefined, locale)}
            aria-label={t("widget.openMain", undefined, locale)}
            onClick={() => {
              sendAction({ type: "openMain", viewKey: activeOpenViewKey });
              void api.showMainWindow().catch(() => {});
            }}
          >
            <OpenIcon size={14} />
          </button>
          <button
            type="button"
            className="widget-icon-btn"
            title={t("widget.close", undefined, locale)}
            aria-label={t("widget.close", undefined, locale)}
            onClick={() => sendAction({ type: "closeWidget" })}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      </header>

      {settingsOpen ? (
        <div className="widget-settings-panel">
          <div className="widget-settings-row">
            <span className="widget-settings-label">
              {t("widget.size", undefined, locale)}
            </span>
            {renderSegmented(SIZE_PRESETS, prefs.sizePreset, sizeLabel, (value) =>
              updatePrefs({ sizePreset: value }),
            )}
          </div>
          <div className="widget-settings-row">
            <span className="widget-settings-label">
              {t("widget.theme", undefined, locale)}
            </span>
            {renderSegmented(THEME_MODES, prefs.themeMode, themeLabel, (value) =>
              updatePrefs({ themeMode: value }),
            )}
          </div>
          <div className="widget-settings-row">
            <span className="widget-settings-label">
              {t("widget.opacity", undefined, locale)}{" "}
              {Math.round(prefs.opacity * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(prefs.opacity * 100)}
              onChange={(e) =>
                updatePrefs({ opacity: Number(e.target.value) / 100 })
              }
            />
          </div>
          <div className="widget-settings-row">
            <span className="widget-settings-label">
              {t("widget.layer", undefined, locale)}
            </span>
            <div className="widget-settings-actions">
              <button
                type="button"
                className={`widget-icon-btn ${prefs.pinMode !== "normal" ? "active" : ""}`}
                title={pinTitle}
                aria-label={pinTitle}
                onClick={cyclePinMode}
              >
                {prefs.pinMode === "bottom" ? (
                  <PinOffIcon size={14} />
                ) : (
                  <PinIcon size={14} />
                )}
              </button>
              <button
                type="button"
                className={`widget-icon-btn ${prefs.locked ? "active" : ""}`}
                title={
                  prefs.locked
                    ? t("widget.unlock", undefined, locale)
                    : t("widget.lock", undefined, locale)
                }
                aria-label={
                  prefs.locked
                    ? t("widget.unlock", undefined, locale)
                    : t("widget.lock", undefined, locale)
                }
                onClick={toggleLocked}
              >
                {prefs.locked ? (
                  <LockIcon size={14} />
                ) : (
                  <UnlockIcon size={14} />
                )}
              </button>
              <span className="widget-pin-label">{pinTitle}</span>
            </div>
          </div>
          <div className="widget-settings-row">
            <span className="widget-settings-label">
              {t("widget.showCompleted", undefined, locale)}
            </span>
            <button
              type="button"
              className={`widget-toggle ${prefs.showCompleted ? "on" : ""}`}
              aria-pressed={prefs.showCompleted}
              onClick={() =>
                updatePrefs({ showCompleted: !prefs.showCompleted })
              }
            >
              <span />
            </button>
          </div>
          <div className="widget-settings-row">
            <span className="widget-settings-label">
              {t("widget.clickThrough", undefined, locale)}
            </span>
            <button
              type="button"
              className={`widget-toggle ${prefs.clickThrough ? "on" : ""}`}
              aria-pressed={prefs.clickThrough}
              onClick={() =>
                updatePrefs({ clickThrough: !prefs.clickThrough })
              }
            >
              <span />
            </button>
          </div>
          {prefs.clickThrough ? (
            <div className="widget-settings-hint">
              {t("widget.clickThroughHint", undefined, locale)}
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === "calendar" ? (
        <div className="widget-cal-section">
          <div className="widget-cal-nav">
            <button
              type="button"
              className="widget-cal-nav-btn"
              title={t("calendar.prev", undefined, locale)}
              aria-label={t("calendar.prev", undefined, locale)}
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeftIcon size={13} />
            </button>
            <button
              type="button"
              className="widget-cal-today-btn"
              onClick={jumpToToday}
            >
              {t("calendar.today", undefined, locale)}
            </button>
            <button
              type="button"
              className="widget-cal-nav-btn"
              title={t("calendar.next", undefined, locale)}
              aria-label={t("calendar.next", undefined, locale)}
              onClick={() => shiftMonth(1)}
            >
              <ChevronRightIcon size={13} />
            </button>
          </div>

          <div className="widget-cal-weekdays">
            {weekdayLabels.map((lbl, idx) => (
              <span key={idx} className="widget-cal-wd">
                {lbl}
              </span>
            ))}
          </div>

          <div className="widget-cal-grid">
            {monthCells.map((cell) => {
              const dayTasks = tasksByDate.get(cell.iso) ?? [];
              const hasTasks = dayTasks.length > 0;
              const hasOverdue = hasTasks && cell.iso < today;
              const isToday = cell.iso === today;
              const isSelected = cell.iso === selectedCalDate;
              const badge = isZh ? getChineseDayBadge(cell.iso) : null;
              const subLabel = isZh ? getChineseDaySubLabel(cell.iso) : null;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  title={subLabel ? `${cell.iso} · ${subLabel.text}` : cell.iso}
                  className={[
                    "widget-cal-cell",
                    cell.inMonth ? "" : "outside",
                    isToday ? "today" : "",
                    isSelected ? "selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => {
                    setSelectedCalDate(cell.iso);
                    if (!cell.inMonth) {
                      setCalCursorISO(cell.iso);
                    }
                  }}
                >
                  <span className="widget-cal-day-num">{cell.day}</span>
                  {badge ? (
                    <span
                      className={`widget-cal-cn-dot ${badge}`}
                      aria-hidden="true"
                    >
                      {badge === "holiday"
                        ? t("calendar.holidayBadge", undefined, locale)
                        : t("calendar.makeupBadge", undefined, locale)}
                    </span>
                  ) : null}
                  {hasTasks ? (
                    <span
                      className={`widget-cal-task-dot ${hasOverdue ? "overdue" : ""}`}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="widget-cal-day-bar">
            <span>
              {dueDateLabel(selectedCalDate, locale)}
              {isZh && getChineseDaySubLabel(selectedCalDate)
                ? ` · ${getChineseDaySubLabel(selectedCalDate)!.text}`
                : ""}
            </span>
            {selectedDayTasks.length > 0 ? (
              <span className="widget-cal-day-count">
                {selectedDayTasks.length}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {mode === "stats" ? (
        <div className="widget-stats">
          <div className="widget-stats-summary">
            <div className="widget-stat">
              <span className="widget-stat-value">
                {completionStats.today}
              </span>
              <span className="widget-stat-label">
                {t("widget.statsToday", undefined, locale)}
              </span>
            </div>
            <div className="widget-stat">
              <span className="widget-stat-value">
                {completionStats.total}
              </span>
              <span className="widget-stat-label">
                {t("widget.statsTotal", undefined, locale)}
              </span>
            </div>
            <div className="widget-stat">
              <span className="widget-stat-value">
                {completionStats.average}
              </span>
              <span className="widget-stat-label">
                {t("widget.statsAverage", undefined, locale)}
              </span>
            </div>
          </div>
          {completionStats.total === 0 ? (
            <div className="widget-empty">
              {t("widget.statsEmpty", undefined, locale)}
            </div>
          ) : (
            <>
              <div className="widget-stats-chart" aria-hidden="true">
                {completionStats.days.map((day) => (
                  <div
                    key={day.iso}
                    className={`widget-stats-bar ${
                      day.count === 0 ? "empty" : ""
                    } ${day.iso === today ? "today" : ""}`}
                    style={{
                      height: `${day.count === 0 ? 3 : Math.max(8, (day.count / statsMax) * 100)}%`,
                    }}
                    title={`${day.iso}: ${day.count}`}
                  />
                ))}
              </div>
              <div className="widget-stats-axis">
                <span>{completionStats.days[0]?.iso.slice(5)}</span>
                <span>
                  {completionStats.days[
                    completionStats.days.length - 1
                  ]?.iso.slice(5)}
                </span>
              </div>
            </>
          )}
        </div>
      ) : null}

      {mode === "list" ? (
        <div className="widget-list">
          {sections.length === 0 ? (
            <div className="widget-empty">{emptyLabel()}</div>
          ) : (
            sections.map((section) =>
              renderSection(section.key, section.title, section.tasks),
            )
          )}
          {completedTasks.length > 0 ? (
            <div className="widget-section widget-completed">
              <button
                type="button"
                className="widget-section-head widget-completed-head"
                onClick={() => setCompletedOpen((v) => !v)}
              >
                <span className="widget-section-title">
                  {t("widget.completedCount", {
                    count: completedTasks.length,
                  }, locale)}
                </span>
                <ChevronDownIcon
                  size={13}
                  className={completedOpen ? "rotated" : ""}
                />
              </button>
              {completedOpen
                ? completedTasks.map((task) => renderTaskRow(task, false))
                : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === "calendar" ? (
        <div className="widget-list">
          {selectedDayTasks.length === 0 ? (
            <div className="widget-empty">{emptyLabel()}</div>
          ) : (
            selectedDayTasks.map((task) => renderTaskRow(task))
          )}
        </div>
      ) : null}

      {mode === "timeline" ? (
        <div className="widget-list">
          {timelineBuckets.timed.length === 0 &&
          timelineBuckets.allDay.length === 0 ? (
            <div className="widget-empty">{emptyLabel()}</div>
          ) : null}
          {timelineBuckets.timed.map((task) => {
            const eventItem = isEventTask(task);
            const timeLabel = eventItem
              ? task.startTime && task.dueTime && task.dueTime !== task.startTime
                ? `${task.startTime}-${task.dueTime}`
                : task.startTime || task.dueTime
              : task.dueTime;
            return (
              <div
                className="widget-timeline-row"
                key={task.id}
                onClick={() => openTask(task.id)}
              >
                <span className="widget-timeline-time">
                  <ClockIcon size={11} />
                  {timeLabel}
                </span>
                {eventItem ? (
                  <span className="widget-event-dot" aria-hidden="true" />
                ) : (
                  <button
                    type="button"
                    className="widget-check-btn"
                    aria-label={t("task.complete", undefined, locale)}
                    onClick={(e) => {
                      e.stopPropagation();
                      sendAction({ type: "toggleComplete", id: task.id });
                    }}
                  >
                    <CheckIcon size={11} strokeWidth={2.5} />
                  </button>
                )}
                <span className="widget-task-title">{task.title}</span>
              </div>
            );
          })}
          {timelineBuckets.allDay.length > 0 ? (
            <div className="widget-section">
              <div className="widget-section-head">
                <span className="widget-section-title">
                  {t("widget.allDay", undefined, locale)}
                </span>
                <span className="widget-section-count">
                  {timelineBuckets.allDay.length}
                </span>
              </div>
              {timelineBuckets.allDay.map((task) => renderTaskRow(task, false))}
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === "quickadd" ? (
        <div className="widget-quickadd">
          <textarea
            ref={draftInputRef}
            rows={1}
            className="widget-quickadd-input"
            autoFocus
            value={draft}
            placeholder={t("widget.quickAddHint", undefined, locale)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                handleSubmit();
              } else if (e.key === "Escape") {
                setDraft("");
                e.currentTarget.blur();
              }
            }}
          />
          <div className="widget-quickadd-hint">
            <QuickAddIcon size={12} />
            {t("widget.quickAddHint", undefined, locale)}
          </div>
        </div>
      ) : null}

      {mode === "list" || mode === "calendar" || mode === "timeline" ? (
        <div className="widget-add-wrap" ref={addWrapRef}>
          <div className="widget-add-bar">
            <div className="widget-add-row">
              <PlusIcon size={15} className="widget-add-icon" />
              <textarea
                ref={draftInputRef}
                rows={1}
                className="widget-add-input"
                value={draft}
                placeholder={
                  mode === "calendar"
                    ? t("calendar.addForDay", undefined, locale)
                    : t("task.addPlaceholder", undefined, locale)
                }
                onFocus={() => setAddExpanded(true)}
                onClick={() => setAddExpanded(true)}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    handleSubmit();
                  } else if (e.key === "Escape") {
                    resetDraft();
                    e.currentTarget.blur();
                  }
                }}
              />
            </div>
            {addExpanded ? (
              <div className="widget-add-meta">
                <GlassSelect
                  className="widget-add-list-select"
                  ariaLabel={t("widget.selectList", undefined, locale)}
                  value={draftListId}
                  onChange={setDraftListId}
                  options={lists.map((list) => ({
                    value: list.id,
                    label: displayListName(list, locale),
                  }))}
                />
                <StarRating
                  value={draftPriority}
                  onChange={setDraftPriority}
                  size={13}
                />
                {draft.trim() ? (
                  <button
                    type="button"
                    className="widget-add-submit"
                    onClick={handleSubmit}
                  >
                    {t("common.add", undefined, locale)}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
