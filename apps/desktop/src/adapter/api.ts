import { invoke } from "@tauri-apps/api/core";
import type { Attachment, DB } from "@dolatodo/core";

export interface LoadResult {
  db: DB | null;
  path: string;
  warning?: string | null;
  status?: "ok" | "not_found" | "corrupt";
  corruptPath?: string | null;
}

export interface WebdavDownloadResult {
  body: string;
  etag?: string | null;
}

export interface WebdavUploadResult {
  status: number;
  precondition: boolean;
  unsupportedPrecondition?: boolean;
  etag?: string | null;
}

export interface WebdavTestResult {
  status: number;
  server?: string;
}

export interface GraphDeviceInfo {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface GraphTokenResult {
  status: "ok" | "pending" | "slow_down" | "expired" | "declined" | "error";
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresIn?: number | null;
  message?: string;
}

export interface GraphListRawLite {
  id: string;
  displayName?: string;
  wellknownListName?: string;
}

export interface GraphPage<T> {
  items: T[];
  nextLink: string | null;
}

export const api = {
  loadDb: () => invoke<LoadResult>("load_db"),
  saveDb: (db: DB) => invoke<void>("save_db", { db }),
  dataDir: () => invoke<string>("data_dir_path"),
  setTitleBarTheme: (dark: boolean) =>
    invoke<void>("set_titlebar_theme", { dark }),
  getSystemLocale: () => invoke<string | null>("get_system_locale"),
  setTrayLanguage: (locale: string) =>
    invoke<void>("set_tray_language", { locale }),
  setAppBadge: (count: number) => invoke<void>("set_app_badge", { count }),
  openWidgetWindow: (options?: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    pinMode?: string;
    locked?: boolean;
    opacity?: number;
    clickThrough?: boolean;
  }) => invoke<void>("open_widget_window", { options }),
  closeWidgetWindow: () => invoke<void>("close_widget_window"),
  setWidgetWindowOptions: (options: {
    width?: number;
    height?: number;
    pinMode?: string;
    locked?: boolean;
    opacity?: number;
    clickThrough?: boolean;
  }) => invoke<void>("set_widget_window_options", { options }),
  showMainWindow: () => invoke<void>("show_main_window"),
  getRuntimePlatform: () =>
    invoke<{ os: "windows" | "macos" | "linux"; arch: "x64" | "arm64"; installKind: "installer" | "portable" | "dmg" | "appimage" | "deb" }>(
      "get_runtime_platform",
    ),
  checkLatestRelease: (mirrorUrl?: string) =>
    invoke<unknown>("check_latest_release", {
      mirrorUrl: mirrorUrl?.trim() || null,
    }),
  checkGiteeRelease: () => invoke<unknown>("check_gitee_release"),
  downloadUpdateAsset: (req: {
    /** 同一个文件的各个来源，下载时用最快的 */
    sources: { assetUrl: string; checksumsUrl?: string }[];
    fileName: string;
    launchInstaller: boolean;
    mirrorUrl?: string;
  }) =>
    invoke<{
      path: string;
      sha256: string;
      verified: boolean;
      launched: boolean;
      /** 校验文件只能从加速源取得，又没有签名可验，因此没有自动安装 */
      untrustedSource: boolean;
    }>("download_update_asset", { req }),
  logWrite: (level: string, scope: string, message: string) =>
    invoke<void>("log_write", { level, scope, message }),
  logFilePath: () => invoke<string>("log_file_path"),
  exportData: (path: string, content: string) =>
    invoke<void>("export_data", { path, content }),
  importData: (path: string) => invoke<string>("import_data", { path }),
  listBackups: () =>
    invoke<{ name: string; size: number; modifiedAt: number }[]>(
      "list_backups",
    ),
  readBackup: (name: string) => invoke<string>("read_backup", { name }),
  deleteBackup: (name: string) => invoke<void>("delete_backup", { name }),
  clearBackups: () => invoke<number>("clear_backups"),
  createPreRestoreSnapshot: (db: DB) =>
    invoke<string>("create_pre_restore_snapshot", { db }),
  backupRawDbFile: () => invoke<string | null>("backup_raw_db_file"),
  openDataDir: () => invoke<void>("open_data_dir"),

  attachmentAdd: (srcPath: string) =>
    invoke<Attachment>("attachment_add", { srcPath }),
  attachmentRead: (relPath: string) =>
    invoke<string>("attachment_read", { relPath }),
  attachmentSave: (relPath: string, base64: string) =>
    invoke<void>("attachment_save", { relPath, base64 }),
  attachmentExists: (relPath: string) =>
    invoke<boolean>("attachment_exists", { relPath }),
  attachmentDelete: (relPath: string) =>
    invoke<void>("attachment_delete", { relPath }),
  attachmentList: () => invoke<string[]>("attachment_list"),
  attachmentReveal: (relPath: string) =>
    invoke<void>("attachment_reveal", { relPath }),

  secretSet: (key: string, value: string) =>
    invoke<void>("secret_set", { key, value }),
  secretGet: (key: string) => invoke<string | null>("secret_get", { key }),
  secretDelete: (key: string) => invoke<void>("secret_delete", { key }),

  cryptoEncrypt: (passphrase: string, plaintext: string) =>
    invoke<string>("crypto_encrypt", { passphrase, plaintext }),
  cryptoDecrypt: (passphrase: string, payload: string) =>
    invoke<string>("crypto_decrypt", { passphrase, payload }),

  webdavTest: (url: string, username: string, password: string) =>
    invoke<WebdavTestResult>("webdav_test", { url, username, password }),
  webdavDownload: (
    url: string,
    username: string,
    password: string,
    ifNoneMatch?: string | null,
  ) =>
    invoke<WebdavDownloadResult | null>("webdav_download", {
      url,
      username,
      password,
      ifNoneMatch: ifNoneMatch ?? null,
    }),
  webdavUpload: (
    url: string,
    username: string,
    password: string,
    body: string,
    ifMatch?: string | null,
    ifNoneMatch?: boolean,
  ) =>
    invoke<WebdavUploadResult>("webdav_upload", {
      url,
      username,
      password,
      body,
      ifMatch: ifMatch ?? null,
      ifNoneMatch: ifNoneMatch ?? false,
    }),
  webdavMkcol: (url: string, username: string, password: string) =>
    invoke<{ status: number }>("webdav_mkcol", { url, username, password }),
  webdavUploadBinary: (
    url: string,
    username: string,
    password: string,
    base64: string,
    passphrase?: string,
  ) =>
    invoke<{ status: number }>("webdav_upload_binary", {
      url,
      username,
      password,
      base64,
      passphrase,
    }),
  webdavDownloadBinary: (
    url: string,
    username: string,
    password: string,
    passphrases?: string[],
  ) =>
    invoke<string | null>("webdav_download_binary", {
      url,
      username,
      password,
      passphrases,
    }),
  webdavPropfind: (url: string, username: string, password: string) =>
    invoke<{ status: number; body: string }>("webdav_propfind", { url, username, password }),
  webdavDelete: (url: string, username: string, password: string) =>
    invoke<{ status: number }>("webdav_delete", { url, username, password }),

  graphDeviceStart: (clientId: string) =>
    invoke<GraphDeviceInfo>("graph_device_start", { clientId }),
  graphPollToken: (clientId: string, deviceCode: string) =>
    invoke<GraphTokenResult>("graph_poll_token", { clientId, deviceCode }),
  graphRefresh: (clientId: string, refreshToken: string) =>
    invoke<{
      accessToken?: string | null;
      refreshToken?: string | null;
      expiresIn?: number | null;
    }>("graph_refresh", { clientId, refreshToken }),
  graphListLists: (token: string, nextLink?: string | null) =>
    invoke<GraphPage<GraphListRawLite>>("graph_list_lists", {
      token,
      nextLink: nextLink ?? null,
    }),
  graphListTasks: (token: string, listId: string, nextLink?: string | null) =>
    invoke<GraphPage<Record<string, unknown>>>("graph_list_tasks", {
      token,
      listId,
      nextLink: nextLink ?? null,
    }),

  confirmQuit: () => invoke<void>("confirm_quit"),
  setCloseBehavior: (quitOnClose: boolean) =>
    invoke<void>("set_close_behavior", { quitOnClose }),
  hideMainWindow: () => invoke<void>("hide_main_window"),
  agentStatus: () => invoke<{ enabled: boolean; program: string }>("agent_status"),
  setAgentEnabled: (enabled: boolean) => invoke<void>("agent_set_enabled", { enabled }),
};
