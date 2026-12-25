import { Alert, Linking, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import {
  computeAppBadgeCount,
  createLogger,
  formatLogError,
  isReminderNotificationId,
  resolveLocale,
  selectPendingReminders,
  t,
  type DB,
  type Locale,
  type MessageKey,
} from "@dolatodo/core";

const notifyLog = createLogger("mobile.notifications");

export const REMINDER_CHANNEL_ID = "reminders";

export type NotificationPermissionState = "granted" | "denied" | "undetermined";

let handlerConfigured = false;
let channelLocale: Locale | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let syncChain: Promise<void> = Promise.resolve();
let latestPendingDb: DB | null = null;

/** 配置前台通知展示行为（角标由 computeAppBadgeCount 统一管理，避免重复叠加） */
export function configureNotificationHandler(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    /* ignore in unsupported environments */
  }
}

function interpretPermission(
  perm: Notifications.NotificationPermissionsStatus,
): NotificationPermissionState {
  if (
    perm.granted ||
    perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  ) {
    return "granted";
  }
  if (perm.status === "denied" || perm.canAskAgain === false) {
    return "denied";
  }
  return "undetermined";
}

export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    return interpretPermission(perm);
  } catch {
    return "denied";
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    const perm = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    return interpretPermission(perm);
  } catch {
    return "denied";
  }
}

/** 若权限处于未询问状态则主动申请一次，返回最终授权状态 */
export async function ensureNotificationPermission(): Promise<NotificationPermissionState> {
  const current = await getNotificationPermissionState();
  if (current === "granted" || current === "denied") return current;
  return requestNotificationPermission();
}

/** 申请通知权限；若已被系统拒绝，则引导用户跳转系统设置开启 */
export async function ensureNotificationPermissionWithAlert(
  translate: (key: MessageKey) => string,
): Promise<NotificationPermissionState> {
  const state = await ensureNotificationPermission();
  if (state === "denied") {
    Alert.alert(
      translate("notifications.permissionAlertTitle"),
      translate("notifications.permissionAlertBody"),
      [
        { text: translate("common.cancel"), style: "cancel" },
        {
          text: translate("notifications.openSystemSettings"),
          onPress: () => {
            void Linking.openSettings().catch(() => {});
          },
        },
      ],
    );
  }
  return state;
}

async function ensureAndroidChannel(locale: Locale): Promise<void> {
  if (Platform.OS !== "android") return;
  if (channelLocale === locale) return;
  try {
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: t("notifications.channelName", undefined, locale),
      importance: Notifications.AndroidImportance.MAX,
      enableVibrate: true,
      vibrationPattern: [0, 250, 250, 250],
      showBadge: true,
    });
    channelLocale = locale;
  } catch (err) {
    notifyLog.warn("Failed to configure Android notification channel", {
      error: formatLogError(err),
    });
  }
}

async function reconcileOnce(db: DB): Promise<void> {
  configureNotificationHandler();
  const locale = resolveLocale(db.settings.language);
  await ensureAndroidChannel(locale);

  // 1. 同步 App 图标角标
  const badgeCount = computeAppBadgeCount(db);
  try {
    await Notifications.setBadgeCountAsync(badgeCount);
  } catch {
    /* ignore on launchers without badge support */
  }

  // 2. 幂等同步本地定时提醒（预留 1s 缓冲避免临界时间点报错）
  const desired = selectPendingReminders(db, {
    now: Date.now() + 1000,
    locale,
  });

  let existing: Notifications.NotificationRequest[] = [];
  try {
    existing = await Notifications.getAllScheduledNotificationsAsync();
  } catch {
    return;
  }

  const managedExisting = existing.filter((req) =>
    isReminderNotificationId(req.identifier),
  );

  // 总开关关闭或无待触发提醒时直接清空已托管的定时通知
  if (desired.length === 0) {
    await Promise.all(
      managedExisting.map((req) =>
        Notifications.cancelScheduledNotificationAsync(req.identifier).catch(
          (err) => {
            notifyLog.warn("Failed to cancel scheduled notification", {
              id: req.identifier,
              error: formatLogError(err),
            });
          },
        ),
      ),
    );
    return;
  }

  const perm = await getNotificationPermissionState();
  if (perm !== "granted") {
    if (managedExisting.length > 0) {
      await Promise.all(
        managedExisting.map((req) =>
          Notifications.cancelScheduledNotificationAsync(req.identifier).catch(
            (err) => {
              notifyLog.warn("Failed to cancel notification without permission", {
                id: req.identifier,
                error: formatLogError(err),
              });
            },
          ),
        ),
      );
    }
    return;
  }

  const desiredById = new Map(desired.map((item) => [item.id, item]));
  const keptUnchanged = new Set<string>();

  for (const req of managedExisting) {
    const target = desiredById.get(req.identifier);
    const data = req.content.data as
      | { taskId?: unknown; reminderAt?: unknown }
      | undefined;
    const sameContent =
      target !== undefined &&
      data?.reminderAt === target.reminderAt &&
      req.content.title === target.title &&
      req.content.body === target.body;

    if (sameContent) {
      keptUnchanged.add(req.identifier);
    } else {
      await Notifications.cancelScheduledNotificationAsync(req.identifier).catch(
        (err) => {
          notifyLog.warn("Failed to cancel outdated notification", {
            id: req.identifier,
            error: formatLogError(err),
          });
        },
      );
    }
  }

  for (const item of desired) {
    if (keptUnchanged.has(item.id)) continue;
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: item.id,
        content: {
          title: item.title,
          body: item.body,
          sound: true,
          data: {
            taskId: item.taskId,
            reminderAt: item.reminderAt,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(item.reminderAt),
          ...(Platform.OS === "android"
            ? { channelId: REMINDER_CHANNEL_ID }
            : {}),
        },
      });
    } catch (err) {
      /* 单条调度失败不阻断后续任务 */
      notifyLog.warn("Failed to schedule task notification", {
        id: item.id,
        taskId: item.taskId,
        error: formatLogError(err),
      });
    }
  }
}

/** 立即串行执行一次提醒与角标同步（保证并发调用按序落定并合并冗余排队） */
export function syncNotificationsAndBadgeNow(db: DB): Promise<void> {
  latestPendingDb = db;
  syncChain = syncChain
    .then(async () => {
      const snapshot = latestPendingDb;
      latestPendingDb = null;
      if (!snapshot) return;
      await reconcileOnce(snapshot);
    })
    .catch((err) => {
      notifyLog.warn("Notification & badge sync failed", {
        error: formatLogError(err),
      });
    });
  return syncChain;
}

/** 防抖触发提醒与角标同步（供持久化钩子高频调用） */
export function scheduleNotificationSync(db: DB, delayMs = 250): void {
  latestPendingDb = db;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (latestPendingDb) {
      void syncNotificationsAndBadgeNow(latestPendingDb);
    }
  }, delayMs);
}

/** 从通知点击事件中提取 taskId */
export function extractTaskIdFromResponse(
  response: Notifications.NotificationResponse | null | undefined,
): string | null {
  const raw = response?.notification?.request?.content?.data?.taskId;
  return typeof raw === "string" && raw.trim() ? raw : null;
}

configureNotificationHandler();
