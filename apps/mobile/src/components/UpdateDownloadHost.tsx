import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { formatAssetSize } from "@dolatodo/core";
import { useI18n } from "../hooks/useI18n";
import { usePalette } from "../theme/colors";
import { cancelApkDownload, useApkDownload } from "../utils/apkUpdate";

/** Android 软件内更新的下载进度窗口 */
export function UpdateDownloadHost() {
  const palette = usePalette();
  const { t } = useI18n();
  const download = useApkDownload((s) => s.current);
  if (!download) return null;

  const { written, total, version } = download;
  const percent = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
  const status =
    written === 0
      ? t("updater.choosingSource")
      : total > 0
        ? t("updater.downloading", { percent })
        : t("updater.downloadedSize", { size: formatAssetSize(written) });

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.dark ? "#1e2028" : "#ffffff",
              borderColor: palette.dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.08)",
            },
          ]}
        >
          <Text style={[styles.title, { color: palette.text }]}>DoLaToDo v{version}</Text>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.status, { color: palette.text }]}
          >
            {status}
          </Text>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
            style={[
              styles.track,
              { backgroundColor: palette.dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.08)" },
            ]}
          >
            <View
              style={[styles.fill, { width: `${percent}%`, backgroundColor: palette.accent }]}
            />
          </View>
          <Text style={[styles.hint, { color: palette.textSecondary }]}>
            {t("updater.mobileInstallHint")}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: palette.dark ? "rgba(255,255,255,0.09)" : "rgba(15,23,42,0.06)" },
              pressed && styles.pressed,
            ]}
            onPress={cancelApkDownload}
          >
            <Text style={[styles.buttonText, { color: palette.text }]}>{t("common.cancel")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.48)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 28,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 24,
    borderWidth: 1,
    paddingTop: 22,
    paddingHorizontal: 20,
    paddingBottom: 18,
    elevation: 18,
  },
  title: { fontSize: 18, fontWeight: "600", textAlign: "center" },
  status: { marginTop: 14, fontSize: 14.5, textAlign: "center" },
  track: { marginTop: 12, height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  hint: { marginTop: 12, fontSize: 13, lineHeight: 19, textAlign: "center" },
  button: {
    marginTop: 18,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 15 },
  pressed: { opacity: 0.82 },
});
