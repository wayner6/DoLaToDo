import type { SyncTransport } from "../store/adapter";
import { t } from "../i18n";
import { createLogger, formatLogError } from "../logging/logger";
import { MHT1_MAGIC } from "./cryptoSpec";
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

/** 本机加密设置与远端数据对不上，需要用户处理；此时不会写远端 */
export type EncryptionIssue = "remote_encrypted" | "remote_plain" | "wrong_passphrase";

export class SyncEncryptionError extends Error {
  constructor(readonly issue: EncryptionIssue) {
    super(
      t(
        issue === "remote_encrypted"
          ? "sync.issueRemoteEncrypted"
          : issue === "remote_plain"
            ? "sync.issueRemotePlain"
            : "sync.issueWrongPassphrase",
      ),
    );
    this.name = "SyncEncryptionError";
  }
}

/** 密文是 Base64("MHT1" + ...)，解码开头几个字节核对魔数 */
function isMht1Payload(text: string): boolean {
  if (!/^[A-Za-z0-9+/\s]+=*\s*$/.test(text)) return false;
  try {
    return atob(text.slice(0, 8)).startsWith(MHT1_MAGIC);
  } catch {
    return false;
  }
}

async function decodeRemote(
  body: string,
  cfg: SyncConfig,
  transport: SyncTransport,
  change?: EncryptionChange,
): Promise<DB> {
  const text = body.trim();
  let plain: unknown;
  try {
    plain = JSON.parse(text);
  } catch {
    // 既不是明文也不是本应用的密文：当作损坏处理，绝不覆盖远端
    if (!isMht1Payload(text)) throw new Error(t("sync.errCorruptRemote"));
    if (!cfg.encrypt && !change) throw new SyncEncryptionError("remote_encrypted");
    const candidates = [change?.oldPassphrase, cfg.passphrase].filter(
      (p, index, all): p is string => Boolean(p) && all.indexOf(p) === index,
    );
    for (const passphrase of candidates) {
      let decrypted: string;
      try {
        decrypted = await transport.cryptoDecrypt(passphrase, text);
      } catch (err) {
        syncLog.debug("Decrypt attempt failed", { error: formatLogError(err) });
        continue;
      }
      try {
        return JSON.parse(decrypted) as DB;
      } catch {
        throw new Error(t("sync.errInvalidDecrypted"));
      }
    }
    throw new SyncEncryptionError("wrong_passphrase");
  }
  if (cfg.encrypt && !change) throw new SyncEncryptionError("remote_plain");
  return plain as DB;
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

/** 改变远端加密方式（开启、关闭、换口令）：cfg 是目标状态，这里给出当前远端可能用的口令 */
export interface EncryptionChange {
  oldPassphrase?: string;
}

export interface SyncOptions {
  /** 指定后，即使内容没有变化也按 cfg 重新上传 */
  changeEncryption?: EncryptionChange;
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
    remote = validateDB(await decodeRemote(download.body, cfg, transport, options?.changeEncryption));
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

  const needsUpload =
    !remote ||
    Boolean(options?.changeEncryption) ||
    fingerprint(merged) !== remoteFingerprint;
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
      const latest = validateDB(await decodeRemote(again.body, cfg, transport, options?.changeEncryption));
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
