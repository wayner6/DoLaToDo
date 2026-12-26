import type { Attachment, DB, Settings } from "../domain/model";

/** 统一的用户交互反馈事件（供各平台触发分级触觉震动或扩展动效） */
export type FeedbackEvent =
  | "task-complete"
  | "task-uncomplete"
  | "step-complete"
  | "step-uncomplete"
  | "task-star"
  | "task-unstar"
  | "task-myday-add"
  | "task-myday-remove";

export type LoadStatus = "ok" | "not_found" | "corrupt";

export interface LoadResult {
  db: DB | null;
  path: string;
  warning?: string | null;
  status?: LoadStatus;
  corruptPath?: string | null;
}

export interface WebdavDownloadResult {
  body: string;
  etag?: string | null;
  /** 带 If-None-Match 请求且远端未变（HTTP 304），此时 body 为空 */
  notModified?: boolean;
}

export interface WebdavUploadResult {
  status: number;
  precondition: boolean;
  /** 服务器不支持 If-None-Match 等条件头（返回 400/405/501），调用方可回退无条件上传 */
  unsupportedPrecondition?: boolean;
  etag?: string | null;
}

export interface WebdavTestResult {
  status: number;
  server?: string;
}

export interface SyncTransport {
  cryptoEncrypt(passphrase: string, plaintext: string): Promise<string>;
  cryptoDecrypt(passphrase: string, payload: string): Promise<string>;
  webdavTest(url: string, username: string, password: string): Promise<WebdavTestResult>;
  webdavDownload(
    url: string,
    username: string,
    password: string,
    ifNoneMatch?: string | null,
  ): Promise<WebdavDownloadResult | null>;
  webdavUpload(
    url: string,
    username: string,
    password: string,
    body: string,
    ifMatch?: string | null,
    ifNoneMatch?: boolean,
  ): Promise<WebdavUploadResult>;
  webdavMkcol(url: string, username: string, password: string): Promise<{ status: number }>;
  /** 传入 passphrase 时上传 MHT1 密文（原始字节，不再做 Base64） */
  webdavUploadBinary(
    url: string,
    username: string,
    password: string,
    base64: string,
    passphrase?: string,
  ): Promise<{ status: number }>;
  /** 传入口令时，MHT1 密文依次尝试解密，全部失败则抛错；明文文件原样返回 */
  webdavDownloadBinary(
    url: string,
    username: string,
    password: string,
    passphrases?: string[],
  ): Promise<string | null>;
}

export interface PlatformAdapter extends SyncTransport {
  /** 列目录（Depth: 1），返回原始 multistatus XML；未提供时不能清理远端附件 */
  webdavPropfind?(
    url: string,
    username: string,
    password: string,
  ): Promise<{ status: number; body: string }>;
  webdavDelete?(url: string, username: string, password: string): Promise<{ status: number }>;

  loadDb(): Promise<LoadResult>;
  saveDb(db: DB): Promise<void>;
  exportData(path: string, content: string): Promise<void>;
  importData(path: string): Promise<string>;

  attachmentAdd(srcPath: string): Promise<Attachment>;
  attachmentRead(relPath: string): Promise<string>;
  attachmentSave(relPath: string, base64: string): Promise<void>;
  attachmentExists(relPath: string): Promise<boolean>;
  attachmentDelete(relPath: string): Promise<void>;
  /** 列出本机附件目录里的全部文件（relPath）；未提供时不做孤立附件清理 */
  attachmentList?(): Promise<string[]>;
  attachmentReveal(relPath: string): Promise<void>;

  secretSet(key: string, value: string): Promise<void>;
  secretGet(key: string): Promise<string | null>;
  secretDelete(key: string): Promise<void>;

  /** 轻量本地键值存储（设备 ID、已上传附件索引等非敏感状态） */
  kvGet(key: string): Promise<string | null> | string | null;
  kvSet(key: string, value: string): Promise<void> | void;

  /** 可选同步读取初始设备 ID，避免首帧渲染生成临时 ID */
  kvGetSync?(key: string): string | null;

  /** 完成主任务提示音（仅在 settings.playCompletionSound 开启且未完成→已完成时触发） */
  playCompletionSound?(): void;

  /** 完成子步骤轻提示音（仅在 settings.playCompletionSound 开启且未完成→已完成时触发） */
  playStepCompletionSound?(): void;

  /** 交互反馈钩子（与提示音解耦，移动端用于分级 Haptics 触觉反馈） */
  onFeedback?(event: FeedbackEvent, settings: Settings): void;

  /** DB 落盘后的扩展钩子（例如移动端刷新桌面小组件快照与本地通知调度） */
  onDbSaved?(db: DB): Promise<void> | void;
}
