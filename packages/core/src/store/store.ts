import { create } from "zustand";
import type { PlatformAdapter, SyncTransport } from "./adapter";
import {
  isValidLanguageSetting,
  resolveLocale,
  setActiveLocale,
  t,
} from "../i18n";
import { createLogger, formatLogError } from "../logging/logger";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_LIST_ID,
  DEFAULT_SETTINGS,
  SHARED_PROFILE_KEY,
  activeGroups,
  activeLists,
  activeTasks,
  createDB,
  createGroup,
  createStep,
  createTask,
  displayListName,
  ensureDefaultList,
  isValidAppBadgeMode,
  isValidMyDayRolloverMode,
  isExpiredTrash,
  isValidWeekStartsOn,
  newDeviceId,
  normalizeDesktopWidgetSettings,
  nowMs,
  preserveUnknownTopLevelFields,
  repairOrphans,
  resolveProfile,
  scrubPurgedTask,
  uid,
  type DB,
  type ListTheme,
  type RecurrenceRule,
  type Settings,
  type SharedProfile,
  type SortKey,
  type Step,
  type Task,
  type TaskKind,
  type TaskPriority,
  type TaskReminder,
  type TaskTimeblock,
} from "../domain/model";
import {
  planAttachmentCleanup,
  referencedAttachments,
} from "../domain/attachments";
import { completeTaskInDb } from "../domain/completion";
import { planCsvImport, tasksToCsv } from "../domain/csv";
import { anchorAfterDateChange } from "../domain/recurrence";
import {
  isEventTask,
  isValidHHmm,
  isValidISODate,
  normalizeTaskSchedule,
  resolveTaskKind,
  sanitizeTaskReminders,
  sanitizeTaskTimeblock,
} from "../domain/schedule";
import { applyUndo, captureUndo, type UndoPatch } from "../domain/undo";
import { createAttachmentSync, type AttachmentRemote } from "../sync/attachmentSync";
import { mergeDB } from "../sync/merge";
import {
  SyncEncryptionError,
  doSyncWith,
  httpStatusOf,
  resolveDataUrl,
  validateDB,
  type EncryptionIssue,
  type RemoteState,
  type SyncConfig,
  type SyncOptions,
} from "../sync/syncClient";
import {
  defaultCollapsedSections,
  eligibleMyDayRolloverTasks,
  type View,
} from "../domain/views";
import { dateToISO, todayISO, yesterdayISO } from "../domain/dates";

const LS_KEY = "dolatodo-db";
const DEVICE_KEY = "mht-device-id";
const ORPHANS_KEY = "mht-orphan-attachments";
const ATTACHMENT_SCAN_INTERVAL = 24 * 3600_000;

export type DialogKind = "sync" | "migration" | "agent" | null;

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  /** 与删除无关的确认（恢复、导入）不受「删除前确认」设置影响 */
  always?: boolean;
  /** 第二个可选操作，例如「全部导入」 */
  secondary?: { label: string; onClick: () => void };
  onConfirm: () => void;
}

export interface SyncStatus {
  running: boolean;
  message: string | null;
  error: string | null;
  /** 本机加密设置与远端不一致，需要用户在同步设置里处理 */
  encryptionIssue?: EncryptionIssue;
  /** auth：账号或权限被拒绝，不再自动重试；network：没有连上服务器 */
  failure?: "auth" | "network" | "other";
}

/** 编辑后等这么久再同步；连续编辑时最多攒到 AUTO_SYNC_MAX_WAIT_MS */
export const AUTO_SYNC_DEBOUNCE_MS = 5_000;
export const AUTO_SYNC_MAX_WAIT_MS = 30_000;
const AUTO_SYNC_RETRY_BASE_MS = 30_000;
const AUTO_SYNC_RETRY_MAX_MS = 30 * 60_000;

export type UndoLabel =
  | "undo.completed"
  | "undo.reopened"
  | "undo.deleted"
  | "undo.moved"
  | "undo.starred"
  | "undo.rescheduled"
  | "undo.listDeleted"
  | "undo.groupDeleted";

/** 操作后短暂显示的提示；undone 表示这次显示的是撤销结果 */
export interface UndoNotice {
  id: number;
  label: UndoLabel;
  count: number;
  undone: boolean;
}

export const UNDO_NOTICE_MS = 6_000;
const UNDO_LIMIT = 20;
const SCHEDULE_FIELDS = ["startDate", "startTime", "dueDate", "dueTime", "isAllDay", "timeblock"];

export interface LoadErrorState {
  kind: "read_error" | "corrupt" | "unsupported_schema";
  message: string;
  path?: string;
  corruptPath?: string;
}

export interface StoreState {
  db: DB;
  ready: boolean;
  view: View;
  selectedTaskId: string | null;
  query: string;
  saving: "idle" | "saving" | "saved" | "error";
  saveError: string | null;
  sync: SyncStatus;
  undoNotice: UndoNotice | null;
  /** 撤销最近一次可撤销的操作；没有时返回 false */
  undoLast: () => boolean;
  dismissUndoNotice: () => void;
  /** 本机有编辑还没有同步到远端 */
  syncPending: boolean;
  settingsOpen: boolean;
  dialog: DialogKind;
  confirm: ConfirmRequest | null;
  quickAddNonce: number;
  loadWarning: string | null;
  loadError: LoadErrorState | null;
  pendingRolloverTaskIds: string[];

  init: () => Promise<void>;
  retryInit: () => Promise<void>;
  recoverFromBackup: (raw: Partial<DB>) => Promise<void>;
  checkMyDayRollover: (today?: string) => void;
  acceptMyDayRollover: (today?: string) => void;
  dismissMyDayRollover: (today?: string) => void;
  setView: (view: View) => void;
  selectTask: (id: string | null) => void;
  setQuery: (q: string) => void;
  openSettings: () => void;
  closeSettings: () => void;
  openDialog: (dialog: DialogKind) => void;
  confirmDelete: (req: ConfirmRequest) => void;
  closeConfirm: () => void;
  focusQuickAdd: () => void;

  addList: (name: string, groupId?: string) => string | null;
  renameList: (id: string, name: string) => void;
  setListTheme: (id: string, theme: ListTheme | undefined) => void;
  setShared: (key: string, value: unknown) => void;
  deleteList: (id: string) => void;
  reorganizeLists: (entries: { id: string; groupId?: string }[]) => void;

  addGroup: (name?: string) => string;
  renameGroup: (id: string, name: string) => void;
  reorderGroups: (orderedIds: string[]) => void;
  deleteGroup: (id: string) => void;
  toggleGroupCollapsed: (id: string) => void;
  toggleSection: (viewKey: string, sectionKey: string) => void;

  addTask: (input: {
    listId: string;
    title: string;
    kind?: TaskKind;
    startDate?: string;
    startTime?: string;
    dueDate?: string;
    dueTime?: string;
    isAllDay?: boolean;
    reminders?: TaskReminder[];
    reminderAt?: number;
    recurrence?: RecurrenceRule;
    myDay?: boolean | string;
    importance?: "normal" | "high";
    priority?: TaskPriority;
  }) => string | null;
  /** keepRecurrenceAnchor：只改本次日期（推迟、程序推算），不改变每月/每年规则的日号 */
  updateTask: (
    id: string,
    patch: Partial<Task>,
    options?: { keepRecurrenceAnchor?: boolean },
  ) => void;
  toggleComplete: (id: string) => void;
  deleteTask: (id: string) => void;
  restoreTask: (id: string) => void;
  purgeTask: (id: string) => void;
  emptyTrash: () => void;
  batchComplete: (ids: string[], completed: boolean) => void;
  batchMoveToList: (ids: string[], listId: string) => void;
  batchDelete: (ids: string[]) => void;
  batchSetPriority: (ids: string[], priority: TaskPriority) => void;
  reorderTasks: (listId: string, ids: string[]) => void;
  reorderTaskIds: (ids: string[]) => void;
  moveTask: (id: string, listId: string) => void;
  duplicateTask: (id: string) => void;
  toggleImportance: (id: string) => void;
  setTaskPriority: (id: string, priority: TaskPriority) => void;
  setMyDay: (id: string, date: string | null) => void;
  setTaskTimeblock: (id: string, timeblock: TaskTimeblock | null) => void;

  addStep: (taskId: string, title: string) => void;
  updateStep: (taskId: string, stepId: string, patch: Partial<Step>) => void;
  toggleStep: (taskId: string, stepId: string) => void;
  deleteStep: (taskId: string, stepId: string) => void;
  reorderSteps: (taskId: string, ids: string[]) => void;

  addAttachment: (taskId: string, srcPath: string) => Promise<void>;
  removeAttachment: (taskId: string, attachmentId: string) => void;
  ensureAttachment: (relPath: string) => Promise<boolean>;

  updateSettings: (patch: Partial<Settings>) => void;
  updateProfile: (patch: Partial<SharedProfile>) => void;
  setSort: (key: string, sort: SortKey) => void;

  exportJson: (path: string) => Promise<void>;
  importJson: (path: string) => Promise<void>;
  exportCsv: (path: string) => Promise<void>;
  /** 只解析不写入，供导入前显示条数 */
  previewCsvImport: (path: string) => Promise<{ total: number; duplicates: number }>;
  /** 返回实际导入的条数 */
  importCsv: (path: string, options?: { skipDuplicates?: boolean }) => Promise<number>;

  syncNow: () => Promise<void>;
  /** 定时、启动、回到前台时的自动同步：失败后按退避间隔重试，账号或加密问题未解决前不请求 */
  autoSync: () => Promise<void>;
  /** 失焦、切后台、退出前把未同步的编辑推上去，最多等 maxWaitMs */
  flushSync: (maxWaitMs?: number) => Promise<void>;
  /**
   * 按用户在同步设置里选的加密开关和口令同步。与远端或本机现状不同时，自动判断是
   * 改远端（开启、关闭、换口令）还是只让本机跟上远端。成功后才保存新设置和口令。
   */
  syncWithEncryption: (encrypt: boolean, passphrase: string) => Promise<void>;
  /** 先同步，再列出网盘上没有任务使用且超过 30 天的附件 */
  scanRemoteAttachments: () => Promise<{ relPath: string; size: number }[]>;
  /** 删除前会再同步并核对一次；返回实际删除的数量 */
  deleteRemoteAttachments: (relPaths: string[]) => Promise<number>;
  replaceDb: (db: DB) => void;
  flushSave: () => Promise<void>;
}

export function normalizeDb(raw: Partial<DB>): DB {
  const maybeVersion = (raw as { schemaVersion?: unknown } | null | undefined)
    ?.schemaVersion;
  if (
    typeof maybeVersion === "number" &&
    maybeVersion > CURRENT_SCHEMA_VERSION
  ) {
    throw new Error(
      t("sync.errUnsupportedSchema", {
        version: maybeVersion,
        supported: CURRENT_SCHEMA_VERSION,
      }),
    );
  }
  const deviceId = raw.deviceId || newDeviceId();
  const mergedSettings: Settings = {
    ...DEFAULT_SETTINGS,
    ...(raw.settings ?? {}),
    language: isValidLanguageSetting(raw.settings?.language)
      ? raw.settings.language
      : DEFAULT_SETTINGS.language,
    appBadgeMode: isValidAppBadgeMode(raw.settings?.appBadgeMode)
      ? raw.settings.appBadgeMode
      : DEFAULT_SETTINGS.appBadgeMode,
    weekStartsOn: isValidWeekStartsOn(raw.settings?.weekStartsOn)
      ? raw.settings.weekStartsOn
      : DEFAULT_SETTINGS.weekStartsOn,
    showOverdueInMyDay:
      typeof raw.settings?.showOverdueInMyDay === "boolean"
        ? raw.settings.showOverdueInMyDay
        : DEFAULT_SETTINGS.showOverdueInMyDay,
    myDayRollover: isValidMyDayRolloverMode(raw.settings?.myDayRollover)
      ? raw.settings.myDayRollover
      : DEFAULT_SETTINGS.myDayRollover,
    myDayRolloverWatermark:
      typeof raw.settings?.myDayRolloverWatermark === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.settings.myDayRolloverWatermark)
        ? raw.settings.myDayRolloverWatermark
        : undefined,
    desktopWidget: raw.settings?.desktopWidget
      ? normalizeDesktopWidgetSettings(raw.settings.desktopWidget)
      : undefined,
    autoCheckUpdates:
      typeof raw.settings?.autoCheckUpdates === "boolean"
        ? raw.settings.autoCheckUpdates
        : DEFAULT_SETTINGS.autoCheckUpdates,
    lastUpdateCheckAt:
      typeof raw.settings?.lastUpdateCheckAt === "number" &&
      Number.isFinite(raw.settings.lastUpdateCheckAt)
        ? raw.settings.lastUpdateCheckAt
        : undefined,
    skippedUpdateVersion:
      typeof raw.settings?.skippedUpdateVersion === "string" &&
      raw.settings.skippedUpdateVersion.trim()
        ? raw.settings.skippedUpdateVersion.trim()
        : undefined,
    sidebarCollapsed:
      typeof raw.settings?.sidebarCollapsed === "boolean"
        ? raw.settings.sidebarCollapsed
        : DEFAULT_SETTINGS.sidebarCollapsed,
    hapticsEnabled:
      typeof raw.settings?.hapticsEnabled === "boolean"
        ? raw.settings.hapticsEnabled
        : DEFAULT_SETTINGS.hapticsEnabled,
    smartListVisibility: {
      ...DEFAULT_SETTINGS.smartListVisibility,
      ...(raw.settings?.smartListVisibility ?? {}),
    },
  };
  const normalizedBase: DB = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    deviceId,
    lists: Array.isArray(raw.lists) ? raw.lists : [],
    groups: Array.isArray(raw.groups) ? raw.groups : [],
    tasks: Array.isArray(raw.tasks)
      ? raw.tasks
          .filter((t): t is Task => Boolean(t && typeof t === "object"))
          .map((t) => {
          const startDate = isValidISODate(t.startDate) ? t.startDate : undefined;
          const kind = startDate ? "event" : "todo";
          const isEvent = kind === "event";
          return {
            ...t,
            kind,
            completed: isEvent ? false : Boolean(t.completed),
            completedAt: isEvent ? undefined : t.completedAt,
            startDate,
            startTime:
              isEvent && isValidHHmm(t.startTime)
                ? t.startTime
                : undefined,
            isAllDay: typeof t.isAllDay === "boolean" ? t.isAllDay : undefined,
            timeblock: isEvent ? undefined : sanitizeTaskTimeblock(t.timeblock),
            reminders: sanitizeTaskReminders(t.reminders),
            recurrence: isEvent ? undefined : t.recurrence,
            steps: Array.isArray(t.steps) ? t.steps : [],
            attachments: Array.isArray(t.attachments) ? t.attachments : [],
          };
        })
      : [],
    shared: raw.shared && typeof raw.shared === "object" ? raw.shared : {},
    settings: mergedSettings,
  };
  return repairOrphans(
    ensureDefaultList(preserveUnknownTopLevelFields(normalizedBase, raw)),
  );
}

function remoteBase(settings: Settings): string {
  return resolveDataUrl(settings.webdavUrl ?? "").replace(/[^/]+$/, "");
}

export function createTodoStore(adapter: PlatformAdapter) {
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingAutoSync = false;
  let firstPendingAt = 0;
  let syncFailures = 0;
  let nextAutoSyncAt = 0;
  let currentSync: Promise<void> | null = null;
  const undoStack: { label: UndoLabel; patch: UndoPatch }[] = [];
  let undoNoticeId = 0;
  let knownRemote: { key: string; state: RemoteState } | null = null;
  let initializing = false;
  let pendingPersistDb: DB | null = null;
  let persistDraining = false;
  let persistChain: Promise<void> = Promise.resolve();
  let lastAttachmentScan = 0;

  const kvGetSafe = async (key: string): Promise<string | null> => {
    try {
      return await adapter.kvGet(key);
    } catch {
      return null;
    }
  };

  const log = createLogger("core.store");

  const kvSetSafe = async (key: string, value: string): Promise<void> => {
    try {
      await adapter.kvSet(key, value);
    } catch (err) {
      log.debug("kvSet failed", { key, error: formatLogError(err) });
    }
  };

  const attachments = createAttachmentSync(adapter, { get: kvGetSafe, set: kvSetSafe });

  return create<StoreState>((set, get) => {
    const parseEmergencyCache = (
      rawText: string | null,
    ): { savedAt: number; db: Partial<DB> } | null => {
      if (!rawText || !rawText.trim()) return null;
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object") return null;
        if (
          "db" in parsed &&
          parsed.db &&
          typeof parsed.db === "object" &&
          typeof parsed.savedAt === "number"
        ) {
          return { savedAt: parsed.savedAt, db: parsed.db as Partial<DB> };
        }
        // 兼容旧格式：直接把 DB 存在 LS_KEY 里
        if (Array.isArray(parsed.lists) && Array.isArray(parsed.tasks)) {
          return { savedAt: 0, db: parsed as Partial<DB> };
        }
      } catch {
        return null;
      }
      return null;
    };

    const runPersistOnce = async (db: DB) => {
      set({ saving: "saving" });
      try {
        await adapter.saveDb(db);
        // 主文件保存成功后清除应急缓存，防止旧缓存日后覆盖较新数据
        await kvSetSafe(LS_KEY, "");
        set({ saving: "saved", saveError: null });
        try {
          await adapter.onDbSaved?.(db);
        } catch (err) {
          /* 小组件/通知刷新失败不影响主保存状态 */
          log.warn("onDbSaved hook failed", { error: formatLogError(err) });
        }
      } catch (err) {
        log.error("saveDb failed, falling back to kv cache", {
          error: formatLogError(err),
        });
        await kvSetSafe(
          LS_KEY,
          JSON.stringify({ savedAt: nowMs(), db }),
        );
        set({ saving: "error", saveError: String(err) });
      }
    };

    const persist = (db: DB): Promise<void> => {
      pendingPersistDb = db;
      if (!persistDraining) {
        persistDraining = true;
        persistChain = persistChain.then(async () => {
          try {
            while (pendingPersistDb) {
              const snapshot = pendingPersistDb;
              pendingPersistDb = null;
              await runPersistOnce(snapshot);
            }
          } finally {
            persistDraining = false;
          }
        });
      }
      return persistChain;
    };

    const schedule = (db: DB, immediate = false) => {
      if (!get().ready) {
        log.warn("skip persist before store init completes");
        return;
      }
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (immediate) {
        void persist(db);
        return;
      }
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void persist(db);
      }, 300);
    };

    const syncConfigured = () => {
      const s = get().db.settings;
      return Boolean(s.webdavUrl && s.webdavUser);
    };
    /** 账号被拒绝或加密设置不一致：重试也不会成功，等用户处理后手动同步 */
    const autoSyncBlocked = () =>
      get().sync.failure === "auth" || Boolean(get().sync.encryptionIssue);

    const armAutoSync = () => {
      if (autoSyncTimer) clearTimeout(autoSyncTimer);
      autoSyncTimer = null;
      if (autoSyncBlocked()) return;
      const now = Date.now();
      const due = Math.max(
        Math.min(now + AUTO_SYNC_DEBOUNCE_MS, firstPendingAt + AUTO_SYNC_MAX_WAIT_MS),
        nextAutoSyncAt,
      );
      autoSyncTimer = setTimeout(() => {
        autoSyncTimer = null;
        void get().autoSync();
      }, Math.max(0, due - now));
    };

    const scheduleAutoSync = () => {
      if (!get().ready || !syncConfigured()) return;
      if (!get().syncPending) {
        firstPendingAt = Date.now();
        set({ syncPending: true });
      }
      if (get().sync.running) pendingAutoSync = true;
      else armAutoSync();
    };

    const monotonicBump = (
      prevTs: number | undefined,
      candidateTs: number,
    ): number => Math.max(candidateTs, (prevTs ?? 0) + 1);

    const enforceEntityListMonotonic = <
      T extends {
        id: string;
        updatedAt: number;
        orderUpdatedAt?: number;
      },
    >(
      prevList: T[],
      nextList: T[],
    ): T[] => {
      if (prevList === nextList) return nextList;
      const prevMap = new Map(prevList.map((item) => [item.id, item]));
      let changed = false;
      const result = nextList.map((item) => {
        const prev = prevMap.get(item.id);
        if (!prev || prev === item) return item;
        let nextItem = item;
        // 仅当本次确实修改了 updatedAt 以外的字段或刷新了 updatedAt 时，确保 updatedAt 严格递增
        const orderOnlyChange =
          item.orderUpdatedAt !== undefined &&
          item.orderUpdatedAt !== prev.orderUpdatedAt &&
          item.updatedAt === prev.updatedAt;
        if (orderOnlyChange) {
          const floor = Math.max(prev.orderUpdatedAt ?? 0, prev.updatedAt);
          if (item.orderUpdatedAt! <= floor) {
            nextItem = { ...nextItem, orderUpdatedAt: floor + 1 };
            changed = true;
          }
        } else if (item.updatedAt <= prev.updatedAt) {
          nextItem = {
            ...nextItem,
            updatedAt: monotonicBump(prev.updatedAt, item.updatedAt),
          };
          changed = true;
        }
        return nextItem;
      });
      return changed ? result : nextList;
    };

    const enforceMonotonicDb = (prev: DB, next: DB): DB => {
      let lists = enforceEntityListMonotonic(prev.lists, next.lists);
      let groups = enforceEntityListMonotonic(prev.groups ?? [], next.groups ?? []);
      let tasks = next.tasks;
      if (prev.tasks !== next.tasks) {
        const prevTaskMap = new Map(prev.tasks.map((t) => [t.id, t]));
        const bumpedTasks = enforceEntityListMonotonic(prev.tasks, next.tasks);
        tasks = bumpedTasks.map((t) => {
          const pt = prevTaskMap.get(t.id);
          if (!pt || pt === t) return t;
          const nextSteps =
            t.steps && enforceEntityListMonotonic(pt.steps ?? [], t.steps);
          const nextAttachments =
            t.attachments &&
            enforceEntityListMonotonic(pt.attachments ?? [], t.attachments);
          if (nextSteps !== t.steps || nextAttachments !== t.attachments) {
            return { ...t, steps: nextSteps, attachments: nextAttachments };
          }
          return t;
        });
      }
      let shared = next.shared;
      if (prev.shared !== next.shared) {
        let sharedChanged = false;
        const nextShared: DB["shared"] = { ...next.shared };
        for (const [k, v] of Object.entries(next.shared ?? {})) {
          const pv = prev.shared?.[k];
          if (pv && pv !== v && v.updatedAt <= pv.updatedAt) {
            nextShared[k] = {
              ...v,
              updatedAt: monotonicBump(pv.updatedAt, v.updatedAt),
            };
            sharedChanged = true;
          }
        }
        if (sharedChanged) shared = nextShared;
      }
      if (
        lists === next.lists &&
        groups === next.groups &&
        tasks === next.tasks &&
        shared === next.shared
      ) {
        return next;
      }
      return { ...next, lists, groups, tasks, shared };
    };

    /** 每天最多扫描一次本机附件目录，删除孤立超过宽限期的文件；远端文件不动 */
    const cleanupAttachments = async () => {
      const now = nowMs();
      if (!adapter.attachmentList || !get().ready || get().loadError) return;
      if (now - lastAttachmentScan < ATTACHMENT_SCAN_INTERVAL) return;
      lastAttachmentScan = now;
      try {
        const files = await adapter.attachmentList();
        const plan = planAttachmentCleanup(
          files,
          get().db,
          await kvGetSafe(ORPHANS_KEY),
          now,
        );
        for (const relPath of plan.expired) {
          // 扫描期间可能同步或恢复了数据，删除前再核对一次
          if (!get().ready || referencedAttachments(get().db).has(relPath)) continue;
          await adapter.attachmentDelete(relPath);
          log.info("Removed orphan attachment", { relPath });
        }
        await kvSetSafe(ORPHANS_KEY, JSON.stringify(plan.pending));
      } catch (err) {
        log.warn("Attachment cleanup failed (non-fatal)", {
          error: formatLogError(err),
        });
      }
    };

    interface EncryptionPlan {
      encrypt: boolean;
      passphrase: string;
      /** 需要改变远端加密方式时返回当前口令，否则返回 undefined */
      resolve: (storedPassphrase: string) => SyncOptions["changeEncryption"];
    }

    const performSync = async (plan?: EncryptionPlan): Promise<void> => {
      // 防止前台刷新与系统后台任务并发同步：在首次 await 之前同步占位。
      if (get().sync.running) return;
      const db = get().db;
      const s = db.settings;
      if (!s.webdavUrl || !s.webdavUser) {
        set({
          sync: {
            running: false,
            message: null,
            error: t("sync.fillRequired"),
          },
        });
        return;
      }
      if (autoSyncTimer) {
        clearTimeout(autoSyncTimer);
        autoSyncTimer = null;
      }
      pendingAutoSync = false;
      set({ sync: { running: true, message: null, error: null } });
      // 只有访问远端 data.json 失败才算网络问题，其余错误与连接无关
      let transportError: unknown = null;
      const noteFailure = (err: unknown): never => {
        transportError = err;
        throw err;
      };
      const transport: SyncTransport = Object.assign(
        Object.create(adapter) as SyncTransport,
        {
          webdavDownload: (...args: Parameters<SyncTransport["webdavDownload"]>) =>
            adapter.webdavDownload(...args).catch(noteFailure),
          webdavUpload: (...args: Parameters<SyncTransport["webdavUpload"]>) =>
            adapter.webdavUpload(...args).catch(noteFailure),
        },
      );
      try {
        const password = (await adapter.secretGet("webdav-password")) ?? "";
        const stored =
          plan || s.webdavEncrypt
            ? ((await adapter.secretGet("sync-passphrase")) ?? "")
            : "";
        const cfg: SyncConfig = {
          url: s.webdavUrl,
          user: s.webdavUser,
          password,
          encrypt: plan ? plan.encrypt : Boolean(s.webdavEncrypt),
          passphrase: plan ? plan.passphrase : stored,
        };
        // 兼容旧版：若本地曾配置过头像/昵称/副标题但尚未写入 shared.profile，以极小时间戳补入，确保远端无资料时能上传、远端已有较新资料时自动让位
        const localForSync: DB =
          !db.shared?.[SHARED_PROFILE_KEY] &&
          (s.avatar?.relPath || s.profileName?.trim() || s.profileSubtitle?.trim())
            ? {
                ...db,
                shared: {
                  ...db.shared,
                  [SHARED_PROFILE_KEY]: {
                    value: {
                      name: s.profileName?.trim() || undefined,
                      subtitle: s.profileSubtitle?.trim() || undefined,
                      avatar: s.avatar,
                    } satisfies SharedProfile,
                    updatedAt: 1,
                    updatedBy: db.deviceId,
                  },
                },
              }
            : db;

        const remoteKey = JSON.stringify([cfg.url, cfg.user, cfg.encrypt]);
        const changeEncryption = plan?.resolve(stored);
        const outcome = await doSyncWith(localForSync, cfg, transport, {
          changeEncryption,
          // 调整加密设置时必须真正读到远端，才能核对口令
          knownRemote:
            !plan && knownRemote?.key === remoteKey ? knownRemote.state : undefined,
        });
        knownRemote = outcome.remote ? { key: remoteKey, state: outcome.remote } : null;
        const attachmentRemote: AttachmentRemote = {
          base: remoteBase(s),
          user: cfg.user,
          password,
          encrypt: cfg.encrypt,
          passphrase: cfg.passphrase ?? "",
        };
        if (changeEncryption) {
          await attachments.beginReencrypt(attachmentRemote.base, stored, attachmentRemote.passphrase);
        } else if (plan && plan.encrypt !== Boolean(s.webdavEncrypt)) {
          await attachments.adoptEncryption(attachmentRemote.base, plan.encrypt);
        }
        if (outcome.created) await attachments.forgetUploads(attachmentRemote.base);
        // 远端确认写入后才保存口令；失败时本机设置和口令都保持原样
        if (plan?.encrypt && plan.passphrase !== stored) {
          await adapter.secretSet("sync-passphrase", plan.passphrase);
        } else if (plan && !plan.encrypt && stored) {
          await adapter.secretDelete("sync-passphrase");
        }

        // 附件（任务附件、主题图、头像）失败不影响主数据
        let attachmentsFailed = 0;
        try {
          attachmentsFailed = await attachments.push(attachmentRemote, outcome.db);
        } catch (err) {
          log.warn("Attachment sync failed (non-fatal)", {
            error: formatLogError(err),
          });
        }

        // 合并同步期间本地可能发生的新编辑与设置变更，避免旧快照覆盖最新本地状态
        const latest = get().db;
        const reconciled = outcome.notModified ? latest : mergeDB(latest, outcome.db).db;
        const next: DB = {
          ...reconciled,
          settings: {
            ...latest.settings,
            ...(plan ? { webdavEncrypt: plan.encrypt } : {}),
            lastSyncAt: Date.now(),
          },
        };
        get().replaceDb(next);
        syncFailures = 0;
        nextAutoSyncAt = 0;
        set({
          sync: {
            running: false,
            message: attachmentsFailed
              ? `${outcome.message}${t("sync.attachmentsPending", { n: attachmentsFailed })}`
              : outcome.message,
            error: null,
          },
          syncPending: pendingAutoSync,
        });
        void cleanupAttachments();
        if (pendingAutoSync) {
          pendingAutoSync = false;
          firstPendingAt = Date.now();
          armAutoSync();
        }
      } catch (err) {
        pendingAutoSync = false;
        log.error("WebDAV sync failed", { error: formatLogError(err) });
        const status = httpStatusOf(err);
        syncFailures += 1;
        nextAutoSyncAt =
          Date.now() +
          Math.min(AUTO_SYNC_RETRY_BASE_MS * 2 ** (syncFailures - 1), AUTO_SYNC_RETRY_MAX_MS);
        set({
          sync: {
            running: false,
            message: null,
            error: err instanceof SyncEncryptionError ? err.message : String(err),
            encryptionIssue:
              err instanceof SyncEncryptionError ? err.issue : undefined,
            failure:
              status === 401 || status === 403
                ? "auth"
                : transportError === err && status === undefined
                  ? "network"
                  : "other",
          },
        });
        if (get().syncPending) armAutoSync();
      }
    };

    const attachmentAccess = async (settings: Settings): Promise<AttachmentRemote> => ({
      base: remoteBase(settings),
      user: settings.webdavUser ?? "",
      password: (await adapter.secretGet("webdav-password")) ?? "",
      encrypt: Boolean(settings.webdavEncrypt),
      passphrase: settings.webdavEncrypt
        ? ((await adapter.secretGet("sync-passphrase")) ?? "")
        : "",
    });

    /** 清理远端前必须拿到各设备的最新数据，否则可能误删 */
    const syncOrThrow = async () => {
      await currentSync;
      await runSync();
      const { error } = get().sync;
      if (error) throw new Error(error);
    };

    const runSync = (plan?: EncryptionPlan): Promise<void> => {
      if (currentSync) return Promise.resolve();
      currentSync = performSync(plan).finally(() => {
        currentSync = null;
      });
      return currentSync;
    };

    const commit = (fn: (db: DB) => DB, immediate = false) => {
      const prev = get().db;
      const next = enforceMonotonicDb(prev, fn(prev));
      set({ db: next });
      schedule(next, immediate);
      if (
        next.tasks !== prev.tasks ||
        next.lists !== prev.lists ||
        next.groups !== prev.groups ||
        next.shared !== prev.shared
      ) {
        scheduleAutoSync();
      }
    };

    /** 执行一次用户操作并记下可撤销的改动；label 为 null 时照常执行、不记录 */
    const undoable = (label: UndoLabel | null, run: () => void) => {
      const before = get().db;
      run();
      const patch = label ? captureUndo(before, get().db) : null;
      if (!label || !patch) return;
      // 改日期的入口也会传入没有变化的日期，只有真的变了才提示
      if (
        label === "undo.rescheduled" &&
        !patch.changed.some((c) => SCHEDULE_FIELDS.some((key) => key in c.fields))
      ) {
        return;
      }
      undoStack.push({ label, patch });
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      const tasks = patch.changed.filter((c) => c.kind === "tasks").length;
      set({ undoNotice: { id: ++undoNoticeId, label, count: Math.max(1, tasks), undone: false } });
    };

    const touch = (deviceId: string, prevUpdatedAt?: number) => ({
      updatedAt: monotonicBump(prevUpdatedAt, nowMs()),
      updatedBy: deviceId,
    });

    const touchOrder = (
      deviceId: string,
      prev?: { updatedAt: number; orderUpdatedAt?: number },
    ) => ({
      orderUpdatedAt: monotonicBump(
        Math.max(prev?.orderUpdatedAt ?? 0, prev?.updatedAt ?? 0),
        nowMs(),
      ),
      orderUpdatedBy: deviceId,
    });

    const updateTaskWith = (id: string, fn: (t: Task, deviceId: string) => Task) => {
      commit((db) => ({
        ...db,
        tasks: db.tasks.map((t) => (t.id === id ? fn(t, db.deviceId) : t)),
      }));
    };

    const initialDeviceId = (() => {
      try {
        return adapter.kvGetSync?.(DEVICE_KEY) || newDeviceId();
      } catch {
        return newDeviceId();
      }
    })();

    return {
      db: createDB(initialDeviceId),
      ready: false,
      view: { type: "smart", id: "all" },
      selectedTaskId: null,
      query: "",
      saving: "idle",
      saveError: null,
      sync: { running: false, message: null, error: null },
      syncPending: false,
      undoNotice: null,
      settingsOpen: false,
      dialog: null,
      confirm: null,
      quickAddNonce: 0,
      loadWarning: null,
      loadError: null,
      pendingRolloverTaskIds: [],

      init: async () => {
        if (get().ready || initializing) return;
        initializing = true;
        try {
          set({ loadError: null });
          let loadRes: Awaited<ReturnType<PlatformAdapter["loadDb"]>> | null =
            null;
          let loadErr: unknown = null;
          const maxAttempts = 3;
          for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
              loadRes = await adapter.loadDb();
              loadErr = null;
              break;
            } catch (err) {
              loadErr = err;
              log.warn("loadDb attempt failed", {
                attempt,
                error: formatLogError(err),
              });
              if (attempt < maxAttempts) {
                await new Promise((r) => setTimeout(r, 120));
              }
            }
          }

          // 读取失败：严禁新建空库或写盘，进入只读错误态等待用户重试或恢复
          if (loadErr || !loadRes) {
            log.error("loadDb failed after retries; locking store read-only", {
              error: formatLogError(loadErr),
            });
            set({
              ready: false,
              loadError: {
                kind: "read_error",
                message: String(loadErr ?? "Unknown read error"),
              },
            });
            return;
          }

          const inferredStatus =
            loadRes.status ??
            (loadRes.db
              ? "ok"
              : loadRes.warning
                ? "corrupt"
                : "not_found");

          // JSON 损坏：严禁用空库覆盖原文件，进入只读错误态提示从最近备份恢复
          if (inferredStatus === "corrupt") {
            log.error("Corrupt local data detected; locking store read-only", {
              path: loadRes.path,
              corruptPath: loadRes.corruptPath ?? undefined,
            });
            set({
              ready: false,
              loadWarning: loadRes.warning ?? null,
              loadError: {
                kind: "corrupt",
                message: loadRes.warning ?? "Corrupt data file",
                path: loadRes.path,
                corruptPath: loadRes.corruptPath ?? undefined,
              },
            });
            return;
          }

          const emergencyCache = parseEmergencyCache(await kvGetSafe(LS_KEY));
          let db: DB;
          if (inferredStatus === "ok") {
            const rawLoaded = loadRes.db as unknown;
            const isValidShape =
              Boolean(rawLoaded) &&
              typeof rawLoaded === "object" &&
              !Array.isArray(rawLoaded) &&
              Array.isArray((rawLoaded as Record<string, unknown>).lists) &&
              Array.isArray((rawLoaded as Record<string, unknown>).tasks);
            if (!isValidShape) {
              log.error("Loaded DB has invalid shape; locking store read-only", {
                path: loadRes.path,
              });
              set({
                ready: false,
                loadWarning: loadRes.warning ?? null,
                loadError: {
                  kind: "corrupt",
                  message: t("sync.errInvalidFormat"),
                  path: loadRes.path,
                  corruptPath: loadRes.corruptPath ?? undefined,
                },
              });
              return;
            }
            const loadedVersion = (rawLoaded as { schemaVersion?: unknown })
              .schemaVersion;
            if (
              typeof loadedVersion === "number" &&
              loadedVersion > CURRENT_SCHEMA_VERSION
            ) {
              const msg = t("sync.errUnsupportedSchema", {
                version: loadedVersion,
                supported: CURRENT_SCHEMA_VERSION,
              });
              log.error("Unsupported local schemaVersion; locking store read-only", {
                path: loadRes.path,
                version: loadedVersion,
                supported: CURRENT_SCHEMA_VERSION,
              });
              set({
                ready: false,
                loadWarning: msg,
                loadError: {
                  kind: "unsupported_schema",
                  message: msg,
                  path: loadRes.path,
                },
              });
              return;
            }
            const mainDb = normalizeDb(loadRes.db as Partial<DB>);
            if (emergencyCache) {
              try {
                validateDB(emergencyCache.db);
                log.warn("Merging emergency KV cache into main DB on startup", {
                  cacheSavedAt: emergencyCache.savedAt,
                });
                const cacheDb = normalizeDb(emergencyCache.db);
                db = mergeDB(mainDb, cacheDb).db;
              } catch (cacheErr) {
                log.warn("Ignoring invalid emergency KV cache on startup", {
                  error: formatLogError(cacheErr),
                });
                db = mainDb;
              }
            } else {
              db = mainDb;
            }
          } else {
            // 首次使用（文件不存在）：若存在合法应急缓存优先恢复，否则创建空库
            let recoveredFromCache: DB | null = null;
            if (emergencyCache) {
              try {
                validateDB(emergencyCache.db);
                recoveredFromCache = normalizeDb(emergencyCache.db);
              } catch (cacheErr) {
                log.warn("Ignoring invalid emergency KV cache on first run", {
                  error: formatLogError(cacheErr),
                });
              }
            }
            if (recoveredFromCache) {
              db = recoveredFromCache;
            } else {
              const stored = (await kvGetSafe(DEVICE_KEY)) || newDeviceId();
              await kvSetSafe(DEVICE_KEY, stored);
              db = normalizeDb(createDB(stored));
            }
          }

          // 清空到期的回收站内容和旧版本留下的「已彻底删除」内容。
          // 不走 commit：刷新 updatedAt 会盖掉别的设备上较晚的恢复操作。
          db = {
            ...db,
            tasks: db.tasks.map((t) =>
              t.purged || isExpiredTrash(t) ? scrubPurgedTask(t) : t,
            ),
          };

          setActiveLocale(resolveLocale(db.settings.language));
          await kvSetSafe(DEVICE_KEY, db.deviceId);
          set({
            db,
            ready: true,
            loadWarning: loadRes.warning ?? null,
            loadError: null,
          });
          await persist(db);
          void cleanupAttachments();

          // 自动清理过期已完成任务（软删除，保证多端一致）
          const days = db.settings.autoPurgeCompletedDays;
          if (days > 0) {
            const cutoff = nowMs() - days * 86400000;
            const stale = db.tasks.filter(
              (t) => t.completed && !t.deletedAt && t.completedAt && t.completedAt < cutoff,
            );
            if (stale.length > 0) {
              const ids = new Set(stale.map((t) => t.id));
              commit(
                (d) => ({
                  ...d,
                  tasks: d.tasks.map((t) =>
                    ids.has(t.id)
                      ? { ...t, deletedAt: nowMs(), ...touch(d.deviceId, t.updatedAt) }
                      : t,
                  ),
                }),
                true,
              );
            }
          }
          get().checkMyDayRollover();
        } finally {
          initializing = false;
        }
      },

      retryInit: async () => {
        if (get().ready || initializing) return;
        await get().init();
      },

      recoverFromBackup: async (raw: Partial<DB>) => {
        // 先校验结构与 schemaVersion，不合格时直接抛错且不写盘
        validateDB(raw);
        let db = normalizeDb(raw);
        // 若存在应急 KV 缓存，先合并后再保存，避免保存成功后清空缓存导致未落盘任务丢失
        const emergencyCache = parseEmergencyCache(await kvGetSafe(LS_KEY));
        if (emergencyCache) {
          try {
            validateDB(emergencyCache.db);
            log.warn("Merging emergency KV cache during backup recovery", {
              cacheSavedAt: emergencyCache.savedAt,
            });
            db = mergeDB(db, normalizeDb(emergencyCache.db)).db;
          } catch (cacheErr) {
            log.warn("Ignoring invalid emergency KV cache during backup recovery", {
              error: formatLogError(cacheErr),
            });
          }
        }
        setActiveLocale(resolveLocale(db.settings.language));
        await kvSetSafe(DEVICE_KEY, db.deviceId);
        set({ db, ready: true, loadError: null, loadWarning: null });
        await persist(db);
        get().checkMyDayRollover();
      },

      checkMyDayRollover: (today = todayISO()) => {
        const db = get().db;
        const mode = db.settings.myDayRollover ?? "off";
        if (mode === "off") {
          if (get().pendingRolloverTaskIds.length > 0) {
            set({ pendingRolloverTaskIds: [] });
          }
          return;
        }
        const eligible = eligibleMyDayRolloverTasks(db, today);
        if (mode === "auto") {
          if (eligible.length > 0) {
            const ids = new Set(eligible.map((item) => item.id));
            commit(
              (d) => ({
                ...d,
                tasks: d.tasks.map((item) =>
                  ids.has(item.id)
                    ? { ...item, myDay: today, ...touch(d.deviceId) }
                    : item,
                ),
                settings: {
                  ...d.settings,
                  myDayRolloverWatermark: today,
                },
              }),
              true,
            );
          } else if (db.settings.myDayRolloverWatermark !== today) {
            commit(
              (d) => ({
                ...d,
                settings: {
                  ...d.settings,
                  myDayRolloverWatermark: today,
                },
              }),
              true,
            );
          }
          if (get().pendingRolloverTaskIds.length > 0) {
            set({ pendingRolloverTaskIds: [] });
          }
          return;
        }
        // mode === "prompt"
        const nextIds = eligible.map((item) => item.id);
        const prevIds = get().pendingRolloverTaskIds;
        if (
          nextIds.length !== prevIds.length ||
          nextIds.some((id, idx) => id !== prevIds[idx])
        ) {
          set({ pendingRolloverTaskIds: nextIds });
        }
      },

      acceptMyDayRollover: (today = todayISO()) => {
        const pending = new Set(get().pendingRolloverTaskIds);
        commit(
          (d) => ({
            ...d,
            tasks:
              pending.size > 0
                ? d.tasks.map((item) =>
                    pending.has(item.id) && !item.deletedAt && !item.completed
                      ? { ...item, myDay: today, ...touch(d.deviceId) }
                      : item,
                  )
                : d.tasks,
            settings: {
              ...d.settings,
              myDayRolloverWatermark: today,
            },
          }),
          true,
        );
        set({ pendingRolloverTaskIds: [] });
      },

      dismissMyDayRollover: (today = todayISO()) => {
        commit(
          (d) => ({
            ...d,
            settings: {
              ...d.settings,
              myDayRolloverWatermark: today,
            },
          }),
          true,
        );
        set({ pendingRolloverTaskIds: [] });
      },

      setView: (view) => set({ view, selectedTaskId: null, query: "" }),
      selectTask: (id) => set({ selectedTaskId: id }),
      setQuery: (q) => set({ query: q }),
      openSettings: () => set({ settingsOpen: true, selectedTaskId: null }),
      closeSettings: () => set({ settingsOpen: false }),
      openDialog: (dialog) => set({ dialog }),
      confirmDelete: (req) => {
        if (!req.always && !get().db.settings.confirmBeforeDelete) {
          req.onConfirm();
          return;
        }
        set({ confirm: req });
      },
      closeConfirm: () => set({ confirm: null }),
      focusQuickAdd: () =>
        set((s) => ({ settingsOpen: false, quickAddNonce: s.quickAddNonce + 1 })),

      addList: (name, groupId) => {
        const trimmed = name.trim();
        if (!trimmed) return null;
        const db = get().db;
        const order = Math.max(-1, ...activeLists(db).map((l) => l.order)) + 1;
        const now = nowMs();
        const id = uid("list");
        commit((d) => ({
          ...d,
          lists: [
            ...d.lists,
            {
              id,
              name: trimmed,
              order,
              groupId,
              createdAt: now,
              updatedAt: now,
              updatedBy: d.deviceId,
            },
          ],
        }));
        return id;
      },

      renameList: (id, name) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        commit((db) => ({
          ...db,
          lists: db.lists.map((l) =>
            l.id === id ? { ...l, name: trimmed, ...touch(db.deviceId) } : l,
          ),
        }));
      },

      setListTheme: (id, theme) => {
        commit((db) => ({
          ...db,
          lists: db.lists.map((l) =>
            l.id === id ? { ...l, theme, ...touch(db.deviceId) } : l,
          ),
        }));
      },

      setShared: (key, value) => {
        commit((db) => ({
          ...db,
          shared: {
            ...db.shared,
            [key]: { value, updatedAt: nowMs(), updatedBy: db.deviceId },
          },
        }));
      },

      deleteList: (id) =>
        undoable("undo.listDeleted", () => {
          if (id === DEFAULT_LIST_ID) return;
          const now = nowMs();
          commit((d) => {
            const moving = d.tasks
              .filter((t) => t.listId === id && !t.deletedAt)
              .sort((a, b) => a.order - b.order);
            let nextOrder =
              Math.max(
                -1,
                ...d.tasks
                  .filter((t) => t.listId === DEFAULT_LIST_ID && !t.deletedAt)
                  .map((t) => t.order),
              ) + 1;
            const movedOrders = new Map<string, number>();
            for (const task of moving) movedOrders.set(task.id, nextOrder++);

            return {
              ...d,
              lists: d.lists.map((l) =>
                l.id === id ? { ...l, deletedAt: now, ...touch(d.deviceId) } : l,
              ),
              tasks: d.tasks.map((t) =>
                movedOrders.has(t.id)
                  ? {
                      ...t,
                      listId: DEFAULT_LIST_ID,
                      order: movedOrders.get(t.id)!,
                      ...touch(d.deviceId, t.updatedAt),
                      ...touchOrder(d.deviceId, t),
                    }
                  : t,
              ),
            };
          });
          if (get().view.type === "list" && (get().view as { id: string }).id === id) {
            const first = activeLists(get().db)[0];
            set({
              view: first
                ? { type: "list", id: first.id }
                : { type: "smart", id: "all" },
              selectedTaskId: null,
            });
          }
        }),

      reorganizeLists: (entries) => {
        const orderMap = new Map(entries.map((entry, index) => [entry.id, index]));
        const groupMap = new Map(entries.map((entry) => [entry.id, entry.groupId]));
        commit((db) => {
          let changed = false;
          const lists = db.lists.map((l) => {
            if (!orderMap.has(l.id)) return l;
            const nextOrder = orderMap.get(l.id)!;
            const nextGroupId = groupMap.get(l.id);
            const orderChanged = l.order !== nextOrder;
            const groupChanged = (l.groupId ?? undefined) !== (nextGroupId ?? undefined);
            if (!orderChanged && !groupChanged) return l;
            changed = true;
            if (groupChanged) {
              return {
                ...l,
                order: nextOrder,
                groupId: nextGroupId,
                ...touch(db.deviceId, l.updatedAt),
                ...(orderChanged ? touchOrder(db.deviceId, l) : {}),
              };
            }
            return {
              ...l,
              order: nextOrder,
              ...touchOrder(db.deviceId, l),
            };
          });
          return changed ? { ...db, lists } : db;
        });
      },

      addGroup: (name) => {
        const db = get().db;
        const trimmed = name?.trim() || t("group.untitled");
        const order = Math.max(-1, ...activeGroups(db).map((g) => g.order)) + 1;
        const group = createGroup(db.deviceId, trimmed, order);
        commit((d) => ({
          ...d,
          groups: [...d.groups, group],
          settings: {
            ...d.settings,
            collapsedGroups: (d.settings.collapsedGroups ?? []).filter(
              (id) => id !== group.id,
            ),
          },
        }));
        return group.id;
      },

      renameGroup: (id, name) => {
        const trimmed = name.trim() || t("group.untitled");
        commit((db) => ({
          ...db,
          groups: db.groups.map((g) =>
            g.id === id ? { ...g, name: trimmed, ...touch(db.deviceId) } : g,
          ),
        }));
      },

      reorderGroups: (orderedIds) => {
        const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
        commit((db) => {
          let changed = false;
          const groups = db.groups.map((g) => {
            if (!orderMap.has(g.id)) return g;
            const nextOrder = orderMap.get(g.id)!;
            if (g.order === nextOrder) return g;
            changed = true;
            return { ...g, order: nextOrder, ...touchOrder(db.deviceId, g) };
          });
          return changed ? { ...db, groups } : db;
        });
      },

      deleteGroup: (id) =>
        undoable("undo.groupDeleted", () => {
          const now = nowMs();
          commit((d) => {
            const moving = d.lists
              .filter((l) => l.groupId === id && !l.deletedAt)
              .sort((a, b) => a.order - b.order);
            let nextOrder =
              Math.max(
                -1,
                ...d.lists
                  .filter((l) => !l.deletedAt && !l.groupId)
                  .map((l) => l.order),
              ) + 1;
            const movedOrders = new Map<string, number>();
            for (const list of moving) movedOrders.set(list.id, nextOrder++);

            return {
              ...d,
              groups: d.groups.map((g) =>
                g.id === id ? { ...g, deletedAt: now, ...touch(d.deviceId) } : g,
              ),
              lists: d.lists.map((l) =>
                movedOrders.has(l.id)
                  ? {
                      ...l,
                      groupId: undefined,
                      order: movedOrders.get(l.id)!,
                      ...touch(d.deviceId, l.updatedAt),
                      ...touchOrder(d.deviceId, l),
                    }
                  : l,
              ),
              settings: {
                ...d.settings,
                collapsedGroups: (d.settings.collapsedGroups ?? []).filter(
                  (gid) => gid !== id,
                ),
              },
            };
          });
        }),

      toggleGroupCollapsed: (id) => {
        commit((db) => {
          const current = db.settings.collapsedGroups ?? [];
          const collapsedGroups = current.includes(id)
            ? current.filter((gid) => gid !== id)
            : [...current, id];
          return { ...db, settings: { ...db.settings, collapsedGroups } };
        });
      },

      toggleSection: (viewKey, sectionKey) => {
        const current = get().db.settings.collapsedSections ?? {};
        const list = current[viewKey] ?? defaultCollapsedSections(viewKey);
        const next = list.includes(sectionKey)
          ? list.filter((key) => key !== sectionKey)
          : [...list, sectionKey];
        get().updateSettings({
          collapsedSections: { ...current, [viewKey]: next },
        });
      },

      addTask: ({
        listId,
        title,
        kind,
        startDate,
        startTime,
        dueDate,
        dueTime,
        isAllDay,
        reminders,
        reminderAt,
        recurrence,
        myDay,
        importance,
        priority,
      }) => {
        const trimmed = title.trim();
        if (!trimmed) return null;
        const db = get().db;
        if (!db.lists.some((l) => l.id === listId && !l.deletedAt)) return null;
        const existingOrders = activeTasks(db)
          .filter((t) => t.listId === listId)
          .map((t) => t.order);
        const order =
          existingOrders.length === 0
            ? 0
            : db.settings.addTasksOnTop
              ? Math.min(...existingOrders) - 1
              : Math.max(...existingOrders) + 1;
        const resolvedMyDay =
          typeof myDay === "string" ? myDay : myDay ? todayISO() : null;
        const resolvedKind = resolveTaskKind({ kind, startDate });
        const schedule = normalizeTaskSchedule(
          {
            startDate,
            startTime,
            dueDate,
            dueTime,
            isAllDay,
            reminders,
            reminderAt,
            recurrence,
          },
          undefined,
          { kind: resolvedKind },
        );
        const task = createTask(db.deviceId, {
          listId,
          title: trimmed,
          kind: resolvedKind,
          ...schedule,
          myDay: resolvedKind === "event" ? null : resolvedMyDay,
          importance: importance ?? "normal",
          priority,
          order,
        });
        commit((d) => ({ ...d, tasks: [...d.tasks, task] }));
        return task.id;
      },

      updateTask: (id, patch, options) =>
        undoable("dueDate" in patch || "startDate" in patch ? "undo.rescheduled" : null, () => {
          updateTaskWith(id, (t, deviceId) => {
            // 类型创建后不可变：调度形态始终由任务现有 kind 决定；日程永不标记完成且不带时间块
            const kind: TaskKind = isEventTask(t) ? "event" : "todo";
            const merged =
              kind === "event"
                ? {
                    ...t,
                    ...patch,
                    kind,
                    completed: false,
                    completedAt: undefined,
                    timeblock: undefined,
                  }
                : {
                    ...t,
                    ...patch,
                    kind,
                    timeblock:
                      "timeblock" in patch
                        ? sanitizeTaskTimeblock(patch.timeblock)
                        : sanitizeTaskTimeblock(t.timeblock),
                  };
            const touchesSchedule = (
              [
                "startDate",
                "startTime",
                "dueDate",
                "dueTime",
                "isAllDay",
                "reminders",
                "reminderAt",
                "recurrence",
              ] as const
            ).some((key) => key in patch);
            const next = touchesSchedule
              ? { ...merged, ...normalizeTaskSchedule(merged, t, { kind }) }
              : merged;
            const anchored = anchorAfterDateChange(t, next, {
              patchedRule: patch.recurrence,
              keep: options?.keepRecurrenceAnchor,
            });
            return { ...anchored, ...touch(deviceId) };
          });
        }),

      toggleComplete: (id) => {
        const before = get().db;
        const task = before.tasks.find((t) => t.id === id && !t.deletedAt);
        // 日程没有完成语义，忽略完成切换
        if (!task || isEventTask(task)) return;
        const completing = !task.completed;
        undoable(completing ? "undo.completed" : "undo.reopened", () =>
          commit((db) => completeTaskInDb(db, id, completing, db.deviceId, nowMs()).db),
        );
        adapter.onFeedback?.(
          completing ? "task-complete" : "task-uncomplete",
          before.settings,
        );
        if (completing && before.settings.playCompletionSound) {
          adapter.playCompletionSound?.();
        }
      },

      deleteTask: (id) =>
        undoable("undo.deleted", () => {
          const now = nowMs();
          updateTaskWith(id, (t, deviceId) => ({
            ...t,
            deletedAt: now,
            ...touch(deviceId),
          }));
          if (get().selectedTaskId === id) set({ selectedTaskId: null });
        }),

      restoreTask: (id) => {
        commit((db) => {
          const validLists = new Set(
            db.lists.filter((l) => !l.deletedAt).map((l) => l.id),
          );
          return {
            ...db,
            tasks: db.tasks.map((t) =>
              t.id === id && !t.purged
                ? {
                    ...t,
                    listId: validLists.has(t.listId) ? t.listId : DEFAULT_LIST_ID,
                    deletedAt: undefined,
                    purged: undefined,
                    ...touch(db.deviceId),
                  }
                : t,
            ),
          };
        });
      },

      purgeTask: (id) => {
        const now = nowMs();
        updateTaskWith(id, (t, deviceId) => ({
          ...scrubPurgedTask({ ...t, deletedAt: t.deletedAt ?? now }),
          ...touch(deviceId, t.updatedAt),
        }));
      },

      emptyTrash: () => {
        commit((db) => ({
          ...db,
          tasks: db.tasks.map((t) =>
            t.deletedAt && !t.purged
              ? { ...scrubPurgedTask(t), ...touch(db.deviceId, t.updatedAt) }
              : t,
          ),
        }));
      },

      batchComplete: (ids, completed) =>
        undoable(completed ? "undo.completed" : "undo.reopened", () => {
          if (ids.length === 0) return;
          const now = nowMs();
          commit((db) =>
            ids.reduce(
              (acc, id) => completeTaskInDb(acc, id, completed, db.deviceId, now).db,
              db,
            ),
          );
        }),

      batchMoveToList: (ids, listId) =>
        undoable("undo.moved", () => {
          if (ids.length === 0) return;
          const idSet = new Set(ids);
          commit((db) => {
            if (!db.lists.some((l) => l.id === listId && !l.deletedAt)) return db;
            const active = activeTasks(db);
            const moving = active
              .filter((t) => idSet.has(t.id) && t.listId !== listId)
              .sort((a, b) => a.order - b.order);
            if (moving.length === 0) return db;
            let order = active.reduce(
              (max, t) => (t.listId === listId ? Math.max(max, t.order) : max),
              -1,
            );
            const orders = new Map(moving.map((t) => [t.id, (order += 1)]));
            return {
              ...db,
              tasks: db.tasks.map((t) =>
                orders.has(t.id)
                  ? {
                      ...t,
                      listId,
                      order: orders.get(t.id)!,
                      ...touch(db.deviceId, t.updatedAt),
                      ...touchOrder(db.deviceId, t),
                    }
                  : t,
              ),
            };
          });
        }),

      batchDelete: (ids) =>
        undoable("undo.deleted", () => {
          if (ids.length === 0) return;
          const idSet = new Set(ids);
          const now = nowMs();
          commit((db) => ({
            ...db,
            tasks: db.tasks.map((t) =>
              idSet.has(t.id) && !t.deletedAt
                ? { ...t, deletedAt: now, purged: undefined, ...touch(db.deviceId) }
                : t,
            ),
          }));
          if (get().selectedTaskId && idSet.has(get().selectedTaskId!)) {
            set({ selectedTaskId: null });
          }
        }),

      batchSetPriority: (ids, priority) =>
        undoable("undo.starred", () => {
          if (ids.length === 0) return;
          const idSet = new Set(ids);
          commit((db) => ({
            ...db,
            tasks: db.tasks.map((t) =>
              idSet.has(t.id) && !t.deletedAt
                ? {
                    ...t,
                    priority,
                    importance: priority > 0 ? "high" : "normal",
                    ...touch(db.deviceId),
                  }
                : t,
            ),
          }));
        }),

      reorderTasks: (listId, ids) => {
        commit((db) => {
          const orderMap = new Map(ids.map((id, index) => [id, index]));
          let changed = false;
          const tasks = db.tasks.map((t) => {
            if (t.listId !== listId || !orderMap.has(t.id)) return t;
            const nextOrder = orderMap.get(t.id)!;
            if (t.order === nextOrder) return t;
            changed = true;
            return { ...t, order: nextOrder, ...touchOrder(db.deviceId, t) };
          });
          return changed ? { ...db, tasks } : db;
        });
      },

      reorderTaskIds: (ids) => {
        commit((db) => {
          const orderMap = new Map(ids.map((id, index) => [id, index]));
          let changed = false;
          const tasks = db.tasks.map((t) => {
            if (!orderMap.has(t.id)) return t;
            const nextOrder = orderMap.get(t.id)!;
            if (t.order === nextOrder) return t;
            changed = true;
            return { ...t, order: nextOrder, ...touchOrder(db.deviceId, t) };
          });
          return changed ? { ...db, tasks } : db;
        });
      },

      moveTask: (id, listId) =>
        undoable("undo.moved", () => {
          const db = get().db;
          const order =
            Math.max(
              -1,
              ...activeTasks(db).filter((t) => t.listId === listId).map((t) => t.order),
            ) + 1;
          updateTaskWith(id, (t, deviceId) => ({
            ...t,
            listId,
            order,
            ...touch(deviceId, t.updatedAt),
            ...touchOrder(deviceId, t),
          }));
        }),

      duplicateTask: (id) => {
        const db = get().db;
        const src = db.tasks.find((t) => t.id === id && !t.deletedAt);
        if (!src) return;
        const now = nowMs();
        const copy: Task = {
          ...src,
          id: uid("task"),
          title: src.title,
          completed: false,
          completedAt: undefined,
          createdAt: now,
          updatedAt: now,
          updatedBy: db.deviceId,
          myDay: null,
          timeblock: undefined,
          steps: src.steps
            .filter((s) => !s.deletedAt)
            .map((s, i) => ({
              ...s,
              id: uid("step"),
              completed: false,
              order: i,
              updatedAt: now,
              updatedBy: db.deviceId,
              deletedAt: undefined,
            })),
          attachments: (src.attachments ?? []).filter((a) => !a.deletedAt),
          seriesId: undefined,
          occurrenceKey: undefined,
          sourceId: undefined,
          order: src.order + 0.5,
        };
        commit((d) => ({ ...d, tasks: [...d.tasks, copy] }));
      },

      setTaskPriority: (id, priority) => {
        const clamped = Math.max(
          0,
          Math.min(5, Math.round(priority)),
        ) as TaskPriority;
        updateTaskWith(id, (t, deviceId) => ({
          ...t,
          priority: clamped,
          importance: clamped > 0 ? "high" : "normal",
          ...touch(deviceId),
        }));
      },

      toggleImportance: (id) => {
        const beforeDb = get().db;
        const before = beforeDb.tasks.find((t) => t.id === id && !t.deletedAt);
        if (!before) return;
        const nextImportance = before.importance === "high" ? "normal" : "high";
        const nextPriority: TaskPriority = nextImportance === "high" ? 3 : 0;
        commit((db) => {
          const target = db.tasks.find((t) => t.id === id && !t.deletedAt);
          if (!target) return db;
          let nextOrder = target.order;
          if (nextImportance === "high" && db.settings.moveStarredToTop) {
            const siblingOrders = activeTasks(db)
              .filter((t) => t.listId === target.listId && t.id !== target.id)
              .map((t) => t.order);
            if (siblingOrders.length > 0) {
              const minOrder = Math.min(...siblingOrders);
              if (nextOrder >= minOrder) nextOrder = minOrder - 1;
            }
          }
          const orderChanged = nextOrder !== target.order;
          return {
            ...db,
            tasks: db.tasks.map((t) =>
              t.id === id
                ? {
                    ...t,
                    importance: nextImportance,
                    priority: nextPriority,
                    order: nextOrder,
                    ...touch(db.deviceId, t.updatedAt),
                    ...(orderChanged ? touchOrder(db.deviceId, t) : {}),
                  }
                : t,
            ),
          };
        });
        adapter.onFeedback?.(
          nextImportance === "high" ? "task-star" : "task-unstar",
          beforeDb.settings,
        );
      },

      setMyDay: (id, date) => {
        const beforeDb = get().db;
        const before = beforeDb.tasks.find((t) => t.id === id && !t.deletedAt);
        if (!before || isEventTask(before)) return;
        const changed = (before.myDay ?? null) !== date;
        updateTaskWith(id, (t, deviceId) =>
          isEventTask(t)
            ? t
            : {
                ...t,
                myDay: date,
                ...touch(deviceId),
              },
        );
        if (changed) {
          adapter.onFeedback?.(
            date ? "task-myday-add" : "task-myday-remove",
            beforeDb.settings,
          );
        }
      },

      setTaskTimeblock: (id, timeblock) =>
        undoable("undo.rescheduled", () => {
          updateTaskWith(id, (t, deviceId) =>
            isEventTask(t)
              ? t
              : {
                  ...t,
                  timeblock: timeblock
                    ? sanitizeTaskTimeblock(timeblock)
                    : undefined,
                  ...touch(deviceId),
                },
          );
        }),

      addStep: (taskId, title) => {
        const trimmed = title.trim();
        if (!trimmed) return;
        const deviceId = get().db.deviceId;
        updateTaskWith(taskId, (t) => {
          const order =
            Math.max(-1, ...t.steps.filter((s) => !s.deletedAt).map((s) => s.order)) + 1;
          return {
            ...t,
            steps: [...t.steps, createStep(deviceId, trimmed, order)],
            ...touch(deviceId),
          };
        });
      },

      updateStep: (taskId, stepId, patch) => {
        updateTaskWith(taskId, (t, deviceId) => ({
          ...t,
          steps: t.steps.map((s) =>
            s.id === stepId ? { ...s, ...patch, ...touch(deviceId) } : s,
          ),
          ...touch(deviceId),
        }));
      },

      toggleStep: (taskId, stepId) => {
        const beforeDb = get().db;
        const task = beforeDb.tasks.find((t) => t.id === taskId && !t.deletedAt);
        const step = task?.steps.find((s) => s.id === stepId && !s.deletedAt);
        if (!task || !step) return;
        const completing = !step.completed;
        updateTaskWith(taskId, (t, deviceId) => ({
          ...t,
          steps: t.steps.map((s) =>
            s.id === stepId
              ? { ...s, completed: completing, ...touch(deviceId) }
              : s,
          ),
          ...touch(deviceId),
        }));
        adapter.onFeedback?.(
          completing ? "step-complete" : "step-uncomplete",
          beforeDb.settings,
        );
        if (completing && beforeDb.settings.playCompletionSound) {
          adapter.playStepCompletionSound?.();
        }
      },

      deleteStep: (taskId, stepId) => {
        updateTaskWith(taskId, (t, deviceId) => ({
          ...t,
          steps: t.steps.map((s) =>
            s.id === stepId ? { ...s, deletedAt: nowMs(), ...touch(deviceId) } : s,
          ),
          ...touch(deviceId),
        }));
      },

      reorderSteps: (taskId, ids) => {
        updateTaskWith(taskId, (t, deviceId) => {
          const map = new Map(ids.map((id, index) => [id, index]));
          return {
            ...t,
            steps: t.steps.map((s) =>
              map.has(s.id) ? { ...s, order: map.get(s.id)!, ...touch(deviceId) } : s,
            ),
            ...touch(deviceId),
          };
        });
      },

      addAttachment: async (taskId, srcPath) => {
        const info = await adapter.attachmentAdd(srcPath);
        updateTaskWith(taskId, (t, deviceId) => ({
          ...t,
          attachments: [
            ...(t.attachments ?? []),
            {
              id: info.id,
              name: info.name,
              size: info.size,
              mime: info.mime,
              relPath: info.relPath,
              updatedAt: nowMs(),
              updatedBy: deviceId,
            },
          ],
          ...touch(deviceId),
        }));
      },

      removeAttachment: (taskId, attachmentId) => {
        updateTaskWith(taskId, (t, deviceId) => ({
          ...t,
          attachments: (t.attachments ?? []).map((a) =>
            a.id === attachmentId
              ? { ...a, deletedAt: nowMs(), ...touch(deviceId) }
              : a,
          ),
          ...touch(deviceId),
        }));
      },

      ensureAttachment: async (relPath) => {
        try {
          if (await adapter.attachmentExists(relPath)) return true;
        } catch {
          return false;
        }
        const settings = get().db.settings;
        if (!settings.webdavUrl || !settings.webdavUser) return false;
        try {
          const b64 = await attachments.download(await attachmentAccess(settings), relPath);
          if (!b64) return false;
          await adapter.attachmentSave(relPath, b64);
          return true;
        } catch (err) {
          log.warn("Attachment download failed", { relPath, error: formatLogError(err) });
          return false;
        }
      },

      updateSettings: (patch) => {
        if (patch.language !== undefined) {
          setActiveLocale(resolveLocale(patch.language));
        }
        const prevSettings = get().db.settings;
        const nextPatch: Partial<Settings> = { ...patch };
        if (
          patch.myDayRollover &&
          patch.myDayRollover !== "off" &&
          prevSettings.myDayRollover === "off" &&
          patch.myDayRolloverWatermark === undefined
        ) {
          const yesterday = yesterdayISO();
          if (
            !prevSettings.myDayRolloverWatermark ||
            prevSettings.myDayRolloverWatermark < yesterday
          ) {
            nextPatch.myDayRolloverWatermark = yesterday;
          }
        }
        commit(
          (db) => ({ ...db, settings: { ...db.settings, ...nextPatch } }),
          true,
        );
        if (
          patch.myDayRollover !== undefined ||
          patch.showDueTodayInMyDay !== undefined ||
          patch.showOverdueInMyDay !== undefined
        ) {
          get().checkMyDayRollover();
        }
      },

      updateProfile: (patch) => {
        commit((db) => {
          const current = resolveProfile(db);
          const next: SharedProfile = { ...current };
          if ("name" in patch) {
            next.name = patch.name?.trim() || undefined;
          }
          if ("subtitle" in patch) {
            next.subtitle = patch.subtitle?.trim() || undefined;
          }
          if ("avatar" in patch) {
            next.avatar = patch.avatar;
          }
          return {
            ...db,
            shared: {
              ...db.shared,
              [SHARED_PROFILE_KEY]: {
                value: next,
                updatedAt: nowMs(),
                updatedBy: db.deviceId,
              },
            },
            settings: {
              ...db.settings,
              profileName: next.name,
              profileSubtitle: next.subtitle,
              avatar: next.avatar,
            },
          };
        });
      },

      setSort: (key, sort) => {
        commit(
          (db) => ({
            ...db,
            settings: {
              ...db.settings,
              sortBy: { ...(db.settings.sortBy ?? {}), [key]: sort },
            },
          }),
          true,
        );
      },

      exportJson: async (path) => {
        await adapter.exportData(path, JSON.stringify(get().db, null, 2));
      },

      importJson: async (path) => {
        const text = await adapter.importData(path);
        const parsed = JSON.parse(text) as unknown;
        const validated = validateDB(parsed);
        const current = get().db;
        const incoming = normalizeDb(validated);
        const merged = mergeDB(current, incoming).db;
        // 刚装好、还没用过时，连同设置一起恢复；已在使用则只合并数据
        const unused =
          current.tasks.length === 0 &&
          current.groups.length === 0 &&
          current.lists.every((l) => l.id === DEFAULT_LIST_ID) &&
          !current.settings.webdavUrl;
        get().replaceDb(
          unused
            ? {
                ...merged,
                settings: {
                  ...incoming.settings,
                  lastSyncAt: undefined,
                  lastUpdateCheckAt: undefined,
                },
              }
            : merged,
        );
      },

      exportCsv: async (path) => {
        await adapter.exportData(path, tasksToCsv(get().db));
      },

      previewCsvImport: async (path) => {
        const text = await adapter.importData(path);
        const { added, duplicates } = planCsvImport(get().db, text);
        return { total: added, duplicates };
      },

      importCsv: async (path, options) => {
        const text = await adapter.importData(path);
        const plan = planCsvImport(get().db, text, options);
        if (plan.added > 0) {
          get().replaceDb(plan.db);
          scheduleAutoSync();
        }
        return plan.added;
      },

      undoLast: () => {
        const entry = undoStack.pop();
        if (!entry) return false;
        commit((db) => applyUndo(db, entry.patch, db.deviceId, nowMs()));
        const tasks = entry.patch.changed.filter((c) => c.kind === "tasks").length;
        set({
          undoNotice: {
            id: ++undoNoticeId,
            label: entry.label,
            count: Math.max(1, tasks),
            undone: true,
          },
        });
        return true;
      },

      dismissUndoNotice: () => set({ undoNotice: null }),

      syncNow: () => runSync(),

      autoSync: async () => {
        if (!get().ready || !syncConfigured() || get().sync.running) return;
        if (autoSyncBlocked() || Date.now() < nextAutoSyncAt) return;
        await runSync();
      },

      flushSync: async (maxWaitMs = 4_000) => {
        if (!get().syncPending) return;
        const push = async () => {
          await currentSync;
          if (get().syncPending) await get().autoSync();
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          push(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, maxWaitMs);
          }),
        ]);
        clearTimeout(timer);
      },

      syncWithEncryption: async (encrypt, passphrase) => {
        await currentSync;
        const issue = get().sync.encryptionIssue;
        const wasEncrypted = Boolean(get().db.settings.webdavEncrypt);
        // 远端已加密或换了口令、或远端已是明文而本机也要关闭：只更新本机，不改远端
        const adopt = encrypt
          ? issue === "remote_encrypted" || issue === "wrong_passphrase"
          : issue === "remote_plain";
        await runSync({
          encrypt,
          passphrase,
          resolve: (stored) =>
            adopt || (encrypt === wasEncrypted && (!encrypt || (passphrase === stored && !issue)))
              ? undefined
              : { oldPassphrase: stored || passphrase },
        });
      },

      scanRemoteAttachments: async () => {
        await syncOrThrow();
        const { db } = get();
        return attachments.listUnused(await attachmentAccess(db.settings), db, nowMs());
      },

      deleteRemoteAttachments: async (relPaths) => {
        await syncOrThrow();
        const remote = await attachmentAccess(get().db.settings);
        return attachments.deleteUnused(remote, relPaths, () => get().db);
      },

      replaceDb: (db) => {
        setActiveLocale(resolveLocale(db.settings.language));
        set({ db });
        schedule(db, true);
        if (get().ready) {
          get().checkMyDayRollover();
        }
      },

      flushSave: async () => {
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
          if (get().ready) {
            await persist(get().db);
            return;
          }
        }
        await persistChain;
      },
    };
  });
}
