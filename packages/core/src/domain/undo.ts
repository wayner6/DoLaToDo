import { scrubPurgedTask, type DB, type Task } from "./model";

const COLLECTIONS = ["tasks", "lists", "groups"] as const;
type Collection = (typeof COLLECTIONS)[number];
type Entity = { id: string; updatedAt: number } & Record<string, unknown>;

/** 时间戳由撤销时重新生成，不参与比较和还原 */
const STAMPS = new Set(["updatedAt", "updatedBy", "orderUpdatedAt", "orderUpdatedBy"]);

interface FieldChange {
  before: unknown;
  after: unknown;
}

export interface UndoPatch {
  changed: { kind: Collection; id: string; fields: Record<string, FieldChange> }[];
  /** 操作中新生成的任务（重复任务的下一次），撤销时一并移除 */
  added: Task[];
}

const bump = (previous: number, now: number) => Math.max(now, previous + 1);

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

function changedFields(before: Entity, after: Entity): Record<string, FieldChange> {
  const fields: Record<string, FieldChange> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (STAMPS.has(key) || same(before[key], after[key])) continue;
    fields[key] = { before: before[key], after: after[key] };
  }
  return fields;
}

/** 对比操作前后的数据，只记录这次操作动过的字段 */
export function captureUndo(before: DB, after: DB): UndoPatch | null {
  const patch: UndoPatch = { changed: [], added: [] };
  for (const kind of COLLECTIONS) {
    if (before[kind] === after[kind]) continue;
    const previous = new Map(
      ((before[kind] ?? []) as unknown as Entity[]).map((e) => [e.id, e]),
    );
    for (const entity of (after[kind] ?? []) as unknown as Entity[]) {
      const old = previous.get(entity.id);
      if (old === entity) continue;
      if (!old) {
        if (kind === "tasks") patch.added.push(entity as unknown as Task);
        continue;
      }
      const fields = changedFields(old, entity);
      if (Object.keys(fields).length > 0) patch.changed.push({ kind, id: entity.id, fields });
    }
  }
  return patch.changed.length > 0 || patch.added.length > 0 ? patch : null;
}

/**
 * 逐字段还原。某个字段在操作之后又被改过（本机继续编辑或同步进来）时保留现值，
 * 所以撤销不会冲掉其他内容；还原的条目时间戳更新，能同步到其他设备。
 */
export function applyUndo(db: DB, patch: UndoPatch, actorId: string, now: number): DB {
  const next = { ...db };
  for (const kind of COLLECTIONS) {
    const changes = new Map(
      patch.changed.filter((c) => c.kind === kind).map((c) => [c.id, c.fields]),
    );
    if (changes.size === 0) continue;
    const restored = ((db[kind] ?? []) as unknown as Entity[]).map((entity) => {
      const fields = changes.get(entity.id);
      if (!fields) return entity;
      // 操作之后已被彻底删除，内容不在了，还原只会得到一条空任务
      if (entity.purged && fields.purged?.after !== true) return entity;
      const result: Entity = { ...entity };
      let content = false;
      let order = false;
      for (const [key, { before, after }] of Object.entries(fields)) {
        if (!same(entity[key], after)) continue;
        if (before === undefined) delete result[key];
        else result[key] = before;
        if (key === "order") order = true;
        else content = true;
      }
      if (order) {
        const last = (entity.orderUpdatedAt as number | undefined) ?? 0;
        result.orderUpdatedAt = bump(Math.max(last, entity.updatedAt), now);
        result.orderUpdatedBy = actorId;
      }
      if (content) {
        result.updatedAt = bump(entity.updatedAt, now);
        result.updatedBy = actorId;
      }
      return content || order ? result : entity;
    });
    (next as unknown as Record<Collection, unknown>)[kind] = restored;
  }
  const added = new Map(patch.added.map((task) => [task.id, task]));
  if (added.size > 0) {
    next.tasks = next.tasks.map((task) => {
      const original = added.get(task.id);
      // 新生成的那条已经被编辑过，就当作用户自己的任务留下
      if (!original || task.deletedAt || task.updatedAt !== original.updatedAt) return task;
      return scrubPurgedTask({
        ...task,
        deletedAt: now,
        purged: true,
        updatedAt: bump(task.updatedAt, now),
        updatedBy: actorId,
      });
    });
  }
  return next;
}
