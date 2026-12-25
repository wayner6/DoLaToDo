import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, Plus } from "lucide-react-native";
import {
  DEFAULT_LIST_ID,
  activeLists,
  displayListName,
} from "@dolatodo/core";
import { GlassCanvas } from "../src/components/GlassCanvas";
import { useI18n } from "../src/hooks/useI18n";
import { usePalette } from "../src/theme/colors";
import { useMobileStore } from "../src/store/useMobileStore";

/** 桌面「添加任务」组件打开的轻量快速添加页。 */
export default function AddTaskScreen() {
  const { listId } = useLocalSearchParams<{ listId?: string }>();
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const db = useMobileStore((s) => s.db);
  const ready = useMobileStore((s) => s.ready);
  const init = useMobileStore((s) => s.init);
  const addTask = useMobileStore((s) => s.addTask);

  const lists = activeLists(db);
  const target =
    lists.find((list) => list.id === listId) ?? lists[0] ?? undefined;
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      if (!useMobileStore.getState().ready) {
        await init();
      }
      const latestLists = activeLists(useMobileStore.getState().db);
      const resolvedTarget =
        latestLists.find((list) => list.id === listId) ?? latestLists[0];
      const targetListId = resolvedTarget?.id ?? DEFAULT_LIST_ID;
      addTask({ listId: targetListId, title: trimmed });
      if (resolvedTarget) {
        router.replace(`/list/list:${resolvedTarget.id}`);
      } else {
        router.back();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <GlassCanvas style={styles.root}>
        <KeyboardAvoidingView style={styles.root} behavior="padding">
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 8,
              borderBottomColor: palette.border,
            },
          ]}
        >
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <ChevronLeft size={24} color={palette.text} />
          </Pressable>
          <Text style={[styles.title, { color: palette.text }]}>
            {t("task.addPlaceholder")}
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.body}>
          {target ? (
            <Text style={[styles.listName, { color: palette.textSecondary }]}>
              {displayListName(target, locale)}
            </Text>
          ) : null}
          <TextInput
            autoFocus
            value={title}
            onChangeText={setTitle}
            onSubmitEditing={() => void submit()}
            placeholder={t("task.addPlaceholder")}
            placeholderTextColor={palette.textMuted}
            returnKeyType="done"
            style={[
              styles.input,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                color: palette.text,
              },
            ]}
          />
          <Pressable
            onPress={() => void submit()}
            disabled={!title.trim() || submitting || !ready}
            style={[
              styles.button,
              {
                backgroundColor: palette.accent,
                opacity: title.trim() ? 1 : 0.5,
              },
            ]}
          >
            <Plus size={16} color="#ffffff" />
            <Text style={styles.buttonText}>{t("common.save")}</Text>
          </Pressable>
        </View>
        </KeyboardAvoidingView>
      </GlassCanvas>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 17, fontWeight: "600" },
  headerSpacer: { width: 24 },
  body: { padding: 20, gap: 12 },
  listName: { fontSize: 13 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  button: {
    marginTop: 4,
    height: 44,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  buttonText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },
});
