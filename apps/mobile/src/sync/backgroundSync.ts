import { syncNotificationsAndBadgeNow } from "../notifications/scheduler";
import { useMobileStore } from "../store/useMobileStore";

export const BACKGROUND_SYNC_TASK = "macrohard-todo-background-sync";

type BackgroundTaskModule = typeof import("expo-background-task");
type TaskManagerModule = typeof import("expo-task-manager");

let BackgroundTask: BackgroundTaskModule | null = null;
let TaskManager: TaskManagerModule | null = null;

try {
  // 部分开发包 / Expo Go 未编入原生 ExpoTaskManager 模块；启动时兜底，保证前台功能与同步正常可用。
  TaskManager = require("expo-task-manager") as TaskManagerModule;
  BackgroundTask = require("expo-background-task") as BackgroundTaskModule;
} catch {
  TaskManager = null;
  BackgroundTask = null;
}

/**
 * 系统后台任务：加载本地库后执行一次 WebDAV 同步。
 * 没有配置 WebDAV 或前台正在同步时直接跳过，避免报错与并发。
 */
if (TaskManager && BackgroundTask) {
  const bg = BackgroundTask;
  TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
    try {
      const store = useMobileStore.getState();
      if (!store.ready) await store.init();

      const state = useMobileStore.getState();
      const { webdavUrl, webdavUser } = state.db.settings;
      if (!webdavUrl || !webdavUser || state.sync.running) {
        return bg.BackgroundTaskResult.Success;
      }

      await state.autoSync();
      await useMobileStore.getState().flushSave();
      await syncNotificationsAndBadgeNow(useMobileStore.getState().db);
      return useMobileStore.getState().sync.error
        ? bg.BackgroundTaskResult.Failed
        : bg.BackgroundTaskResult.Success;
    } catch {
      return bg.BackgroundTaskResult.Failed;
    }
  });
}

/** 按是否配置 WebDAV 注册/注销后台同步任务（幂等，失败静默）。 */
export async function syncBackgroundRegistration(
  hasWebdav: boolean,
): Promise<void> {
  if (!TaskManager || !BackgroundTask) return;
  try {
    const registered =
      await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (hasWebdav && !registered) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: 15,
      });
    } else if (!hasWebdav && registered) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
    }
  } catch {
    // 部分平台/构建不支持后台任务；前台同步仍然可用。
  }
}

