import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_LIST_ID,
  ensureDefaultList,
  nowMs,
  preserveUnknownTopLevelFields,
  repairOrphans,
  type Attachment,
  type DB,
  type Step,
  type Task,
  type TaskGroup,
  type TaskList,
} from "../domain/model";

export interface BackupRestoreDiff {
  /** 备份里有、当前没有（或当前已删除）的活跃条目数 */
  added: number;
  /** 两边都存在但内容不同的活跃条目数 */
  modified: number;
  /** 当前有、备份里没有（将被写入删除墓碑）的活跃条目数 */
  removed: number;
}

export interface BackupRestorePlan {
  db: DB;
  diff: BackupRestoreDiff;
}

function bumpTs(
  now: number,
  ...candidates: Array<number | undefined>
): number {
  let max = now;
  for (const c of candidates) {
    if (typeof c === "number" && Number.isFinite(c) && c + 1 > max) {
      max = c + 1;
    }
  }
  return max;
}

function stripMeta<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    if (
      key === "updatedAt" ||
      key === "updatedBy" ||
      key === "orderUpdatedAt" ||
      key === "orderUpdatedBy"
    ) {
      continue;
    }
    const val = obj[key];
    if (val === undefined) continue;
    if (key === "steps" && Array.isArray(val)) {
      out[key] = (val as Step[])
        .filter((s) => !s.deletedAt)
        .map((s) => stripMeta(s as unknown as Record<string, unknown>))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      continue;
    }
    if (key === "attachments" && Array.isArray(val)) {
      out[key] = (val as Attachment[])
        .filter((a) => !a.deletedAt)
        .map((a) => stripMeta(a as unknown as Record<string, unknown>))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      continue;
    }
    out[key] = val;
  }
  return out;
}

function contentEqual(a: unknown, b: unknown): boolean {
  return (
    JSON.stringify(stripMeta(a as Record<string, unknown>)) ===
    JSON.stringify(stripMeta(b as Record<string, unknown>))
  );
}

function restoreSubEntities<
  T extends { id: string; updatedAt: number; updatedBy?: string; deletedAt?: number },
>(
  currentItems: T[],
  backupItems: T[],
  deviceId: string,
  now: number,
): T[] {
  const currById = new Map(currentItems.map((i) => [i.id, i]));
  const bakActive = backupItems.filter((i) => !i.deletedAt);
  const bakActiveIds = new Set(bakActive.map((i) => i.id));
  const out: T[] = [];

  for (const bak of bakActive) {
    const curr = currById.get(bak.id);
    const ts = bumpTs(now, curr?.updatedAt, bak.updatedAt);
    if (!curr || curr.deletedAt || !contentEqual(curr, bak)) {
      const next: T = {
        ...bak,
        updatedAt: ts,
        updatedBy: deviceId,
      };
      delete next.deletedAt;
      out.push(next);
    } else {
      out.push(curr);
    }
  }

  for (const curr of currentItems) {
    if (bakActiveIds.has(curr.id)) continue;
    if (curr.deletedAt) {
      out.push(curr);
    } else {
      const ts = bumpTs(now, curr.updatedAt);
      out.push({
        ...curr,
        deletedAt: ts,
        updatedAt: ts,
        updatedBy: deviceId,
      });
    }
  }

  return out;
}

function restoreEntityCollection<
  T extends {
    id: string;
    updatedAt: number;
    updatedBy?: string;
    orderUpdatedAt?: number;
    orderUpdatedBy?: string;
    deletedAt?: number;
    purged?: boolean;
  },
>(
  currentItems: T[],
  backupItems: T[],
  deviceId: string,
  now: number,
  options?: {
    preserveId?: string;
    mapRestored?: (curr: T | undefined, bak: T, ts: number) => T;
    countDiff?: boolean;
  },
): { items: T[]; diff: BackupRestoreDiff } {
  const currById = new Map(currentItems.map((i) => [i.id, i]));
  const bakActive = backupItems.filter((i) => !i.deletedAt);
  const bakActiveIds = new Set(bakActive.map((i) => i.id));
  const diff: BackupRestoreDiff = { added: 0, modified: 0, removed: 0 };
  const out: T[] = [];

  for (const bak of bakActive) {
    const curr = currById.get(bak.id);
    const ts = bumpTs(
      now,
      curr?.updatedAt,
      curr?.orderUpdatedAt,
      bak.updatedAt,
      bak.orderUpdatedAt,
    );
    if (!curr || curr.deletedAt) {
      if (options?.countDiff) diff.added += 1;
      const base = options?.mapRestored ? options.mapRestored(curr, bak, ts) : bak;
      const next: T = {
        ...base,
        updatedAt: ts,
        updatedBy: deviceId,
        orderUpdatedAt: ts,
        orderUpdatedBy: deviceId,
      };
      delete next.deletedAt;
      delete next.purged;
      out.push(next);
    } else if (!contentEqual(curr, bak)) {
      if (options?.countDiff) diff.modified += 1;
      const base = options?.mapRestored ? options.mapRestored(curr, bak, ts) : bak;
      const next: T = {
        ...base,
        updatedAt: ts,
        updatedBy: deviceId,
        orderUpdatedAt: ts,
        orderUpdatedBy: deviceId,
      };
      delete next.deletedAt;
      delete next.purged;
      out.push(next);
    } else {
      out.push(curr);
    }
  }

  for (const curr of currentItems) {
    if (bakActiveIds.has(curr.id)) continue;
    if (options?.preserveId && curr.id === options.preserveId) {
      out.push(curr);
      continue;
    }
    if (curr.deletedAt) {
      out.push(curr);
    } else {
      if (options?.countDiff) diff.removed += 1;
      const ts = bumpTs(now, curr.updatedAt, curr.orderUpdatedAt);
      out.push({
        ...curr,
        deletedAt: ts,
        updatedAt: ts,
        updatedBy: deviceId,
      });
    }
  }

  return { items: out, diff };
}

/**
 * 准备从备份恢复：
 * - 保留本机 settings 和 deviceId
 * - 与当前内容有差异的条目用单调递增 updatedAt/orderUpdatedAt 刷新，确保下次同步时胜出
 * - 备份中不存在而当前存在的条目写入 deletedAt 墓碑，防止被远端复活
 * - 返回精确的新增/改回/删除统计供确认框展示
 */
export function prepareBackupRestore(
  currentDb: DB,
  backupDb: DB,
  now: number = nowMs(),
): BackupRestorePlan {
  const deviceId = currentDb.deviceId;
  const cleanBackup = repairOrphans(ensureDefaultList(backupDb));

  const listsRes = restoreEntityCollection<TaskList>(
    currentDb.lists ?? [],
    cleanBackup.lists ?? [],
    deviceId,
    now,
    { preserveId: DEFAULT_LIST_ID, countDiff: true },
  );

  const groupsRes = restoreEntityCollection<TaskGroup>(
    currentDb.groups ?? [],
    cleanBackup.groups ?? [],
    deviceId,
    now,
    { countDiff: true },
  );

  const tasksRes = restoreEntityCollection<Task>(
    currentDb.tasks ?? [],
    cleanBackup.tasks ?? [],
    deviceId,
    now,
    {
      countDiff: true,
      mapRestored: (curr, bak, ts) => ({
        ...bak,
        steps: restoreSubEntities(curr?.steps ?? [], bak.steps ?? [], deviceId, ts),
        attachments: restoreSubEntities(
          curr?.attachments ?? [],
          bak.attachments ?? [],
          deviceId,
          ts,
        ),
      }),
    },
  );

  const shared: DB["shared"] = { ...(currentDb.shared ?? {}) };
  for (const [key, bakVal] of Object.entries(cleanBackup.shared ?? {})) {
    const currVal = shared[key];
    if (!currVal || JSON.stringify(currVal.value) !== JSON.stringify(bakVal.value)) {
      const ts = bumpTs(now, currVal?.updatedAt, bakVal.updatedAt);
      shared[key] = {
        value: bakVal.value,
        updatedAt: ts,
        updatedBy: deviceId,
      };
    }
  }

  const nextBase: DB = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    deviceId,
    lists: listsRes.items,
    groups: groupsRes.items,
    tasks: tasksRes.items,
    shared,
    settings: currentDb.settings,
  };

  const db = repairOrphans(
    ensureDefaultList(preserveUnknownTopLevelFields(nextBase, currentDb, cleanBackup)),
  );

  return {
    db,
    diff: {
      added: listsRes.diff.added + groupsRes.diff.added + tasksRes.diff.added,
      modified:
        listsRes.diff.modified + groupsRes.diff.modified + tasksRes.diff.modified,
      removed:
        listsRes.diff.removed + groupsRes.diff.removed + tasksRes.diff.removed,
    },
  };
}
