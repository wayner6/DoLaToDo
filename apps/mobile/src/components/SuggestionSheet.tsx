import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ListRenderItemInfo,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import {
  Calendar,
  Lightbulb,
  Plus,
  Repeat,
  Star,
  X,
} from "lucide-react-native";
import {
  activeLists,
  displayListName,
  dueDateLabel,
  myDaySuggestionGroups,
  splitLeadingEmoji,
  stepProgress,
  todayISO,
  tomorrowISO,
  tomorrowSuggestionGroups,
  type Locale,
  type Task,
} from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { useMobileStore } from "../store/useMobileStore";
import { usePalette } from "../theme/colors";
import { BottomSheetOverlay } from "./BottomSheetOverlay";

interface SuggestionSheetProps {
  visible: boolean;
  target?: "myday" | "tomorrow";
  accentColor: string;
  onClose: () => void;
  onOpenTask: (task: Task) => void;
}

type SuggestionRowItem =
  | { kind: "group"; key: string; title: string; isFirst: boolean }
  | { kind: "task"; key: string; task: Task };

interface SuggestionTaskRowProps {
  task: Task;
  listName: string;
  today: string;
  locale: Locale;
  accentColor: string;
  addLabel: string;
  onOpen: (task: Task) => void;
  onAdd: (taskId: string) => void;
  onComplete: (taskId: string) => void;
}

const SuggestionTaskRow = memo(function SuggestionTaskRow({
  task,
  listName,
  today,
  locale,
  accentColor,
  addLabel,
  onOpen,
  onAdd,
  onComplete,
}: SuggestionTaskRowProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const { done, total } = stepProgress(task);
  const overdue = Boolean(task.dueDate && task.dueDate < today);
  const dueText = task.dueDate ? dueDateLabel(task.dueDate, locale) : "";
  const dueColor = overdue ? palette.danger : palette.textSecondary;
  const hasSteps = total > 0;
  const hasDue = Boolean(dueText);
  const isImportant = task.importance === "high";

  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: palette.border },
        pressed && { backgroundColor: palette.bgGrouped },
      ]}
      onPress={() => onOpen(task)}
    >
      <Pressable
        style={[styles.circle, { borderColor: palette.textSecondary }]}
        onPress={() => onComplete(task.id)}
        hitSlop={10}
        accessibilityLabel={t("task.complete")}
      />

      <View style={styles.rowMain}>
        <Text
          numberOfLines={2}
          style={[styles.rowTitle, { color: palette.text }]}
        >
          {task.title}
        </Text>

        <View style={styles.metaRow}>
          {listName ? (
            <Text style={[styles.metaText, { color: palette.textSecondary }]}>
              {listName}
            </Text>
          ) : null}

          {hasSteps ? (
            <>
              {listName ? (
                <Text style={[styles.metaDot, { color: palette.textMuted }]}>
                  ·
                </Text>
              ) : null}
              <Text style={[styles.metaText, { color: palette.textSecondary }]}>
                {t("task.stepProgress", { done, total })}
              </Text>
            </>
          ) : null}

          {hasDue ? (
            <>
              {listName || hasSteps ? (
                <Text style={[styles.metaDot, { color: palette.textMuted }]}>
                  ·
                </Text>
              ) : null}
              <View style={styles.metaChip}>
                <Calendar size={12} color={dueColor} />
                <Text style={[styles.metaText, { color: dueColor }]}>
                  {dueText}
                </Text>
                {task.recurrence ? (
                  <Repeat size={11.5} color={palette.textSecondary} />
                ) : null}
              </View>
            </>
          ) : null}

          {isImportant ? (
            <>
              {listName || hasSteps || hasDue ? (
                <Text style={[styles.metaDot, { color: palette.textMuted }]}>
                  ·
                </Text>
              ) : null}
              <Star
                size={12}
                color={palette.textSecondary}
                fill={palette.textSecondary}
              />
            </>
          ) : null}
        </View>
      </View>

      <Pressable
        style={styles.addBtn}
        onPress={() => onAdd(task.id)}
        hitSlop={10}
        accessibilityLabel={addLabel}
      >
        <Plus size={24} color={accentColor} strokeWidth={2} />
      </Pressable>
    </Pressable>
  );
});

const SNAP_TIMING = {
  duration: 220,
  easing: Easing.out(Easing.cubic),
};

export function SuggestionSheet({
  visible,
  target = "myday",
  accentColor,
  onClose,
  onOpenTask,
}: SuggestionSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const setMyDay = useMobileStore((s) => s.setMyDay);
  const toggleComplete = useMobileStore((s) => s.toggleComplete);

  const halfHeight = Math.round(windowHeight * 0.56);
  const fullHeight = Math.max(halfHeight, Math.round(windowHeight - insets.top));

  const [expanded, setExpanded] = useState(false);
  const sheetHeight = useSharedValue(halfHeight);
  const dragStartHeight = useSharedValue(halfHeight);

  // 每次打开时重置为半屏档位
  useEffect(() => {
    if (visible) {
      setExpanded(false);
      sheetHeight.value = halfHeight;
    }
  }, [visible, halfHeight, sheetHeight]);

  const toggleExpand = useCallback(() => {
    setExpanded((prev) => {
      const next = !prev;
      sheetHeight.value = withTiming(next ? fullHeight : halfHeight, SNAP_TIMING);
      return next;
    });
  }, [fullHeight, halfHeight, sheetHeight]);

  // 顶部拖动条支持上拉全屏 / 下拉回半屏或关闭
  const dragGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .onStart(() => {
          dragStartHeight.value = sheetHeight.value;
        })
        .onUpdate((e) => {
          const next = dragStartHeight.value - e.translationY;
          sheetHeight.value = Math.max(120, Math.min(fullHeight, next));
        })
        .onEnd((e) => {
          const cur = sheetHeight.value;
          const startedExpanded = dragStartHeight.value > halfHeight + 40;
          const mid = (halfHeight + fullHeight) / 2;

          if (e.velocityY < -500 || cur > mid) {
            sheetHeight.value = withTiming(fullHeight, SNAP_TIMING);
            scheduleOnRN(setExpanded, true);
            return;
          }
          if (e.velocityY > 600) {
            if (startedExpanded && cur > halfHeight * 0.68) {
              sheetHeight.value = withTiming(halfHeight, SNAP_TIMING);
              scheduleOnRN(setExpanded, false);
            } else {
              scheduleOnRN(onClose);
            }
            return;
          }
          if (cur < halfHeight * 0.72) {
            scheduleOnRN(onClose);
            return;
          }
          sheetHeight.value = withTiming(halfHeight, SNAP_TIMING);
          scheduleOnRN(setExpanded, false);
        }),
    [dragStartHeight, sheetHeight, halfHeight, fullHeight, onClose],
  );

  const animatedSheetStyle = useAnimatedStyle(() => {
    const isNearFull = sheetHeight.value >= fullHeight - 8;
    return {
      height: sheetHeight.value,
      borderTopLeftRadius: isNearFull ? 0 : 14,
      borderTopRightRadius: isNearFull ? 0 : 14,
    };
  });

  const today = todayISO();

  const listNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of activeLists(db)) {
      const name = displayListName(list, locale);
      const display = splitLeadingEmoji(name);
      map.set(list.id, display.emoji ? display.text || display.emoji : name);
    }
    return map;
  }, [db, locale]);

  const isTomorrow = target === "tomorrow";
  const addLabel = isTomorrow
    ? t("task.addToTomorrow")
    : t("task.suggestionsAdd");

  const rows = useMemo<SuggestionRowItem[]>(() => {
    if (!visible) return [];
    const groups = isTomorrow
      ? tomorrowSuggestionGroups(db, locale)
      : myDaySuggestionGroups(db, locale);
    const out: SuggestionRowItem[] = [];
    groups.forEach((group, groupIdx) => {
      out.push({
        kind: "group",
        key: `g:${group.title}`,
        title: group.title,
        isFirst: groupIdx === 0,
      });
      for (const task of group.tasks) {
        out.push({ kind: "task", key: `t:${task.id}`, task });
      }
    });
    return out;
  }, [visible, db, locale, isTomorrow]);

  const handleAdd = useCallback(
    (taskId: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setMyDay(taskId, isTomorrow ? tomorrowISO() : todayISO());
    },
    [setMyDay, isTomorrow],
  );

  const handleComplete = useCallback(
    (taskId: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      toggleComplete(taskId);
    },
    [toggleComplete],
  );

  const handleOpen = useCallback(
    (task: Task) => {
      onClose();
      onOpenTask(task);
    },
    [onClose, onOpenTask],
  );

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<SuggestionRowItem>) => {
      if (item.kind === "group") {
        return (
          <Text
            style={[
              styles.groupTitle,
              item.isFirst && styles.groupTitleFirst,
              { color: palette.text },
            ]}
          >
            {item.title}
          </Text>
        );
      }
      return (
        <SuggestionTaskRow
          task={item.task}
          listName={listNames.get(item.task.listId) ?? ""}
          today={today}
          locale={locale}
          accentColor={accentColor}
          addLabel={addLabel}
          onOpen={handleOpen}
          onAdd={handleAdd}
          onComplete={handleComplete}
        />
      );
    },
    [
      palette.text,
      listNames,
      today,
      locale,
      accentColor,
      addLabel,
      handleOpen,
      handleAdd,
      handleComplete,
    ],
  );

  const keyExtractor = useCallback((item: SuggestionRowItem) => item.key, []);

  return (
    <BottomSheetOverlay
      visible={visible}
      onClose={onClose}
      allowFullHeight
      sheetStyle={styles.sheetContainer}
    >
      <Reanimated.View
        style={[
          styles.sheet,
          {
            backgroundColor: palette.card,
            paddingBottom: Math.max(insets.bottom, 12),
          },
          animatedSheetStyle,
        ]}
      >
        <GestureDetector gesture={dragGesture}>
          <View>
            <Pressable
              style={styles.handleWrap}
              onPress={toggleExpand}
              accessibilityLabel={t("task.suggestions")}
            >
              <View
                style={[styles.handle, { backgroundColor: palette.textMuted }]}
              />
            </Pressable>

            {expanded ? (
              <View
                style={[
                  styles.fullHeader,
                  { borderBottomColor: palette.border },
                ]}
              >
                <Pressable
                  style={styles.closeBtn}
                  onPress={onClose}
                  hitSlop={10}
                  accessibilityLabel={t("task.suggestionsClose")}
                >
                  <X size={21} color={palette.text} strokeWidth={1.8} />
                </Pressable>
                <Text style={[styles.fullHeaderTitle, { color: palette.text }]}>
                  {t("task.suggestions")}
                </Text>
              </View>
            ) : null}
          </View>
        </GestureDetector>

        {rows.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Lightbulb size={32} color={palette.textMuted} strokeWidth={1.5} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>
              {t("task.suggestionsEmptyTitle")}
            </Text>
            <Text style={[styles.emptyDesc, { color: palette.textSecondary }]}>
              {t("task.suggestionsEmptyDesc")}
            </Text>
          </View>
        ) : (
          <FlatList
            data={rows}
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={5}
            removeClippedSubviews={Platform.OS === "android"}
          />
        )}
      </Reanimated.View>
    </BottomSheetOverlay>
  );
}

const styles = StyleSheet.create({
  sheetContainer: {
    width: "100%",
  },
  sheet: {
    width: "100%",
    overflow: "hidden",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 10,
  },
  handle: {
    width: 44,
    height: 4.5,
    borderRadius: 3,
    opacity: 0.65,
  },
  fullHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    padding: 2,
  },
  fullHeaderTitle: {
    fontSize: 19,
    fontWeight: "500",
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  groupTitle: {
    fontSize: 19,
    fontWeight: "600",
    marginTop: 24,
    marginBottom: 8,
  },
  groupTitleFirst: {
    marginTop: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  circle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  rowMain: {
    flex: 1,
    gap: 4,
  },
  rowTitle: {
    fontSize: 16.5,
    lineHeight: 22,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 4,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  metaDot: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  metaText: {
    fontSize: 13.5,
  },
  addBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16.5,
    fontWeight: "600",
    marginTop: 4,
  },
  emptyDesc: {
    fontSize: 13.5,
    textAlign: "center",
    lineHeight: 19,
  },
});
