import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Bell,
  BellOff,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  X,
} from "lucide-react-native";
import {
  ALL_DAY_REMINDER_PRESETS,
  TIMED_REMINDER_PRESETS,
  dateToISO,
  describeTaskReminder,
  describeTaskReminders,
  formatYearMonth,
  isTaskAllDay,
  isoToDate,
  reminderKey,
  resolveWeekStartsOn,
  todayISO,
  toggleTaskReminder,
  type MessageKey,
  type TaskReminder,
  type TaskScheduleFields,
  type WeekStartsOnSetting,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { getLunarDayLabel } from "../utils/lunar";
import { BottomSheetOverlay } from "./BottomSheetOverlay";
import { TimeWheelPicker, YearMonthWheelPicker } from "./TimeWheelPicker";

interface ReminderPickerSheetProps {
  visible: boolean;
  schedule: TaskScheduleFields;
  weekStartsOn?: WeekStartsOnSetting;
  onClose: () => void;
  onChange: (reminders: TaskReminder[]) => void;
}

type SheetMode = "presets" | "calendar" | "time";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 选择一条或多条提醒；日期和时间由 SchedulePickerSheet 管 */
export function ReminderPickerSheet({
  visible,
  schedule,
  weekStartsOn = 1,
  onClose,
  onChange,
}: ReminderPickerSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const isZh = locale === "zh-CN";
  const today = todayISO();
  const scheduleAllDay = isTaskAllDay(schedule);
  const schedulePresets = scheduleAllDay
    ? ALL_DAY_REMINDER_PRESETS
    : TIMED_REMINDER_PRESETS;
  const activeReminders = useMemo<TaskReminder[]>(
    () => schedule.reminders ?? [],
    [schedule.reminders],
  );
  const activeReminderKeys = useMemo(
    () => new Set(activeReminders.map(reminderKey)),
    [activeReminders],
  );
  const presetReminderKeys = useMemo(
    () => new Set(schedulePresets.map(reminderKey)),
    [schedulePresets],
  );
  // 暂存本会话中取消勾选的自定义提醒（对齐 PC TaskDetail，方便误取消后重新勾回）
  const [savedCustomReminders, setSavedCustomReminders] = useState<
    TaskReminder[]
  >([]);
  const customReminders = useMemo(() => {
    const map = new Map<string, TaskReminder>();
    for (const r of savedCustomReminders) {
      const k = reminderKey(r);
      if (!presetReminderKeys.has(k)) map.set(k, r);
    }
    for (const r of activeReminders) {
      const k = reminderKey(r);
      if (!presetReminderKeys.has(k)) map.set(k, r);
    }
    return [...map.values()];
  }, [savedCustomReminders, activeReminders, presetReminderKeys]);

  const weekShort = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        t(`weekday.full.${i}` as MessageKey),
      ),
    [t],
  );

  const [mode, setMode] = useState<SheetMode>("presets");
  const [yearMonthOpen, setYearMonthOpen] = useState(false);
  const [cursorYear, setCursorYear] = useState(new Date().getFullYear());
  const [cursorMonth, setCursorMonth] = useState(new Date().getMonth());
  const [dateISO, setDateISO] = useState(today);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const swipeX = useRef(new Animated.Value(0)).current;
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    const opening = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!opening) return;
    setMode("presets");
    setYearMonthOpen(false);
    setSavedCustomReminders([]);
    const anchor = schedule.dueDate ?? today;
    const base = isoToDate(anchor);
    const [h = 9, m = 0] = (schedule.dueTime ?? "09:00").split(":").map(Number);
    setCursorYear(base.getFullYear());
    setCursorMonth(base.getMonth());
    setDateISO(anchor);
    setHour(h);
    setMinute(m);
  }, [visible, schedule.dueDate, schedule.dueTime, today]);

  const firstDay = useMemo(
    () => resolveWeekStartsOn(weekStartsOn),
    [weekStartsOn],
  );
  const weekHeaders = useMemo(
    () => Array.from({ length: 7 }, (_, i) => weekShort[(firstDay + i) % 7]),
    [firstDay, weekShort],
  );

  const cells = useMemo(() => {
    const first = new Date(cursorYear, cursorMonth, 1);
    const offset = (first.getDay() - firstDay + 7) % 7;
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const out: { iso: string; day: number; lunar: string; inMonth: boolean }[] =
      [];
    for (let i = offset - 1; i >= 0; i--) {
      const d = new Date(cursorYear, cursorMonth, -i);
      out.push({
        iso: dateToISO(d),
        day: d.getDate(),
        lunar: isZh ? getLunarDayLabel(d) : "",
        inMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(cursorYear, cursorMonth, d);
      out.push({
        iso: dateToISO(dateObj),
        day: d,
        lunar: isZh ? getLunarDayLabel(dateObj) : "",
        inMonth: true,
      });
    }
    while (out.length < 42) {
      const idx = out.length - offset - daysInMonth + 1;
      const d = new Date(cursorYear, cursorMonth + 1, idx);
      out.push({
        iso: dateToISO(d),
        day: d.getDate(),
        lunar: isZh ? getLunarDayLabel(d) : "",
        inMonth: false,
      });
    }
    return out;
  }, [cursorYear, cursorMonth, firstDay, isZh]);

  const togglePresetReminder = (rem: TaskReminder) =>
    onChange(toggleTaskReminder(activeReminders, rem));

  const toggleCustomReminder = (rem: TaskReminder) => {
    const key = reminderKey(rem);
    setSavedCustomReminders((prev) =>
      prev.some((r) => reminderKey(r) === key) ? prev : [...prev, rem],
    );
    togglePresetReminder(rem);
  };

  const deleteCustomReminder = (rem: TaskReminder) => {
    const key = reminderKey(rem);
    setSavedCustomReminders((prev) =>
      prev.filter((r) => reminderKey(r) !== key),
    );
    if (activeReminderKeys.has(key)) {
      togglePresetReminder(rem);
    }
  };

  const commitCustom = () => {
    const d = isoToDate(dateISO);
    d.setHours(hour, minute, 0, 0);
    const item: TaskReminder = { kind: "absolute", at: d.getTime() };
    if (!activeReminderKeys.has(reminderKey(item))) {
      togglePresetReminder(item);
    }
    setMode("presets");
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(next.getFullYear());
    setCursorMonth(next.getMonth());
  };

  const shiftMonthRef = useRef(shiftMonth);
  shiftMonthRef.current = shiftMonth;

  const calendarPan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.25,
        onPanResponderMove: (_evt, g) => {
          swipeX.setValue(Math.max(-90, Math.min(90, g.dx * 0.45)));
        },
        onPanResponderRelease: (_evt, g) => {
          const threshold = Math.abs(g.dx) > 44 || Math.abs(g.vx) > 0.45;
          if (threshold) {
            const delta = g.dx < 0 ? 1 : -1;
            shiftMonthRef.current(delta);
            void Haptics.selectionAsync().catch(() => {});
            swipeX.setValue(delta > 0 ? 32 : -32);
          }
          Animated.spring(swipeX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 24,
            bounciness: 0,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(swipeX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 24,
            bounciness: 0,
          }).start();
        },
      }),
    [swipeX],
  );

  const monthLabel = formatYearMonth(cursorYear, cursorMonth, locale);

  return (
    <BottomSheetOverlay
      visible={visible}
      onClose={onClose}
      sheetStyle={[
        styles.sheet,
        {
          backgroundColor: palette.card,
          paddingBottom: insets.bottom + 24,
        },
      ]}
    >
      <View style={[styles.handle, { backgroundColor: palette.border }]} />

      {mode === "presets" ? (
        <>
          <View style={styles.headerRow}>
            <View style={styles.headerLeft} />
            <Text style={[styles.headerTitle, { color: palette.text }]}>
              {t("date.reminder")}
            </Text>
            <Pressable
              style={styles.headerRight}
              onPress={onClose}
              hitSlop={10}
            >
              <Text
                style={{
                  color: palette.accent,
                  fontSize: 16,
                  fontWeight: "600",
                }}
              >
                {t("common.done")}
              </Text>
            </Pressable>
          </View>

            <ScrollView
              style={{ maxHeight: Math.round(windowHeight * 0.58) }}
              contentContainerStyle={styles.listBody}
              showsVerticalScrollIndicator={false}
            >
              <Text style={[styles.anchorHint, { color: palette.textMuted }]}>
                {t(
                  scheduleAllDay
                    ? "schedule.reminderAnchorDueDate"
                    : "schedule.reminderAnchorDue",
                )}
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.presetRow,
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => onChange([])}
              >
                <BellOff
                  size={19}
                  color={activeReminders.length === 0 ? palette.accent : palette.textSecondary}
                />
                <Text
                  style={[
                    styles.presetLabel,
                    {
                      color: activeReminders.length === 0 ? palette.accent : palette.text,
                      fontWeight: activeReminders.length === 0 ? "600" : "400",
                    },
                  ]}
                >
                  {describeTaskReminders(undefined, locale)}
                </Text>
                {activeReminders.length === 0 ? (
                  <Check size={19} color={palette.accent} strokeWidth={2.5} />
                ) : null}
              </Pressable>
              {schedulePresets.map((rem) => {
                const key = reminderKey(rem);
                const active = activeReminderKeys.has(key);
                return (
                  <Pressable
                    key={key}
                    style={({ pressed }) => [
                      styles.presetRow,
                      pressed && { backgroundColor: palette.bgGrouped },
                    ]}
                    onPress={() => togglePresetReminder(rem)}
                  >
                    <Bell
                      size={19}
                      color={active ? palette.accent : palette.textSecondary}
                    />
                    <Text
                      style={[
                        styles.presetLabel,
                        {
                          color: active ? palette.accent : palette.text,
                          fontWeight: active ? "600" : "400",
                        },
                      ]}
                    >
                      {describeTaskReminder(rem, locale)}
                    </Text>
                    {active ? (
                      <Check size={19} color={palette.accent} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}

              {customReminders.length > 0 ? (
                <View
                  style={[
                    styles.sectionSep,
                    { backgroundColor: palette.border },
                  ]}
                />
              ) : null}
              {customReminders.map((rem) => {
                const key = reminderKey(rem);
                const active = activeReminderKeys.has(key);
                return (
                  <Pressable
                    key={key}
                    style={({ pressed }) => [
                      styles.presetRow,
                      pressed && { backgroundColor: palette.bgGrouped },
                    ]}
                    onPress={() => toggleCustomReminder(rem)}
                  >
                    <Bell
                      size={19}
                      color={active ? palette.accent : palette.textSecondary}
                    />
                    <Text
                      style={[
                        styles.presetLabel,
                        {
                          color: active ? palette.accent : palette.text,
                          fontWeight: active ? "600" : "400",
                        },
                      ]}
                    >
                      {describeTaskReminder(rem, locale)}
                    </Text>
                    <View style={styles.customRightActions}>
                      {active ? (
                        <Check
                          size={19}
                          color={palette.accent}
                          strokeWidth={2.5}
                        />
                      ) : null}
                      <Pressable
                        hitSlop={10}
                        onPress={(e) => {
                          e.stopPropagation();
                          deleteCustomReminder(rem);
                        }}
                        accessibilityLabel={t("common.delete")}
                      >
                        <X size={17} color={palette.textMuted} />
                      </Pressable>
                    </View>
                  </Pressable>
                );
              })}

              <Pressable
                style={({ pressed }) => [
                  styles.presetRow,
                  styles.customEntryRow,
                  { borderTopColor: palette.border },
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => setMode("calendar")}
              >
                <CalendarClock size={20} color={palette.accent} />
                <Text style={[styles.presetLabel, { color: palette.accent }]}>
                  {t("schedule.reminderCustom")}
                </Text>
                <ChevronRight size={19} color={palette.textMuted} />
              </Pressable>
            </ScrollView>
        </>
      ) : mode === "calendar" ? (
        <>
          <View style={styles.headerRow}>
            <Pressable
              style={styles.headerLeft}
              onPress={() => {
                if (yearMonthOpen) {
                  setYearMonthOpen(false);
                } else {
                  setMode("presets");
                }
              }}
              hitSlop={10}
            >
              <ChevronLeft size={23} color={palette.accent} />
            </Pressable>
            <Pressable
              style={styles.monthTrigger}
              onPress={() => setYearMonthOpen((v) => !v)}
              hitSlop={8}
            >
              <Text style={[styles.headerTitle, { color: palette.text }]}>
                {monthLabel}
              </Text>
              {yearMonthOpen ? (
                <ChevronUp size={16} color={palette.accent} />
              ) : (
                <ChevronDown size={16} color={palette.textSecondary} />
              )}
            </Pressable>
            <Pressable
              style={styles.headerRight}
              onPress={() => {
                if (yearMonthOpen) {
                  setYearMonthOpen(false);
                  return;
                }
                commitCustom();
              }}
              hitSlop={10}
            >
              <Text
                style={{
                  color: palette.accent,
                  fontSize: 16,
                  fontWeight: "600",
                }}
              >
                {yearMonthOpen ? t("common.done") : t("common.set")}
              </Text>
            </Pressable>
          </View>

          {yearMonthOpen ? (
            <View style={styles.wheelSlot}>
              <YearMonthWheelPicker
                year={cursorYear}
                month={cursorMonth}
                onChangeYear={setCursorYear}
                onChangeMonth={setCursorMonth}
              />
            </View>
          ) : (
            <>
              {/* 星期表头 */}
              <View
                style={[styles.gridRow, { borderBottomColor: palette.border }]}
              >
                {weekHeaders.map((w) => (
                  <Text
                    key={w}
                    style={[styles.weekCell, { color: palette.textSecondary }]}
                  >
                    {w}
                  </Text>
                ))}
              </View>

              {/* 6 行日历网格（公历 + 农历，支持左右滑动切月） */}
              <Animated.View
                {...calendarPan.panHandlers}
                style={[
                  styles.gridWrap,
                  { transform: [{ translateX: swipeX }] },
                ]}
              >
                {cells.map((cell) => {
                  const selected = dateISO === cell.iso;
                  const isToday = cell.iso === today;
                  return (
                    <Pressable
                      key={cell.iso}
                      style={styles.dayCell}
                      onPress={() => {
                        setDateISO(cell.iso);
                        if (!cell.inMonth) {
                          const d = isoToDate(cell.iso);
                          setCursorYear(d.getFullYear());
                          setCursorMonth(d.getMonth());
                        }
                      }}
                    >
                      <View
                        style={[
                          styles.dayCircle,
                          selected && { backgroundColor: palette.accent },
                          !selected &&
                            isToday && {
                              borderWidth: 1.5,
                              borderColor: palette.accent,
                            },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 16,
                            fontWeight: selected || isToday ? "600" : "400",
                            color: selected
                              ? "#ffffff"
                              : !cell.inMonth
                                ? palette.textMuted
                                : isToday
                                  ? palette.accent
                                  : palette.text,
                          }}
                        >
                          {cell.day}
                        </Text>
                        {cell.lunar ? (
                          <Text
                            style={{
                              fontSize: 10,
                              marginTop: 1,
                              color: selected
                                ? "rgba(255,255,255,0.88)"
                                : !cell.inMonth
                                  ? palette.textMuted
                                  : palette.textSecondary,
                            }}
                          >
                            {cell.lunar}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </Animated.View>

              {/* 底部「选择时间 >」二级入口 */}
              <Pressable
                style={({ pressed }) => [
                  styles.timeEntryRow,
                  { borderTopColor: palette.border },
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => setMode("time")}
              >
                <Text style={[styles.timeEntryLabel, { color: palette.text }]}>
                  {t("date.pickTime")}
                </Text>
                <View style={styles.timeEntryRight}>
                  <Text
                    style={[styles.timeEntryValue, { color: palette.accent }]}
                  >
                    {pad2(hour)}:{pad2(minute)}
                  </Text>
                  <ChevronRight size={19} color={palette.textMuted} />
                </View>
              </Pressable>
            </>
          )}
        </>
      ) : (
        <>
          <View
            style={[
              styles.timeHeaderRow,
              { borderBottomColor: palette.border },
            ]}
          >
            <Pressable
              style={styles.timeBackBtn}
              onPress={() => setMode("calendar")}
              hitSlop={10}
            >
              <ChevronLeft size={22} color={palette.accent} />
              <Text
                numberOfLines={1}
                style={[styles.timeBackText, { color: palette.accent }]}
              >
                {monthLabel}
              </Text>
            </Pressable>
            <Text style={[styles.headerTitle, { color: palette.text }]}>
              {t("date.pickTime")}
            </Text>
            <Pressable
              style={styles.timeSaveBtn}
              onPress={commitCustom}
              hitSlop={10}
            >
              <Text
                style={{
                  color: palette.accent,
                  fontSize: 16,
                  fontWeight: "600",
                }}
              >
                {t("common.set")}
              </Text>
            </Pressable>
          </View>

          <TimeWheelPicker
            hour={hour}
            minute={minute}
            onChangeHour={setHour}
            onChangeMinute={setMinute}
          />
        </>
      )}
    </BottomSheetOverlay>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 10,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  headerLeft: {
    width: 48,
    alignItems: "flex-start",
  },
  headerRight: {
    width: 48,
    alignItems: "flex-end",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  monthTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  listBody: {
    paddingBottom: 6,
  },
  anchorHint: {
    fontSize: 12.5,
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  sectionSep: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
    marginHorizontal: 20,
  },
  customRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  customEntryRow: {
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  presetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  presetLabel: {
    fontSize: 16.5,
    flex: 1,
  },
  gridRow: {
    flexDirection: "row",
    paddingHorizontal: 8,
    paddingBottom: 8,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  weekCell: {
    width: "14.285%",
    textAlign: "center",
    fontSize: 13.5,
    fontWeight: "500",
  },
  gridWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 8,
  },
  dayCell: {
    width: "14.285%",
    height: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "transparent",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  wheelSlot: {
    height: 392,
    justifyContent: "center",
  },
  timeEntryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  timeEntryLabel: {
    fontSize: 16.5,
  },
  timeEntryRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  timeEntryValue: {
    fontSize: 16.5,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  timeHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  timeBackBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 1,
    minWidth: 108,
  },
  timeBackText: {
    fontSize: 16,
    fontWeight: "500",
  },
  timeSaveBtn: {
    minWidth: 108,
    alignItems: "flex-end",
    paddingRight: 4,
  },
});
