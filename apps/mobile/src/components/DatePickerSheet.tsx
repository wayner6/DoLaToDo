import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from "lucide-react-native";
import {
  addDaysISO,
  dateToISO,
  formatYearMonth,
  isoToDate,
  resolveWeekStartsOn,
  todayISO,
  type MessageKey,
  type WeekStartsOnSetting,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { getLunarDayLabel } from "../utils/lunar";
import { BottomSheetOverlay } from "./BottomSheetOverlay";
import { YearMonthWheelPicker } from "./TimeWheelPicker";

interface DatePickerSheetProps {
  visible: boolean;
  value?: string;
  timeValue?: string;
  weekStartsOn: WeekStartsOnSetting;
  initialMode?: "presets" | "calendar";
  onClose: () => void;
  onDismiss?: () => void;
  onConfirm: (dueDate: string | undefined, dueTime: string | undefined) => void;
}

function nextMondayISO(fromISO: string): string {
  const d = isoToDate(fromISO);
  const diff = (8 - d.getDay()) % 7 || 7;
  return addDaysISO(fromISO, diff);
}

export function DatePickerSheet({
  visible,
  value,
  timeValue,
  weekStartsOn,
  initialMode = "presets",
  onClose,
  onDismiss,
  onConfirm,
}: DatePickerSheetProps) {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const isZh = locale === "zh-CN";
  const today = todayISO();
  const initialDate = value ? isoToDate(value) : new Date();

  const weekShort = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        t(`weekday.full.${i}` as MessageKey),
      ),
    [t],
  );

  const [mode, setMode] = useState<"presets" | "calendar">(initialMode);
  const [yearMonthOpen, setYearMonthOpen] = useState(false);
  const [cursorYear, setCursorYear] = useState(initialDate.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(initialDate.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | undefined>(value);
  const swipeX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    setMode(initialMode);
    setYearMonthOpen(false);
    const base = value ? isoToDate(value) : new Date();
    setCursorYear(base.getFullYear());
    setCursorMonth(base.getMonth());
    setSelectedDate(value ?? today);
  }, [visible, value, initialMode, today]);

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

  const todayDate = isoToDate(today);
  const tomorrowISO = addDaysISO(today, 1);
  const tomorrowDate = isoToDate(tomorrowISO);
  const nextMonISO = nextMondayISO(today);
  const nextMonDate = isoToDate(nextMonISO);

  return (
    <BottomSheetOverlay
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      sheetStyle={[
        styles.sheet,
        {
          backgroundColor: palette.card,
          paddingBottom: insets.bottom + 28,
        },
      ]}
    >
      <View style={[styles.handle, { backgroundColor: palette.border }]} />

          {mode === "presets" ? (
            <>
              <View style={styles.headerRow}>
                {value ? (
                  <Pressable
                    style={styles.headerLeft}
                    onPress={() => {
                      onConfirm(undefined, undefined);
                      onClose();
                    }}
                    hitSlop={10}
                  >
                    <Text style={{ color: palette.danger, fontSize: 15.5 }}>
                      {t("common.clear")}
                    </Text>
                  </Pressable>
                ) : (
                  <View style={styles.headerLeft} />
                )}
                <Text style={[styles.headerTitle, { color: palette.text }]}>
                  {t("date.dueDate")}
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

              <View style={styles.listBody}>
                <Pressable
                  style={({ pressed }) => [
                    styles.presetRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => {
                    onConfirm(today, timeValue);
                    onClose();
                  }}
                >
                  <CalendarIcon size={20} color={palette.textSecondary} />
                  <Text style={[styles.presetLabel, { color: palette.text }]}>
                    {t("date.today")}
                  </Text>
                  <Text
                    style={[styles.presetHint, { color: palette.textSecondary }]}
                  >
                    {weekShort[todayDate.getDay()]}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.presetRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => {
                    onConfirm(tomorrowISO, timeValue);
                    onClose();
                  }}
                >
                  <CalendarDays size={20} color={palette.textSecondary} />
                  <Text style={[styles.presetLabel, { color: palette.text }]}>
                    {t("date.tomorrow")}
                  </Text>
                  <Text
                    style={[styles.presetHint, { color: palette.textSecondary }]}
                  >
                    {weekShort[tomorrowDate.getDay()]}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.presetRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => {
                    onConfirm(nextMonISO, timeValue);
                    onClose();
                  }}
                >
                  <CalendarRange size={20} color={palette.textSecondary} />
                  <Text style={[styles.presetLabel, { color: palette.text }]}>
                    {t("date.nextWeek")}
                  </Text>
                  <Text
                    style={[styles.presetHint, { color: palette.textSecondary }]}
                  >
                    {weekShort[nextMonDate.getDay()]}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.presetRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => setMode("calendar")}
                >
                  <CalendarIcon size={20} color={palette.textSecondary} />
                  <Text style={[styles.presetLabel, { color: palette.text }]}>
                    {t("date.pickDate")}
                  </Text>
                  <ChevronRight size={19} color={palette.textMuted} />
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.headerRow}>
                <Pressable
                  style={styles.headerLeft}
                  onPress={() => {
                    if (yearMonthOpen) {
                      setYearMonthOpen(false);
                    } else if (initialMode === "calendar") {
                      onClose();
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
                    {formatYearMonth(cursorYear, cursorMonth, locale)}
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
                    onConfirm(selectedDate ?? today, timeValue);
                    onClose();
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
                    style={[
                      styles.gridRow,
                      { borderBottomColor: palette.border },
                    ]}
                  >
                    {weekHeaders.map((w) => (
                      <Text
                        key={w}
                        style={[
                          styles.weekCell,
                          { color: palette.textSecondary },
                        ]}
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
                      const isSelected = selectedDate === cell.iso;
                      const isToday = cell.iso === today;
                      return (
                        <Pressable
                          key={cell.iso}
                          style={styles.dayCell}
                          onPress={() => {
                            setSelectedDate(cell.iso);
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
                              isSelected && { backgroundColor: palette.accent },
                              !isSelected &&
                                isToday && {
                                  borderWidth: 1.5,
                                  borderColor: palette.accent,
                                },
                            ]}
                          >
                            <Text
                              style={{
                                fontSize: 16,
                                fontWeight:
                                  isSelected || isToday ? "600" : "400",
                                color: isSelected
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
                                  color: isSelected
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
                </>
              )}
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
  presetHint: {
    fontSize: 14.5,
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
    height: 332,
    justifyContent: "center",
  },
});
