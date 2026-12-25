import { memo, useCallback, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  LayoutAnimation,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Bell,
  Calendar as CalendarIcon,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileText,
  Hourglass,
  List as ListIcon,
  MoreHorizontal,
  Paperclip,
  Plus,
  Repeat,
  Star,
} from "lucide-react-native";
import {
  activeLists,
  activeTasks,
  addDaysISO,
  buildCalendarAgendaSections,
  calendarMonthGrid,
  calendarWeekDays,
  dateToISO,
  displayListName,
  dueDateLabel,
  formatShortMonthDayWeekday,
  formatSpanProgressLabel,
  formatTaskScheduleLabel,
  formatYearMonth,
  getChineseDayBadge,
  getChineseDaySubLabel,
  groupTasksByCalendarDate,
  isCalendarItemEnded,
  isEventTask,
  isRecurringOverdueOnDate,
  isTaskAllDay,
  isTaskOverdueOnDate,
  isoToDate,
  listAccentColor,
  resolveTaskReminderTimestamps,
  resolveWeekStartsOn,
  sanitizeTaskTimeblock,
  todayISO,
  type CalendarAgendaSection,
  type CalendarDayCell,
  type MessageKey,
  type Task,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { useMobileStore } from "../store/useMobileStore";
import { usePalette, type MobilePalette } from "../theme/colors";
import { EmptyStateView } from "./EmptyStateView";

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

interface CalendarPanelProps {
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  accentColor: string;
  headerFg: string;
  pillBg: string;
  topInset: number;
  onBack: () => void;
  onAdd: () => void;
  onCreateAt: (date: string, time: string) => void;
  onOpenTask: (task: Task) => void;
  onLongPressTask: (task: Task) => void;
  onToggleComplete: (taskId: string) => void;
  onOpenTheme?: () => void;
}

function alpha(hex: string, hexAlpha: string): string {
  return hex.startsWith("#") && hex.length === 7 ? `${hex}${hexAlpha}` : hex;
}

/** 统一日历项配色：日程用 Fluent 实底浅蓝 + 左竖线，待办用干净白/暗卡，逾期用 Fluent 浅红 */
function resolveAgendaColors(
  task: Task,
  today: string,
  palette: MobilePalette,
  listAccent?: string,
): {
  titleColor: string;
  subColor: string;
  bgColor: string;
  borderColor: string;
  leftBarColor?: string;
} {
  if (isEventTask(task)) {
    const endDate = task.dueDate ?? task.startDate;
    const past = Boolean(endDate && endDate < today);
    const barColor = listAccent ?? (palette.dark ? "#479ef5" : "#0f6cbd");
    if (past) {
      return {
        titleColor: palette.textMuted,
        subColor: palette.textMuted,
        bgColor: alpha(barColor, palette.dark ? "14" : "0d"),
        borderColor: "transparent",
        leftBarColor: alpha(barColor, "73"),
      };
    }
    return {
      titleColor: palette.text,
      subColor: palette.textSecondary,
      bgColor: alpha(barColor, palette.dark ? "26" : "1c"),
      borderColor: "transparent",
      leftBarColor: barColor,
    };
  }
  const hasTb = Boolean(sanitizeTaskTimeblock(task.timeblock));
  if (task.completed) {
    return {
      titleColor: palette.textMuted,
      subColor: palette.textMuted,
      bgColor: palette.card,
      borderColor: alpha(palette.border, "94"),
      leftBarColor: alpha(listAccent ?? palette.accent, "66"),
    };
  }
  if (!hasTb && isTaskOverdueOnDate(task, today)) {
    return {
      titleColor: palette.dark ? "#f1707b" : "#a4262c",
      subColor: palette.dark ? "#f1707b" : "#a4262c",
      bgColor: palette.dark ? "#442726" : "#fde7e9",
      borderColor: "transparent",
      leftBarColor: palette.danger,
    };
  }
  return {
    titleColor: palette.text,
    subColor: palette.textSecondary,
    bgColor: palette.card,
    borderColor: palette.border,
    leftBarColor: listAccent ?? palette.accent,
  };
}

/** 计算某天格子的圆点指示器（最多 3 个：日程蓝点 / 逾期待办红点 / 普通待办灰点） */
function resolveDayDots(
  items: readonly Task[],
  today: string,
  palette: MobilePalette,
): string[] {
  if (items.length === 0) return [];
  const dots: string[] = [];
  const eventColor = palette.dark ? "#479ef5" : "#0f6cbd";
  const pastEventColor = palette.dark ? "#4f7294" : "#8abce6";
  const overdueColor = palette.danger;
  const todoColor = palette.textMuted;

  for (const task of items) {
    if (dots.length >= 3) break;
    if (isEventTask(task)) {
      const endDate = task.dueDate ?? task.startDate;
      const past = Boolean(endDate && endDate < today);
      dots.push(past ? pastEventColor : eventColor);
    } else if (!task.completed && isTaskOverdueOnDate(task, today)) {
      dots.push(overdueColor);
    } else {
      dots.push(todoColor);
    }
  }
  return dots;
}

export function CalendarPanel({
  selectedDate,
  onSelectDate,
  accentColor,
  headerFg,
  pillBg,
  topInset,
  onBack,
  onAdd,
  onOpenTask,
  onLongPressTask,
  onToggleComplete,
  onOpenTheme,
}: CalendarPanelProps) {
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const today = todayISO();
  const isZh = locale === "zh-CN";

  const [mode, setMode] = useState<"month" | "week">("month");
  const [agendaMode, setAgendaMode] = useState(false);
  const [showPastAgenda, setShowPastAgenda] = useState(false);
  const agendaScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [cursorISO, setCursorISO] = useState(selectedDate || today);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(() =>
    isoToDate(selectedDate || today).getFullYear(),
  );
  const [showEnded, setShowEnded] = useState(true);

  const weekStartsOn = useMemo(
    () => resolveWeekStartsOn(db.settings.weekStartsOn),
    [db.settings.weekStartsOn],
  );

  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        t(`weekday.full.${(weekStartsOn + i) % 7}` as MessageKey),
      ),
    [weekStartsOn, t],
  );

  const allLists = useMemo(() => activeLists(db), [db]);

  const listNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of allLists) {
      map.set(list.id, displayListName(list, locale));
    }
    return map;
  }, [allLists, locale]);

  const listColorById = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of allLists) {
      map.set(list.id, listAccentColor(list.theme, palette.dark));
    }
    return map;
  }, [allLists, palette.dark]);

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

  const weekCells = useMemo(
    () => calendarWeekDays(cursorISO, weekStartsOn),
    [cursorISO, weekStartsOn],
  );

  const tasksByDate = useMemo(
    () =>
      groupTasksByCalendarDate(db, {
        includeTodos: true,
        includeCompleted: showEnded,
        includePastEvents: showEnded,
        today,
      }),
    [db, showEnded, today],
  );

  const selectedDayItems = useMemo(
    () => tasksByDate.get(selectedDate) ?? [],
    [tasksByDate, selectedDate],
  );

  const agendaData = useMemo(() => {
    const visible = activeTasks(db).filter((item) => {
      if (!showEnded && isCalendarItemEnded(item, today)) return false;
      return true;
    });
    return buildCalendarAgendaSections(visible, today);
  }, [db, showEnded, today]);

  const periodTitle = useMemo(
    () =>
      formatYearMonth(
        cursorDate.getFullYear(),
        cursorDate.getMonth(),
        locale,
      ),
    [cursorDate, locale],
  );

  const selectedDateTitle = useMemo(
    () => formatShortMonthDayWeekday(isoToDate(selectedDate).getTime(), locale),
    [selectedDate, locale],
  );

  const stepMonth = (delta: number) => {
    const d = isoToDate(cursorISO);
    const next = dateToISO(new Date(d.getFullYear(), d.getMonth() + delta, 1));
    setCursorISO(next);
  };

  const stepWeek = (delta: number) => {
    const next = addDaysISO(cursorISO, delta * 7);
    setCursorISO(next);
    onSelectDate(next);
  };

  const jumpToday = () => {
    setCursorISO(today);
    onSelectDate(today);
    if (agendaMode) {
      agendaScrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  const handleSelectDay = (iso: string) => {
    onSelectDate(iso);
    setCursorISO(iso);
  };

  const setCalendarMode = useCallback(
    (next: "month" | "week") => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setCursorISO(selectedDate);
      setMode(next);
    },
    [selectedDate],
  );

  const toggleCalendarMode = useCallback(() => {
    setCalendarMode(mode === "month" ? "week" : "month");
  }, [mode, setCalendarMode]);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const setCalendarModeRef = useRef(setCalendarMode);
  setCalendarModeRef.current = setCalendarMode;

  const collapsePanResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gs) =>
        Math.abs(gs.dy) > 8 && Math.abs(gs.dy) > Math.abs(gs.dx),
      onPanResponderRelease: (_evt, gs) => {
        if (gs.dy > 16 && modeRef.current === "week") {
          setCalendarModeRef.current("month");
        } else if (gs.dy < -16 && modeRef.current === "month") {
          setCalendarModeRef.current("week");
        }
      },
    }),
  ).current;

  return (
    <View style={[styles.root, { paddingTop: topInset + 6 }]}>
      {/* 精简顶栏：返回 + 年月选择 + 筛选 + 新建（月/周切换统一收口在日历底部折叠手柄） */}
      <View style={styles.header}>
        <Pressable
          style={styles.headerBtn}
          onPress={onBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
        >
          <ChevronLeft size={22} color={headerFg} />
        </Pressable>

        {agendaMode ? (
          <View style={styles.periodBtn}>
            <Text
              style={[styles.periodTitle, { color: headerFg }]}
              numberOfLines={1}
            >
              {t("calendar.agendaTitle")}
            </Text>
          </View>
        ) : (
          <Pressable
            style={styles.periodBtn}
            onPress={() => {
              if (!monthPickerOpen) setPickerYear(cursorDate.getFullYear());
              setMonthPickerOpen((v) => !v);
            }}
            accessibilityRole="button"
            accessibilityLabel={periodTitle}
          >
            <Text
              style={[styles.periodTitle, { color: headerFg }]}
              numberOfLines={1}
            >
              {periodTitle}
            </Text>
            <ChevronDown size={15} color={headerFg} />
          </Pressable>
        )}

        <View style={styles.headerSpacer} />

        <Pressable
          style={[
            styles.headerBtn,
            agendaMode && {
              backgroundColor: palette.card,
              borderRadius: 6,
            },
          ]}
          onPress={() => {
            LayoutAnimation.configureNext(
              LayoutAnimation.Presets.easeInEaseOut,
            );
            setMonthPickerOpen(false);
            setAgendaMode((v) => !v);
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ selected: agendaMode }}
          accessibilityLabel={
            agendaMode ? t("calendar.month") : t("calendar.agenda")
          }
        >
          {agendaMode ? (
            <CalendarIcon size={16} color={palette.accent} />
          ) : (
            <ListIcon size={17} color={headerFg} />
          )}
        </Pressable>

        <Pressable
          style={[
            styles.headerBtn,
            showEnded && {
              backgroundColor: palette.card,
              borderRadius: 6,
            },
          ]}
          onPress={() => {
            setMonthPickerOpen(false);
            setShowEnded((v) => !v);
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ selected: showEnded }}
          accessibilityLabel={
            showEnded
              ? t("calendar.hideEndedTitle")
              : t("calendar.showEndedTitle")
          }
        >
          <CheckCircle2
            size={16}
            color={showEnded ? palette.accent : headerFg}
          />
        </Pressable>

        <Pressable
          style={styles.headerBtn}
          onPress={onAdd}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t("calendar.addEventForDate", {
            date: dueDateLabel(selectedDate, locale),
          })}
        >
          <Plus size={19} color={headerFg} />
        </Pressable>

        {onOpenTheme ? (
          <Pressable
            style={styles.headerBtn}
            onPress={() => {
              setMonthPickerOpen(false);
              onOpenTheme();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t("theme.change")}
          >
            <MoreHorizontal size={18} color={headerFg} />
          </Pressable>
        ) : null}
      </View>

      {/* 主卡片：日程列表模式 OR 可折叠月历/周条 + 选中日列表 */}
      <View
        style={[
          styles.calendarCard,
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        {agendaMode ? (
          <>
            <View
              style={[
                styles.agendaHeader,
                {
                  borderBottomColor: palette.border,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  paddingBottom: 10,
                },
              ]}
            >
              <Text style={[styles.agendaTitle, { color: palette.text }]}>
                {t("calendar.agendaTitle")}
              </Text>
              <Pressable onPress={jumpToday} hitSlop={8}>
                <Text style={[styles.todayLink, { color: palette.accent }]}>
                  {t("calendar.today")}
                </Text>
              </Pressable>
            </View>

            <ScrollView
              ref={agendaScrollRef}
              style={styles.agendaScroll}
              contentContainerStyle={[
                styles.agendaContent,
                agendaData.upcomingCount === 0 &&
                  agendaData.pastCount === 0 &&
                  styles.agendaContentEmpty,
              ]}
              showsVerticalScrollIndicator={false}
            >
              {agendaData.upcomingCount === 0 && agendaData.pastCount === 0 ? (
                <EmptyStateView
                  kind="calendar"
                  variant="inline"
                  compact={false}
                  accentColor={palette.accent}
                  title={t("calendar.noUpcomingTasks")}
                  actionLabel={t("task.addEventPlaceholder")}
                  actionIcon={<Plus size={15} color={palette.accent} />}
                  onAction={onAdd}
                />
              ) : (
                <>
                  {agendaData.upcoming.map((section) => (
                    <MobileAgendaGroup
                      key={section.date}
                      section={section}
                      today={today}
                      isZh={isZh}
                      locale={locale}
                      palette={palette}
                      listNameById={listNameById}
                      listColorById={listColorById}
                      onOpenTask={onOpenTask}
                      onLongPressTask={onLongPressTask}
                      onToggleComplete={onToggleComplete}
                    />
                  ))}
                  {agendaData.pastCount > 0 ? (
                    <View
                      style={[
                        styles.agendaPastWrap,
                        { borderTopColor: palette.border },
                      ]}
                    >
                      <Pressable
                        style={[
                          styles.agendaPastToggle,
                          {
                            backgroundColor: palette.dark
                              ? "rgba(255,255,255,0.08)"
                              : "rgba(0,0,0,0.05)",
                          },
                        ]}
                        onPress={() => {
                          LayoutAnimation.configureNext(
                            LayoutAnimation.Presets.easeInEaseOut,
                          );
                          setShowPastAgenda((v) => !v);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{
                          expanded:
                            showPastAgenda || agendaData.upcomingCount === 0,
                        }}
                      >
                        {showPastAgenda || agendaData.upcomingCount === 0 ? (
                          <ChevronDown size={15} color={palette.textSecondary} />
                        ) : (
                          <ChevronRight size={15} color={palette.textSecondary} />
                        )}
                        <Text
                          style={[
                            styles.agendaPastLabel,
                            { color: palette.textSecondary },
                          ]}
                        >
                          {t("calendar.pastSection")} · {agendaData.pastCount}
                        </Text>
                      </Pressable>
                      {showPastAgenda || agendaData.upcomingCount === 0
                        ? agendaData.past.map((section) => (
                            <MobileAgendaGroup
                              key={section.date}
                              section={section}
                              today={today}
                              isZh={isZh}
                              locale={locale}
                              palette={palette}
                              listNameById={listNameById}
                              listColorById={listColorById}
                              onOpenTask={onOpenTask}
                              onLongPressTask={onLongPressTask}
                              onToggleComplete={onToggleComplete}
                            />
                          ))
                        : null}
                    </View>
                  ) : null}
                </>
              )}
            </ScrollView>
          </>
        ) : (
          <>
        <View
          style={{ borderBottomColor: palette.border, borderBottomWidth: StyleSheet.hairlineWidth }}
          {...collapsePanResponder.panHandlers}
        >
          {mode === "month" ? (
            <View style={styles.monthSection}>
              <View style={styles.cardSubBar}>
                <Pressable
                  style={styles.cardNavBtn}
                  onPress={() => stepMonth(-1)}
                  hitSlop={8}
                  accessibilityLabel={t("calendar.prev")}
                >
                  <ChevronLeft size={16} color={palette.textSecondary} />
                </Pressable>
                <Pressable
                  style={styles.todayChip}
                  onPress={jumpToday}
                  hitSlop={6}
                >
                  <Text style={[styles.todayChipText, { color: palette.accent }]}>
                    {t("calendar.today")}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.cardNavBtn}
                  onPress={() => stepMonth(1)}
                  hitSlop={8}
                  accessibilityLabel={t("calendar.next")}
                >
                  <ChevronRight size={16} color={palette.textSecondary} />
                </Pressable>
              </View>

              <View style={styles.weekdayRow}>
                {weekdayLabels.map((label) => (
                  <Text
                    key={label}
                    style={[styles.weekdayText, { color: palette.textSecondary }]}
                  >
                    {label}
                  </Text>
                ))}
              </View>

              <View style={styles.monthGrid}>
                {monthCells.map((cell) => (
                  <MonthDayCell
                    key={cell.iso}
                    cell={cell}
                    items={tasksByDate.get(cell.iso) ?? []}
                    isZh={isZh}
                    isToday={cell.iso === today}
                    isSelected={selectedDate === cell.iso}
                    accentColor={palette.accent}
                    today={today}
                    onSelect={() => handleSelectDay(cell.iso)}
                  />
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.weekStripWrap}>
              <Pressable
                style={styles.stripArrow}
                onPress={() => stepWeek(-1)}
                hitSlop={8}
                accessibilityLabel={t("calendar.prev")}
              >
                <ChevronLeft size={16} color={palette.textSecondary} />
              </Pressable>
              <View style={styles.weekStripDays}>
                {weekCells.map((cell, index) => {
                  const isToday = cell.iso === today;
                  const isSelected = selectedDate === cell.iso;
                  const badge = isZh ? getChineseDayBadge(cell.iso) : null;
                  const subLabel = isZh ? getChineseDaySubLabel(cell.iso) : null;
                  const dots = resolveDayDots(
                    tasksByDate.get(cell.iso) ?? [],
                    today,
                    palette,
                  );
                  return (
                    <Pressable
                      key={cell.iso}
                      style={styles.weekDayCell}
                      onPress={() => handleSelectDay(cell.iso)}
                      accessibilityRole="button"
                      accessibilityLabel={`${weekdayLabels[index]} ${cell.day}`}
                    >
                      <Text
                        style={[
                          styles.weekDayLabel,
                          {
                            color:
                              isSelected || isToday
                                ? palette.accent
                                : palette.textSecondary,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {weekdayLabels[index]}
                      </Text>
                      <View style={styles.monthDayTop}>
                        <View
                          style={[
                            styles.dayBadge,
                            isSelected && { backgroundColor: palette.accent },
                            !isSelected &&
                              isToday && {
                                backgroundColor: alpha(palette.accent, "1F"),
                              },
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayNum,
                              {
                                color: isSelected
                                  ? "#ffffff"
                                  : isToday
                                    ? palette.accent
                                    : palette.text,
                              },
                              (isSelected || isToday) && styles.dayNumBold,
                            ]}
                          >
                            {cell.day}
                          </Text>
                        </View>
                        {badge ? (
                          <Text
                            style={[
                              styles.cnBadge,
                              {
                                color:
                                  badge === "holiday" ? "#059669" : "#dc2626",
                              },
                            ]}
                          >
                            {t(
                              badge === "holiday"
                                ? "calendar.holidayBadge"
                                : "calendar.makeupBadge",
                            )}
                          </Text>
                        ) : null}
                      </View>
                      {subLabel ? (
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.lunarText,
                            {
                              color:
                                subLabel.kind === "festival"
                                  ? palette.accent
                                  : palette.textMuted,
                            },
                          ]}
                        >
                          {subLabel.text}
                        </Text>
                      ) : null}
                      <View style={styles.dotRow}>
                        {dots.map((color, idx) => (
                          <View
                            key={idx}
                            style={[styles.dot, { backgroundColor: color }]}
                          />
                        ))}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                style={styles.stripArrow}
                onPress={() => stepWeek(1)}
                hitSlop={8}
                accessibilityLabel={t("calendar.next")}
              >
                <ChevronRight size={16} color={palette.textSecondary} />
              </Pressable>
            </View>
          )}

          {/* 月/周展开收起箭头（点击或上下滑动切换，符合 Outlook / 苹果日历移动端交互） */}
          <Pressable
            style={styles.collapseHandle}
            onPress={toggleCalendarMode}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityState={{ expanded: mode === "month" }}
            accessibilityLabel={
              mode === "month" ? t("calendar.week") : t("calendar.month")
            }
          >
            {mode === "month" ? (
              <ChevronUp size={16} color={palette.textMuted} />
            ) : (
              <ChevronDown size={16} color={palette.textMuted} />
            )}
          </Pressable>
        </View>

        {/* 下半屏：选中日期的完整日程/待办列表（清晰可读，零省略号挤压） */}
        <View style={styles.agendaHeader}>
          <Text style={[styles.agendaTitle, { color: palette.text }]}>
            {selectedDateTitle}
          </Text>
          {selectedDate !== today ? (
            <Pressable onPress={jumpToday} hitSlop={8}>
              <Text style={[styles.todayLink, { color: palette.accent }]}>
                {t("calendar.today")}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          style={styles.agendaScroll}
          contentContainerStyle={[
            styles.agendaContent,
            selectedDayItems.length === 0 && styles.agendaContentEmpty,
          ]}
          showsVerticalScrollIndicator={false}
        >
          {selectedDayItems.length === 0 ? (
            <EmptyStateView
              kind="calendar"
              variant="inline"
              compact={mode === "month"}
              accentColor={palette.accent}
              title={t("calendar.noTasksOnDay")}
              actionLabel={t("task.addEventPlaceholder")}
              actionIcon={<Plus size={15} color={palette.accent} />}
              onAction={onAdd}
            />
          ) : (
            selectedDayItems.map((task) => (
              <AgendaCard
                key={task.id}
                task={task}
                today={today}
                listName={listNameById.get(task.listId)}
                listAccent={listColorById.get(task.listId)}
                onOpen={() => onOpenTask(task)}
                onLongPress={() => onLongPressTask(task)}
                onToggleComplete={() => onToggleComplete(task.id)}
              />
            ))
          )}
        </ScrollView>
          </>
        )}
      </View>

      {/* 年月快速选择锚定浮层：贴近顶部年月按钮悬浮，不挤压下方日历 */}
      <Modal
        visible={monthPickerOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setMonthPickerOpen(false)}
      >
        <Pressable
          style={styles.popoverBackdrop}
          onPress={() => setMonthPickerOpen(false)}
        >
          <Pressable
            style={[
              styles.monthPopover,
              {
                top: topInset + 46,
                backgroundColor: palette.card,
                borderColor: palette.border,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.mpHeader}>
              <Pressable
                style={styles.mpNavBtn}
                onPress={() => setPickerYear((y) => y - 1)}
                hitSlop={8}
              >
                <ChevronLeft size={18} color={palette.textSecondary} />
              </Pressable>
              <Text style={[styles.mpYearText, { color: palette.text }]}>
                {isZh ? `${pickerYear}年` : String(pickerYear)}
              </Text>
              <Pressable
                style={styles.mpNavBtn}
                onPress={() => setPickerYear((y) => y + 1)}
                hitSlop={8}
              >
                <ChevronRight size={18} color={palette.textSecondary} />
              </Pressable>
            </View>

            <View style={styles.mpGrid}>
              {Array.from({ length: 12 }, (_, m) => {
                const isActive =
                  pickerYear === cursorDate.getFullYear() &&
                  m === cursorDate.getMonth();
                return (
                  <Pressable
                    key={m}
                    style={[
                      styles.mpItem,
                      isActive && { backgroundColor: palette.accent },
                    ]}
                    onPress={() => {
                      const target = dateToISO(new Date(pickerYear, m, 1));
                      setCursorISO(target);
                      onSelectDate(target);
                      setMonthPickerOpen(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.mpItemText,
                        { color: isActive ? "#ffffff" : palette.text },
                      ]}
                    >
                      {isZh ? `${m + 1}月` : EN_MONTH_SHORT[m]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              style={[styles.mpTodayRow, { borderTopColor: palette.border }]}
              onPress={() => {
                jumpToday();
                setMonthPickerOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={t("calendar.today")}
            >
              <Text style={[styles.mpTodayText, { color: palette.accent }]}>
                {t("calendar.today")}
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const MonthDayCell = memo(function MonthDayCell({
  cell,
  items,
  isZh,
  isToday,
  isSelected,
  accentColor,
  today,
  onSelect,
}: {
  cell: CalendarDayCell;
  items: readonly Task[];
  isZh: boolean;
  isToday: boolean;
  isSelected: boolean;
  accentColor: string;
  today: string;
  onSelect: () => void;
}) {
  const palette = usePalette();
  const { t } = useI18n();
  const badge = isZh ? getChineseDayBadge(cell.iso) : null;
  const subLabel = isZh ? getChineseDaySubLabel(cell.iso) : null;
  const dots = resolveDayDots(items, today, palette);

  return (
    <Pressable
      style={styles.monthCell}
      onPress={onSelect}
      accessibilityRole="button"
      accessibilityLabel={cell.iso}
    >
      <View style={styles.monthDayTop}>
        <View
          style={[
            styles.dayBadge,
            isSelected && { backgroundColor: accentColor },
            !isSelected &&
              isToday && { backgroundColor: alpha(accentColor, "1F") },
          ]}
        >
          <Text
            style={[
              styles.dayNum,
              {
                color: isSelected
                  ? "#ffffff"
                  : !cell.inMonth
                    ? palette.textMuted
                    : isToday
                      ? accentColor
                      : palette.text,
              },
              (isSelected || isToday) && styles.dayNumBold,
            ]}
          >
            {cell.day}
          </Text>
        </View>
        {badge ? (
          <Text
            style={[
              styles.cnBadge,
              {
                color:
                  badge === "holiday"
                    ? "#059669"
                    : "#dc2626",
              },
            ]}
          >
            {t(
              badge === "holiday"
                ? "calendar.holidayBadge"
                : "calendar.makeupBadge",
            )}
          </Text>
        ) : null}
      </View>
      {subLabel ? (
        <Text
          numberOfLines={1}
          style={[
            styles.lunarText,
            {
              color:
                subLabel.kind === "festival"
                  ? accentColor
                  : palette.textMuted,
              opacity: cell.inMonth ? 0.85 : 0.45,
            },
          ]}
        >
          {subLabel.text}
        </Text>
      ) : null}
      <View style={styles.dotRow}>
        {dots.map((color, idx) => (
          <View key={idx} style={[styles.dot, { backgroundColor: color }]} />
        ))}
      </View>
    </Pressable>
  );
});

function AgendaCard({
  task,
  today,
  listName,
  listAccent,
  onOpen,
  onLongPress,
  onToggleComplete,
}: {
  task: Task;
  today: string;
  listName?: string;
  listAccent?: string;
  onOpen: () => void;
  onLongPress: () => void;
  onToggleComplete: () => void;
}) {
  const palette = usePalette();
  const { locale, t } = useI18n();
  const isEvent = isEventTask(task);
  const eventEnd = task.dueDate ?? task.startDate;
  const isPastEvent = isEvent && Boolean(eventEnd && eventEnd < today);
  const tb = !isEvent ? sanitizeTaskTimeblock(task.timeblock) : undefined;
  const recurringOverdue = !isEvent && isRecurringOverdueOnDate(task, today);
  const { titleColor, subColor, bgColor, borderColor, leftBarColor } =
    resolveAgendaColors(task, today, palette, listAccent);
  const scheduleLabel = formatTaskScheduleLabel(task, locale, today);
  const spanProgress =
    isEvent || !task.completed
      ? formatSpanProgressLabel(task, today, locale)
      : null;
  const timeText = isEvent
    ? isTaskAllDay(task)
      ? t("calendar.allDay")
      : task.startTime && task.dueTime
        ? `${task.startTime}–${task.dueTime}`
        : (task.startTime ?? scheduleLabel)
    : tb
      ? `${tb.startTime}–${tb.endTime}`
      : (task.dueTime ?? scheduleLabel);
  const reminderCount = resolveTaskReminderTimestamps(task).length;
  const attachmentCount = (task.attachments ?? []).filter(
    (a) => !a.deletedAt,
  ).length;
  const hasNotes = Boolean(task.notes?.trim());

  return (
    <Pressable
      style={[
        styles.agendaCard,
        { backgroundColor: bgColor, borderColor },
        recurringOverdue && {
          borderBottomWidth: 2,
          borderBottomColor: palette.dark ? "#8b6d1f" : "#d99a1e",
        },
      ]}
      onPress={onOpen}
      onLongPress={onLongPress}
      delayLongPress={320}
      accessibilityRole="button"
      accessibilityLabel={task.title}
    >
      {leftBarColor ? (
        <View
          style={[styles.agendaLeftBar, { backgroundColor: leftBarColor }]}
        />
      ) : null}
      {isEvent ? (
        <View style={styles.agendaLead}>
          {isPastEvent ? (
            <CalendarCheck size={16} color={leftBarColor ?? palette.accent} />
          ) : (
            <CalendarIcon size={16} color={leftBarColor ?? palette.accent} />
          )}
        </View>
      ) : (
        <Pressable
          style={[
            styles.agendaCheck,
            {
              borderColor: task.completed ? palette.accent : palette.textMuted,
              backgroundColor: task.completed ? palette.accent : "transparent",
            },
          ]}
          hitSlop={8}
          onPress={(e) => {
            e.stopPropagation();
            onToggleComplete();
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: task.completed }}
          accessibilityLabel={
            task.completed ? t("task.uncomplete") : t("task.complete")
          }
        >
          {task.completed ? (
            <Check size={11} color="#ffffff" strokeWidth={3} />
          ) : null}
        </Pressable>
      )}
      <View style={styles.agendaBody}>
        <Text
          numberOfLines={2}
          style={[
            styles.agendaCardTitle,
            { color: titleColor },
            ((!isEvent && task.completed) || isPastEvent) &&
              styles.agendaCardTitleDone,
          ]}
        >
          {task.title}
        </Text>
        <View style={styles.agendaMetaRow}>
          {listName ? (
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={[
                styles.agendaMeta,
                styles.agendaListName,
                { color: subColor },
              ]}
            >
              {listName}
            </Text>
          ) : null}
          {timeText ? (
            <View style={styles.agendaMetaChip}>
              <Text style={[styles.agendaMeta, { color: subColor }]}>
                {timeText}
              </Text>
              {task.recurrence && !isEvent ? (
                <Repeat size={11} color={subColor} strokeWidth={1.8} />
              ) : null}
            </View>
          ) : task.recurrence && !isEvent ? (
            <View style={styles.agendaMetaChip}>
              <Repeat size={11} color={subColor} strokeWidth={1.8} />
            </View>
          ) : null}
          {spanProgress ? (
            <View style={styles.agendaMetaChip}>
              <Hourglass size={11.5} color={subColor} strokeWidth={1.8} />
              <Text style={[styles.agendaMeta, { color: subColor }]}>
                {spanProgress}
              </Text>
            </View>
          ) : null}
          {reminderCount > 0 ? (
            <View style={styles.agendaMetaChip}>
              <Bell size={11.5} color={subColor} strokeWidth={1.8} />
              {reminderCount > 1 ? (
                <Text style={[styles.agendaMeta, { color: subColor }]}>
                  {reminderCount}
                </Text>
              ) : null}
            </View>
          ) : null}
          {attachmentCount > 0 ? (
            <View style={styles.agendaMetaChip}>
              <Paperclip size={11.5} color={subColor} strokeWidth={1.8} />
              {attachmentCount > 1 ? (
                <Text style={[styles.agendaMeta, { color: subColor }]}>
                  {attachmentCount}
                </Text>
              ) : null}
            </View>
          ) : null}
          {hasNotes ? (
            <View style={styles.agendaMetaChip}>
              <FileText size={11.5} color={subColor} strokeWidth={1.8} />
            </View>
          ) : null}
        </View>
      </View>
      {task.importance === "high" ? (
        <View style={styles.agendaStar}>
          <Star size={15} color={palette.accent} fill={palette.accent} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
    marginBottom: 8,
  },
  headerBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  periodBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 4,
    height: 34,
  },
  periodTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  headerSpacer: {
    flex: 1,
  },
  popoverBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  filterPopover: {
    position: "absolute",
    right: 12,
    width: 224,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    ...Platform.select({
      ios: {
        shadowColor: "#000000",
        shadowOpacity: 0.16,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      },
      default: {
        elevation: 10,
      },
    }),
  },
  popoverSwitchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  popoverSwitchRowLast: {
    borderBottomWidth: 0,
  },
  popoverRowLabel: {
    fontSize: 15,
    fontWeight: "500",
  },
  popoverActionLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 3,
  },
  monthPopover: {
    position: "absolute",
    left: 12,
    right: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    overflow: "hidden",
    ...Platform.select({
      ios: {
        shadowColor: "#000000",
        shadowOpacity: 0.16,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      },
      default: {
        elevation: 10,
      },
    }),
  },
  mpHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  mpNavBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  mpYearText: {
    fontSize: 15.5,
    fontWeight: "600",
  },
  mpGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    paddingBottom: 10,
    gap: 6,
  },
  mpItem: {
    width: "23%",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  mpItemText: {
    fontSize: 13.5,
    fontWeight: "500",
  },
  mpTodayRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    alignItems: "center",
  },
  mpTodayText: {
    fontSize: 14,
    fontWeight: "600",
  },
  calendarCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  monthSection: {
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 2,
  },
  cardSubBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
    paddingBottom: 2,
  },
  cardNavBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  todayChip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  todayChipText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  weekdayRow: {
    flexDirection: "row",
    paddingVertical: 4,
  },
  weekdayText: {
    flex: 1,
    textAlign: "center",
    fontSize: 11.5,
    fontWeight: "500",
  },
  monthGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  monthCell: {
    width: "14.2857%",
    alignItems: "center",
    paddingVertical: 4,
    minHeight: 50,
  },
  monthDayTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 1,
  },
  dayBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "transparent",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  dayNum: {
    fontSize: 13,
    fontWeight: "500",
  },
  dayNumBold: {
    fontWeight: "700",
  },
  cnBadge: {
    fontSize: 9,
    fontWeight: "700",
  },
  lunarText: {
    fontSize: 9.5,
    marginTop: 1,
  },
  dotRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    height: 7,
    marginTop: 2,
  },
  dot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.25,
  },
  weekStripWrap: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 2,
    paddingHorizontal: 4,
  },
  collapseHandle: {
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  stripArrow: {
    width: 26,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  weekStripDays: {
    flex: 1,
    flexDirection: "row",
  },
  weekDayCell: {
    flex: 1,
    alignItems: "center",
    gap: 3,
  },
  weekDayLabel: {
    fontSize: 11,
    fontWeight: "500",
  },
  agendaHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
  },
  agendaTitle: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  todayLink: {
    fontSize: 13,
    fontWeight: "600",
  },
  agendaScroll: {
    flex: 1,
  },
  agendaContent: {
    paddingHorizontal: 12,
    paddingBottom: 20,
    gap: 8,
  },
  agendaContentEmpty: {
    flexGrow: 1,
    justifyContent: "center",
  },
  agendaCard: {
    position: "relative",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  agendaLeftBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  agendaLead: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  agendaCheck: {
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 1.6,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  agendaBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  agendaCardTitle: {
    fontSize: 14.5,
    fontWeight: "600",
    lineHeight: 20,
  },
  agendaCardTitleDone: {
    textDecorationLine: "line-through",
  },
  agendaMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 10,
    rowGap: 8,
    maxHeight: 18,
    overflow: "hidden",
  },
  agendaMetaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 17,
  },
  agendaMeta: {
    fontSize: 12,
    lineHeight: 17,
  },
  agendaListName: {
    maxWidth: 96,
  },
  agendaStar: {
    alignSelf: "center",
    paddingLeft: 4,
  },
  agendaGroup: {
    gap: 8,
    marginBottom: 8,
  },
  agendaGroupHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 4,
  },
  agendaDayPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  agendaDayPillText: {
    fontSize: 11,
    fontWeight: "600",
  },
  agendaGroupDate: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  agendaGroupSub: {
    fontSize: 12,
  },
  agendaPastWrap: {
    marginTop: 6,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  agendaPastToggle: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  agendaPastLabel: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  popoverSectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  popoverSectionLabel: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  popoverAllBtn: {
    fontSize: 12,
    fontWeight: "600",
  },
  popoverListScroll: {
    maxHeight: 190,
  },
  popoverListRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  popoverSwatch: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  popoverListText: {
    flex: 1,
    fontSize: 13.5,
  },
});

const MobileAgendaGroup = memo(function MobileAgendaGroup({
  section,
  today,
  isZh,
  locale,
  palette,
  listNameById,
  listColorById,
  onOpenTask,
  onLongPressTask,
  onToggleComplete,
}: {
  section: CalendarAgendaSection;
  today: string;
  isZh: boolean;
  locale: "zh-CN" | "en";
  palette: MobilePalette;
  listNameById: Map<string, string>;
  listColorById: Map<string, string>;
  onOpenTask: (task: Task) => void;
  onLongPressTask: (task: Task) => void;
  onToggleComplete: (taskId: string) => void;
}) {
  const { t } = useI18n();
  const dateObj = isoToDate(section.date);
  const todayYear = isoToDate(today).getFullYear();
  const baseDate = formatShortMonthDayWeekday(dateObj.getTime(), locale);
  const fullDate =
    dateObj.getFullYear() !== todayYear
      ? isZh
        ? `${dateObj.getFullYear()}年${baseDate}`
        : `${baseDate}, ${dateObj.getFullYear()}`
      : baseDate;
  const prefix = section.isToday
    ? t("calendar.today")
    : section.isTomorrow
      ? t("date.tomorrow")
      : null;
  const badge = isZh ? getChineseDayBadge(section.date) : null;
  const subLabel = isZh ? getChineseDaySubLabel(section.date) : null;

  return (
    <View style={[styles.agendaGroup, section.isPast && { opacity: 0.8 }]}>
      <View style={styles.agendaGroupHead}>
        {prefix ? (
          <View
            style={[
              styles.agendaDayPill,
              {
                backgroundColor: section.isToday
                  ? palette.accent
                  : palette.dark
                    ? "rgba(255,255,255,0.12)"
                    : "rgba(0,0,0,0.06)",
              },
            ]}
          >
            <Text
              style={[
                styles.agendaDayPillText,
                { color: section.isToday ? "#ffffff" : palette.text },
              ]}
            >
              {prefix}
            </Text>
          </View>
        ) : null}
        <Text
          style={[
            styles.agendaGroupDate,
            { color: section.isToday ? palette.accent : palette.text },
          ]}
        >
          {fullDate}
        </Text>
        {subLabel ? (
          <Text
            style={[
              styles.agendaGroupSub,
              {
                color:
                  subLabel.kind === "festival"
                    ? palette.accent
                    : palette.textMuted,
              },
            ]}
          >
            {subLabel.text}
          </Text>
        ) : null}
        {badge ? (
          <Text
            style={[
              styles.cnBadge,
              { color: badge === "holiday" ? "#059669" : "#dc2626" },
            ]}
          >
            {t(
              badge === "holiday"
                ? "calendar.holidayBadge"
                : "calendar.makeupBadge",
            )}
          </Text>
        ) : null}
      </View>

      {section.tasks.map((task) => (
        <AgendaCard
          key={task.id}
          task={task}
          today={today}
          listName={listNameById.get(task.listId)}
          listAccent={listColorById.get(task.listId)}
          onOpen={() => onOpenTask(task)}
          onLongPress={() => onLongPressTask(task)}
          onToggleComplete={() => onToggleComplete(task.id)}
        />
      ))}
    </View>
  );
});
