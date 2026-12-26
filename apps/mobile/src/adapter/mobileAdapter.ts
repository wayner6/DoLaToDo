import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { NativeModules, Platform } from "react-native";
import {
  buildMyDayWidgetSnapshot,
  createLogger,
  formatLogError,
  t,
  todayISO,
  uid,
  type Attachment,
  type DB,
  type PlatformAdapter,
} from "@dolatodo/core";
import { mobileCryptoDecrypt, mobileCryptoEncrypt } from "./mobileCrypto";
import { scheduleNotificationSync } from "../notifications/scheduler";
import {
  playMobileCompletionSound,
  playMobileStepSound,
  triggerMobileFeedback,
} from "../utils/feedback";
import {
  mobileWebdavDownload,
  mobileWebdavDelete,
  mobileWebdavDownloadBinary,
  mobileWebdavPropfind,
  mobileWebdavMkcol,
  mobileWebdavTest,
  mobileWebdavUpload,
  mobileWebdavUploadBinary,
} from "./mobileWebdav";

const ROOT_DIR = `${FileSystem.documentDirectory ?? ""}dolatodo/`;
const DB_PATH = `${ROOT_DIR}todo-data.json`;
const KV_PATH = `${ROOT_DIR}kv.json`;
const BACKUPS_DIR = `${ROOT_DIR}backups/`;
const ATTACHMENTS_DIR = `${ROOT_DIR}attachments/`;
const WIDGET_SNAPSHOT_PATH = `${ROOT_DIR}widget-snapshot.json`;

/** 通知 Android 桌面小组件刷新（原生模块未接入时静默降级） */
function refreshHomeWidgets() {
  if (Platform.OS !== "android") return;
  try {
    const bridge = NativeModules.TodoWidgetBridge as
      | { refresh?: () => void }
      | undefined;
    bridge?.refresh?.();
  } catch (err) {
    createLogger("mobile.widget").warn("Widget refresh failed", {
      error: formatLogError(err),
    });
  }
}

let kvCache: Record<string, string> | null = null;
let dirsEnsured = false;
let saveDbChain: Promise<void> = Promise.resolve();
let kvWriteChain: Promise<void> = Promise.resolve();
let widgetWriteChain: Promise<void> = Promise.resolve();
const MAX_MOBILE_BACKUPS = 14;

async function writeAtomicFile(targetPath: string, content: string): Promise<void> {
  const tmpPath = `${targetPath}.${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  await FileSystem.writeAsStringAsync(tmpPath, content);
  try {
    await FileSystem.moveAsync({ from: tmpPath, to: targetPath });
  } catch (err) {
    await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(() => {});
    throw err;
  }
}

async function pruneMobileBackups(): Promise<void> {
  try {
    const names = await FileSystem.readDirectoryAsync(BACKUPS_DIR);
    const backups = names
      .filter((n) => /^todo-\d{4}-\d{2}-\d{2}\.json$/.test(n))
      .sort();
    if (backups.length > MAX_MOBILE_BACKUPS) {
      const obsolete = backups.slice(0, backups.length - MAX_MOBILE_BACKUPS);
      await Promise.all(
        obsolete.map((name) =>
          FileSystem.deleteAsync(`${BACKUPS_DIR}${name}`, { idempotent: true }),
        ),
      );
    }
  } catch (err) {
    createLogger("mobile.storage").warn("Prune mobile backups failed", {
      error: formatLogError(err),
    });
  }
}
let lastBackupDate: string | null = null;

async function ensureDirs(): Promise<void> {
  if (dirsEnsured) return;
  for (const dir of [ROOT_DIR, BACKUPS_DIR, ATTACHMENTS_DIR]) {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
  }
  dirsEnsured = true;
}

async function readKvStore(): Promise<Record<string, string>> {
  if (kvCache) return kvCache;
  try {
    const info = await FileSystem.getInfoAsync(KV_PATH);
    if (info.exists) {
      const text = await FileSystem.readAsStringAsync(KV_PATH);
      kvCache = JSON.parse(text) as Record<string, string>;
      return kvCache;
    }
  } catch (err) {
    createLogger("mobile.storage").warn("Failed to read KV store; falling back to empty map", {
      error: formatLogError(err),
    });
  }
  kvCache = {};
  return kvCache;
}

export function resolveAttachmentUri(relPath: string): string {
  if (relPath.includes("..") || !relPath.startsWith("attachments/")) {
    throw new Error(t("desktop.invalidAttachmentPath"));
  }
  return `${ROOT_DIR}${relPath}`;
}

function safeAttachmentUri(relPath: string): string {
  return resolveAttachmentUri(relPath);
}

function guessMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "heic":
    case "heif":
      return "image/heic";
    case "pdf":
      return "application/pdf";
    case "txt":
    case "md":
      return "text/plain";
    case "doc":
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "xls":
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "ppt":
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case "zip":
      return "application/zip";
    default:
      return "application/octet-stream";
  }
}

const pendingAttachmentMeta = new Map<
  string,
  { name?: string; mime?: string }
>();

export function setPendingAttachmentMeta(
  uri: string,
  name?: string | null,
  mime?: string | null,
): void {
  const cleanName = name?.trim();
  const cleanMime = mime?.trim();
  if (cleanName || cleanMime) {
    pendingAttachmentMeta.set(uri, {
      name: cleanName || undefined,
      mime: cleanMime || undefined,
    });
  }
}

export async function listMobileBackups(): Promise<string[]> {
  await ensureDirs();
  try {
    const names = await FileSystem.readDirectoryAsync(BACKUPS_DIR);
    return names.filter((n) => n.endsWith(".json")).sort().reverse();
  } catch {
    return [];
  }
}

export interface MobileBackupInfo {
  name: string;
  /** 每日备份的日期；恢复前另存的快照没有 */
  date?: string;
  size: number;
  modifiedAt?: number;
}

/** 每日备份（新的在前），随后是恢复前另存的快照 */
export async function describeMobileBackups(): Promise<MobileBackupInfo[]> {
  const names = await listMobileBackups();
  return Promise.all(
    names.map(async (name) => {
      const info = await FileSystem.getInfoAsync(`${BACKUPS_DIR}${name}`);
      return {
        name,
        date: /^todo-(\d{4}-\d{2}-\d{2})\.json$/.exec(name)?.[1],
        size: info.exists ? info.size : 0,
        modifiedAt: info.exists ? info.modificationTime * 1000 : undefined,
      };
    }),
  );
}

export async function readMobileBackup(name: string): Promise<string> {
  if (!name || !name.endsWith(".json") || name.includes("/") || name.includes("..")) {
    throw new Error("Invalid backup name");
  }
  return FileSystem.readAsStringAsync(`${BACKUPS_DIR}${name}`);
}

/** 恢复前把原始 todo-data.json 另存到 backups/pre-restore-raw-*.json（不计入每日清理），另存失败直接抛错中止恢复 */
export async function backupRawMobileDbFile(): Promise<string | null> {
  await ensureDirs();
  const info = await FileSystem.getInfoAsync(DB_PATH);
  if (!info.exists) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `pre-restore-raw-${stamp}.json`;
  const target = `${BACKUPS_DIR}${fileName}`;
  await FileSystem.copyAsync({ from: DB_PATH, to: target });
  return fileName;
}

export const mobileAdapter: PlatformAdapter = {
  loadDb: async () => {
    await ensureDirs();
    const info = await FileSystem.getInfoAsync(DB_PATH);
    if (!info.exists) {
      return { db: null, path: DB_PATH, warning: null, status: "not_found" };
    }
    const text = await FileSystem.readAsStringAsync(DB_PATH);
    try {
      const parsed: unknown = JSON.parse(text);
      const isValidShape =
        Boolean(parsed) &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Array.isArray((parsed as Record<string, unknown>).lists) &&
        Array.isArray((parsed as Record<string, unknown>).tasks);
      if (!isValidShape) {
        throw new Error("Invalid DB shape: missing lists/tasks arrays");
      }
      return {
        db: parsed as DB,
        path: DB_PATH,
        warning: null,
        status: "ok",
      };
    } catch (err) {
      const log = createLogger("mobile.storage");
      const corruptPath = `${ROOT_DIR}todo-data.corrupt-${Date.now()}.json`;
      log.error("Failed to parse mobile todo-data.json", {
        error: formatLogError(err),
        corruptPath,
      });
      await FileSystem.copyAsync({ from: DB_PATH, to: corruptPath }).catch(
        (copyErr) => {
          log.warn("Failed to back up corrupt todo-data.json", {
            error: formatLogError(copyErr),
          });
        },
      );
      return {
        db: null,
        path: DB_PATH,
        warning: t("storage.corruptWarning", { err: String(err) }),
        status: "corrupt",
        corruptPath,
      };
    }
  },

  saveDb: (db) => {
    const run = async () => {
      await ensureDirs();
      const today = todayISO();
      if (lastBackupDate !== today) {
        const backupTarget = `${BACKUPS_DIR}todo-${today}.json`;
        const [dbInfo, backupInfo] = await Promise.all([
          FileSystem.getInfoAsync(DB_PATH),
          FileSystem.getInfoAsync(backupTarget),
        ]);
        if (dbInfo.exists && !backupInfo.exists) {
          await FileSystem.copyAsync({ from: DB_PATH, to: backupTarget })
            .then(() => pruneMobileBackups())
            .catch((backupErr) => {
              createLogger("mobile.storage").warn("Daily backup copy failed", {
                error: formatLogError(backupErr),
              });
            });
        }
        if (dbInfo.exists || backupInfo.exists) {
          lastBackupDate = today;
        }
      }
      await writeAtomicFile(DB_PATH, JSON.stringify(db));
    };
    const next = saveDbChain.then(run, run);
    saveDbChain = next.catch(() => {});
    return next;
  },

  exportData: async (path, content) => {
    await FileSystem.writeAsStringAsync(path, content);
  },

  importData: async (path) => FileSystem.readAsStringAsync(path),

  attachmentAdd: async (srcPath): Promise<Attachment> => {
    await ensureDirs();
    const meta = pendingAttachmentMeta.get(srcPath);
    pendingAttachmentMeta.delete(srcPath);

    const rawSegment = srcPath.split("?")[0].split("/").pop() || "file";
    let decoded = rawSegment;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      /* keep raw */
    }
    const name = meta?.name || decoded || "file";
    const extMatch = /\.([a-zA-Z0-9]{1,10})$/.exec(name);
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : "";
    const id = uid("att");
    const relPath = `attachments/${id}${ext}`;
    const dest = safeAttachmentUri(relPath);
    await FileSystem.copyAsync({ from: srcPath, to: dest });
    const stat = await FileSystem.getInfoAsync(dest);
    return {
      id,
      name,
      size: stat.exists && "size" in stat ? (stat.size ?? 0) : 0,
      mime: meta?.mime || guessMime(name),
      relPath,
      updatedAt: Date.now(),
    };
  },

  attachmentRead: async (relPath) =>
    FileSystem.readAsStringAsync(safeAttachmentUri(relPath), {
      encoding: FileSystem.EncodingType.Base64,
    }),

  attachmentSave: async (relPath, base64) => {
    await ensureDirs();
    await FileSystem.writeAsStringAsync(safeAttachmentUri(relPath), base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  },

  attachmentExists: async (relPath) => {
    const info = await FileSystem.getInfoAsync(safeAttachmentUri(relPath));
    return info.exists;
  },

  attachmentDelete: async (relPath) => {
    const uri = safeAttachmentUri(relPath);
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists) await FileSystem.deleteAsync(uri, { idempotent: true });
  },

  attachmentList: async () => {
    await ensureDirs();
    const names = await FileSystem.readDirectoryAsync(ATTACHMENTS_DIR);
    return names.map((name) => `attachments/${name}`);
  },

  attachmentReveal: async (relPath) => {
    const uri = safeAttachmentUri(relPath);
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) {
      throw new Error(t("desktop.attachmentMissing"));
    }
    if (!(await Sharing.isAvailableAsync())) {
      throw new Error(t("desktop.sharingUnavailable"));
    }
    await Sharing.shareAsync(uri, {
      mimeType: guessMime(relPath),
      dialogTitle: t("desktop.shareDialogTitle"),
    });
  },

  secretSet: (key, value) => SecureStore.setItemAsync(key, value),
  secretGet: (key) => SecureStore.getItemAsync(key),
  secretDelete: (key) => SecureStore.deleteItemAsync(key),

  cryptoEncrypt: (passphrase, plaintext) => mobileCryptoEncrypt(passphrase, plaintext),
  cryptoDecrypt: (passphrase, payload) => mobileCryptoDecrypt(passphrase, payload),

  webdavTest: mobileWebdavTest,
  webdavDownload: mobileWebdavDownload,
  webdavUpload: mobileWebdavUpload,
  webdavMkcol: mobileWebdavMkcol,
  webdavUploadBinary: mobileWebdavUploadBinary,
  webdavDownloadBinary: mobileWebdavDownloadBinary,
  webdavPropfind: mobileWebdavPropfind,
  webdavDelete: mobileWebdavDelete,

  kvGet: async (key) => {
    const kv = await readKvStore();
    return kv[key] ?? null;
  },
  kvSet: (key, value) => {
    const run = async () => {
      await ensureDirs();
      const kv = await readKvStore();
      kv[key] = value;
      await writeAtomicFile(KV_PATH, JSON.stringify(kv));
    };
    const next = kvWriteChain.then(run, run);
    kvWriteChain = next.catch(() => {});
    return next;
  },

  playCompletionSound: () => playMobileCompletionSound(),
  playStepCompletionSound: () => playMobileStepSound(),
  onFeedback: (event, settings) => triggerMobileFeedback(event, settings),

  onDbSaved: (db) => {
    scheduleNotificationSync(db);
    const snapshot = buildMyDayWidgetSnapshot(db);
    const run = async () => {
      await ensureDirs();
      await writeAtomicFile(WIDGET_SNAPSHOT_PATH, JSON.stringify(snapshot));
      refreshHomeWidgets();
    };
    const next = widgetWriteChain.then(run, run);
    widgetWriteChain = next.catch(() => {});
    return next;
    // iOS WidgetKit 需在 macOS 工程中通过 App Group 读取同一份快照
  },
};
