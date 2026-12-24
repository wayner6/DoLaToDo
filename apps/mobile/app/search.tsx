import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { FlatList } from "react-native-gesture-handler";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, Search, X } from "lucide-react-native";
import {
  activeLists,
  activeTasks,
  displayListName,
  isEventTask,
  searchTasks,
  shiftEventStartDate,
  todayISO,
  tomorrowISO,
  type Task,
} from "@macrohard-todo/core";
import { DatePickerSheet } from "../src/components/DatePickerSheet";
import { GlassCanvas } from "../src/components/GlassCanvas";
import { MoveToListSheet } from "../src/components/MoveToListSheet";
import { SwipeableTaskCard } from "../src/components/SwipeableTaskCard";
import { TaskActionSheet } from "../src/components/TaskActionSheet";
import { useI18n } from "../src/hooks/useI18n";
import { useMobileStore } from "../src/store/useMobileStore";
import { usePalette } from "../src/theme/colors";

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const toggleComplete = useMobileStore((s) => s.toggleComplete);
  const toggleImportance = useMobileStore((s) => s.toggleImportance);
  const setMyDay = useMobileStore((s) => s.setMyDay);
  const updateTask = useMobileStore((s) => s.updateTask);
  const duplicateTask = useMobileStore((s) => s.duplicateTask);
  const deleteTask = useMobileStore((s) => s.deleteTask);

  const [query, setQuery] = useState("");
  const [moveTarget, setMoveTarget] = useState<Task | null>(null);
  const [menuTask, setMenuTask] = useState<Task | null>(null);
  const [dueEditTask, setDueEditTask] = useState<Task | null>(null);

  const today = todayISO();
  const includeDueToday = db.settings.showDueTodayInMyDay ?? true;
  const includeOverdue = db.settings.showOverdueInMyDay ?? false;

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

  const handlePressTask = useCallback(
    (task: Task) => {
      router.push({
        pathname: "/task/[id]",
        params: { id: task.id, from: t("common.search") },
      });
    },
    [t],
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
      const curTomorrow = tomorrowISO(todayISO());
      setMyDay(task.id, task.myDay === curTomorrow ? null : curTomorrow);
    },
    [setMyDay],
  );

  const listNames = useMemo(
    () =>
      new Map(
        activeLists(db).map((l) => [l.id, displayListName(l, locale)]),
      ),
    [db, locale],
  );
  const results = useMemo(() => {
    if (!query.trim()) return [];
    return searchTasks(activeTasks(db), query);
  }, [db, query]);

  const renderItem = useCallback(
    ({ item: task }: ListRenderItemInfo<Task>) => (
      <SwipeableTaskCard
        task={task}
        accentColor={palette.accent}
        today={today}
        listName={listNames.get(task.listId)}
        showListName
        showMyDay
        includeDueToday={includeDueToday}
        includeOverdue={includeOverdue}
        onPress={handlePressTask}
        onLongPress={setMenuTask}
        onToggleComplete={toggleComplete}
        onToggleStar={toggleImportance}
        onToggleMyDay={handleToggleMyDay}
        onMoveToList={setMoveTarget}
        onDelete={handleDelete}
      />
    ),
    [
      palette.accent,
      today,
      listNames,
      includeDueToday,
      includeOverdue,
      handlePressTask,
      toggleComplete,
      toggleImportance,
      handleToggleMyDay,
      handleDelete,
    ],
  );

  const keyExtractor = useCallback((item: Task) => item.id, []);

  return (
    <GlassCanvas
      style={[
        styles.container,
        { paddingTop: insets.top },
      ]}
    >
      <View
        style={[
          styles.searchBar,
          { backgroundColor: palette.card, borderBottomColor: palette.border },
        ]}
      >
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <ChevronLeft size={24} color={palette.accent} />
        </Pressable>
        <View style={[styles.inputBox, { backgroundColor: palette.bgGrouped }]}>
          <Search size={17} color={palette.textMuted} />
          <TextInput
            autoFocus
            value={query}
            onChangeText={setQuery}
            placeholder={t("task.searchPlaceholder")}
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.text }]}
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={8}>
              <X size={16} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <FlatList
        data={results}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        initialNumToRender={16}
        maxToRenderPerBatch={12}
        windowSize={7}
        updateCellsBatchingPeriod={30}
        removeClippedSubviews={Platform.OS === "android"}
        ListEmptyComponent={
          query.trim() ? (
            <Text style={[styles.empty, { color: palette.textSecondary }]}>
              {t("task.emptySearch")}
            </Text>
          ) : undefined
        }
      />

      <MoveToListSheet task={moveTarget} onClose={() => setMoveTarget(null)} />
      <TaskActionSheet
        task={menuTask}
        listName={menuTask ? listNames.get(menuTask.listId) : undefined}
        onClose={() => setMenuTask(null)}
        onToggleMyDay={handleToggleMyDay}
        onToggleTomorrow={handleToggleTomorrow}
        onToggleStar={(t) => toggleImportance(t.id)}
        onToggleComplete={(t) => toggleComplete(t.id)}
        onSetDueDate={(target, dueDate) =>
          updateTask(
            target.id,
            isEventTask(target)
              ? shiftEventStartDate(target, dueDate)
              : { dueDate },
            { keepRecurrenceAnchor: true },
          )
        }
        onPickDueDate={(t) => setDueEditTask(t)}
        onClearDueDate={(t) =>
          updateTask(t.id, { dueDate: undefined, dueTime: undefined })
        }
        onMoveToList={(t) => setMoveTarget(t)}
        onDuplicate={(t) => duplicateTask(t.id)}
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
    </GlassCanvas>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inputBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    padding: 0,
  },
  list: {
    padding: 10,
  },
  empty: {
    textAlign: "center",
    marginTop: 48,
    fontSize: 15,
  },
});
