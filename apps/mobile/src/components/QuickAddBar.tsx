import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LiquidGlassSurface, supportsLiquidGlass } from "./LiquidGlassSurface";
import {
  ArrowUp,
  Bell,
  Calendar,
  Plus,
  Repeat,
  Star,
  Sun,
  X,
} from "lucide-react-native";
import {
  DEFAULT_LIST_ID,
  describeRecurrence,
  dueDateLabel,
  formatTimestamp,
  todayISO,
  tomorrowISO,
  type RecurrenceRule,
  type TaskKind,
  type View as TodoView,
} from "@macrohard-todo/core";
import { useI18n } from "../hooks/useI18n";
import {
  ensureNotificationPermissionWithAlert,
  syncNotificationsAndBadgeNow,
} from "../notifications/scheduler";
import { useMobileStore } from "../store/useMobileStore";
import { usePalette } from "../theme/colors";
import { DatePickerSheet } from "./DatePickerSheet";
import { ReminderPickerSheet } from "./ReminderPickerSheet";
import { RepeatPickerSheet } from "./RepeatPickerSheet";

export interface QuickAddBarHandle {
  close: () => void;
}

interface QuickAddBarProps {
  view: TodoView;
  open: boolean;
  accentColor: string;
  headerFg: string;
  addBarBg: string;
  defaultDueDate?: string;
  defaultDueTime?: string;
  defaultKind?: TaskKind;
  /** 允许在输入栏内原地切换日程 / 待办（用于日历视图） */
  allowKindSwitch?: boolean;
  /** 沉浸式页面（如日历）不渲染底部收起态，仅由外部按钮打开 */
  hideClosedBar?: boolean;
  onOpenChange: (open: boolean) => void;
}

export const QuickAddBar = forwardRef<QuickAddBarHandle, QuickAddBarProps>(
  function QuickAddBar(
    {
      view,
      open,
      accentColor,
      headerFg,
      addBarBg,
      defaultDueDate,
      defaultDueTime,
      defaultKind,
      allowKindSwitch,
      hideClosedBar,
      onOpenChange,
    },
    ref,
  ) {
    const insets = useSafeAreaInsets();
    const palette = usePalette();
    const { locale, t } = useI18n();
    const addTask = useMobileStore((s) => s.addTask);
    const updateTask = useMobileStore((s) => s.updateTask);
    const weekStartsOn = useMobileStore((s) => s.db.settings.weekStartsOn);
    const reminderEnabled = useMobileStore((s) => s.db.settings.reminderEnabled);

    const quickInputRef = useRef<ComponentRef<typeof TextInput>>(null);
    const quickOpenRef = useRef(open);
    const anyQuickPickerOpenRef = useRef(false);
    const suppressAutoCloseRef = useRef(false);
    const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [keyboardVisible, setKeyboardVisible] = useState(false);
    const [quickTitle, setQuickTitle] = useState("");
    const [selectedKind, setSelectedKind] = useState<TaskKind>(
      defaultKind ?? "todo",
    );
    const quickKind: TaskKind = allowKindSwitch
      ? selectedKind
      : (defaultKind ?? "todo");
    const [quickMyDay, setQuickMyDay] = useState(false);

    useEffect(() => {
      if (allowKindSwitch) {
        setSelectedKind(defaultKind ?? "event");
      }
    }, [allowKindSwitch, defaultKind]);
    const [quickImportant, setQuickImportant] = useState(false);
    const [quickDueDate, setQuickDueDate] = useState<string | undefined>(
      undefined,
    );
    const [quickDueTime, setQuickDueTime] = useState<string | undefined>(
      undefined,
    );
    const [quickReminderAt, setQuickReminderAt] = useState<number | undefined>(
      undefined,
    );
    const [quickRecurrence, setQuickRecurrence] = useState<
      RecurrenceRule | undefined
    >(undefined);
    const [quickDuePickerOpen, setQuickDuePickerOpen] = useState(false);
    const [quickReminderPickerOpen, setQuickReminderPickerOpen] =
      useState(false);
    const [quickRepeatPickerOpen, setQuickRepeatPickerOpen] = useState(false);
    const anyPickerOpen =
      quickDuePickerOpen || quickReminderPickerOpen || quickRepeatPickerOpen;

    useEffect(() => {
      quickOpenRef.current = open;
    }, [open]);

    const wasOpenRef = useRef(false);
    const wasPickerOpenRef = useRef(false);
    useEffect(() => {
      const opening = open && !wasOpenRef.current;
      const pickerJustClosed =
        open && wasPickerOpenRef.current && !anyPickerOpen;
      wasOpenRef.current = open;
      wasPickerOpenRef.current = anyPickerOpen;
      if ((!opening && !pickerJustClosed) || anyPickerOpen) return;
      const timer = setTimeout(
        () => {
          if (quickOpenRef.current && !anyQuickPickerOpenRef.current) {
            quickInputRef.current?.focus();
          }
        },
        pickerJustClosed ? 180 : 30,
      );
      return () => clearTimeout(timer);
    }, [open, anyPickerOpen]);

    // 切换视图或日历选中日期时重置快速添加默认属性
    useEffect(() => {
      setQuickMyDay(view.type === "smart" && view.id === "myday");
      setQuickImportant(view.type === "smart" && view.id === "important");
      setQuickDueDate(
        defaultDueDate ??
          (view.type === "smart" && view.id === "planned"
            ? todayISO()
            : undefined),
      );
      setQuickDueTime(defaultDueTime);
      setQuickReminderAt(undefined);
      setQuickRecurrence(undefined);
    }, [view, defaultDueDate, defaultDueTime, defaultKind]);

    const closeQuickAdd = () => {
      suppressAutoCloseRef.current = false;
      anyQuickPickerOpenRef.current = false;
      if (suppressTimerRef.current) {
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
      Keyboard.dismiss();
      onOpenChange(false);
    };

    useImperativeHandle(ref, () => ({ close: closeQuickAdd }));

    useEffect(() => {
      const showEvent =
        Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
      const hideEvent =
        Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
      const showSub = Keyboard.addListener(showEvent, () => {
        setKeyboardVisible(true);
        suppressAutoCloseRef.current = false;
        if (suppressTimerRef.current) {
          clearTimeout(suppressTimerRef.current);
          suppressTimerRef.current = null;
        }
      });
      const hideSub = Keyboard.addListener(hideEvent, () => {
        setKeyboardVisible(false);
        if (
          quickOpenRef.current &&
          !suppressAutoCloseRef.current &&
          !anyQuickPickerOpenRef.current
        ) {
          onOpenChange(false);
        }
      });
      return () => {
        showSub.remove();
        hideSub.remove();
        if (suppressTimerRef.current) {
          clearTimeout(suppressTimerRef.current);
          suppressTimerRef.current = null;
        }
      };
    }, [onOpenChange]);

    const openQuickPicker = (openFn: () => void) => {
      suppressAutoCloseRef.current = true;
      anyQuickPickerOpenRef.current = true;
      if (suppressTimerRef.current) {
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
      quickInputRef.current?.blur();
      Keyboard.dismiss();
      // Android 软键盘收起动画约 120-180ms，延迟弹出避免输入法遮挡时间选择器
      const delayMs = Platform.OS === "android" ? 150 : 40;
      setTimeout(() => {
        openFn();
      }, delayMs);
    };

    const closeQuickPickerAndRefocus = (closeFn: () => void) => {
      anyQuickPickerOpenRef.current = false;
      closeFn();
      if (!quickOpenRef.current) return;
      suppressAutoCloseRef.current = true;
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = setTimeout(() => {
        suppressAutoCloseRef.current = false;
        suppressTimerRef.current = null;
      }, 500);
    };

    const handleQuickAdd = () => {
      const trimmed = quickTitle.trim();
      if (!trimmed) return;
      const targetListId = view.type === "list" ? view.id : DEFAULT_LIST_ID;
      const isEvent = quickKind === "event";
      const eventDate = quickDueDate ?? todayISO();
      const todoDueDate =
        quickDueDate ?? (quickRecurrence ? todayISO() : undefined);
      const normalizedRecurrence =
        !isEvent && quickRecurrence
          ? {
              ...quickRecurrence,
              occurrenceIndex: quickRecurrence.occurrenceIndex ?? 1,
              ...(quickRecurrence.freq === "monthly" && todoDueDate
                ? {
                    anchorDay:
                      quickRecurrence.anchorDay ?? Number(todoDueDate.slice(8, 10)),
                  }
                : {}),
              ...(quickRecurrence.freq === "yearly" && todoDueDate
                ? {
                    anchorMonth:
                      quickRecurrence.anchorMonth ??
                      Number(todoDueDate.slice(5, 7)),
                    anchorDay:
                      quickRecurrence.anchorDay ?? Number(todoDueDate.slice(8, 10)),
                  }
                : {}),
            }
          : undefined;
      addTask({
        listId: targetListId,
        title: trimmed,
        kind: quickKind,
        myDay: isEvent
          ? false
          : view.type === "smart" && view.id === "tomorrow"
            ? quickMyDay
              ? todayISO()
              : tomorrowISO()
            : quickMyDay,
        importance: quickImportant ? "high" : "normal",
        // 日程：开始日期必填，结束由 normalizeTaskSchedule 按时间补全；
        // 待办：只写截止日期（可选时间）
        startDate: isEvent ? eventDate : undefined,
        startTime: isEvent ? quickDueTime : undefined,
        dueDate: isEvent ? undefined : todoDueDate,
        dueTime: isEvent ? undefined : quickDueTime,
        reminderAt: quickReminderAt,
        reminders: quickReminderAt
          ? [{ kind: "absolute", at: quickReminderAt }]
          : undefined,
        recurrence: normalizedRecurrence,
      });
      setQuickTitle("");
      setQuickDueTime(undefined);
      setQuickReminderAt(undefined);
      setQuickRecurrence(undefined);
      if (
        !defaultDueDate &&
        !(view.type === "smart" && view.id === "planned")
      ) {
        setQuickDueDate(undefined);
      } else if (defaultDueDate) {
        setQuickDueDate(defaultDueDate);
      }
    };

    if (view.type === "smart" && view.id === "completed") {
      return null;
    }

    return (
      <>
        {open ? (
          <LiquidGlassSurface
            glassStyle="regular"
            fallbackBackgroundColor={palette.card}
            style={[
              styles.composerSheet,
              {
                borderTopColor: palette.border,
                paddingBottom: keyboardVisible
                  ? 12
                  : Math.max(insets.bottom, 18),
              },
            ]}
          >
            <View style={styles.composerInputRow}>
              {quickKind === "event" ? (
                <View style={styles.composerLeadingIcon}>
                  <Calendar
                    size={20}
                    color={palette.textMuted}
                    strokeWidth={1.7}
                  />
                </View>
              ) : (
                <View
                  style={[
                    styles.emptyCircle,
                    styles.composerLeadingIcon,
                    { borderColor: palette.textMuted },
                  ]}
                />
              )}
              <TextInput
                ref={quickInputRef}
                editable={!anyPickerOpen}
                multiline
                textAlignVertical="top"
                value={quickTitle}
                onChangeText={setQuickTitle}
                placeholder={
                  quickKind === "event"
                    ? quickDueDate
                      ? t("calendar.addEventForDate", {
                          date: dueDateLabel(quickDueDate, locale),
                        })
                      : t("task.addEventPlaceholder")
                    : allowKindSwitch && quickDueDate
                      ? t("calendar.addTodoForDate", {
                          date: dueDateLabel(quickDueDate, locale),
                        })
                      : t("task.addPlaceholder")
                }
                placeholderTextColor={palette.textMuted}
                returnKeyType="done"
                submitBehavior="submit"
                onSubmitEditing={handleQuickAdd}
                style={[styles.composerInput, { color: palette.text }]}
              />
              {quickTitle.trim() ? (
                <Pressable
                  style={[styles.sendBtn, { backgroundColor: accentColor }]}
                  onPress={handleQuickAdd}
                  accessibilityLabel={t("task.submit")}
                >
                  <ArrowUp size={18} color="#ffffff" strokeWidth={2.5} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.composerFooterRow}>
              <ScrollView
                horizontal
                style={styles.composerToolScroll}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="always"
                contentContainerStyle={styles.composerToolRow}
              >
              {quickKind === "todo" ? (
              <Pressable
                style={[
                  styles.toolBtn,
                  quickMyDay && {
                    backgroundColor: palette.bgGrouped,
                    paddingHorizontal: 10,
                  },
                ]}
                onPress={() => setQuickMyDay((v) => !v)}
                accessibilityLabel={t("task.addToMyDay")}
              >
                <Sun
                  size={23}
                  color={quickMyDay ? accentColor : palette.textSecondary}
                />
                {quickMyDay ? (
                  <Text style={[styles.toolChipText, { color: accentColor }]}>
                    {t("view.myday")}
                  </Text>
                ) : null}
              </Pressable>
              ) : null}

              <Pressable
                style={[
                  styles.toolBtn,
                  Boolean(quickReminderAt) && {
                    backgroundColor: palette.bgGrouped,
                    paddingHorizontal: 10,
                  },
                ]}
                onPress={() =>
                  openQuickPicker(() => setQuickReminderPickerOpen(true))
                }
                accessibilityLabel={t("task.setReminderAria")}
              >
                <Bell
                  size={22}
                  color={quickReminderAt ? accentColor : palette.textSecondary}
                />
                {quickReminderAt ? (
                  <>
                    <Text style={[styles.toolChipText, { color: accentColor }]}>
                      {formatTimestamp(quickReminderAt)}
                    </Text>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        setQuickReminderAt(undefined);
                      }}
                      hitSlop={6}
                    >
                      <X size={13} color={palette.textMuted} />
                    </Pressable>
                  </>
                ) : null}
              </Pressable>

              <Pressable
                style={[
                  styles.toolBtn,
                  Boolean(quickDueDate) && {
                    backgroundColor: palette.bgGrouped,
                    paddingHorizontal: 10,
                  },
                ]}
                onPress={() =>
                  openQuickPicker(() => setQuickDuePickerOpen(true))
                }
                accessibilityLabel={t("task.setDueDateAria")}
              >
                <Calendar
                  size={22}
                  color={quickDueDate ? accentColor : palette.textSecondary}
                />
                {quickDueDate ? (
                  <>
                    <Text style={[styles.toolChipText, { color: accentColor }]}>
                      {dueDateLabel(quickDueDate, locale)}
                    </Text>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        setQuickDueDate(undefined);
                        setQuickDueTime(undefined);
                      }}
                      hitSlop={6}
                    >
                      <X size={13} color={palette.textMuted} />
                    </Pressable>
                  </>
                ) : null}
              </Pressable>

              {quickKind === "todo" ? (
              <Pressable
                style={[
                  styles.toolBtn,
                  Boolean(quickRecurrence) && {
                    backgroundColor: palette.bgGrouped,
                    paddingHorizontal: 10,
                  },
                ]}
                onPress={() =>
                  openQuickPicker(() => setQuickRepeatPickerOpen(true))
                }
                accessibilityLabel={t("task.setRepeatAria")}
              >
                <Repeat
                  size={22}
                  color={quickRecurrence ? accentColor : palette.textSecondary}
                />
                {quickRecurrence ? (
                  <>
                    <Text style={[styles.toolChipText, { color: accentColor }]}>
                      {describeRecurrence(quickRecurrence, locale)}
                    </Text>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        setQuickRecurrence(undefined);
                      }}
                      hitSlop={6}
                    >
                      <X size={13} color={palette.textMuted} />
                    </Pressable>
                  </>
                ) : null}
              </Pressable>
              ) : null}

              <Pressable
                style={[
                  styles.toolBtn,
                  quickImportant && {
                    backgroundColor: palette.bgGrouped,
                    paddingHorizontal: 10,
                  },
                ]}
                onPress={() => setQuickImportant((v) => !v)}
                accessibilityLabel={t("task.markImportant")}
              >
                <Star
                  size={22}
                  color={quickImportant ? accentColor : palette.textSecondary}
                  fill={quickImportant ? accentColor : "transparent"}
                />
                {quickImportant ? (
                  <Text style={[styles.toolChipText, { color: accentColor }]}>
                    {t("view.important")}
                  </Text>
                ) : null}
              </Pressable>
              </ScrollView>

              {allowKindSwitch ? (
                <View
                  style={[
                    styles.daySwitch,
                    { backgroundColor: palette.bgGrouped },
                  ]}
                  accessibilityRole="tablist"
                >
                  {(["todo", "event"] as const).map((k) => {
                    const active = quickKind === k;
                    return (
                      <Pressable
                        key={k}
                        style={[
                          styles.dayTab,
                          active && { backgroundColor: palette.card },
                        ]}
                        onPress={() => setSelectedKind(k)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                      >
                        <Text
                          style={[
                            styles.dayTabText,
                            {
                              color: active
                                ? palette.text
                                : palette.textSecondary,
                            },
                          ]}
                        >
                          {t(k === "todo" ? "task.kind.todo" : "task.kind.event")}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </LiquidGlassSurface>
        ) : hideClosedBar ? null : (
          <View
            style={[
              styles.addBarWrap,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <LiquidGlassSurface
              interactive
              glassStyle="regular"
              fallbackBackgroundColor={addBarBg}
              style={
                supportsLiquidGlass()
                  ? styles.addBarGlassWrap
                  : {
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: palette.glassCardBorder,
                      overflow: "hidden",
                    }
              }
            >
              <Pressable
                style={styles.addBar}
                onPress={() => onOpenChange(true)}
              >
                <Plus size={22} color={headerFg} />
                <Text style={[styles.addBarPlaceholder, { color: headerFg }]}>
                  {quickKind === "event"
                    ? t("task.addEventPlaceholder")
                    : t("task.addPlaceholder")}
                </Text>
              </Pressable>
            </LiquidGlassSurface>
          </View>
        )}

        <DatePickerSheet
          visible={quickDuePickerOpen}
          value={quickDueDate}
          timeValue={quickDueTime}
          weekStartsOn={weekStartsOn}
          onClose={() =>
            closeQuickPickerAndRefocus(() => setQuickDuePickerOpen(false))
          }
          onConfirm={(d, time) => {
            setQuickDueDate(d);
            setQuickDueTime(time);
          }}
        />
        <ReminderPickerSheet
          visible={quickReminderPickerOpen}
          value={quickReminderAt}
          weekStartsOn={weekStartsOn}
          onClose={() =>
            closeQuickPickerAndRefocus(() => setQuickReminderPickerOpen(false))
          }
          onConfirm={(ts) => {
            setQuickReminderAt(ts);
            if (ts && reminderEnabled) {
              void ensureNotificationPermissionWithAlert(t).then((st) => {
                if (st === "granted") {
                  void syncNotificationsAndBadgeNow(
                    useMobileStore.getState().db,
                  );
                }
              });
            }
          }}
        />
        <RepeatPickerSheet
          visible={quickRepeatPickerOpen}
          value={quickRecurrence}
          onClose={() =>
            closeQuickPickerAndRefocus(() => setQuickRepeatPickerOpen(false))
          }
          onConfirm={(rule) => setQuickRecurrence(rule)}
        />
      </>
    );
  },
);

const styles = StyleSheet.create({
  addBarWrap: {
    paddingHorizontal: 10,
    paddingTop: 6,
  },
  addBarGlassWrap: {
    borderRadius: 24,
    overflow: "hidden",
  },
  addBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  addBarPlaceholder: {
    fontSize: 16,
    fontWeight: "500",
  },
  composerSheet: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    paddingBottom: 20,
    paddingHorizontal: 16,
    gap: 14,
  },
  composerInputRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  composerLeadingIcon: {
    marginTop: 4,
  },
  emptyCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  composerInput: {
    flex: 1,
    fontSize: 17,
    lineHeight: 23,
    paddingVertical: 4,
    maxHeight: 120,
  },
  sendBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  composerFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  composerToolScroll: {
    flex: 1,
  },
  composerToolRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingTop: 2,
    paddingBottom: 4,
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 38,
    paddingHorizontal: 6,
    borderRadius: 9,
  },
  toolChipText: {
    fontSize: 14,
    fontWeight: "500",
  },
  daySwitch: {
    flexDirection: "row",
    alignItems: "center",
    padding: 2,
    borderRadius: 8,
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
});
