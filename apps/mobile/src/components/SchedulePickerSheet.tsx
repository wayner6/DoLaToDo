import { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
} from "lucide-react-native";
import {
  calendarMonthGrid,
  clearTaskSchedule,
  formatYearMonth,
  isTaskAllDay,
  isoToDate,
  normalizeTaskSchedule,
  resolveWeekStartsOn,
  todayISO,
  toggleScheduleAllDay,
  type MessageKey,
  type TaskScheduleFields,
  type WeekStartsOnSetting,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { getLunarDayLabel } from "../utils/lunar";
import { TimeWheelPicker, YearMonthWheelPicker } from "./TimeWheelPicker";

interface SchedulePickerSheetProps {
  visible: boolean;
  value: TaskScheduleFields;
  weekStartsOn: WeekStartsOnSetting;
  onClose: () => void;
  onConfirm: (next: TaskScheduleFields) => void;
  onOpenRepeat?: () => void;
}

function parseTime(t?: string): { hour: number; minute: number } {
  const [h, m] = (t ?? "09:00").split(":").map(Number);
  return {
    hour: Number.isFinite(h) ? h : 9,
    minute: Number.isFinite(m) ? m : 0,
  };
}

function formatHHmm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function SchedulePickerSheet({
  visible,
  value,
  weekStartsOn,
  onClose,
  onConfirm,
  onOpenRepeat,
}: SchedulePickerSheetProps) {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const isZh = locale === "zh-CN";
  const today = todayISO();

  const [draft, setDraft] = useState<TaskScheduleFields>(() =>
    normalizeTaskSchedule(value),
  );
  const [cursorYear, setCursorYear] = useState(() => isoToDate(today).getFullYear());
  const [cursorMonth, setCursorMonth] = useState(() => isoToDate(today).getMonth());
  const [yearMonthOpen, setYearMonthOpen] = useState(false);
  const [editingTime, setEditingTime] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const norm = normalizeTaskSchedule(value);
    setDraft(norm);
    const anchor = norm.dueDate ?? today;
    const d = isoToDate(anchor);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
    setYearMonthOpen(false);
    setEditingTime(false);
  }, [visible, value, today]);

  const allDay = isTaskAllDay(draft);

  const firstDay = useMemo(
    () => resolveWeekStartsOn(weekStartsOn),
    [weekStartsOn],
  );

  const weekdayHeaders = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        t(`weekday.short.${(firstDay + i) % 7}` as MessageKey),
      ),
    [firstDay, t],
  );

  const monthCells = useMemo(
    () => calendarMonthGrid(cursorYear, cursorMonth, firstDay),
    [cursorYear, cursorMonth, firstDay],
  );

  const stepMonth = (delta: number) => {
    const next = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(next.getFullYear());
    setCursorMonth(next.getMonth());
  };

  const updateDraft = (patch: Partial<TaskScheduleFields>) => {
    setDraft((prev) => normalizeTaskSchedule({ ...prev, ...patch }));
  };

  const handleSelectDay = (iso: string) => {
    setEditingTime(false);
    updateDraft({ dueDate: iso });
  };

  const editedTime = parseTime(draft.dueTime);

  const setEditedTime = (hour: number, minute: number) => {
    updateDraft({ dueDate: draft.dueDate ?? today, dueTime: formatHHmm(hour, minute) });
  };

  const jumpToToday = () => {
    const d = isoToDate(today);
    const alreadyInTodayMonth =
      cursorYear === d.getFullYear() &&
      cursorMonth === d.getMonth() &&
      !yearMonthOpen;
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
    setYearMonthOpen(false);
    if (alreadyInTodayMonth) {
      handleSelectDay(today);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.fullPage,
          {
            backgroundColor: palette.card,
            paddingTop: Platform.OS === "ios" ? 18 : insets.top + 12,
          },
        ]}
      >
        <View
          style={[
            styles.headerRow,
            { borderBottomColor: palette.border, borderBottomWidth: StyleSheet.hairlineWidth },
          ]}
        >
          <Pressable
            style={styles.headerSide}
            onPress={onClose}
            hitSlop={10}
          >
            <Text style={{ color: palette.textSecondary, fontSize: 16 }}>
              {t("common.cancel")}
            </Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: palette.text }]}>
            {t("schedule.title")}
          </Text>
          <Pressable
            style={[styles.headerSide, styles.headerRight]}
            onPress={() => {
              onConfirm(normalizeTaskSchedule(draft));
              onClose();
            }}
            hitSlop={10}
          >
            <Text style={{ color: palette.accent, fontSize: 16, fontWeight: "600" }}>
              {t("common.done")}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 12 },
          ]}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
        >
        <View style={styles.monthHeader}>
          <Pressable
            style={styles.monthTitleBtn}
            onPress={() => setYearMonthOpen((v) => !v)}
            hitSlop={8}
          >
            <Text style={[styles.monthTitle, { color: palette.text }]}>
              {formatYearMonth(cursorYear, cursorMonth, locale)}
            </Text>
            {yearMonthOpen ? (
              <ChevronUp size={16} color={palette.textSecondary} />
            ) : (
              <ChevronDown size={16} color={palette.textSecondary} />
            )}
          </Pressable>
          <View style={styles.monthNavGroup}>
            <Pressable onPress={() => stepMonth(-1)} hitSlop={10} style={styles.navBtn}>
              <ChevronLeft size={18} color={palette.textSecondary} />
            </Pressable>
            <Pressable
              onPress={jumpToToday}
              hitSlop={8}
              style={styles.todayBtn}
              accessibilityRole="button"
              accessibilityLabel={t("calendar.today")}
            >
              <Text style={[styles.todayBtnText, { color: palette.accent }]}>
                {t("calendar.today")}
              </Text>
            </Pressable>
            <Pressable onPress={() => stepMonth(1)} hitSlop={10} style={styles.navBtn}>
              <ChevronRight size={18} color={palette.textSecondary} />
            </Pressable>
          </View>
        </View>

        <View style={styles.calendarSlot}>
          {yearMonthOpen ? (
            <View style={styles.wheelCenter}>
              <YearMonthWheelPicker
                year={cursorYear}
                month={cursorMonth}
                onChangeYear={setCursorYear}
                onChangeMonth={setCursorMonth}
              />
            </View>
          ) : (
            <View style={styles.calBody}>
              <View style={styles.weekRow}>
                {weekdayHeaders.map((lbl, idx) => (
                  <Text
                    key={idx}
                    style={[styles.weekCell, { color: palette.textMuted }]}
                  >
                    {lbl}
                  </Text>
                ))}
              </View>

              <View style={styles.calGrid}>
                {monthCells.map((cell) => {
                  const selected = draft.dueDate === cell.iso;
                  const isToday = cell.iso === today;
                  const lunar = isZh ? getLunarDayLabel(isoToDate(cell.iso)) : "";

                  return (
                    <Pressable
                      key={cell.iso}
                      style={[
                        styles.dayCell,
                        selected && { backgroundColor: palette.accent, borderRadius: 6 },
                      ]}
                      onPress={() => handleSelectDay(cell.iso)}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          {
                            color: selected
                              ? "#ffffff"
                              : isToday
                                ? palette.accent
                                : cell.inMonth
                                  ? palette.text
                                  : palette.textMuted,
                          },
                          (selected || isToday) && { fontWeight: "700" },
                        ]}
                      >
                        {cell.day}
                      </Text>
                      {lunar ? (
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.lunarText,
                            {
                              color: selected
                                ? "rgba(255,255,255,0.82)"
                                : palette.textMuted,
                            },
                          ]}
                        >
                          {lunar}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </View>

        {/* 统一 Fluent 表单区：全宽细线分隔、固定 50dp 行高（全天开关切换零高度抖动） */}
        <View style={[styles.formSection, { borderTopColor: palette.border }]}>
          <View
            style={[
              styles.row,
              { borderBottomColor: palette.border },
            ]}
          >
            <View style={styles.rowIconLabel}>
              <Clock size={18} color={palette.textSecondary} />
              <Text style={[styles.rowLabel, { color: palette.text }]}>
                {t("schedule.allDay")}
              </Text>
            </View>
            <Switch
              value={allDay}
              trackColor={{
                false: palette.dark ? "#48484c" : "#c7c7cc",
                true: palette.accent,
              }}
              thumbColor="#ffffff"
              onValueChange={(checked) => {
                setEditingTime(false);
                setDraft((prev) => toggleScheduleAllDay(prev, checked, today));
              }}
            />
          </View>

          {!allDay ? (
            <Pressable
              style={[styles.row, { borderBottomColor: palette.border }]}
              onPress={() => {
                setYearMonthOpen(false);
                setEditingTime((cur) => !cur);
              }}
            >
              <View style={styles.rowIconLabel}>
                <Clock size={18} color={palette.textSecondary} />
                <Text
                  style={[styles.rowLabel, { color: palette.textSecondary }]}
                >
                  {t("schedule.time")}
                </Text>
              </View>
              <View
                style={[
                  styles.timePill,
                  {
                    backgroundColor:
                      editingTime
                        ? palette.accent
                        : palette.bgGrouped,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.timePillText,
                    {
                      color: editingTime ? "#ffffff" : palette.accent,
                    },
                  ]}
                >
                  {draft.dueTime ?? "09:00"}
                </Text>
              </View>
            </Pressable>
          ) : null}
        </View>

        {editingTime ? (
          <View style={styles.wheelWrap}>
            <TimeWheelPicker
              hour={editedTime.hour}
              minute={editedTime.minute}
              onChangeHour={(h) => setEditedTime(h, editedTime.minute)}
              onChangeMinute={(m) => setEditedTime(editedTime.hour, m)}
            />
          </View>
        ) : null}

        {draft.dueDate ? (
          <Pressable
            style={[
              styles.clearBtn,
              {
                borderColor: palette.border,
                backgroundColor: palette.bgGrouped,
              },
            ]}
            onPress={() => {
              onConfirm(clearTaskSchedule());
              onClose();
            }}
          >
            <Text style={{ color: palette.danger, fontSize: 15, fontWeight: "500" }}>
              {t("task.removeDueDate")}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fullPage: {
    flex: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  headerSide: {
    minWidth: 56,
  },
  headerRight: {
    alignItems: "flex-end",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
  },
  clearBtn: {
    height: 44,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  monthTitleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
  },
  monthNavGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  todayBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  todayBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  navBtn: {
    padding: 4,
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: "600",
  },
  calendarSlot: {
    height: 292,
  },
  wheelCenter: {
    flex: 1,
    justifyContent: "center",
  },
  calBody: {
    flex: 1,
  },
  weekRow: {
    flexDirection: "row",
    height: 22,
    alignItems: "center",
    marginBottom: 6,
  },
  weekCell: {
    flex: 1,
    textAlign: "center",
    fontSize: 12,
  },
  calGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCell: {
    width: "14.2857%",
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dayText: {
    fontSize: 13.5,
  },
  lunarText: {
    fontSize: 9.5,
    marginTop: 1,
  },
  formSection: {
    marginHorizontal: -16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: {
    position: "relative",
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  activeBar: {
    position: "absolute",
    left: 0,
    top: 8,
    bottom: 8,
    width: 3,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  rowIconLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rowLabel: {
    fontSize: 15,
  },
  rowRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rowVal: {
    fontSize: 14.5,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  timePill: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  timePillText: {
    fontSize: 13.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  wheelWrap: {
    paddingVertical: 4,
  },
});
