import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { UNDO_NOTICE_MS } from "@macrohard-todo/core";
import { useI18n } from "../hooks/useI18n";
import { useMobileStore } from "../store/useMobileStore";
import { usePalette } from "../theme/colors";

export function UndoToast() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const notice = useMobileStore((s) => s.undoNotice);
  const undoLast = useMobileStore((s) => s.undoLast);
  const dismiss = useMobileStore((s) => s.dismissUndoNotice);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(dismiss, notice.undone ? 2500 : UNDO_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);

  if (!notice) return null;
  const text = t(notice.label, { count: notice.count });
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 84 }]}>
      <View
        accessibilityLiveRegion="polite"
        style={[styles.toast, { backgroundColor: palette.dark ? "#3a3a3c" : "#2c2c2e" }]}
      >
        <Text style={styles.text} numberOfLines={1}>
          {notice.undone ? t("undo.undone", { action: text }) : text}
        </Text>
        {notice.undone ? null : (
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => undoLast()}>
            <Text style={styles.action}>{t("undo.action")}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    maxWidth: 420,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  text: { flexShrink: 1, color: "#ffffff", fontSize: 14 },
  action: { color: "#6cb6ff", fontSize: 14, fontWeight: "600" },
});
