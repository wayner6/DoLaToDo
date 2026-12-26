import type { PlatformAdapter } from "../store/adapter";
import type { DB } from "../domain/model";
import { ORPHAN_ATTACHMENT_GRACE_MS, referencedAttachments } from "../domain/attachments";
import { t } from "../i18n";
import { createLogger, formatLogError } from "../logging/logger";
import { MHT1_MAGIC } from "./cryptoSpec";
import { httpStatusOf } from "./syncClient";

const log = createLogger("core.attachments");

/** 已上传附件的索引：明文以目录地址为键，密文加 enc: 前缀 */
const UPLOADED_KEY = "mht-uploaded-attachments";
/** 正在按新的加密方式重新上传附件的目录地址；完成后清空 */
const RECRYPT_KEY = "mht-recrypt-base";
/** 重新上传完成前，个别附件还是用旧口令加密的 */
const PREVIOUS_PASSPHRASES = "sync-passphrase-previous";
const MAX_CONSECUTIVE_FAILURES = 3;

export interface AttachmentRemote {
  /** data.json 所在目录，以 / 结尾 */
  base: string;
  user: string;
  password: string;
  encrypt: boolean;
  passphrase: string;
}

export interface RemoteFile {
  name: string;
  size: number;
  modified: number;
}

type UploadedIndex = Record<string, string[]>;
type Kv = { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> };

const indexKey = (base: string, encrypt: boolean) => (encrypt ? `enc:${base}` : base);

/** 附件密文是未编码的 "MHT1" + ...，这里收到的是它的 Base64 */
export function isEncryptedAttachment(base64: string): boolean {
  try {
    return atob(base64.slice(0, 8)).startsWith(MHT1_MAGIC);
  } catch {
    return false;
  }
}

export function createAttachmentSync(adapter: PlatformAdapter, kv: Kv) {
  const readIndex = async (): Promise<UploadedIndex> => {
    try {
      const parsed = JSON.parse((await kv.get(UPLOADED_KEY)) || "{}") as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as UploadedIndex)
        : {};
    } catch {
      // 索引损坏时全部重新上传
      return {};
    }
  };
  const writeIndex = (index: UploadedIndex) => kv.set(UPLOADED_KEY, JSON.stringify(index));

  const previousPassphrases = async (): Promise<string[]> => {
    try {
      const parsed = JSON.parse((await adapter.secretGet(PREVIOUS_PASSPHRASES)) || "[]") as unknown;
      return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
    } catch {
      return [];
    }
  };

  const download = async (remote: AttachmentRemote, relPath: string): Promise<string | null> => {
    const passphrases = [
      ...(remote.encrypt && remote.passphrase ? [remote.passphrase] : []),
      ...(await previousPassphrases()),
    ];
    const base64 = await adapter.webdavDownloadBinary(
      remote.base + relPath,
      remote.user,
      remote.password,
      passphrases,
    );
    if (base64 && !passphrases.length && isEncryptedAttachment(base64)) {
      throw new Error(t("sync.issueRemoteEncrypted"));
    }
    return base64;
  };

  const upload = async (remote: AttachmentRemote, relPath: string, base64: string) => {
    const put = () =>
      adapter.webdavUploadBinary(
        remote.base + relPath,
        remote.user,
        remote.password,
        base64,
        remote.encrypt ? remote.passphrase : undefined,
      );
    const result = await put().catch(async (err) => {
      const status = httpStatusOf(err);
      if (status !== 404 && status !== 409) throw err;
      await adapter.webdavMkcol(`${remote.base}attachments`, remote.user, remote.password);
      return put();
    });
    if (result.status < 200 || result.status >= 300) {
      throw new Error(t("sync.errAttachmentUpload", { status: result.status }));
    }
  };

  return {
    download,

    /** 远端 data.json 已换成新的加密方式：所有附件都要按新方式重传。须在保存新口令之前调用 */
    beginReencrypt: async (base: string, oldPassphrase: string, newPassphrase: string) => {
      const previous = [oldPassphrase, ...(await previousPassphrases())].filter(
        (p, i, all) => p && p !== newPassphrase && all.indexOf(p) === i,
      );
      if (previous.length) {
        await adapter.secretSet(PREVIOUS_PASSPHRASES, JSON.stringify(previous));
      }
      const index = await readIndex();
      delete index[indexKey(base, false)];
      delete index[indexKey(base, true)];
      await writeIndex(index);
      await kv.set(RECRYPT_KEY, base);
    },

    /** 其他设备已经改了加密方式，附件由那台设备重传，本机沿用索引 */
    adoptEncryption: async (base: string, encrypt: boolean) => {
      const index = await readIndex();
      const from = indexKey(base, !encrypt);
      if (!index[from]) return;
      index[indexKey(base, encrypt)] = index[from];
      delete index[from];
      await writeIndex(index);
    },

    /** 远端目录是新建的，之前的上传记录作废 */
    forgetUploads: async (base: string) => {
      const index = await readIndex();
      delete index[indexKey(base, false)];
      delete index[indexKey(base, true)];
      await writeIndex(index);
    },

    /** 上传本机有而远端没有的附件；返回没有传成的数量 */
    push: async (remote: AttachmentRemote, db: DB): Promise<number> => {
      const referenced = referencedAttachments(db);
      const key = indexKey(remote.base, remote.encrypt);
      const index = await readIndex();
      // 不再引用的移出索引：远端文件可能已被清理，任务恢复后要重新上传
      const known = new Set((index[key] ?? []).filter((relPath) => referenced.has(relPath)));
      const save = () => {
        index[key] = [...known];
        return writeIndex(index);
      };
      if (known.size !== (index[key] ?? []).length) await save();

      const reencrypting = (await kv.get(RECRYPT_KEY)) === remote.base;
      const todo: { relPath: string; local: boolean }[] = [];
      for (const relPath of referenced) {
        if (known.has(relPath)) continue;
        const local = await adapter.attachmentExists(relPath);
        if (local || reencrypting) todo.push({ relPath, local });
      }

      let failed = 0;
      let consecutive = 0;
      for (const [i, { relPath, local }] of todo.entries()) {
        try {
          const base64 = local
            ? await adapter.attachmentRead(relPath)
            : await download(remote, relPath);
          // 远端也没有：等有这个文件的设备上传
          if (base64 !== null) {
            await upload(remote, relPath, base64);
            known.add(relPath);
            await save();
          }
          consecutive = 0;
        } catch (err) {
          log.warn("Attachment upload failed; will retry on next sync", {
            relPath,
            error: formatLogError(err),
          });
          failed += 1;
          consecutive += 1;
          if (consecutive >= MAX_CONSECUTIVE_FAILURES) {
            failed += todo.length - i - 1;
            break;
          }
        }
      }
      if (reencrypting && !failed) {
        await kv.set(RECRYPT_KEY, "");
        await adapter.secretDelete(PREVIOUS_PASSPHRASES);
      }
      return failed;
    },

    /** 远端没有任何任务引用、且超过宽限期的附件 */
    listUnused: async (
      remote: AttachmentRemote,
      db: DB,
      now: number,
    ): Promise<{ relPath: string; size: number }[]> => {
      const res = await adapter.webdavPropfind?.(
        `${remote.base}attachments/`,
        remote.user,
        remote.password,
      );
      if (res?.status === 404) return [];
      if (res?.status === 401 || res?.status === 403) {
        throw new Error(t("sync.testForbidden"));
      }
      if (res?.status !== 207) throw new Error(t("sync.cleanUnsupported"));
      const referenced = remotePaths(db);
      return parseWebdavListing(res.body)
        .filter((file) => OWN_ATTACHMENT_NAME.test(file.name))
        .filter((file) => now - file.modified > ORPHAN_ATTACHMENT_GRACE_MS)
        .map((file) => ({ relPath: `attachments/${file.name}`, size: file.size }))
        .filter((file) => !referenced.has(file.relPath));
    },

    /** 返回实际删除的数量；getDb 在每次删除前重新读取，避免删掉刚恢复的 */
    deleteUnused: async (
      remote: AttachmentRemote,
      relPaths: string[],
      getDb: () => DB,
    ): Promise<number> => {
      let deleted = 0;
      for (const relPath of relPaths) {
        if (remotePaths(getDb()).has(relPath)) continue;
        try {
          const res = await adapter.webdavDelete!(
            remote.base + relPath,
            remote.user,
            remote.password,
          );
          if (res.status !== 404 && (res.status < 200 || res.status >= 300)) {
            throw new Error(`HTTP ${res.status}`);
          }
          deleted += 1;
          log.info("Removed unused remote attachment", { relPath });
        } catch (err) {
          log.warn("Failed to remove remote attachment", { relPath, error: formatLogError(err) });
        }
      }
      return deleted;
    },
  };
}

/** 本应用生成的附件文件名（桌面端 UUID，手机端 att_ 开头）；其他文件一律不碰 */
const OWN_ATTACHMENT_NAME =
  /^(att_[a-z0-9-]+|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})(\.[A-Za-z0-9]{1,16})?$/;

/** 扩展名里有 # 或 ? 时，请求地址在那里截断，远端文件名也就短一截 */
function remotePaths(db: DB): Set<string> {
  return new Set([...referencedAttachments(db)].map((p) => p.split(/[?#]/)[0]));
}

const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** 解析 PROPFIND 的 multistatus 响应；React Native 没有 DOMParser，且只需要三个字段 */
export function parseWebdavListing(xml: string): RemoteFile[] {
  const files: RemoteFile[] = [];
  const tag = (block: string, name: string) =>
    new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([^<]*)<`, "i").exec(block)?.[1].trim();
  for (const [block] of xml.matchAll(
    /<(?:[\w-]+:)?response(?:\s[^>]*)?>[\s\S]*?<\/(?:[\w-]+:)?response>/gi,
  )) {
    if (/<(?:[\w-]+:)?collection[\s/>]/i.test(block)) continue;
    const modified = Date.parse(tag(block, "getlastmodified") ?? "");
    let name: string;
    try {
      name = decodeURIComponent(decodeXml(tag(block, "href") ?? "")).split("/").pop() ?? "";
    } catch {
      continue;
    }
    if (!name || !Number.isFinite(modified)) continue;
    files.push({ name, size: Number(tag(block, "getcontentlength")) || 0, modified });
  }
  return files;
}
