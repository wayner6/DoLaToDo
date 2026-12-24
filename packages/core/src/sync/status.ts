import type { MessageKey } from "../i18n";
import type { Settings } from "../domain/model";
import type { SyncStatus } from "../store/store";

export interface SyncStatusView {
  key: MessageKey;
  tone: "ok" | "busy" | "pending" | "error";
}

/** 侧栏/首页的一行同步状态；没有配置 WebDAV 时返回 null */
export function syncStatusView(state: {
  sync: SyncStatus;
  syncPending: boolean;
  settings: Pick<Settings, "webdavUrl" | "webdavUser" | "lastSyncAt">;
}): SyncStatusView | null {
  const { sync, syncPending, settings } = state;
  if (!settings.webdavUrl || !settings.webdavUser) return null;
  if (sync.running) return { key: "sync.statusRunning", tone: "busy" };
  if (sync.failure === "auth") return { key: "sync.statusAuth", tone: "error" };
  if (sync.encryptionIssue) return { key: "sync.statusNeedsAction", tone: "error" };
  if (sync.failure === "network") {
    return {
      key: syncPending ? "sync.statusOfflinePending" : "sync.statusOffline",
      tone: "pending",
    };
  }
  if (sync.error) return { key: "sync.statusError", tone: "error" };
  if (syncPending) return { key: "sync.statusPending", tone: "pending" };
  return settings.lastSyncAt
    ? { key: "sync.statusSynced", tone: "ok" }
    : { key: "sync.statusNotSynced", tone: "pending" };
}
