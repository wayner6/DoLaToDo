import type { SyncTransport } from "../store/adapter";
import { t } from "../i18n";
import { createLogger } from "../logging/logger";
import { fingerprint, mergeDB } from "./merge";
import { CURRENT_SCHEMA_VERSION, type DB } from "../domain/model";

const syncLog = createLogger("core.sync");

/** 弱 ETag（W/"..."）在 RFC 9110 If-Match 强比较下会恒返回 412，必须过滤掉 */
export function normalizeStrongEtag(etag?: string | null): string | null {
  if (!etag) return null;
  const trimmed = etag.trim();
  if (!trimmed || trimmed === '""') return null;
  if (/^W\//i.test(trimmed)) {
    syncLog.debug("Ignoring weak ETag for If-Match", { etag: trimmed });
    return null;
  }
  return trimmed;
}

export interface SyncConfig {
  url: string;
  user: string;
  password: string;
  encrypt: boolean;
  passphrase?: string;
}

export interface SyncOutcome {
  db: DB;
  uploaded: boolean;
  message: string;
}

/** 允许用户填目录（自动补文件名）或直接填完整文件地址 */
export function resolveDataUrl(folderOrFile: string): string {
  const trimmed = folderOrFile.trim();
  if (/\.json$/i.test(trimmed)) return trimmed;
  const base = trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
  return `${base}MacroHardTodo/data.json`;
}

/** 测试连接时探测用户填写的目录（或 .json 文件的父目录），避免首次尚未建子目录时坚果云返回 409 */
export function resolveTestUrl(folderOrFile: string): string {
  const trimmed = folderOrFile.trim();
  if (/\.json$/i.test(trimmed)) {
    const slash = trimmed.lastIndexOf("/");
    return slash >= 0 ? trimmed.slice(0, slash + 1) : trimmed;
  }
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
}

async function decodeRemote(
  body: string,
  cfg: SyncConfig,
  transport: SyncTransport,
): Promise<DB> {
  let text = body.trim();
  try {
    return JSON.parse(text) as DB;
  } catch {
    if (!cfg.passphrase) {
      throw new Error(t("sync.errEncryptedNeedsPass"));
    }
    text = await transport.cryptoDecrypt(cfg.passphrase, text);
    try {
      return JSON.parse(text) as DB;
    } catch {
      throw new Error(t("sync.errInvalidDecrypted"));
    }
  }
}

export function validateDB(value: unknown): DB {
  const db = value as DB & { schemaVersion?: unknown };
  if (!db || typeof db !== "object" || !Array.isArray(db.lists) || !Array.isArray(db.tasks)) {
    throw new Error(t("sync.errInvalidFormat"));
  }
  if (
    typeof db.schemaVersion === "number" &&
    db.schemaVersion > CURRENT_SCHEMA_VERSION
  ) {
    throw new Error(
      t("sync.errUnsupportedSchema", {
        version: db.schemaVersion,
        supported: CURRENT_SCHEMA_VERSION,
      }),
    );
  }
  return db as DB;
}

export interface SyncOptions {
  /** 无头客户端（如 agent-bridge）合并时保留远端 settings 与 deviceId */
  preserveRemoteSettings?: boolean;
  /** HTTP 412 冲突最大重试次数（默认 2） */
  maxConflictRetries?: number;
}

export async function doSyncWith(
  local: DB,
  cfg: SyncConfig,
  transport: SyncTransport,
  options?: SyncOptions,
): Promise<SyncOutcome> {
  const url = resolveDataUrl(cfg.url);
  const folderUrl = url.replace(/[^/]+$/, "");
  const baseFolderUrl = resolveTestUrl(cfg.url);

  const dirs =
    baseFolderUrl !== folderUrl
      ? [baseFolderUrl, folderUrl, `${folderUrl}attachments`]
      : [folderUrl, `${folderUrl}attachments`];
  for (const dir of dirs) {
    try {
      await transport.webdavMkcol(dir, cfg.user, cfg.password);
    } catch {
      /* 目录可能已存在或服务器不支持 MKCOL */
    }
  }

  const download = await transport.webdavDownload(url, cfg.user, cfg.password);

  let remote: DB | null = null;
  if (download?.body) {
    remote = validateDB(await decodeRemote(download.body, cfg, transport));
  }

  const applyMerge = (current: DB, incoming: DB): DB => {
    const next = mergeDB(current, incoming).db;
    if (options?.preserveRemoteSettings) {
      return {
        ...next,
        deviceId: incoming.deviceId || next.deviceId,
        settings: incoming.settings ?? next.settings,
      };
    }
    return next;
  };

  let merged = remote ? applyMerge(local, remote) : local;
  const remoteFingerprint = remote ? fingerprint(remote) : "";

  const needsUpload = !remote || fingerprint(merged) !== remoteFingerprint;
  if (!needsUpload) {
    return {
      db: merged,
      uploaded: false,
      message: remote ? t("sync.upToDate") : t("sync.uploaded"),
    };
  }

  const upload = async (
    ifMatch: string | null | undefined,
    ifNoneMatch = false,
  ) => {
    const payload = JSON.stringify(merged);
    const body = cfg.encrypt
      ? await transport.cryptoEncrypt(cfg.passphrase ?? "", payload)
      : payload;
    const strongIfMatch = ifNoneMatch ? undefined : normalizeStrongEtag(ifMatch);
    return ifNoneMatch
      ? transport.webdavUpload(url, cfg.user, cfg.password, body, undefined, true)
      : transport.webdavUpload(url, cfg.user, cfg.password, body, strongIfMatch);
  };

  let etag = download?.etag;
  let initialIfNoneMatch = !remote;
  let result = await upload(etag, initialIfNoneMatch);
  if (initialIfNoneMatch && result.unsupportedPrecondition) {
    syncLog.warn(
      "WebDAV server rejected If-None-Match: *; falling back to unconditional upload",
      { status: result.status },
    );
    initialIfNoneMatch = false;
    result = await upload(undefined, false);
  }
  const maxRetries = Math.max(1, options?.maxConflictRetries ?? 1);
  let attempt = 0;
  while (result.precondition && attempt < maxRetries) {
    attempt += 1;
    const again = await transport.webdavDownload(url, cfg.user, cfg.password);
    if (again?.body) {
      const latest = validateDB(await decodeRemote(again.body, cfg, transport));
      merged = applyMerge(merged, latest);
    }
    etag = again?.etag;
    result = await upload(etag, false);
  }
  if (result.precondition) {
    throw new Error(t("sync.errConflict"));
  }

  return {
    db: merged,
    uploaded: true,
    message: remote ? t("sync.mergedAndUploaded") : t("sync.createdAndUploaded"),
  };
}
