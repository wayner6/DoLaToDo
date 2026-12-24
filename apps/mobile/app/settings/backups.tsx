import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft } from "lucide-react-native";
import {
  createLogger,
  formatLogError,
  normalizeDb,
  prepareBackupRestore,
  validateDB,
} from "@macrohard-todo/core";
import {
  backupRawMobileDbFile,
  describeMobileBackups,
  readMobileBackup,
  type MobileBackupInfo,
} from "../../src/adapter/mobileAdapter";
import { useI18n } from "../../src/hooks/useI18n";
import { useMobileStore } from "../../src/store/useMobileStore";
import { usePalette } from "../../src/theme/colors";

const log = createLogger("mobile.backups");

export default function BackupsScreen() {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  const { locale, t } = useI18n();
  const [backups, setBackups] = useState<MobileBackupInfo[] | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () =>
    describeMobileBackups()
      .then(setBackups)
      .catch((err) => {
        log.warn("List backups failed", { error: formatLogError(err) });
        setBackups([]);
      });

  useEffect(() => {
    void reload();
  }, []);

  const fail = (err: unknown) => {
    log.error("Restore backup failed", { error: formatLogError(err) });
    Alert.alert(
      t("backup.restore"),
      t("storage.restoreFailed", { err: formatLogError(err) }),
    );
  };

  const labelOf = (item: MobileBackupInfo) =>
    item.date ??
    t("backup.preRestore", {
      time: item.modifiedAt ? new Date(item.modifiedAt).toLocaleString(locale) : item.name,
    });

  const restore = async (backup: ReturnType<typeof validateDB>) => {
    setBusy(true);
    try {
      const st = useMobileStore.getState();
      // 先落盘再另存，快照里才有刚做的编辑；另存失败会抛错，不继续恢复
      await st.flushSave();
      await backupRawMobileDbFile();
      const plan = prepareBackupRestore(
        useMobileStore.getState().db,
        normalizeDb(backup),
      );
      st.replaceDb(plan.db);
      await st.flushSave();
      await reload();
      Alert.alert(t("backup.restore"), t("backup.restored"));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const confirmRestore = async (item: MobileBackupInfo) => {
    try {
      const backup = validateDB(JSON.parse(await readMobileBackup(item.name)));
      const { diff } = prepareBackupRestore(
        useMobileStore.getState().db,
        normalizeDb(backup),
      );
      Alert.alert(
        t("backup.restore"),
        t("backup.restoreConfirmDiff", { name: labelOf(item), ...diff }),
        [
          { text: t("common.cancel"), style: "cancel" },
          { text: t("backup.restore"), onPress: () => void restore(backup) },
        ],
      );
    } catch (err) {
      fail(err);
    }
  };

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
          {t("backup.autoTitle")}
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
        {backups === null || busy ? (
          <ActivityIndicator color={palette.accent} style={{ paddingVertical: 24 }} />
        ) : backups.length === 0 ? (
          <Text style={[styles.empty, { color: palette.textSecondary }]}>
            {t("backup.autoEmpty")}
          </Text>
        ) : (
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
            {backups.map((item, idx) => (
              <Pressable
                key={item.name}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.row,
                  idx < backups.length - 1 && {
                    borderBottomColor: palette.border,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                  },
                  pressed && { backgroundColor: palette.bgGrouped },
                ]}
                onPress={() => void confirmRestore(item)}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowLabel, { color: palette.text }]}>
                    {labelOf(item)}
                  </Text>
                  <Text style={[styles.rowSub, { color: palette.textSecondary }]}>
                    {`${Math.max(1, Math.round(item.size / 1024))} KB`}
                  </Text>
                </View>
                <Text style={{ color: palette.accent, fontSize: 15 }}>
                  {t("backup.restore")}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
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
  rowText: { flex: 1, gap: 2 },
  rowLabel: {
    fontSize: 16,
  },
  rowSub: { fontSize: 13 },
  empty: { padding: 24, textAlign: "center", fontSize: 15 },
});
