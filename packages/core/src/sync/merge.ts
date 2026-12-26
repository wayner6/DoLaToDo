import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_LIST_ID,
  isExpiredTrash,
  preserveUnknownTopLevelFields,
  repairOrphans,
  scrubPurgedTask,
  type Attachment,
  type DB,
  type Step,
  type Task,
  type TaskGroup,
  type TaskList,
} from "../domain/model";

interface Entity {
  id: string;
  listId?: string;
  groupId?: string;
  order?: number;
  orderUpdatedAt?: number;
  orderUpdatedBy?: string;
  updatedAt: number;
  updatedBy?: string;
  deletedAt?: number;
  purged?: boolean;
}

const TOMBSTONE_TTL = 60 * 86400000; // 60 天

function pickNewer<T extends Entity>(a: T, b: T): T {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  // 回收站到期自动清空时不改 updatedAt，平局时以已清空的一方为准
  if (Boolean(a.purged) !== Boolean(b.purged)) return a.purged ? a : b;
  const ua = a.updatedBy ?? "";
  const ub = b.updatedBy ?? "";
  if (ua !== ub) return ua > ub ? a : b;
  // repairOrphans 修改 listId/groupId 时不改 updatedAt，平局时按固定规则选择，保证与合并方向无关
  if (a.listId !== b.listId) {
    const aNonDefault = a.listId !== undefined && a.listId !== DEFAULT_LIST_ID;
    const bNonDefault = b.listId !== undefined && b.listId !== DEFAULT_LIST_ID;
    if (aNonDefault !== bNonDefault) return aNonDefault ? a : b;
    return (a.listId ?? "") > (b.listId ?? "") ? a : b;
  }
  if (a.groupId !== b.groupId) {
    const aHasGroup = Boolean(a.groupId);
    const bHasGroup = Boolean(b.groupId);
    if (aHasGroup !== bHasGroup) return aHasGroup ? a : b;
    return (a.groupId ?? "") > (b.groupId ?? "") ? a : b;
  }
  return a;
}

function mergeOrderFields<T extends Entity>(base: T, a: T, b: T): T {
  if (a.order === undefined && b.order === undefined) return base;
  const compareOrder = (x: T, y: T): number => {
    const xOrdTs = x.orderUpdatedAt ?? 0;
    const yOrdTs = y.orderUpdatedAt ?? 0;
    if (xOrdTs !== yOrdTs) return xOrdTs - yOrdTs;
    if (x.updatedAt !== y.updatedAt) return x.updatedAt - y.updatedAt;
    const xBy = x.orderUpdatedBy ?? x.updatedBy ?? "";
    const yBy = y.orderUpdatedBy ?? y.updatedBy ?? "";
    if (xBy !== yBy) return xBy < yBy ? -1 : 1;
    const xOrd = x.order ?? 0;
    const yOrd = y.order ?? 0;
    if (xOrd !== yOrd) return xOrd - yOrd;
    const xOrdBy = x.orderUpdatedBy ?? "";
    const yOrdBy = y.orderUpdatedBy ?? "";
    if (xOrdBy !== yOrdBy) return xOrdBy < yOrdBy ? -1 : 1;
    return 0;
  };
  const orderWinner = compareOrder(a, b) >= 0 ? a : b;
  if (
    orderWinner.order === base.order &&
    orderWinner.orderUpdatedAt === base.orderUpdatedAt &&
    orderWinner.orderUpdatedBy === base.orderUpdatedBy
  ) {
    return base;
  }
  const next = { ...base, order: orderWinner.order };
  if (orderWinner.orderUpdatedAt !== undefined) {
    next.orderUpdatedAt = orderWinner.orderUpdatedAt;
  } else {
    delete next.orderUpdatedAt;
  }
  if (orderWinner.orderUpdatedBy !== undefined) {
    next.orderUpdatedBy = orderWinner.orderUpdatedBy;
  } else {
    delete next.orderUpdatedBy;
  }
  return next;
}

function mergeEntities<T extends Entity>(a: T[], b: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of a) map.set(item.id, item);
  for (const item of b) {
    const existing = map.get(item.id);
    map.set(
      item.id,
      existing ? mergeOrderFields(pickNewer(existing, item), existing, item) : item,
    );
  }
  return [...map.values()];
}

function sortByOrder<T extends Entity>(items: T[]): T[] {
  return [...items].sort((x, y) => {
    const ox = x.order ?? 0;
    const oy = y.order ?? 0;
    if (ox !== oy) return ox - oy;
    return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
  });
}

function mergeSteps(local: Step[], remote: Step[]): Step[] {
  return mergeEntities(local, remote).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

function mergeAttachments(local: Attachment[], remote: Attachment[]): Attachment[] {
  return mergeEntities(local, remote).sort((a, b) => a.id.localeCompare(b.id));
}

/** purged 仍按 updatedAt 参与比较（之后从备份恢复的能胜出），但胜出后只保留清空后的内容 */
function mergeTasks(local: Task[], remote: Task[], now: number): Task[] {
  const map = new Map<string, Task>();
  for (const t of local) map.set(t.id, t);
  for (const remoteTask of remote) {
    const localTask = map.get(remoteTask.id);
    if (!localTask) {
      map.set(remoteTask.id, remoteTask);
      continue;
    }
    const base = mergeOrderFields(
      pickNewer(localTask, remoteTask),
      localTask,
      remoteTask,
    );
    map.set(remoteTask.id, {
      ...base,
      steps: mergeSteps(localTask.steps ?? [], remoteTask.steps ?? []),
      attachments: mergeAttachments(
        localTask.attachments ?? [],
        remoteTask.attachments ?? [],
      ),
    });
  }
  return [...map.values()].map((task) =>
    task.purged || isExpiredTrash(task, now) ? scrubPurgedTask(task) : task,
  );
}

/** 两台设备都生成了同一重复实例时，只保留一份 */
function dedupeOccurrences(tasks: Task[]): Task[] {
  const byKey = new Map<string, Task>();
  const result: Task[] = [];
  for (const task of tasks) {
    if (!task.occurrenceKey) {
      result.push(task);
      continue;
    }
    const existing = byKey.get(task.occurrenceKey);
    if (!existing) {
      byKey.set(task.occurrenceKey, task);
      result.push(task);
    } else {
      const winner = pickNewer(existing, task);
      byKey.set(task.occurrenceKey, winner);
      const idx = result.indexOf(existing);
      if (idx >= 0) result[idx] = winner;
    }
  }
  return result;
}

function purgeTombstones<T extends Entity>(items: T[], now: number): T[] {
  return items.filter((it) => !it.deletedAt || now - it.deletedAt < TOMBSTONE_TTL);
}

function mergeShared(local: DB["shared"], remote: DB["shared"]): DB["shared"] {
  const out: DB["shared"] = { ...local };
  for (const [key, rv] of Object.entries(remote ?? {})) {
    const lv = out[key];
    if (!lv) {
      out[key] = rv;
      continue;
    }
    if (rv.updatedAt > lv.updatedAt) out[key] = rv;
    else if (rv.updatedAt === lv.updatedAt && (rv.updatedBy ?? "") > (lv.updatedBy ?? ""))
      out[key] = rv;
  }
  return out;
}

export interface MergeOutcome {
  db: DB;
  changed: boolean;
}

/** 合并本地与远端文档；本地设置（窗口/界面）不被覆盖 */
export function mergeDB(local: DB, remote: DB): MergeOutcome {
  const now = Date.now();
  const lists: TaskList[] = sortByOrder(
    purgeTombstones(mergeEntities(local.lists ?? [], remote.lists ?? []), now),
  );
  const groups: TaskGroup[] = sortByOrder(
    purgeTombstones(mergeEntities(local.groups ?? [], remote.groups ?? []), now),
  );
  const tasks = sortByOrder(
    purgeTombstones(dedupeOccurrences(mergeTasks(local.tasks ?? [], remote.tasks ?? [], now)), now),
  ).map((t) => ({
    ...t,
    steps: purgeTombstones(t.steps ?? [], now),
    attachments: purgeTombstones(t.attachments ?? [], now),
  }));
  const shared = mergeShared(local.shared ?? {}, remote.shared ?? {});

  const mergedBase: DB = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    deviceId: local.deviceId,
    lists,
    groups,
    tasks,
    shared,
    settings: local.settings,
  };
  const merged = repairOrphans(
    preserveUnknownTopLevelFields(mergedBase, local, remote),
  );

  return { db: merged, changed: fingerprint(merged) !== fingerprint(local) };
}

/** 用于判断同步是否有实际变化的稳定指纹 */
export function fingerprint(db: DB): string {
  const sortedShared: DB["shared"] = {};
  for (const key of Object.keys(db.shared ?? {}).sort((a, b) => a.localeCompare(b))) {
    sortedShared[key] = db.shared[key];
  }
  return JSON.stringify({
    lists: [...db.lists].sort((a, b) => a.id.localeCompare(b.id)),
    groups: [...(db.groups ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    tasks: [...db.tasks]
      .sort((a, b) => a.id.localeCompare(b.id))
      // 旧版给每条任务都写了 myDay；不忽略它，新旧版本同时使用时会反复互相上传
      .map((task) => task as Task & { myDay?: unknown })
      .map(({ steps, attachments, myDay: _removed, ...rest }) => ({
        ...rest,
        steps: [...(steps ?? [])].sort((x, y) => x.id.localeCompare(y.id)),
        attachments: [...(attachments ?? [])].sort((x, y) => x.id.localeCompare(y.id)),
      })),
    shared: sortedShared,
  });
}
