import { create } from "zustand";
import Papa from "papaparse";
import type { PlatformAdapter } from "./adapter";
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
  isValidWeekStartsOn,
  newDeviceId,
  normalizeDesktopWidgetSettings,
  nowMs,
  preserveUnknownTopLevelFields,
  repairOrphans,
  resolveProfile,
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
import { buildNextTask, nextDateForTask } from "../domain/recurrence";
import {
  isEventTask,
  isValidHHmm,
  isValidISODate,
  normalizeTaskSchedule,
  resolveTaskKind,
  sanitizeTaskReminders,
  sanitizeTaskTimeblock,
} from "../domain/schedule";
import { mergeDB } from "../sync/merge";
import {
  doSyncWith,
  resolveDataUrl,
  validateDB,
  type SyncConfig,
} from "../sync/syncClient";
import {
  defaultCollapsedSections,
  eligibleMyDayRolloverTasks,
  type View,
} from "../domain/views";
import { dateToISO, todayISO, yesterdayISO } from "../domain/dates";

const LS_KEY = "macrohard-todo-db";
const DEVICE_KEY = "mht-device-id";
const UPLOADED_KEY = "mht-uploaded-attachments";

export type DialogKind = "sync" | "migration" | "agent" | null;

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface SyncStatus {
  running: boolean;
  message: string | null;
  error: string | null;
}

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
  updateTask: (id: string, patch: Partial<Task>) => void;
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
  importCsv: (path: string) => Promise<void>;

  syncNow: () => Promise<void>;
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

async function remoteBase(settings: Settings): Promise<string> {
  return resolveDataUrl(settings.webdavUrl ?? "").replace(/data\.json$/, "");
}

export function createTodoStore(adapter: PlatformAdapter) {
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingAutoSync = false;
  let initializing = false;
  let pendingPersistDb: DB | null = null;
  let persistDraining = false;
  let persistChain: Promise<void> = Promise.resolve();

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

    const scheduleAutoSync = (db: DB) => {
      if (!get().ready) return;
      const s = db.settings;
      if (!s.webdavUrl || !s.webdavUser) return;
      if (get().sync.running) {
        pendingAutoSync = true;
        return;
      }
      if (autoSyncTimer) {
        clearTimeout(autoSyncTimer);
        autoSyncTimer = null;
      }
      autoSyncTimer = setTimeout(() => {
        autoSyncTimer = null;
        const latest = get();
        if (!latest.ready || latest.sync.running) return;
        if (!latest.db.settings.webdavUrl || !latest.db.settings.webdavUser) return;
        void latest.syncNow();
      }, 600);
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
          const nextSteps = enforceEntityListMonotonic(pt.steps ?? [], t.steps ?? []);
          const nextAttachments = enforceEntityListMonotonic(
            pt.attachments ?? [],
            t.attachments ?? [],
          );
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
        scheduleAutoSync(next);
      }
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
      view: { type: "smart", id: "myday" },
      selectedTaskId: null,
      query: "",
      saving: "idle",
      saveError: null,
      sync: { running: false, message: null, error: null },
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

          setActiveLocale(resolveLocale(db.settings.language));
          await kvSetSafe(DEVICE_KEY, db.deviceId);
          set({
            db,
            ready: true,
            loadWarning: loadRes.warning ?? null,
            loadError: null,
          });
          await persist(db);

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
        if (!get().db.settings.confirmBeforeDelete) {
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

      deleteList: (id) => {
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
              : { type: "smart", id: "myday" },
            selectedTaskId: null,
          });
        }
      },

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

      deleteGroup: (id) => {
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
      },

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

      updateTask: (id, patch) => {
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
          return { ...next, ...touch(deviceId) };
        });
      },

      toggleComplete: (id) => {
        const db = get().db;
        const task = db.tasks.find((t) => t.id === id && !t.deletedAt);
        if (!task) return;
        // 日程没有完成语义，忽略完成切换
        if (isEventTask(task)) return;
        const now = nowMs();
        if (!task.completed) {
          let nextTask: Task | null = null;
          const nextDate = nextDateForTask(task, dateToISO(new Date(now)));
          if (nextDate) {
            const key = `${task.seriesId ?? task.id}:${nextDate}`;
            const exists = db.tasks.some(
              (t) => !t.deletedAt && t.occurrenceKey === key,
            );
            if (!exists) nextTask = buildNextTask(db.deviceId, task, nextDate);
          }
          commit((d) => ({
            ...d,
            tasks: [
              ...d.tasks.map((t) =>
                t.id === id
                  ? {
                      ...t,
                      completed: true,
                      completedAt: now,
                      ...touch(d.deviceId),
                    }
                  : t,
              ),
              ...(nextTask ? [nextTask] : []),
            ],
          }));
          adapter.onFeedback?.("task-complete", db.settings);
          if (db.settings.playCompletionSound) {
            adapter.playCompletionSound?.();
          }
        } else {
          commit((d) => ({
            ...d,
            tasks: d.tasks.map((t) =>
              t.id === id
                ? {
                    ...t,
                    completed: false,
                    completedAt: undefined,
                    ...touch(d.deviceId),
                  }
                : t,
            ),
          }));
          adapter.onFeedback?.("task-uncomplete", db.settings);
        }
      },

      deleteTask: (id) => {
        const now = nowMs();
        updateTaskWith(id, (t, deviceId) => ({
          ...t,
          deletedAt: now,
          ...touch(deviceId),
        }));
        if (get().selectedTaskId === id) set({ selectedTaskId: null });
      },

      restoreTask: (id) => {
        commit((db) => {
          const validLists = new Set(
            db.lists.filter((l) => !l.deletedAt).map((l) => l.id),
          );
          return {
            ...db,
            tasks: db.tasks.map((t) =>
              t.id === id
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
          ...t,
          deletedAt: t.deletedAt ?? now,
          purged: true,
          ...touch(deviceId),
        }));
      },

      emptyTrash: () => {
        commit((db) => ({
          ...db,
          tasks: db.tasks.map((t) =>
            t.deletedAt && !t.purged
              ? { ...t, purged: true, ...touch(db.deviceId) }
              : t,
          ),
        }));
      },

      batchComplete: (ids, completed) => {
        if (ids.length === 0) return;
        const idSet = new Set(ids);
        const now = nowMs();
        commit((db) => ({
          ...db,
          tasks: db.tasks.map((t) =>
            idSet.has(t.id) && !t.deletedAt
              ? {
                  ...t,
                  completed,
                  completedAt: completed ? now : undefined,
                  ...touch(db.deviceId),
                }
              : t,
          ),
        }));
      },

      batchMoveToList: (ids, listId) => {
        if (ids.length === 0) return;
        const idSet = new Set(ids);
        commit((db) => ({
          ...db,
          tasks: db.tasks.map((t) =>
            idSet.has(t.id) && !t.deletedAt
              ? { ...t, listId, ...touch(db.deviceId) }
              : t,
          ),
        }));
      },

      batchDelete: (ids) => {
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
      },

      batchSetPriority: (ids, priority) => {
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
      },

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

      moveTask: (id, listId) => {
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
      },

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

      setTaskTimeblock: (id, timeblock) => {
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
      },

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
          const password = (await adapter.secretGet("webdav-password")) ?? "";
          const base = await remoteBase(settings);
          const b64 = await adapter.webdavDownloadBinary(
            base + relPath,
            settings.webdavUser,
            password,
          );
          if (!b64) return false;
          await adapter.attachmentSave(relPath, b64);
          return true;
        } catch {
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
        const merged = mergeDB(get().db, normalizeDb(validated)).db;
        get().replaceDb(merged);
      },

      exportCsv: async (path) => {
        const db = get().db;
        const listById = new Map(db.lists.map((l) => [l.id, l]));
        const colList = t("csv.list");
        const colKind = t("csv.kind");
        const colTitle = t("csv.title");
        const colNotes = t("csv.notes");
        const colStartDate = t("csv.startDate");
        const colStartTime = t("csv.startTime");
        const colDueDate = t("csv.dueDate");
        const colDueTime = t("csv.dueTime");
        const colAllDay = t("csv.allDay");
        const colTimeblock = t("csv.timeblock");
        const colImportant = t("csv.important");
        const colCompleted = t("csv.completed");
        const colSteps = t("csv.steps");
        const yesLabel = t("common.yes");
        const eventLabel = t("task.kind.event");
        const todoLabel = t("task.kind.todo");
        const rows = activeTasks(db).map((task) => {
          const list = listById.get(task.listId);
          const isEvent = isEventTask(task);
          const tb = !isEvent ? sanitizeTaskTimeblock(task.timeblock) : undefined;
          return {
            [colList]: list ? displayListName(list) : "",
            [colKind]: isEvent ? eventLabel : todoLabel,
            [colTitle]: task.title,
            [colNotes]: task.notes ?? "",
            [colStartDate]: task.startDate ?? "",
            [colStartTime]: task.startTime ?? "",
            [colDueDate]: task.dueDate ?? "",
            [colDueTime]: task.dueTime ?? "",
            [colAllDay]: isEvent && task.isAllDay ? yesLabel : "",
            [colTimeblock]: tb ? `${tb.date} ${tb.startTime}-${tb.endTime}` : "",
            [colImportant]: task.importance === "high" ? yesLabel : "",
            [colCompleted]: !isEvent && task.completed ? yesLabel : "",
            [colSteps]: task.steps
              .filter((s) => !s.deletedAt)
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((s) => `${s.completed ? "[x]" : "[ ]"} ${s.title}`)
              .join(" | "),
          };
        });
        const csv = Papa.unparse(rows);
        await adapter.exportData(path, "\uFEFF" + csv);
      },

      importCsv: async (path) => {
        const text = await adapter.importData(path);
        const parsed = Papa.parse<Record<string, string>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        if (parsed.errors.length > 0 && parsed.data.length === 0) {
          throw new Error(t("csv.parseError", { msg: parsed.errors[0].message }));
        }
        let db = get().db;
        const now = nowMs();
        const lists = [...db.lists];
        const tasks = [...db.tasks];
        const findOrCreateList = (name: string): string => {
          const target = name.trim();
          if (!target || target === "任务" || target === "Tasks") {
            const def = lists.find((l) => l.id === DEFAULT_LIST_ID && !l.deletedAt);
            if (def) return def.id;
          }
          const finalName = target || t("list.defaultName");
          const existing = lists.find((l) => !l.deletedAt && l.name === finalName);
          if (existing) return existing.id;
          const id = uid("list");
          lists.push({
            id,
            name: finalName,
            order: activeLists({ ...db, lists }).length,
            createdAt: now,
            updatedAt: now,
            updatedBy: db.deviceId,
          });
          return id;
        };
        for (const row of parsed.data) {
          const title = (row["标题"] ?? row["Title"] ?? row["title"] ?? "").trim();
          if (!title) continue;
          const listId = findOrCreateList(row["列表"] ?? row["List"] ?? row["list"] ?? "");
          const kindRaw = (row["类型"] ?? row["Kind"] ?? row["kind"] ?? "").trim().toLowerCase();
          const startRaw = (row["开始日期"] ?? row["Start Date"] ?? row["startDate"] ?? "").trim();
          const startDate = /^\d{4}-\d{2}-\d{2}$/.test(startRaw) ? startRaw : undefined;
          const startTimeRaw = (row["开始时间"] ?? row["Start Time"] ?? row["startTime"] ?? "").trim();
          const startTime = /^\d{2}:\d{2}$/.test(startTimeRaw) ? startTimeRaw : undefined;
          const dueRaw = (row["截止日期"] ?? row["Due Date"] ?? row["due"] ?? "").trim();
          const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : undefined;
          const dueTimeRaw = (row["截止时间"] ?? row["Due Time"] ?? row["dueTime"] ?? "").trim();
          const dueTime = /^\d{2}:\d{2}$/.test(dueTimeRaw) ? dueTimeRaw : undefined;
          const isEvent =
            kindRaw === "event" ||
            kindRaw === "日程" ||
            (kindRaw === "" && Boolean(startDate));
          const allDayRaw = (row["全天"] ?? row["All Day"] ?? row["allDay"] ?? "").trim().toLowerCase();
          const isAllDay = isEvent
            ? allDayRaw
              ? ["是", "true", "yes", "1"].includes(allDayRaw)
              : !startTime && !dueTime
            : undefined;
          const tbRaw = (
            row["专注时段"] ??
            row["Focus Timeblock"] ??
            row["timeblock"] ??
            ""
          ).trim();
          const tbMatch = !isEvent
            ? tbRaw.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})[-–](\d{2}:\d{2})$/)
            : null;
          const timeblock = tbMatch
            ? sanitizeTaskTimeblock({
                date: tbMatch[1],
                startTime: tbMatch[2],
                endTime: tbMatch[3],
              })
            : undefined;
          const important = ["是", "true", "yes", "1", "high"].includes(
            (row["重要"] ?? row["Important"] ?? row["important"] ?? "").trim().toLowerCase(),
          );
          const completed =
            !isEvent &&
            ["是", "true", "yes", "1"].includes(
              (row["已完成"] ?? row["Completed"] ?? row["completed"] ?? "").trim().toLowerCase(),
            );
          const steps = (row["步骤"] ?? row["Steps"] ?? row["steps"] ?? "")
            .split("|")
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part, index) => {
              const isDone = /^\[x\]/i.test(part);
              const step = createStep(
                db.deviceId,
                part.replace(/^\[[ x]\]\s*/i, ""),
                index,
              );
              step.completed = isDone;
              return step;
            });
          const order =
            Math.max(
              -1,
              ...tasks.filter((t) => t.listId === listId && !t.deletedAt).map((t) => t.order),
            ) + 1;
          const schedule = normalizeTaskSchedule(
            {
              startDate: isEvent ? (startDate ?? dueDate) : undefined,
              startTime: isEvent ? startTime : undefined,
              dueDate: isEvent ? (dueDate ?? startDate) : dueDate,
              dueTime,
              isAllDay,
            },
            undefined,
            { kind: isEvent ? "event" : "todo" },
          );
          const task = createTask(db.deviceId, {
            listId,
            kind: isEvent ? "event" : "todo",
            title,
            notes: (row["备注"] ?? row["Notes"] ?? row["notes"] ?? "").trim() || undefined,
            ...schedule,
            timeblock,
            importance: important ? "high" : "normal",
            completed,
            completedAt: completed ? now : undefined,
            steps,
            order,
          });
          tasks.push(task);
        }
        db = { ...db, lists, tasks };
        get().replaceDb(db);
      },

      syncNow: async () => {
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
        try {
          const password = (await adapter.secretGet("webdav-password")) ?? "";
          const passphrase = s.webdavEncrypt
            ? ((await adapter.secretGet("sync-passphrase")) ?? "")
            : "";
          const cfg: SyncConfig = {
            url: s.webdavUrl,
            user: s.webdavUser,
            password,
            encrypt: Boolean(s.webdavEncrypt),
            passphrase,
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

          const outcome = await doSyncWith(localForSync, cfg, adapter);

          // 附件：把本地已有、尚未上传的文件推上去（任务附件 + 列表/智能视图主题图 + 头像）
          try {
            const base = await remoteBase(s);
            const uploadedRaw = (await kvGetSafe(UPLOADED_KEY)) ?? "{}";
            let uploadedByBase: Record<string, string[]> = {};
            try {
              const parsed = JSON.parse(uploadedRaw) as unknown;
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                uploadedByBase = parsed as Record<string, string[]>;
              }
            } catch {
              uploadedByBase = {};
            }
            const known = new Set(
              Array.isArray(uploadedByBase[base]) ? uploadedByBase[base] : [],
            );
            const files = new Map<string, string>();
            for (const t of outcome.db.tasks) {
              for (const a of t.attachments ?? []) {
                if (!a.deletedAt) files.set(a.relPath, a.relPath);
              }
            }
            for (const list of outcome.db.lists) {
              if (list.theme?.image?.relPath) {
                files.set(list.theme.image.relPath, list.theme.image.relPath);
              }
            }
            for (const entry of Object.values(outcome.db.shared ?? {})) {
              const val = entry?.value as
                | (ListTheme & SharedProfile)
                | undefined;
              if (val?.image?.relPath) {
                files.set(val.image.relPath, val.image.relPath);
              }
              if (val?.avatar?.relPath) {
                files.set(val.avatar.relPath, val.avatar.relPath);
              }
            }

            for (const relPath of files.keys()) {
              if (known.has(relPath)) continue;
              if (!(await adapter.attachmentExists(relPath))) continue;
              const b64 = await adapter.attachmentRead(relPath);
              const uploadRes = await adapter.webdavUploadBinary(
                base + relPath,
                cfg.user,
                cfg.password,
                b64,
              );
              if (uploadRes && uploadRes.status >= 200 && uploadRes.status < 300) {
                known.add(relPath);
              } else {
                log.warn("Attachment upload returned non-2xx status", {
                  relPath,
                  status: uploadRes?.status,
                });
              }
            }
            uploadedByBase[base] = [...known];
            await kvSetSafe(UPLOADED_KEY, JSON.stringify(uploadedByBase));
          } catch (err) {
            /* 附件同步失败不影响主数据 */
            log.warn("Attachment sync failed (non-fatal)", {
              error: formatLogError(err),
            });
          }

          // 合并同步期间本地可能发生的新编辑与设置变更，避免旧快照覆盖最新本地状态
          const latest = get().db;
          const reconciled = mergeDB(latest, outcome.db).db;
          const next: DB = {
            ...reconciled,
            settings: { ...latest.settings, lastSyncAt: Date.now() },
          };
          get().replaceDb(next);
          set({
            sync: { running: false, message: outcome.message, error: null },
          });
          if (pendingAutoSync) {
            pendingAutoSync = false;
            scheduleAutoSync(get().db);
          }
        } catch (err) {
          pendingAutoSync = false;
          log.error("WebDAV sync failed", { error: formatLogError(err) });
          set({
            sync: { running: false, message: null, error: String(err) },
          });
        }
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
