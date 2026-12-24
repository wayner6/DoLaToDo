import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  createLogger,
  formatLogError,
  isVersionSkipped,
  resolveUpdateMirrorUrl,
  shouldAutoCheckUpdate,
  validateDB,
} from "@macrohard-todo/core";
import {
  backupRawMobileDbFile,
  listMobileBackups,
  readMobileBackup,
} from "../src/adapter/mobileAdapter";
import { applyMobileSystemLocale, useI18n } from "../src/hooks/useI18n";
import {
  extractTaskIdFromResponse,
  syncNotificationsAndBadgeNow,
} from "../src/notifications/scheduler";
import { syncBackgroundRegistration } from "../src/sync/backgroundSync";
import { useMobileStore } from "../src/store/useMobileStore";
import { usePalette } from "../src/theme/colors";
import { AppAlertHost } from "../src/components/AppAlertHost";
import {
  checkForMobileUpdate,
  showMobileUpdateAlert,
} from "../src/utils/updater";

const mobileUpdaterLog = createLogger("mobile.updater");

export default function RootLayout() {
  const { t } = useI18n();
  const palette = usePalette();
  const ready = useMobileStore((s) => s.ready);
  const loadError = useMobileStore((s) => s.loadError);
  const retryInit = useMobileStore((s) => s.retryInit);
  const recoverFromBackup = useMobileStore((s) => s.recoverFromBackup);
  const webdavUrl = useMobileStore((s) => s.db.settings.webdavUrl);
  const webdavUser = useMobileStore((s) => s.db.settings.webdavUser);
  const handledNotifIdRef = useRef<string | null>(null);
  const startupNavDoneRef = useRef(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryErr, setRecoveryErr] = useState<string | null>(null);
  const [pendingRecoveryBackup, setPendingRecoveryBackup] = useState<{
    name: string;
    date: string;
    parsed: ReturnType<typeof validateDB>;
  } | null>(null);

  const openTaskFromResponse = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      if (!response) return;
      const responseId = response.notification.request.identifier;
      if (handledNotifIdRef.current === responseId) return;
      const taskId = extractTaskIdFromResponse(response);
      if (!taskId) return;
      const exists = useMobileStore
        .getState()
        .db.tasks.some((item) => item.id === taskId && !item.deletedAt);
      if (!exists) return;
      handledNotifIdRef.current = responseId;
      router.push(`/task/${taskId}`);
    },
    [],
  );

  useEffect(() => {
    applyMobileSystemLocale();
    void useMobileStore.getState().init();
  }, []);

  // 按 WebDAV 配置注册/注销系统后台同步任务
  useEffect(() => {
    if (!ready) return;
    void syncBackgroundRegistration(Boolean(webdavUrl && webdavUser));
  }, [ready, webdavUrl, webdavUser]);

  // 启动静默检查更新（24 小时节流、离线静默忽略）
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const timer = setTimeout(() => {
      const st = useMobileStore.getState();
      if (!shouldAutoCheckUpdate(st.db.settings)) return;
      const mirrorUrl = resolveUpdateMirrorUrl(st.db.settings.updateMirrorUrl);
      void checkForMobileUpdate(mirrorUrl)
        .then((res) => {
          if (!alive) return;
          const latestState = useMobileStore.getState();
          latestState.updateSettings({ lastUpdateCheckAt: Date.now() });
          if (
            res.hasUpdate &&
            res.recommendedAsset &&
            !isVersionSkipped(latestState.db.settings, res.release.version)
          ) {
            showMobileUpdateAlert(res, {
              t,
              mirrorUrl: resolveUpdateMirrorUrl(
                latestState.db.settings.updateMirrorUrl,
              ),
              onSkip: (version) =>
                useMobileStore
                  .getState()
                  .updateSettings({ skippedUpdateVersion: version }),
            });
          }
        })
        .catch((err) => {
          mobileUpdaterLog.warn("Silent startup update check failed", {
            error: formatLogError(err),
          });
        });
    }, 6000);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ready, t]);

  // 启动就绪后同步通知/角标，并处理冷启动及运行中点击通知直达任务详情
  useEffect(() => {
    if (!ready) return;
    void syncNotificationsAndBadgeNow(useMobileStore.getState().db);
    void Notifications.getLastNotificationResponseAsync()
      .then((res) => {
        if (res) {
          openTaskFromResponse(res);
          return;
        }
        if (startupNavDoneRef.current) return;
        startupNavDoneRef.current = true;
        const st = useMobileStore.getState();
        const startup = st.db.settings.startupView;
        if (!startup || startup === "myday" || startup === "planned" || startup === "all") {
          router.push("/list/smart:all");
          return;
        }
        if (
          startup === "calendar" ||
          startup === "important" ||
          startup === "tags"
        ) {
          router.push(`/list/smart:${startup}`);
          return;
        }
        if (startup === "last" && st.db.settings.lastViewKey) {
          const key = st.db.settings.lastViewKey;
          if (key.startsWith("list:")) {
            const listId = key.slice(5);
            if (st.db.lists.some((l) => l.id === listId && !l.deletedAt)) {
              router.push(`/list/${key}`);
              return;
            }
          } else if (key.startsWith("smart:")) {
            router.push(`/list/${key}`);
            return;
          }
        }
        router.push("/list/smart:all");
      })
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      openTaskFromResponse(res);
    });
    return () => sub.remove();
  }, [ready, openTaskFromResponse]);

  // 切回前台时刷新系统语言、通知/角标并自动拉取同步（间隔超过 60 秒）
  useEffect(() => {
    if (!ready) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      applyMobileSystemLocale();
      const st = useMobileStore.getState();
      st.checkMyDayRollover();
      void syncNotificationsAndBadgeNow(useMobileStore.getState().db);
      const s = st.db.settings;
      if (!s.webdavUrl || !s.webdavUser || st.sync.running) return;
      if (Date.now() - (s.lastSyncAt ?? 0) > 60 * 1000) {
        void st.syncNow();
      }
    });
    return () => sub.remove();
  }, [ready]);

  if (loadError) {
    const extractBackupDate = (name: string) => {
      const m = name.match(/(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : name;
    };

    const handleRetryLoad = async () => {
      setRecoveryBusy(true);
      setRecoveryErr(null);
      setPendingRecoveryBackup(null);
      try {
        await retryInit();
      } finally {
        setRecoveryBusy(false);
      }
    };

    const executeBackupRestore = async (parsed: ReturnType<typeof validateDB>) => {
      setRecoveryBusy(true);
      setRecoveryErr(null);
      try {
        try {
          await backupRawMobileDbFile();
        } catch (backupErr) {
          setRecoveryErr(
            t("storage.backupOriginalFailed", { err: formatLogError(backupErr) }),
          );
          return;
        }
        await recoverFromBackup(parsed);
        setPendingRecoveryBackup(null);
      } catch (err) {
        setRecoveryErr(
          t("storage.restoreFailed", { err: formatLogError(err) }),
        );
      } finally {
        setRecoveryBusy(false);
      }
    };

    const handleRestoreLatestBackup = async () => {
      setRecoveryBusy(true);
      setRecoveryErr(null);
      try {
        const names = await listMobileBackups();
        for (const name of names) {
          try {
            const raw = await readMobileBackup(name);
            const parsed = validateDB(JSON.parse(raw));
            if (loadError.kind === "read_error") {
              setPendingRecoveryBackup({
                name,
                date: extractBackupDate(name),
                parsed,
              });
              return;
            }
            await executeBackupRestore(parsed);
            return;
          } catch {
            // 跳过损坏或不兼容的备份，继续尝试更早的一份
          }
        }
        setRecoveryErr(t("storage.noValidBackup"));
      } catch (err) {
        setRecoveryErr(
          t("storage.restoreFailed", { err: formatLogError(err) }),
        );
      } finally {
        setRecoveryBusy(false);
      }
    };

    return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.bg }}>
        <SafeAreaProvider>
          <StatusBar style={palette.dark ? "light" : "dark"} />
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              padding: 24,
            }}
          >
            <View
              style={{
                backgroundColor: palette.card,
                borderColor: palette.border,
                borderWidth: 1,
                borderRadius: 16,
                padding: 20,
                gap: 12,
              }}
            >
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: "600",
                  color: palette.text,
                }}
              >
                {t("storage.loadErrorTitle")}
              </Text>
              <Text
                style={{
                  fontSize: 14,
                  lineHeight: 20,
                  color: palette.textSecondary,
                }}
              >
                {loadError.kind === "unsupported_schema"
                  ? t("storage.unsupportedSchemaDesc")
                  : loadError.kind === "corrupt"
                    ? t("storage.corruptDesc", { err: loadError.message })
                    : t("storage.readErrorDesc", { err: loadError.message })}
              </Text>
              {loadError.corruptPath ? (
                <Text
                  style={{
                    fontSize: 12,
                    color: palette.textSecondary,
                  }}
                  selectable
                >
                  {loadError.corruptPath}
                </Text>
              ) : null}
              {pendingRecoveryBackup ? (
                <Text
                  style={{
                    fontSize: 13,
                    lineHeight: 19,
                    color: palette.warnText,
                    backgroundColor: palette.warnBg,
                    padding: 10,
                    borderRadius: 8,
                  }}
                >
                  {t("storage.restoreConfirmReadError", {
                    name: pendingRecoveryBackup.name,
                    date: pendingRecoveryBackup.date,
                  })}
                </Text>
              ) : null}
              {recoveryErr ? (
                <Text style={{ fontSize: 12, color: palette.danger }}>
                  {recoveryErr}
                </Text>
              ) : null}
              <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                {pendingRecoveryBackup ? (
                  <>
                    <Pressable
                      disabled={recoveryBusy}
                      onPress={() => setPendingRecoveryBackup(null)}
                      style={{
                        flex: 1,
                        paddingVertical: 11,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: palette.border,
                        alignItems: "center",
                        opacity: recoveryBusy ? 0.6 : 1,
                      }}
                    >
                      <Text style={{ color: palette.text, fontWeight: "500" }}>
                        {t("common.cancel")}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={recoveryBusy}
                      onPress={() =>
                        void executeBackupRestore(pendingRecoveryBackup.parsed)
                      }
                      style={{
                        flex: 1,
                        paddingVertical: 11,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                        backgroundColor: palette.accent,
                        alignItems: "center",
                        opacity: recoveryBusy ? 0.6 : 1,
                      }}
                    >
                      {recoveryBusy ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Text style={{ color: "#ffffff", fontWeight: "600" }}>
                          {t("storage.confirmRestoreBtn")}
                        </Text>
                      )}
                    </Pressable>
                  </>
                ) : (
                  <>
                    {loadError.kind !== "unsupported_schema" ? (
                      <Pressable
                        disabled={recoveryBusy}
                        onPress={() => void handleRestoreLatestBackup()}
                        style={{
                          flex: 1,
                          paddingVertical: 11,
                          paddingHorizontal: 12,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: palette.border,
                          alignItems: "center",
                          opacity: recoveryBusy ? 0.6 : 1,
                        }}
                      >
                        <Text style={{ color: palette.text, fontWeight: "500" }}>
                          {t("storage.restoreLatestBackup")}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      disabled={recoveryBusy}
                      onPress={() => void handleRetryLoad()}
                      style={{
                        flex: 1,
                        paddingVertical: 11,
                        paddingHorizontal: 12,
                        borderRadius: 10,
                        backgroundColor: palette.accent,
                        alignItems: "center",
                        opacity: recoveryBusy ? 0.6 : 1,
                      }}
                    >
                      {recoveryBusy ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Text style={{ color: "#ffffff", fontWeight: "600" }}>
                          {t("storage.retryLoad")}
                        </Text>
                      )}
                    </Pressable>
                  </>
                )}
              </View>
            </View>
          </ScrollView>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.bg }}>
      <SafeAreaProvider>
        <StatusBar style={palette.dark ? "light" : "dark"} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: palette.bg },
            animation: "slide_from_right",
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="list/[id]" />
          <Stack.Screen name="task/[id]" />
          <Stack.Screen name="search" />
          <Stack.Screen
            name="settings"
            options={{
              presentation: "modal",
              animation: "slide_from_bottom",
              gestureEnabled: true,
            }}
          />
          <Stack.Screen
            name="sync"
            options={{
              presentation: "modal",
              animation: "slide_from_bottom",
              gestureEnabled: true,
            }}
          />
        </Stack>
        <AppAlertHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
