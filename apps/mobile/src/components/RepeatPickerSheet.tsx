import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Briefcase,
  Calendar,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  Sparkles,
  SlidersHorizontal,
  X,
} from "lucide-react-native";
import {
  calendarMonthGrid,
  dateToISO,
  dueDateLabel,
  formatYearMonth,
  isoToDate,
  resolveWeekStartsOn,
  todayISO,
  type MessageKey,
  type RecurrenceBasis,
  type RecurrenceFreq,
  type RecurrenceRule,
  type WeekStartsOnSetting,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { BottomSheetOverlay } from "./BottomSheetOverlay";
import {
  WheelColumn,
  WheelPickerContainer,
  type WheelOption,
} from "./WheelPicker";

interface RepeatPickerSheetProps {
  visible: boolean;
  value?: RecurrenceRule;
  weekStartsOn?: WeekStartsOnSetting;
  hideCompletionBasis?: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  onConfirm: (rule: RecurrenceRule | undefined) => void;
}

type SheetMode = "presets" | "custom" | "endDate";

const PRESETS: {
  key: string;
  labelKey: MessageKey;
  rule: RecurrenceRule;
}[] = [
  { key: "daily", labelKey: "repeat.daily", rule: { freq: "daily", interval: 1 } },
  { key: "weekly", labelKey: "repeat.weekly", rule: { freq: "weekly", interval: 1 } },
  {
    key: "workdays",
    labelKey: "repeat.workdays",
    rule: { freq: "weekly", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
  },
  {
    key: "cn_workdays",
    labelKey: "repeat.cnWorkdays",
    rule: { freq: "cn_workday", interval: 1 },
  },
  { key: "monthly", labelKey: "repeat.monthly", rule: { freq: "monthly", interval: 1 } },
  { key: "yearly", labelKey: "repeat.yearly", rule: { freq: "yearly", interval: 1 } },
];

function PresetIcon({ id, color }: { id: string; color: string }) {
  switch (id) {
    case "daily":
      return <Grid2x2 size={20} color={color} />;
    case "weekly":
      return <CalendarRange size={20} color={color} />;
    case "workdays":
    case "cn_workdays":
      return <Briefcase size={20} color={color} />;
    case "monthly":
      return <CalendarDays size={20} color={color} />;
    case "yearly":
      return <Sparkles size={20} color={color} />;
    default:
      return <Calendar size={20} color={color} />;
  }
}

export function RepeatPickerSheet({
  visible,
  value,
  weekStartsOn: weekStartsOnSetting,
  hideCompletionBasis,
  onClose,
  onDismiss,
  onConfirm,
}: RepeatPickerSheetProps) {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const [mode, setMode] = useState<SheetMode>("presets");
  const [freq, setFreq] = useState<RecurrenceFreq>("weekly");
  const [interval, setInterval] = useState(1);
  const [weekdays, setWeekdays] = useState<number[]>([new Date().getDay()]);
  const [basis, setBasis] = useState<RecurrenceBasis>("schedule");
  const [endDate, setEndDate] = useState<string | undefined>(undefined);
  const [endMonthCursor, setEndMonthCursor] = useState<string>(todayISO());
  const weekStartsOn = useMemo(
    () => resolveWeekStartsOn(weekStartsOnSetting),
    [weekStartsOnSetting],
  );
  const endCursorDate = useMemo(
    () => isoToDate(endMonthCursor),
    [endMonthCursor],
  );
  const endMonthCells = useMemo(
    () =>
      calendarMonthGrid(
        endCursorDate.getFullYear(),
        endCursorDate.getMonth(),
        weekStartsOn,
      ),
    [endCursorDate, weekStartsOn],
  );
  const endWeekdayHeaders = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        t(`weekday.full.${(weekStartsOn + i) % 7}` as MessageKey),
      ),
    [weekStartsOn, t],
  );

  const freqOptions = useMemo<WheelOption<RecurrenceFreq>[]>(
    () => [
      { value: "daily", label: t("repeat.unit.daily") },
      { value: "weekly", label: t("repeat.unit.weekly") },
      { value: "monthly", label: t("repeat.unit.monthly") },
      { value: "yearly", label: t("repeat.unit.yearly") },
      { value: "cn_workday", label: t("repeat.unit.cnWorkday") },
    ],
    [t],
  );

  const weekdayButtons = useMemo(
    () =>
      Array.from({ length: 7 }, (_, day) => ({
        day,
        label: t(`weekday.full.${day}` as MessageKey),
      })),
    [t],
  );

  const intervalOptions = useMemo<WheelOption<number>[]>(
    () =>
      Array.from({ length: 99 }, (_, i) => ({
        value: i + 1,
        label: String(i + 1),
      })),
    [],
  );

  useEffect(() => {
    if (!visible) return;
    setMode("presets");
    setFreq(value?.freq ?? "weekly");
    setInterval(Math.max(1, Math.min(99, value?.interval ?? 1)));
    setWeekdays(
      value?.byWeekday && value.byWeekday.length > 0
        ? value.byWeekday
        : [new Date().getDay()],
    );
    setBasis(value?.basis ?? "schedule");
    setEndDate(value?.endDate);
    setEndMonthCursor(value?.endDate ?? todayISO());
  }, [visible, value]);

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) =>
      prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day].sort((a, b) => a - b),
    );
  };

  const preservedMeta = (): Partial<RecurrenceRule> => ({
    ...(value?.totalOccurrences !== undefined
      ? { totalOccurrences: value.totalOccurrences }
      : {}),
    ...(value?.occurrenceIndex !== undefined
      ? { occurrenceIndex: value.occurrenceIndex }
      : {}),
  });

  const commitCustom = () => {
    const next: RecurrenceRule = {
      ...preservedMeta(),
      freq,
      interval: Math.max(1, interval),
      basis: hideCompletionBasis ? "schedule" : basis,
      ...(freq === "weekly" && weekdays.length > 0
        ? { byWeekday: weekdays }
        : {}),
      ...(endDate ? { endDate } : {}),
    };
    onConfirm(next);
    onClose();
  };

  const stepEndMonth = (delta: number) => {
    const d = isoToDate(endMonthCursor);
    setEndMonthCursor(
      dateToISO(new Date(d.getFullYear(), d.getMonth() + delta, 1)),
    );
  };

  return (
    <BottomSheetOverlay
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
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
            {value ? (
              <Pressable
                style={styles.headerLeft}
                onPress={() => {
                  onConfirm(undefined);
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
              {t("repeat.label")}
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
            {PRESETS.map((p) => {
              const selected =
                value?.freq === p.rule.freq &&
                (value.interval ?? 1) === p.rule.interval &&
                JSON.stringify(value.byWeekday ?? []) ===
                  JSON.stringify(p.rule.byWeekday ?? []);
              return (
                <Pressable
                  key={p.key}
                  style={({ pressed }) => [
                    styles.presetRow,
                    pressed && { backgroundColor: palette.bgGrouped },
                  ]}
                  onPress={() => {
                    onConfirm({
                      ...preservedMeta(),
                      ...p.rule,
                      basis: hideCompletionBasis ? "schedule" : basis,
                      ...(endDate ? { endDate } : {}),
                    });
                    onClose();
                  }}
                >
                  <PresetIcon
                    id={p.key}
                    color={selected ? palette.accent : palette.textSecondary}
                  />
                  <Text
                    style={[
                      styles.presetLabel,
                      { color: selected ? palette.accent : palette.text },
                    ]}
                  >
                    {t(p.labelKey)}
                  </Text>
                  {selected ? (
                    <Check size={19} color={palette.accent} strokeWidth={2.5} />
                  ) : null}
                </Pressable>
              );
            })}

            <Pressable
              style={({ pressed }) => [
                styles.presetRow,
                pressed && { backgroundColor: palette.bgGrouped },
              ]}
              onPress={() => setMode("custom")}
            >
              <SlidersHorizontal size={20} color={palette.textSecondary} />
              <Text style={[styles.presetLabel, { color: palette.text }]}>
                {t("repeat.custom")}
              </Text>
              <ChevronRight size={19} color={palette.textMuted} />
            </Pressable>
          </View>
        </>
      ) : mode === "custom" ? (
        <>
          <View style={styles.headerRow}>
            <Pressable
              style={styles.headerLeft}
              onPress={() => setMode("presets")}
              hitSlop={10}
            >
              <ChevronLeft size={23} color={palette.accent} />
            </Pressable>
            <Text style={[styles.headerTitle, { color: palette.text }]}>
              {t("repeat.customTitle")}
            </Text>
            <Pressable
              style={styles.headerRight}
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

          <WheelPickerContainer gap={0}>
            <WheelColumn
              options={intervalOptions}
              value={interval}
              onChange={setInterval}
              flex={1}
            />
            <WheelColumn
              options={freqOptions}
              value={freq}
              onChange={setFreq}
              flex={1}
            />
          </WheelPickerContainer>

          {freq === "weekly" ? (
            <View style={styles.weekdayRow}>
              {weekdayButtons.map(({ day, label }) => {
                const active = weekdays.includes(day);
                return (
                  <Pressable
                    key={day}
                    style={[
                      styles.weekdayCircle,
                      active
                        ? {
                            backgroundColor: palette.accent,
                            borderColor: palette.accent,
                          }
                        : {
                            backgroundColor: "transparent",
                            borderColor: palette.textMuted,
                          },
                    ]}
                    onPress={() => toggleWeekday(day)}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: active ? "600" : "400",
                        color: active ? "#ffffff" : palette.text,
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {!hideCompletionBasis ? (
            <View style={styles.basisSection}>
              <Text style={[styles.basisLabel, { color: palette.textSecondary }]}>
                {t("repeat.basis")}
              </Text>
              <View style={[styles.basisTabs, { backgroundColor: palette.bgGrouped }]}>
                <Pressable
                  style={[
                    styles.basisTab,
                    basis === "schedule" && { backgroundColor: palette.card },
                  ]}
                  onPress={() => setBasis("schedule")}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: basis === "schedule" ? "600" : "400",
                      color: basis === "schedule" ? palette.text : palette.textSecondary,
                    }}
                  >
                    {t("repeat.basisSchedule")}
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.basisTab,
                    basis === "completion" && { backgroundColor: palette.card },
                  ]}
                  onPress={() => setBasis("completion")}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: basis === "completion" ? "600" : "400",
                      color: basis === "completion" ? palette.text : palette.textSecondary,
                    }}
                  >
                    {t("repeat.basisCompletion")}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* 可选结束日期 */}
          <Pressable
            style={[styles.endDateRow, { borderTopColor: palette.border }]}
            onPress={() => {
              setEndMonthCursor(endDate ?? todayISO());
              setMode("endDate");
            }}
          >
            <Text style={[styles.basisLabel, { color: palette.textSecondary }]}>
              {t("repeat.endDate")}
            </Text>
            <View style={styles.endDateRight}>
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: endDate ? "600" : "400",
                  color: endDate ? palette.accent : palette.textMuted,
                }}
              >
                {endDate ? dueDateLabel(endDate, locale) : "—"}
              </Text>
              {endDate ? (
                <Pressable
                  hitSlop={8}
                  onPress={(e) => {
                    e.stopPropagation();
                    setEndDate(undefined);
                  }}
                >
                  <X size={15} color={palette.textMuted} />
                </Pressable>
              ) : (
                <ChevronRight size={16} color={palette.textMuted} />
              )}
            </View>
          </Pressable>
        </>
      ) : null}

      {mode === "endDate" ? (
        <>
          <View style={styles.headerRow}>
            <Pressable
              style={styles.headerLeft}
              onPress={() => setMode("custom")}
              hitSlop={10}
            >
              <ChevronLeft size={23} color={palette.accent} />
            </Pressable>
            <Text style={[styles.headerTitle, { color: palette.text }]}>
              {t("repeat.endDate")}
            </Text>
            {endDate ? (
              <Pressable
                style={styles.headerRight}
                onPress={() => {
                  setEndDate(undefined);
                  setMode("custom");
                }}
                hitSlop={10}
              >
                <Text style={{ color: palette.danger, fontSize: 15 }}>
                  {t("common.clear")}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.headerRight} />
            )}
          </View>
          <View style={styles.endCalHead}>
            <Pressable
              style={styles.endCalNav}
              onPress={() => stepEndMonth(-1)}
              hitSlop={8}
            >
              <ChevronLeft size={18} color={palette.textSecondary} />
            </Pressable>
            <Text style={[styles.endCalMonth, { color: palette.text }]}>
              {formatYearMonth(
                endCursorDate.getFullYear(),
                endCursorDate.getMonth(),
                locale,
              )}
            </Text>
            <Pressable
              style={styles.endCalNav}
              onPress={() => stepEndMonth(1)}
              hitSlop={8}
            >
              <ChevronRight size={18} color={palette.textSecondary} />
            </Pressable>
          </View>
          <View style={styles.endCalWeekRow}>
            {endWeekdayHeaders.map((lbl) => (
              <Text
                key={lbl}
                style={[styles.endCalWeekText, { color: palette.textMuted }]}
              >
                {lbl}
              </Text>
            ))}
          </View>
          <View style={styles.endCalGrid}>
            {endMonthCells.map((cell) => {
              const selected = endDate === cell.iso;
              const isToday = cell.iso === todayISO();
              return (
                <Pressable
                  key={cell.iso}
                  style={styles.endCalCell}
                  onPress={() => {
                    setEndDate(cell.iso);
                    setMode("custom");
                  }}
                >
                  <View
                    style={[
                      styles.endCalCircle,
                      selected && { backgroundColor: palette.accent },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 14,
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
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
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
  weekdayRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 4,
    gap: 6,
  },
  weekdayCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  basisSection: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 12,
  },
  basisLabel: {
    fontSize: 14,
  },
  basisTabs: {
    flexDirection: "row",
    borderRadius: 8,
    padding: 2,
    gap: 2,
  },
  basisTab: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  endDateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
    paddingHorizontal: 18,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  endDateRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  endCalHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 8,
  },
  endCalNav: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  endCalMonth: {
    fontSize: 15.5,
    fontWeight: "600",
  },
  endCalWeekRow: {
    flexDirection: "row",
    paddingHorizontal: 10,
    paddingBottom: 4,
  },
  endCalWeekText: {
    flex: 1,
    textAlign: "center",
    fontSize: 12,
  },
  endCalGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 10,
  },
  endCalCell: {
    width: "14.2857%",
    alignItems: "center",
    paddingVertical: 4,
  },
  endCalCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "transparent",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
});
