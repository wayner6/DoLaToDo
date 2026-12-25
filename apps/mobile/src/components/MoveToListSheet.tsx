import { useRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, Home, ListTodo } from "lucide-react-native";
import {
  DEFAULT_LIST_ID,
  activeLists,
  displayListName,
  splitLeadingEmoji,
  type Task,
} from "@dolatodo/core";
import { BottomSheetOverlay } from "./BottomSheetOverlay";
import { useI18n } from "../hooks/useI18n";
import { useMobileStore } from "../store/useMobileStore";
import { usePalette } from "../theme/colors";

interface MoveToListSheetProps {
  task: Task | null;
  onClose: () => void;
}

export function MoveToListSheet({ task, onClose }: MoveToListSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const moveTask = useMobileStore((s) => s.moveTask);
  const lists = activeLists(db);

  // 关闭滑出动画期间保留上一次 task 引用，避免选中勾号中途闪烁消失
  const lastTaskRef = useRef<Task | null>(null);
  if (task) lastTaskRef.current = task;
  const displayTask = task ?? lastTaskRef.current;

  return (
    <BottomSheetOverlay
      visible={Boolean(task)}
      onClose={onClose}
      onDismiss={() => {
        lastTaskRef.current = null;
      }}
      sheetStyle={[
        styles.sheet,
        {
          backgroundColor: palette.card,
          height: Math.max(360, Math.round(windowHeight * 0.5)),
          maxHeight: Math.round(windowHeight * 0.8),
          paddingBottom: Math.max(insets.bottom, 16),
        },
      ]}
    >
      <View style={[styles.handle, { backgroundColor: palette.border }]} />
      <View style={styles.header}>
        <Pressable style={styles.headerSide} onPress={onClose} hitSlop={10}>
          <Text style={[styles.cancelText, { color: palette.textSecondary }]}>
            {t("common.cancel")}
          </Text>
        </Pressable>
        <Text style={[styles.headerTitle, { color: palette.text }]}>
          {t("list.moveTo")}
        </Text>
        <View style={styles.headerSide} />
      </View>

      <ScrollView
        style={styles.listScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
      >
        {lists.map((list) => {
          const selected = displayTask?.listId === list.id;
          const localizedName = displayListName(list, locale);
          const split = splitLeadingEmoji(localizedName);
          const emoji = split.emoji ?? list.theme?.emoji;
          const text = split.text;
          return (
            <Pressable
              key={list.id}
              style={({ pressed }) => [
                styles.row,
                { borderBottomColor: palette.border },
                pressed && { backgroundColor: palette.bgGrouped },
              ]}
              onPress={() => {
                if (task && !selected) moveTask(task.id, list.id);
                onClose();
              }}
            >
              <View style={styles.rowLeft}>
                <View style={styles.iconSlot}>
                  {list.id === DEFAULT_LIST_ID ? (
                    <Home size={20} color={palette.accent} />
                  ) : emoji ? (
                    <Text style={styles.emoji}>{emoji}</Text>
                  ) : (
                    <ListTodo size={19} color={palette.accent} />
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rowLabel,
                    {
                      color: selected ? palette.accent : palette.text,
                      fontWeight: selected ? "600" : "400",
                    },
                  ]}
                >
                  {text || localizedName}
                </Text>
              </View>
              {selected ? (
                <Check size={19} color={palette.accent} strokeWidth={2.5} />
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  headerSide: {
    width: 52,
    alignItems: "flex-start",
  },
  cancelText: {
    fontSize: 15.5,
  },
  headerTitle: {
    fontSize: 16.5,
    fontWeight: "600",
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 8,
  },
  row: {
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    flex: 1,
    paddingRight: 12,
  },
  iconSlot: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: {
    fontSize: 19,
  },
  rowLabel: {
    fontSize: 15.5,
    flexShrink: 1,
  },
});
