import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { toggleMarkdownCheckbox } from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { MarkdownView } from "./MarkdownView";

interface NotesSheetModalProps {
  visible: boolean;
  taskTitle: string;
  value: string;
  onSave: (notes: string) => void;
  onClose: () => void;
}

export function NotesSheetModal({
  visible,
  taskTitle,
  value,
  onSave,
  onClose,
}: NotesSheetModalProps) {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { t } = useI18n();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setDraft(value);
    const shouldEdit = value.trim().length === 0;
    setEditing(shouldEdit);
    if (shouldEdit) {
      const timer = setTimeout(() => inputRef.current?.focus(), 180);
      return () => clearTimeout(timer);
    }
  }, [visible, value]);

  const enterEditMode = () => {
    setEditing(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleSaveAndClose = () => {
    Keyboard.dismiss();
    if (draft !== value) {
      onSave(draft);
    }
    onClose();
  };

  const handleToggleCheckbox = (lineIndex: number) => {
    const next = toggleMarkdownCheckbox(draft, lineIndex);
    if (next !== draft) {
      setDraft(next);
      onSave(next);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"}
      onRequestClose={handleSaveAndClose}
    >
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: palette.card }]}
        behavior="padding"
      >
        {/* 顶部栏：左「编辑」· 中「备注 + 任务标题」· 右「完成」 */}
        <View
          style={[
            styles.header,
            {
              backgroundColor: palette.card,
              borderBottomColor: palette.border,
              paddingTop: Platform.OS === "ios" ? 14 : insets.top + 12,
            },
          ]}
        >
          <View style={styles.headerSide}>
            {!editing ? (
              <Pressable onPress={enterEditMode} hitSlop={10}>
                <Text style={[styles.actionText, { color: palette.accent }]}>
                  {t("task.notesEdit")}
                </Text>
              </Pressable>
            ) : draft.trim().length > 0 ? (
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  if (draft !== value) onSave(draft);
                  setEditing(false);
                }}
                hitSlop={10}
              >
                <Text style={[styles.actionText, { color: palette.accent }]}>
                  {t("task.notesPreview")}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: palette.text }]}>
              {t("task.notes")}
            </Text>
            {taskTitle ? (
              <Text
                numberOfLines={1}
                style={[styles.headerSubtitle, { color: palette.textSecondary }]}
              >
                {taskTitle}
              </Text>
            ) : null}
          </View>

          <View style={[styles.headerSide, styles.headerRight]}>
            <Pressable onPress={handleSaveAndClose} hitSlop={10}>
              <Text
                style={[
                  styles.actionText,
                  styles.doneWeight,
                  { color: palette.accent },
                ]}
              >
                {t("common.done")}
              </Text>
            </Pressable>
          </View>
        </View>

        {editing ? (
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={setDraft}
            placeholder={t("task.addNotes")}
            placeholderTextColor={palette.textMuted}
            multiline
            textAlignVertical="top"
            scrollEnabled
            style={[
              styles.editorInput,
              {
                color: palette.text,
                paddingBottom: Math.max(insets.bottom, 20),
              },
            ]}
          />
        ) : (
          <ScrollView
            style={styles.readScroll}
            contentContainerStyle={[
              styles.readContent,
              { paddingBottom: Math.max(insets.bottom, 28) },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <MarkdownView
              content={draft}
              onToggleCheckbox={handleToggleCheckbox}
            />
            <Pressable
              style={styles.readTapArea}
              onPress={enterEditMode}
              accessibilityLabel={t("task.tapToEditNotesAria")}
            />
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerSide: {
    width: 56,
    alignItems: "flex-start",
  },
  headerRight: {
    alignItems: "flex-end",
  },
  headerCenter: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 8,
    gap: 2,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  headerSubtitle: {
    fontSize: 13,
  },
  actionText: {
    fontSize: 16,
    fontWeight: "500",
  },
  doneWeight: {
    fontWeight: "600",
  },
  editorInput: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 16,
    fontSize: 16,
    lineHeight: 26,
  },
  readScroll: {
    flex: 1,
  },
  readContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  readText: {
    fontSize: 16,
    lineHeight: 26,
  },
  readTapArea: {
    flex: 1,
    minHeight: 160,
  },
});
