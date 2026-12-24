import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  Easing,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type ListRenderItemInfo,
} from "react-native";
import { FlatList } from "react-native-gesture-handler";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  LiquidGlassSurface,
  supportsLiquidGlass,
} from "../../src/components/LiquidGlassSurface";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  MoreHorizontal,
  SlidersHorizontal,
} from "lucide-react-native";
import {
  DEFAULT_LIST_ID,
  THEME_COLORS,
  UNGROUPED_SECTION_KEY,
  activeGroups,
  activeLists,
  buildCalendarAgendaSections,
  completedTasksForView,
  defaultCollapsedSections,
  displayListName,
  eventsForView,
  formatDateHeader,
  formatShortMonthDayWeekday,
  getChineseDaySubLabel,
  isoToDate,
  isEventTask,
  listById,
  listSections,
  moveList,
  parseGradientStops,
  presetTone,
  resolveThemeBackgroundWith,
  sectionsForView,
  shiftEventStartDate,
  smartTheme,
  smartThemeKey,
  sortTasks,
  splitLeadingEmoji,
  tagCounts,
  tasksForView,
  themeAccent,
  todayISO,
  tomorrowISO,
  viewKey,
  viewSupportsKindSwitch,
  type ListTheme,
  type MessageKey,
  type PlannedBucketKey,
  type SmartViewId,
  type Task,
  type TaskKind,
  type View as TodoView,
} from "@macrohard-todo/core";
import { mobileAdapter } from "../../src/adapter/mobileAdapter";
import { CalendarPanel } from "../../src/components/CalendarPanel";
import { DatePickerSheet } from "../../src/components/DatePickerSheet";
import { DraggableTaskList } from "../../src/components/DraggableTaskList";
import {
  EmptyStateView,
  type EmptyIllustrationKind,
} from "../../src/components/EmptyStateView";
import { MoveToListSheet } from "../../src/components/MoveToListSheet";
import {
  QuickAddBar,
  type QuickAddBarHandle,
} from "../../src/components/QuickAddBar";
import { SuggestionSheet } from "../../src/components/SuggestionSheet";
import { SwipeableTaskCard } from "../../src/components/SwipeableTaskCard";
import { TaskActionSheet } from "../../src/components/TaskActionSheet";
import { ViewMenuSheet } from "../../src/components/ViewMenuSheet";
import { useI18n } from "../../src/hooks/useI18n";
import { useMobileStore } from "../../src/store/useMobileStore";
import { PRESET_BACKGROUNDS } from "../../src/theme/backgrounds";
import { usePalette } from "../../src/theme/colors";

/** 超过该阈值时切换为逐行虚拟化渲染，避免大列表全量挂载拖慢帧率 */
const DRAG_REORDER_LIMIT = 24;

const SMART_TITLE_KEYS: Record<SmartViewId, MessageKey> = {
  myday: "view.myday",
  tomorrow: "view.tomorrow",
  important: "view.important",
  planned: "view.planned",
  calendar: "view.calendar",
  tags: "view.tags",
  all: "view.all",
  completed: "view.completed",
  trash: "view.trash",
};

const SMART_DEFAULT_GRADIENTS: Record<
  SmartViewId,
  {
    colors: [string, string, ...string[]];
    light: boolean;
    accent: string;
    darkAccent: string;
  }
> = {
  myday: {
    colors: ["#3c66b8", "#5a80cc", "#7296db"],
    light: false,
    accent: "#2564cf",
    darkAccent: "#788cde",
  },
  tomorrow: {
    colors: ["#3c66b8", "#5a80cc", "#7296db"],
    light: false,
    accent: "#2564cf",
    darkAccent: "#788cde",
  },
  important: {
    colors: ["#f5e2e9", "#f0d6e0", "#e6c8d4"],
    light: true,
    accent: "#b3446c",
    darkAccent: "#df8fa8",
  },
  planned: {
    colors: ["#e0f5ee", "#d6f0e6", "#c8e6da"],
    light: true,
    accent: "#11695b",
    darkAccent: "#68b5a6",
  },
  calendar: {
    colors: ["#3c66b8", "#5a80cc", "#7296db"],
    light: false,
    accent: "#2564cf",
    darkAccent: "#788cde",
  },
  all: {
    colors: ["#dc7f9b", "#d16a8a", "#c05677"],
    light: false,
    accent: "#b8486c",
    darkAccent: "#df8fa8",
  },
  tags: {
    colors: ["#8b5cf6", "#7c3aed", "#6d28d9"],
    light: false,
    accent: "#7c3aed",
    darkAccent: "#a78bfa",
  },
  completed: {
    colors: ["#8797a5", "#7a8a99", "#6c7c8a"],
    light: false,
    accent: "#566573",
    darkAccent: "#94a3b8",
  },
  trash: {
    colors: ["#8797a5", "#7a8a99", "#6c7c8a"],
    light: false,
    accent: "#566573",
    darkAccent: "#94a3b8",
  },
};

const PLANNED_FILTERS: {
  key: "all" | PlannedBucketKey;
  labelKey: MessageKey;
}[] = [
  { key: "all", labelKey: "view.all" },
  { key: "overdue", labelKey: "section.overdueShort" },
  { key: "today", labelKey: "section.today" },
  { key: "tomorrow", labelKey: "section.tomorrow" },
  { key: "next5", labelKey: "section.next5" },
  { key: "later", labelKey: "section.laterShort" },
];

type ListRowItem =
  | {
      kind: "section-header";
      key: string;
      sectionKey: string;
      title: string;
      count: number;
      collapsed: boolean;
    }
  | {
      kind: "draggable-group";
      key: string;
      sectionKey?: string;
      tasks: Task[];
    }
  | {
      kind: "task";
      key: string;
      task: Task;
    };

function parseViewParam(raw: string): TodoView {
  if (raw.startsWith("smart:")) {
    return { type: "smart", id: raw.slice(6) as SmartViewId };
  }
  if (raw.startsWith("list:")) {
    return { type: "list", id: raw.slice(5) };
  }
  return { type: "smart", id: "all" };
}

export default function TaskListScreen() {
  const { id, quickAdd } = useLocalSearchParams<{
    id: string;
    quickAdd?: string;
  }>();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const updateSettings = useMobileStore((s) => s.updateSettings);

  useEffect(() => {
    if (!id) return;
    const st = useMobileStore.getState();
    if (
      st.db.settings.startupView === "last" &&
      st.db.settings.lastViewKey !== id
    ) {
      updateSettings({ lastViewKey: id });
    }
  }, [id, updateSettings]);
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const sync = useMobileStore((s) => s.sync);
  const syncNow = useMobileStore((s) => s.syncNow);
  const toggleComplete = useMobileStore((s) => s.toggleComplete);
  const toggleImportance = useMobileStore((s) => s.toggleImportance);
  const setMyDay = useMobileStore((s) => s.setMyDay);
  const updateTask = useMobileStore((s) => s.updateTask);
  const duplicateTask = useMobileStore((s) => s.duplicateTask);
  const deleteTask = useMobileStore((s) => s.deleteTask);
  const restoreTask = useMobileStore((s) => s.restoreTask);
  const purgeTask = useMobileStore((s) => s.purgeTask);
  const emptyTrash = useMobileStore((s) => s.emptyTrash);
  const reorderTasks = useMobileStore((s) => s.reorderTasks);
  const reorderTaskIds = useMobileStore((s) => s.reorderTaskIds);
  const toggleSection = useMobileStore((s) => s.toggleSection);
  const setSort = useMobileStore((s) => s.setSort);
  const setListTheme = useMobileStore((s) => s.setListTheme);
  const setShared = useMobileStore((s) => s.setShared);
  const renameList = useMobileStore((s) => s.renameList);
  const deleteList = useMobileStore((s) => s.deleteList);
  const reorganizeLists = useMobileStore((s) => s.reorganizeLists);
  const ensureAttachment = useMobileStore((s) => s.ensureAttachment);
  const pendingRolloverTaskIds = useMobileStore((s) => s.pendingRolloverTaskIds);
  const acceptMyDayRollover = useMobileStore((s) => s.acceptMyDayRollover);
  const dismissMyDayRollover = useMobileStore((s) => s.dismissMyDayRollover);

  const quickBarRef = useRef<QuickAddBarHandle>(null);
  const quickOpenRef = useRef(false);

  const [quickOpen, setQuickOpen] = useState(false);
  const [calendarDate, setCalendarDate] = useState(() => todayISO());
  const [calendarAddTime, setCalendarAddTime] = useState<string | undefined>(
    undefined,
  );
  const [plannedFilter, setPlannedFilter] = useState<"all" | PlannedBucketKey>(
    "all",
  );
  const [moveTarget, setMoveTarget] = useState<Task | null>(null);
  const [menuTask, setMenuTask] = useState<Task | null>(null);
  const [dueEditTask, setDueEditTask] = useState<Task | null>(null);
  const [isDraggingTask, setIsDraggingTask] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [customImageUri, setCustomImageUri] = useState<string | undefined>(
    undefined,
  );

  useEffect(() => {
    quickOpenRef.current = quickOpen;
  }, [quickOpen]);

  // 桌面「添加任务」组件通过 deep link 打开快速添加条
  const quickAddHandledRef = useRef(false);
  useEffect(() => {
    if (quickAdd !== "1" || quickAddHandledRef.current) return;
    quickAddHandledRef.current = true;
    const timer = setTimeout(() => setQuickOpen(true), 300);
    return () => clearTimeout(timer);
  }, [quickAdd]);

  const routeView = useMemo(
    () => parseViewParam(String(id ?? "smart:all")),
    [id],
  );
  const isDayRoute =
    routeView.type === "smart" &&
    (routeView.id === "myday" || routeView.id === "tomorrow");
  const [activeDayTab, setActiveDayTab] = useState<"myday" | "tomorrow">(() =>
    routeView.type === "smart" && routeView.id === "tomorrow"
      ? "tomorrow"
      : "myday",
  );
  const dayTabAnim = useRef(
    new Animated.Value(
      routeView.type === "smart" && routeView.id === "tomorrow" ? 1 : 0,
    ),
  ).current;
  const dayListOpacity = useRef(new Animated.Value(1)).current;
  const dayListShift = useRef(new Animated.Value(0)).current;
  const [daySwitchWidth, setDaySwitchWidth] = useState(0);
  const [kindTab, setKindTab] = useState<TaskKind>("todo");
  const kindTabAnim = useRef(new Animated.Value(0)).current;
  const [kindSwitchWidth, setKindSwitchWidth] = useState(0);
  const [showPastEvents, setShowPastEvents] = useState(false);

  useEffect(() => {
    setKindTab("todo");
    kindTabAnim.setValue(0);
    setShowPastEvents(false);
    if (
      routeView.type === "smart" &&
      (routeView.id === "myday" || routeView.id === "tomorrow")
    ) {
      setActiveDayTab(routeView.id);
      dayTabAnim.setValue(routeView.id === "tomorrow" ? 1 : 0);
    }
  }, [routeView, dayTabAnim, kindTabAnim]);

  const handleSwitchKindTab = useCallback(
    (next: TaskKind) => {
      if (next === kindTab) return;
      const goingRight = next === "event";
      setKindTab(next);
      Animated.timing(kindTabAnim, {
        toValue: goingRight ? 1 : 0,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      dayListOpacity.setValue(0.35);
      dayListShift.setValue(goingRight ? 14 : -14);
      Animated.parallel([
        Animated.timing(dayListOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(dayListShift, {
          toValue: 0,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    },
    [kindTab, kindTabAnim, dayListOpacity, dayListShift],
  );

  const handleSwitchDayTab = useCallback(
    (next: "myday" | "tomorrow") => {
      if (next === activeDayTab) return;
      const goingRight = next === "tomorrow";
      setActiveDayTab(next);
      Animated.timing(dayTabAnim, {
        toValue: goingRight ? 1 : 0,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      dayListOpacity.setValue(0.35);
      dayListShift.setValue(goingRight ? 14 : -14);
      Animated.parallel([
        Animated.timing(dayListOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(dayListShift, {
          toValue: 0,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    },
    [activeDayTab, dayTabAnim, dayListOpacity, dayListShift],
  );

  const view = useMemo<TodoView>(
    () => (isDayRoute ? { type: "smart", id: activeDayTab } : routeView),
    [isDayRoute, activeDayTab, routeView],
  );
  const isMyDay = view.type === "smart" && view.id === "myday";
  const isTomorrow = view.type === "smart" && view.id === "tomorrow";
  const isCalendar = view.type === "smart" && view.id === "calendar";
  const isTrash = view.type === "smart" && view.id === "trash";
  const isTags = view.type === "smart" && view.id === "tags";
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const allTagItems = useMemo(() => tagCounts(db), [db]);
  const toggleSelectedTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
  };
  const supportsKindSwitch = false;
  void viewSupportsKindSwitch;
  const isEventTab = supportsKindSwitch && kindTab === "event";
  const vKey = viewKey(view);
  const today = todayISO();
  const viewEvents = useMemo(
    () => (supportsKindSwitch ? eventsForView(db, view, today) : []),
    [db, view, supportsKindSwitch, today],
  );
  const eventTabCount = useMemo(() => {
    if (view.type === "smart" && view.id === "completed") {
      return viewEvents.length;
    }
    return viewEvents.filter((t) => {
      const endDate = t.dueDate ?? t.startDate;
      return Boolean(endDate && endDate >= today);
    }).length;
  }, [view, viewEvents, today]);
  const eventAgenda = useMemo(
    () => (isEventTab ? buildCalendarAgendaSections(viewEvents, today) : null),
    [isEventTab, viewEvents, today],
  );
  const includeDueToday = db.settings.showDueTodayInMyDay ?? true;
  const includeOverdue = db.settings.showOverdueInMyDay ?? false;

  const list = view.type === "list" ? listById(db, view.id) : undefined;
  const title =
    view.type === "smart"
      ? t(SMART_TITLE_KEYS[view.id])
      : displayListName(list, locale);
  const titleSplit = useMemo(() => {
    if (view.type === "list" && view.id !== DEFAULT_LIST_ID) {
      const split = splitLeadingEmoji(title);
      return { emoji: split.emoji ?? list?.theme?.emoji, text: split.text };
    }
    return { emoji: undefined, text: title };
  }, [view, title, list?.theme?.emoji]);

  const theme: ListTheme | undefined =
    view.type === "smart" ? smartTheme(db, view.id) : list?.theme;

  // 切换视图时收起建议面板
  useEffect(() => {
    setSuggestOpen(false);
  }, [view]);

  // 解析 PC 端同步过来的自定义图片壁纸
  useEffect(() => {
    let active = true;
    if (!theme?.image) {
      setCustomImageUri(undefined);
      return;
    }
    void resolveThemeBackgroundWith(
      theme,
      ensureAttachment,
      (relPath) => mobileAdapter.attachmentRead(relPath),
    ).then((uri) => {
      if (active) setCustomImageUri(uri);
    });
    return () => {
      active = false;
    };
  }, [theme, ensureAttachment]);

  const wallpaperSource: ImageSourcePropType | undefined = useMemo(() => {
    if (theme?.preset && PRESET_BACKGROUNDS[theme.preset]) {
      return PRESET_BACKGROUNDS[theme.preset];
    }
    if (customImageUri) {
      return { uri: customImageUri };
    }
    return undefined;
  }, [theme?.preset, customImageUri]);

  const visual = useMemo(() => {
    if (wallpaperSource) {
      return {
        colors: ["#1e293b", "#0f172a"] as [string, string],
        light: false,
        darkFlat: false,
        accent: palette.dark
          ? (themeAccent(theme)?.darkBase ?? "#94a1ac")
          : (themeAccent(theme)?.base ?? "#687681"),
      };
    }
    if (palette.dark) {
      const darkBase =
        themeAccent(theme)?.darkBase ??
        (view.type === "smart"
          ? SMART_DEFAULT_GRADIENTS[view.id].darkAccent
          : "#788cde");
      return {
        colors: ["#000000", "#000000"] as [string, string],
        light: false,
        darkFlat: true,
        accent: darkBase,
      };
    }
    const stops = parseGradientStops(theme?.color);
    if (stops) {
      const matched = THEME_COLORS.find((c) => c.value === theme?.color);
      return {
        colors: stops,
        light: Boolean(matched?.light),
        darkFlat: false,
        accent: themeAccent(theme)?.base ?? palette.accent,
      };
    }
    // 无自定义主题/壁纸时渲染全局毛玻璃画布（palette.gradientColors），浅色模式必须用深色前景与亮色磨砂胶囊
    const smartAccent =
      view.type === "smart"
        ? (SMART_DEFAULT_GRADIENTS[view.id]?.accent ?? palette.accent)
        : palette.accent;
    return {
      colors: [palette.gradientColors[0], palette.gradientColors[2]] as [
        string,
        string,
      ],
      light: !palette.dark,
      darkFlat: false,
      accent: smartAccent,
    };
  }, [
    wallpaperSource,
    palette.dark,
    palette.accent,
    palette.gradientColors,
    theme,
    view,
  ]);

  const usingGlobalCanvas =
    !wallpaperSource && !theme?.color && !theme?.preset && !theme?.image;
  const headerFg = usingGlobalCanvas
    ? palette.text
    : visual.light || visual.darkFlat
      ? visual.accent
      : "#ffffff";
  const pillBg = usingGlobalCanvas
    ? palette.dark
      ? "rgba(255,255,255,0.12)"
      : "rgba(255,255,255,0.78)"
    : visual.darkFlat
      ? "#1c1c1e"
      : visual.light
        ? "rgba(0,0,0,0.08)"
        : "rgba(0,0,0,0.28)";
  const addBarBg = usingGlobalCanvas
    ? palette.dark
      ? "rgba(30,41,59,0.78)"
      : "rgba(255,255,255,0.88)"
    : visual.darkFlat
      ? "#1c1c1e"
      : visual.light
        ? "rgba(0,0,0,0.08)"
        : "rgba(0,0,0,0.34)";

  const listNames = useMemo(
    () =>
      new Map(
        activeLists(db).map((l) => [l.id, displayListName(l, locale)]),
      ),
    [db, locale],
  );
  const groups = useMemo(() => activeGroups(db), [db]);
  const sort = db.settings.sortBy?.[vKey] ?? "manual";
  const tasks = useMemo(
    () => sortTasks(tasksForView(db, view), sort),
    [db, view, sort],
  );
  const sections = useMemo(
    () => sectionsForView(db, view, tasks, locale),
    [db, view, tasks, locale],
  );
  const collapsed = useMemo(
    () =>
      new Set(
        db.settings.collapsedSections?.[vKey] ?? defaultCollapsedSections(vKey),
      ),
    [db.settings.collapsedSections, vKey],
  );

  const completedInList = useMemo(
    () => completedTasksForView(db, view),
    [db, view],
  );

  const closeQuickAdd = useCallback(() => {
    quickBarRef.current?.close();
  }, []);

  const handleQuickOpenChange = useCallback((open: boolean) => {
    setQuickOpen(open);
    if (!open) setCalendarAddTime(undefined);
  }, []);

  const handleOpenTask = useCallback(
    (task: Task) => {
      if (quickOpenRef.current) quickBarRef.current?.close();
      router.push({
        pathname: "/task/[id]",
        params: { id: task.id, from: title },
      });
    },
    [title],
  );

  const handleToggleMyDay = useCallback(
    (task: Task) => {
      const curToday = todayISO();
      setMyDay(task.id, task.myDay === curToday ? null : curToday);
    },
    [setMyDay],
  );

  const handleToggleTomorrow = useCallback(
    (task: Task) => {
      const curTomorrow = tomorrowISO();
      setMyDay(task.id, task.myDay === curTomorrow ? null : curTomorrow);
    },
    [setMyDay],
  );

  const handleDelete = useCallback(
    (task: Task) => {
      if (!useMobileStore.getState().db.settings.confirmBeforeDelete) {
        deleteTask(task.id);
        return;
      }
      const targetIsEvent = isEventTask(task);
      Alert.alert(
        t(targetIsEvent ? "event.deleteConfirmTitle" : "task.deleteConfirmTitle"),
        t(
          targetIsEvent
            ? "event.deleteConfirmMessage"
            : "task.deleteConfirmMessage",
          { title: task.title },
        ),
        [
          { text: t("common.cancel"), style: "cancel" },
          {
            text: t("common.delete"),
            style: "destructive",
            onPress: () => deleteTask(task.id),
          },
        ],
      );
    },
    [deleteTask, t],
  );

  const handleSelectTheme = useCallback(
    (nextTheme: ListTheme | undefined) => {
      if (view.type === "list") {
        setListTheme(view.id, nextTheme);
      } else {
        setShared(smartThemeKey(view.id), nextTheme ?? null);
      }
    },
    [view, setListTheme, setShared],
  );

  const showListName = view.type === "smart" && view.id !== "all";
  const showMyDay = !isMyDay && !isTomorrow;

  const explicitListAccentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of db.lists) {
      if (!l.deletedAt && l.theme?.accent) {
        map.set(l.id, l.theme.accent);
      }
    }
    return map;
  }, [db.lists]);

  const renderDraggableCard = useCallback(
    (task: Task) => (
      <SwipeableTaskCard
        key={task.id}
        task={task}
        accentColor={visual.accent}
        rowAccent={task.accentColor ?? explicitListAccentMap.get(task.listId)}
        today={today}
        listName={listNames.get(task.listId)}
        showListName={showListName}
        showMyDay={showMyDay}
        includeDueToday={includeDueToday}
        includeOverdue={includeOverdue}
        onPress={handleOpenTask}
        onToggleComplete={toggleComplete}
        onToggleStar={toggleImportance}
        onToggleMyDay={handleToggleMyDay}
        onMoveToList={setMoveTarget}
        onDelete={handleDelete}
      />
    ),
    [
      visual.accent,
      today,
      listNames,
      showListName,
      showMyDay,
      includeDueToday,
      includeOverdue,
      handleOpenTask,
      toggleComplete,
      toggleImportance,
      handleToggleMyDay,
      handleDelete,
    ],
  );

  const visibleSections = useMemo(() => {
    if (sections.length === 0) return null;
    if (
      view.type === "smart" &&
      view.id === "planned" &&
      plannedFilter !== "all"
    ) {
      return sections.filter((s) => s.key === plannedFilter);
    }
    return sections;
  }, [sections, view, plannedFilter]);

  const canReorderFlat =
    view.type === "list" ||
    (view.type === "smart" &&
      (view.id === "myday" || view.id === "tomorrow" || view.id === "important"));
  const canReorderSection = view.type === "smart" && view.id === "all";

  const handleReorderFlat = useCallback(
    (nextIds: string[]) => {
      if (sort !== "manual") {
        setSort(vKey, "manual");
      }
      if (view.type === "list") {
        reorderTasks(view.id, nextIds);
      } else {
        reorderTaskIds(nextIds);
      }
    },
    [sort, setSort, vKey, view, reorderTasks, reorderTaskIds],
  );

  const handleReorderSection = useCallback(
    (sectionKey: string, nextIds: string[]) => {
      if (sort !== "manual") {
        setSort(vKey, "manual");
      }
      const listId = sectionKey.startsWith("list:")
        ? sectionKey.slice(5)
        : sectionKey;
      reorderTasks(listId, nextIds);
    },
    [sort, setSort, vKey, reorderTasks],
  );

  // 展平所有可见分组与任务供 FlatList 虚拟化渲染；小规模可排序分组保留平滑长按拖拽
  const listRows = useMemo<ListRowItem[]>(() => {
    const out: ListRowItem[] = [];
    if (isEventTab && eventAgenda) {
      const isCompletedView = view.type === "smart" && view.id === "completed";
      const primarySections = isCompletedView
        ? eventAgenda.past
        : eventAgenda.upcoming;
      const todayYear = isoToDate(today).getFullYear();
      for (const section of primarySections) {
        const dateObj = isoToDate(section.date);
        const baseDate = formatShortMonthDayWeekday(dateObj.getTime(), locale);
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
          locale === "zh-CN" ? getChineseDaySubLabel(section.date) : null;
        const secKey = `ev:${section.date}`;
        const secCollapsed = collapsed.has(secKey);
        out.push({
          kind: "section-header",
          key: `sh:${secKey}`,
          sectionKey: secKey,
          title: `${prefix}${dateLabel}${lunar ? ` · ${lunar.text}` : ""}`,
          count: section.tasks.length,
          collapsed: secCollapsed,
        });
        if (!secCollapsed) {
          for (const task of section.tasks) {
            out.push({ kind: "task", key: `ev:${task.id}`, task });
          }
        }
      }
      if (!isCompletedView && eventAgenda.pastCount > 0) {
        const pastCollapsed = !showPastEvents && eventAgenda.upcomingCount > 0;
        out.push({
          kind: "section-header",
          key: "sh:__past_events__",
          sectionKey: "__past_events__",
          title: t("calendar.pastSection"),
          count: eventAgenda.pastCount,
          collapsed: pastCollapsed,
        });
        if (!pastCollapsed) {
          for (const section of eventAgenda.past) {
            for (const task of section.tasks) {
              out.push({ kind: "task", key: `evp:${task.id}`, task });
            }
          }
        }
      }
      return out;
    }

    if (visibleSections) {
      for (const section of visibleSections) {
        const isCollapsed = collapsed.has(section.key);
        out.push({
          kind: "section-header",
          key: `sh:${section.key}`,
          sectionKey: section.key,
          title: section.title,
          count: section.tasks.length,
          collapsed: isCollapsed,
        });
        if (!isCollapsed && section.tasks.length > 0) {
          if (
            canReorderSection &&
            section.tasks.length > 1 &&
            section.tasks.length <= DRAG_REORDER_LIMIT
          ) {
            out.push({
              kind: "draggable-group",
              key: `dg:${section.key}`,
              sectionKey: section.key,
              tasks: section.tasks,
            });
          } else {
            for (const task of section.tasks) {
              out.push({ kind: "task", key: `t:${task.id}`, task });
            }
          }
        }
      }
    } else if (tasks.length > 0) {
      const isDayView =
        view.type === "smart" &&
        (view.id === "myday" || view.id === "tomorrow");
      const dayEvents = isDayView ? tasks.filter(isEventTask) : [];
      const flatTodos = isDayView
        ? tasks.filter((item) => !isEventTask(item))
        : tasks;

      if (dayEvents.length > 0) {
        const eventsCollapsed = collapsed.has("events");
        out.push({
          kind: "section-header",
          key: "sh:events",
          sectionKey: "events",
          title: t(
            view.type === "smart" && view.id === "tomorrow"
              ? "section.tomorrowEvents"
              : "section.todayEvents",
          ),
          count: dayEvents.length,
          collapsed: eventsCollapsed,
        });
        if (!eventsCollapsed) {
          for (const task of dayEvents) {
            out.push({ kind: "task", key: `t:${task.id}`, task });
          }
        }
      }

      const showTasksHeader = dayEvents.length > 0 && flatTodos.length > 0;
      const tasksCollapsed = showTasksHeader && collapsed.has("tasks");
      if (showTasksHeader) {
        out.push({
          kind: "section-header",
          key: "sh:tasks",
          sectionKey: "tasks",
          title: t(
            view.type === "smart" && view.id === "tomorrow"
              ? "section.tomorrowTasks"
              : "section.todayTasks",
          ),
          count: flatTodos.length,
          collapsed: tasksCollapsed,
        });
      }

      if (!tasksCollapsed) {
        if (
          canReorderFlat &&
          flatTodos.length > 1 &&
          flatTodos.length <= DRAG_REORDER_LIMIT
        ) {
          out.push({
            kind: "draggable-group",
            key: "dg:flat",
            tasks: flatTodos,
          });
        } else {
          for (const task of flatTodos) {
            out.push({ kind: "task", key: `t:${task.id}`, task });
          }
        }
      }
    }

    if (completedInList.length > 0) {
      const completedCollapsed = collapsed.has("completed");
      out.push({
        kind: "section-header",
        key: "sh:completed",
        sectionKey: "completed",
        title: t("section.completed"),
        count: completedInList.length,
        collapsed: completedCollapsed,
      });
      if (!completedCollapsed) {
        for (const task of completedInList) {
          out.push({ kind: "task", key: `tc:${task.id}`, task });
        }
      }
    }
    return out;
  }, [
    isEventTab,
    eventAgenda,
    showPastEvents,
    today,
    locale,
    view,
    visibleSections,
    collapsed,
    canReorderSection,
    canReorderFlat,
    tasks,
    completedInList,
    t,
  ]);

  const handleToggleSection = useCallback(
    (sectionKey: string) => {
      if (sectionKey === "__past_events__") {
        setShowPastEvents((v) => !v);
        return;
      }
      toggleSection(vKey, sectionKey);
    },
    [toggleSection, vKey],
  );

  const renderRow = useCallback(
    ({ item }: ListRenderItemInfo<ListRowItem>) => {
      if (item.kind === "section-header") {
        return (
          <View style={styles.sectionHeaderWrap}>
            <Pressable
              style={[
                styles.sectionPill,
                { backgroundColor: pillBg },
                usingGlobalCanvas && {
                  borderWidth: 1,
                  borderColor: palette.glassCardBorder,
                },
              ]}
              onPress={() => handleToggleSection(item.sectionKey)}
            >
              {item.collapsed ? (
                <ChevronRight size={15} color={headerFg} />
              ) : (
                <ChevronDown size={15} color={headerFg} />
              )}
              <Text style={[styles.sectionTitle, { color: headerFg }]}>
                {item.title}
              </Text>
              <Text style={[styles.sectionCount, { color: headerFg }]}>
                {item.count}
              </Text>
            </Pressable>
          </View>
        );
      }

      if (item.kind === "draggable-group") {
        return (
          <DraggableTaskList
            tasks={item.tasks}
            enabled
            accentColor={visual.accent}
            renderCard={renderDraggableCard}
            onLongPressItem={setMenuTask}
            onDragStateChange={setIsDraggingTask}
            onReorder={(nextIds) => {
              if (item.sectionKey) {
                handleReorderSection(item.sectionKey, nextIds);
              } else {
                handleReorderFlat(nextIds);
              }
            }}
          />
        );
      }

      return (
        <SwipeableTaskCard
          task={item.task}
          accentColor={visual.accent}
          rowAccent={
            item.task.accentColor ?? explicitListAccentMap.get(item.task.listId)
          }
          today={today}
          listName={listNames.get(item.task.listId)}
          showListName={showListName}
          showMyDay={showMyDay}
          includeDueToday={includeDueToday}
          includeOverdue={includeOverdue}
          onPress={handleOpenTask}
          onLongPress={setMenuTask}
          onToggleComplete={toggleComplete}
          onToggleStar={toggleImportance}
          onToggleMyDay={handleToggleMyDay}
          onMoveToList={setMoveTarget}
          onDelete={handleDelete}
        />
      );
    },
    [
      pillBg,
      headerFg,
      handleToggleSection,
      visual.accent,
      renderDraggableCard,
      handleReorderSection,
      handleReorderFlat,
      today,
      listNames,
      showListName,
      showMyDay,
      includeDueToday,
      includeOverdue,
      handleOpenTask,
      toggleComplete,
      toggleImportance,
      handleToggleMyDay,
      handleDelete,
    ],
  );

  const emptySpec = useMemo<{
    kind: EmptyIllustrationKind;
    title: string;
    description: string;
  }>(() => {
    if (isEventTab) {
      if (view.type === "smart" && view.id === "completed") {
        return {
          kind: "completed",
          title: t("empty.completedEventsTitle"),
          description: t("empty.completedEventsHint"),
        };
      }
      return {
        kind: "calendar",
        title: t("calendar.noUpcomingEvents"),
        description: t("task.addEventPlaceholder"),
      };
    }
    if (view.type === "smart") {
      switch (view.id) {
        case "myday":
          return {
            kind: "myday",
            title: t("task.emptyMyDayTitle"),
            description: t("task.emptyMyDayDesc"),
          };
        case "tomorrow":
          return {
            kind: "tomorrow",
            title: t("task.emptyTomorrowTitle"),
            description: t("task.emptyTomorrowDesc"),
          };
        case "important":
          return {
            kind: "important",
            title: t("empty.importantTitle"),
            description: t("task.emptyImportant"),
          };
        case "planned":
          return {
            kind: "planned",
            title: t("empty.plannedTitle"),
            description: t("task.emptyPlanned"),
          };
        case "completed":
          return {
            kind: "completed",
            title: t("empty.completedTitle"),
            description: t("empty.completedHint"),
          };
        case "all":
          return {
            kind: "all",
            title: t("empty.allTitle"),
            description: t("empty.allHint"),
          };
        default:
          return {
            kind: "list",
            title: t("empty.listTitle"),
            description: t("empty.mobileListHint"),
          };
      }
    }
    return {
      kind: "list",
      title: t("empty.listTitle"),
      description: t("empty.mobileListHint"),
    };
  }, [isEventTab, view, t]);

  const keyExtractor = useCallback((item: ListRowItem) => item.key, []);

  const content = (
    <View style={{ flex: 1 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
      >
      {/* 顶部导航 */}
      {!isCalendar ? (
        <>
      <View style={[styles.headerBar, { paddingTop: insets.top + 8 }]}>
        <Pressable
          style={styles.backBtn}
          onPress={() => router.back()}
          hitSlop={10}
        >
          <ChevronLeft size={24} color={headerFg} />
          <Text style={[styles.backText, { color: headerFg }]}>
            {t("list.backToLists")}
          </Text>
        </Pressable>

        {quickOpen ? (
          <Pressable onPress={closeQuickAdd} hitSlop={10}>
            <Text style={[styles.doneBtnText, { color: headerFg }]}>
              {t("common.done")}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.headerActions}>
            {isMyDay || isTomorrow ? (
              <Pressable
                style={styles.headerIconBtn}
                onPress={() => setSuggestOpen(true)}
                hitSlop={10}
                accessibilityLabel={t("task.suggestions")}
              >
                <Lightbulb size={21} color={headerFg} />
              </Pressable>
            ) : null}
            {isTrash && tasks.length > 0 ? (
              <Pressable
                style={[styles.headerIconBtn, { paddingHorizontal: 10 }]}
                onPress={() => {
                  Alert.alert(t("trash.emptyAll"), t("trash.emptyConfirm"), [
                    { text: t("common.cancel"), style: "cancel" },
                    {
                      text: t("trash.emptyAll"),
                      style: "destructive",
                      onPress: () => emptyTrash(),
                    },
                  ]);
                }}
                hitSlop={8}
              >
                <Text style={{ color: "#ef4444", fontSize: 13, fontWeight: "600" }}>
                  {t("trash.emptyAll")}
                </Text>
              </Pressable>
            ) : null}
            {!isTrash ? (
              <LiquidGlassSurface
                interactive
                glassStyle="regular"
                style={
                  supportsLiquidGlass()
                    ? { borderRadius: 18, overflow: "hidden" }
                    : undefined
                }
              >
                <Pressable
                  style={styles.headerIconBtn}
                  onPress={() => setMenuOpen(true)}
                  hitSlop={10}
                  accessibilityLabel={t("list.options")}
                >
                  <MoreHorizontal size={22} color={headerFg} />
                </Pressable>
              </LiquidGlassSurface>
            ) : null}
          </View>
        )}
      </View>

      <View style={styles.titleArea}>
        <View style={styles.titleRow}>
          <View style={styles.titleLeft}>
            {titleSplit.emoji ? (
              <Text style={styles.titleEmoji}>{titleSplit.emoji}</Text>
            ) : null}
            <Text
              numberOfLines={1}
              style={[styles.title, { color: headerFg }]}
            >
              {titleSplit.text || title}
            </Text>
          </View>
          {supportsKindSwitch ? (
            <View
              style={[styles.daySwitch, { backgroundColor: pillBg }]}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && Math.abs(w - kindSwitchWidth) > 0.5) {
                  setKindSwitchWidth(w);
                }
              }}
            >
              {kindSwitchWidth > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.dayTabThumb,
                    {
                      backgroundColor: palette.card,
                      width: (kindSwitchWidth - 4) / 2,
                      transform: [
                        {
                          translateX: kindTabAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, (kindSwitchWidth - 4) / 2],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ) : null}
              <Pressable
                style={[
                  styles.dayTab,
                  kindSwitchWidth === 0 &&
                    !isEventTab && { backgroundColor: palette.card },
                ]}
                onPress={() => handleSwitchKindTab("todo")}
                accessibilityRole="tab"
                accessibilityState={{ selected: !isEventTab }}
              >
                <Text
                  style={[
                    styles.dayTabText,
                    { color: !isEventTab ? palette.text : headerFg },
                  ]}
                >
                  {tasks.length > 0
                    ? `${t("task.kind.todo")} ${tasks.length}`
                    : t("task.kind.todo")}
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.dayTab,
                  kindSwitchWidth === 0 &&
                    isEventTab && { backgroundColor: palette.card },
                ]}
                onPress={() => handleSwitchKindTab("event")}
                accessibilityRole="tab"
                accessibilityState={{ selected: isEventTab }}
              >
                <Text
                  style={[
                    styles.dayTabText,
                    { color: isEventTab ? palette.text : headerFg },
                  ]}
                >
                  {eventTabCount > 0
                    ? `${t("task.kind.event")} ${eventTabCount}`
                    : t("task.kind.event")}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
        {isMyDay || isTomorrow ? (
          <View style={styles.myDaySubRow}>
            <Text style={[styles.dateSubtitle, { color: headerFg }]}>
              {formatDateHeader(
                isMyDay ? new Date() : isoToDate(tomorrowISO()),
                locale,
              )}
            </Text>
            <View
              style={[styles.daySwitch, { backgroundColor: pillBg }]}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && Math.abs(w - daySwitchWidth) > 0.5) {
                  setDaySwitchWidth(w);
                }
              }}
            >
              {daySwitchWidth > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.dayTabThumb,
                    {
                      backgroundColor: palette.card,
                      width: (daySwitchWidth - 4) / 2,
                      transform: [
                        {
                          translateX: dayTabAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, (daySwitchWidth - 4) / 2],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ) : null}
              <Pressable
                style={[
                  styles.dayTab,
                  daySwitchWidth === 0 &&
                    isMyDay && { backgroundColor: palette.card },
                ]}
                onPress={() => handleSwitchDayTab("myday")}
                accessibilityRole="tab"
                accessibilityState={{ selected: isMyDay }}
              >
                <Text
                  style={[
                    styles.dayTabText,
                    { color: isMyDay ? palette.text : headerFg },
                  ]}
                >
                  {t("section.today")}
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.dayTab,
                  daySwitchWidth === 0 &&
                    isTomorrow && { backgroundColor: palette.card },
                ]}
                onPress={() => handleSwitchDayTab("tomorrow")}
                accessibilityRole="tab"
                accessibilityState={{ selected: isTomorrow }}
              >
                <Text
                  style={[
                    styles.dayTabText,
                    { color: isTomorrow ? palette.text : headerFg },
                  ]}
                >
                  {t("view.tomorrow")}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {isMyDay && pendingRolloverTaskIds.length > 0 ? (
          <View
            style={[
              styles.rolloverBanner,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.rolloverText, { color: palette.text }]}>
              {t("task.rolloverPrompt", {
                count: pendingRolloverTaskIds.length,
              })}
            </Text>
            <View style={styles.rolloverActions}>
              <Pressable
                style={[
                  styles.rolloverBtn,
                  { backgroundColor: visual.accent },
                ]}
                onPress={() => acceptMyDayRollover()}
              >
                <Text style={styles.rolloverBtnPrimaryText}>
                  {t("task.rolloverAccept")}
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.rolloverBtn,
                  { borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border },
                ]}
                onPress={() => dismissMyDayRollover()}
              >
                <Text style={[styles.rolloverBtnText, { color: palette.textSecondary }]}>
                  {t("task.rolloverDismiss")}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {view.type === "smart" && view.id === "planned" && !isEventTab ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            {PLANNED_FILTERS.map((f) => {
              const active = plannedFilter === f.key;
              return (
                <Pressable
                  key={f.key}
                  style={[
                    styles.filterPill,
                    { backgroundColor: active ? visual.accent : pillBg },
                  ]}
                  onPress={() => setPlannedFilter(f.key)}
                >
                  {f.key === "all" ? (
                    <SlidersHorizontal
                      size={13}
                      color={active ? "#ffffff" : headerFg}
                    />
                  ) : null}
                  <Text
                    style={[
                      styles.filterText,
                      { color: active ? "#ffffff" : headerFg },
                    ]}
                  >
                    {t(f.labelKey)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
        </>
      ) : null}

      {/* 虚拟化任务列表 / 日历视图 / 标签 / 回收站 */}
      <View style={styles.listWrap}>
        {isTags ? (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
            {allTagItems.length === 0 ? (
              <View style={{ alignItems: "center", paddingTop: 64, gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: "600", color: palette.text }}>
                  {t("tags.empty")}
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary, textAlign: "center" }}>
                  {t("tags.emptyHint")}
                </Text>
              </View>
            ) : (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 8,
                    padding: 12,
                    marginBottom: 12,
                    borderRadius: 16,
                    backgroundColor: palette.card,
                    borderWidth: 1,
                    borderColor: palette.glassCardBorder,
                  }}
                >
                  <Pressable
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                      backgroundColor:
                        selectedTags.length === 0 ? palette.accent : palette.bgGrouped,
                    }}
                    onPress={() => setSelectedTags([])}
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "600",
                        color: selectedTags.length === 0 ? "#ffffff" : palette.text,
                      }}
                    >
                      {t("tags.all")} ({tasks.length})
                    </Text>
                  </Pressable>
                  {allTagItems.map((item) => {
                    const active = selectedTags.includes(item.tag);
                    return (
                      <Pressable
                        key={item.tag}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 999,
                          backgroundColor: active ? palette.accent : palette.bgGrouped,
                        }}
                        onPress={() => toggleSelectedTag(item.tag)}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "500",
                            color: active ? "#ffffff" : palette.text,
                          }}
                        >
                          #{item.tag} ({item.count})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {(selectedTags.length === 0
                  ? tasks
                  : tasks.filter((task) =>
                      selectedTags.every((tag) => task.tags?.includes(tag)),
                    )
                ).map((task) => renderDraggableCard(task))}
              </>
            )}
          </ScrollView>
        ) : isTrash ? (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
            {tasks.length === 0 ? (
              <View style={{ alignItems: "center", paddingTop: 64, gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: "600", color: palette.text }}>
                  {t("trash.empty")}
                </Text>
                <Text style={{ fontSize: 13, color: palette.textSecondary, textAlign: "center" }}>
                  {t("trash.emptyDesc")}
                </Text>
              </View>
            ) : (
              tasks.map((task) => (
                <View
                  key={task.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: 13,
                    marginBottom: 8,
                    borderRadius: 16,
                    backgroundColor: palette.card,
                    borderWidth: 1,
                    borderColor: palette.glassCardBorder,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={2}
                      style={{ fontSize: 15, fontWeight: "500", color: palette.text }}
                    >
                      {task.title}
                    </Text>
                    {task.deletedAt ? (
                      <Text style={{ fontSize: 12, color: palette.textMuted, marginTop: 3 }}>
                        {new Date(task.deletedAt).toLocaleDateString(locale)}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <Pressable
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: palette.bgGrouped,
                      }}
                      onPress={() => restoreTask(task.id)}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: "600", color: palette.accent }}>
                        {t("trash.restore")}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: palette.bgGrouped,
                      }}
                      onPress={() => purgeTask(task.id)}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: "600", color: palette.danger }}>
                        {t("trash.purge")}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        ) : isCalendar ? (
          <CalendarPanel
            selectedDate={calendarDate}
            onSelectDate={setCalendarDate}
            accentColor={visual.accent}
            headerFg={headerFg}
            pillBg={pillBg}
            topInset={insets.top}
            onBack={() => router.back()}
            onAdd={() => {
              setCalendarAddTime(undefined);
              setQuickOpen(true);
            }}
            onCreateAt={(iso, hour) => {
              setCalendarDate(iso);
              setCalendarAddTime(`${String(hour).padStart(2, "0")}:00`);
              setQuickOpen(true);
            }}
            onOpenTask={handleOpenTask}
            onLongPressTask={setMenuTask}
            onToggleComplete={toggleComplete}
            onOpenTheme={() => setMenuOpen(true)}
          />
        ) : (
        <Animated.View
          style={[
            styles.scroll,
            {
              opacity: dayListOpacity,
              transform: [{ translateX: dayListShift }],
            },
          ]}
        >
        <FlatList
          data={listRows}
          keyExtractor={keyExtractor}
          renderItem={renderRow}
          ListEmptyComponent={
            <EmptyStateView
              kind={emptySpec.kind}
              variant="card"
              frosted={!visual.darkFlat}
              lightSurface={visual.light}
              accentColor={visual.accent}
              title={emptySpec.title}
              description={emptySpec.description}
              actionLabel={
                (isMyDay || isTomorrow) && !quickOpen
                  ? t("task.suggestions")
                  : undefined
              }
              actionIcon={
                isMyDay || isTomorrow ? (
                  <Lightbulb size={16} color={visual.accent} />
                ) : undefined
              }
              onAction={
                isMyDay || isTomorrow ? () => setSuggestOpen(true) : undefined
              }
            />
          }
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { flexGrow: 1 }]}
          scrollEnabled={!isDraggingTask}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={
            Platform.OS === "ios" ? "interactive" : "on-drag"
          }
          initialNumToRender={16}
          maxToRenderPerBatch={12}
          windowSize={7}
          updateCellsBatchingPeriod={30}
          removeClippedSubviews={false}
          refreshControl={
            <RefreshControl
              refreshing={sync.running}
              onRefresh={() => {
                if (!db.settings.webdavUrl || !db.settings.webdavUser) {
                  Alert.alert(
                    t("sync.notConfiguredTitle"),
                    t("sync.notConfiguredBody"),
                    [
                      { text: t("common.cancel"), style: "cancel" },
                      {
                        text: t("sync.goConfigure"),
                        onPress: () => router.push("/sync"),
                      },
                    ],
                  );
                  return;
                }
                void syncNow();
              }}
              tintColor={headerFg}
            />
          }
        />
        </Animated.View>
        )}
        {quickOpen ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeQuickAdd}
            accessibilityLabel={t("task.dismissQuickAddAria")}
          />
        ) : null}
      </View>

      {/* 固定底部快速添加条 / 展开输入面板（内部状态隔离，输入不重渲染列表） */}
      {!isTrash ? (
        <QuickAddBar
          ref={quickBarRef}
          view={view}
          open={quickOpen}
          accentColor={visual.accent}
          headerFg={headerFg}
          addBarBg={addBarBg}
          defaultDueDate={isCalendar ? calendarDate : undefined}
          defaultDueTime={isCalendar ? calendarAddTime : undefined}
          defaultKind="todo"
          allowKindSwitch={false}
          hideClosedBar={isCalendar}
          onOpenChange={handleQuickOpenChange}
        />
      ) : null}
      </KeyboardAvoidingView>

      <MoveToListSheet task={moveTarget} onClose={() => setMoveTarget(null)} />
      <TaskActionSheet
        task={menuTask}
        listName={menuTask ? listNames.get(menuTask.listId) : undefined}
        onClose={() => setMenuTask(null)}
        onToggleMyDay={handleToggleMyDay}
        onToggleTomorrow={handleToggleTomorrow}
        onToggleStar={(target) => toggleImportance(target.id)}
        onToggleComplete={(target) => toggleComplete(target.id)}
        onSetDueDate={(target, dueDate) =>
          updateTask(
            target.id,
            isEventTask(target)
              ? shiftEventStartDate(target, dueDate)
              : { dueDate },
            { keepRecurrenceAnchor: true },
          )
        }
        onPickDueDate={(target) => setDueEditTask(target)}
        onClearDueDate={(target) =>
          updateTask(target.id, { dueDate: undefined, dueTime: undefined })
        }
        onMoveToList={(target) => setMoveTarget(target)}
        onDuplicate={(target) => duplicateTask(target.id)}
        onDelete={handleDelete}
      />
      <DatePickerSheet
        visible={Boolean(dueEditTask)}
        value={
          dueEditTask
            ? isEventTask(dueEditTask)
              ? (dueEditTask.startDate ?? dueEditTask.dueDate)
              : dueEditTask.dueDate
            : undefined
        }
        timeValue={
          dueEditTask && !isEventTask(dueEditTask)
            ? dueEditTask.dueTime
            : undefined
        }
        weekStartsOn={db.settings.weekStartsOn}
        onClose={() => setDueEditTask(null)}
        onConfirm={(dueDate, dueTime) => {
          if (!dueEditTask) return;
          if (isEventTask(dueEditTask)) {
            if (dueDate) {
              updateTask(dueEditTask.id, shiftEventStartDate(dueEditTask, dueDate));
            }
          } else {
            updateTask(dueEditTask.id, { dueDate, dueTime });
          }
        }}
      />
      {isMyDay || isTomorrow ? (
        <SuggestionSheet
          visible={suggestOpen}
          target={isTomorrow ? "tomorrow" : "myday"}
          accentColor={visual.accent}
          onClose={() => setSuggestOpen(false)}
          onOpenTask={handleOpenTask}
        />
      ) : null}
      <ViewMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={title}
        isCustomList={view.type === "list"}
        listId={view.type === "list" ? view.id : undefined}
        currentSort={sort}
        currentTheme={theme}
        groups={groups}
        currentGroupId={list?.groupId}
        confirmBeforeDelete={db.settings.confirmBeforeDelete}
        initialMode={isCalendar ? "theme" : "main"}
        onSelectSort={(nextSort) => setSort(vKey, nextSort)}
        onSelectTheme={handleSelectTheme}
        onRenameList={(name) => {
          if (view.type === "list") renameList(view.id, name);
        }}
        onMoveToGroup={(groupId) => {
          if (view.type !== "list") return;
          const customLists = activeLists(db).filter(
            (l) => l.id !== DEFAULT_LIST_ID,
          );
          const currentSections = listSections(customLists, groups);
          const overId = `group:${groupId ?? UNGROUPED_SECTION_KEY}`;
          const next = moveList(currentSections, view.id, overId);
          if (!next) return;
          reorganizeLists(
            next.flatMap((s) =>
              s.ids.map((itemId) => ({ id: itemId, groupId: s.groupId })),
            ),
          );
        }}
        onDeleteList={() => {
          if (view.type === "list") {
            deleteList(view.id);
            router.back();
          }
        }}
      />
    </View>
  );

  if (wallpaperSource) {
    const lightArtwork = Boolean(
      theme?.preset && presetTone(theme.preset) === "light",
    );
    return (
      <ImageBackground
        source={wallpaperSource}
        resizeMode="cover"
        style={styles.gradient}
      >
        <View
          style={[
            styles.scrim,
            {
              backgroundColor: palette.dark
                ? lightArtwork
                  ? "rgba(12, 14, 18, 0.62)"
                  : "rgba(12, 14, 18, 0.56)"
                : lightArtwork
                  ? "rgba(12, 16, 24, 0.42)"
                  : "rgba(12, 16, 24, 0.24)",
            },
          ]}
        >
          {content}
        </View>
      </ImageBackground>
    );
  }

  const bgColors =
    !theme?.color && !theme?.preset && !theme?.image
      ? palette.gradientColors
      : visual.colors;

  return (
    <LinearGradient colors={bgColors} style={styles.gradient}>
      {content}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  gradient: { flex: 1 },
  scrim: { flex: 1 },
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  headerIconBtn: {
    padding: 2,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  backText: {
    fontSize: 17,
    fontWeight: "500",
  },
  doneBtnText: {
    fontSize: 16.5,
    fontWeight: "600",
    paddingHorizontal: 6,
  },
  titleArea: {
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 10,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  titleLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  titleEmoji: {
    fontSize: 28,
  },
  title: {
    fontSize: 30,
    fontWeight: "700",
    flexShrink: 1,
  },
  dateSubtitle: {
    fontSize: 15,
    fontWeight: "500",
    opacity: 0.92,
  },
  myDaySubRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: -4,
  },
  daySwitch: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    padding: 2,
    borderRadius: 8,
  },
  dayTabThumb: {
    position: "absolute",
    top: 2,
    bottom: 2,
    left: 2,
    borderRadius: 6,
  },
  dayTab: {
    minWidth: 50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  dayTabText: {
    fontSize: 13,
    fontWeight: "600",
  },
  rolloverBanner: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  rolloverText: {
    fontSize: 14,
    lineHeight: 20,
  },
  rolloverActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  rolloverBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  rolloverBtnPrimaryText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "600",
  },
  rolloverBtnText: {
    fontSize: 13,
    fontWeight: "500",
  },
  suggestFabWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 14,
    alignItems: "center",
  },
  suggestFab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    elevation: 4,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  suggestFabText: {
    fontSize: 15,
    fontWeight: "600",
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  filterText: {
    fontSize: 13.5,
    fontWeight: "500",
  },
  listWrap: {
    flex: 1,
    position: "relative",
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 10,
    paddingBottom: 24,
  },
  sectionHeaderWrap: {
    marginTop: 6,
  },
  sectionPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    marginBottom: 8,
    marginLeft: 2,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  sectionCount: {
    fontSize: 13,
    opacity: 0.85,
  },
});
