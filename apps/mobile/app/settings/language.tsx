import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, ChevronLeft } from "lucide-react-native";
import type { LanguageSetting, MessageKey } from "@dolatodo/core";
import { useI18n } from "../../src/hooks/useI18n";
import { useMobileStore } from "../../src/store/useMobileStore";
import { usePalette } from "../../src/theme/colors";

const LANGUAGE_OPTIONS: readonly {
  value: LanguageSetting;
  labelKey: MessageKey;
}[] = [
  { value: "system", labelKey: "language.system" },
  { value: "en", labelKey: "language.en" },
  { value: "zh-CN", labelKey: "language.zhCN" },
];

export default function LanguageScreen() {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { t } = useI18n();
  const language = useMobileStore((s) => s.db.settings.language);
  const updateSettings = useMobileStore((s) => s.updateSettings);

  return (
    <View style={[styles.container, { backgroundColor: palette.bgGrouped }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: palette.card,
            borderBottomColor: palette.border,
            paddingTop: Platform.OS === "ios" ? 16 : insets.top + 12,
          },
        ]}
      >
        <Pressable
          style={styles.leftBtn}
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel={t("settings.backToSettingsAria")}
        >
          <ChevronLeft size={24} color={palette.accent} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: palette.text }]}>
          {t("language.label")}
        </Text>
        <Pressable style={styles.rightBtn} onPress={() => router.back()} hitSlop={10}>
          <Text style={[styles.doneText, { color: palette.accent }]}>
            {t("common.done")}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View
          style={[
            styles.listCard,
            {
              backgroundColor: palette.card,
              borderTopColor: palette.border,
              borderBottomColor: palette.border,
            },
          ]}
        >
          {LANGUAGE_OPTIONS.map((opt, idx) => {
            const selected = language === opt.value;
            const last = idx === LANGUAGE_OPTIONS.length - 1;
            return (
              <Pressable
                key={opt.value}
                style={({ pressed }) => [
                  styles.row,
                  !last && {
                    borderBottomColor: palette.border,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                  },
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => updateSettings({ language: opt.value })}
              >
                <Text style={[styles.rowLabel, { color: palette.text }]}>
                  {t(opt.labelKey)}
                </Text>
                {selected ? (
                  <Check size={20} color={palette.accent} strokeWidth={2.4} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  leftBtn: {
    width: 48,
    alignItems: "flex-start",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  rightBtn: {
    width: 48,
    alignItems: "flex-end",
  },
  doneText: {
    fontSize: 16,
    fontWeight: "600",
  },
  content: {
    paddingTop: 20,
  },
  listCard: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  rowLabel: {
    fontSize: 16,
  },
});
