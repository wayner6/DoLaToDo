import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  ORPHAN_ATTACHMENT_GRACE_MS,
  TRASH_RETENTION_MS,
  createDB,
  createStep,
  createTask,
  createTodoStore,
  mergeDB,
  prepareBackupRestore,
  scrubPurgedTask,
  type DB,
  type PlatformAdapter,
  type Task,
} from "@macrohard-todo/core";

const DAY = 86400000;
const NOW = new Date(2027, 0, 10, 9).getTime();

const attachment = (id: string, deletedAt?: number) => ({
  id,
  name: id,
  size: 1,
  mime: "text/plain",
  relPath: `attachments/${id}.txt`,
  updatedAt: 1,
  updatedBy: "dev",
  deletedAt,
});

function secret(patch: Partial<Task> = {}): Task {
  return {
    ...createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "secret",
      notes: "secret",
      tags: ["secret"],
      dueDate: "2027-01-10",
      steps: [createStep("dev", "secret", 0)],
      attachments: [attachment("secret")],
    }),
    id: "t",
    ...patch,
  };
}
const withTasks = (deviceId: string, ...tasks: Task[]): DB => ({ ...createDB(deviceId), tasks });

function makeStore(db: DB, files: string[] = [], kv = new Map<string, string>()) {
  const saved: DB[] = [];
  const disk = new Set(files);
  const adapter = {
    loadDb: async () => ({ db: structuredClone(db), path: "mem", status: "ok" }),
    saveDb: async (next: DB) => void saved.push(structuredClone(next)),
    kvGet: async (k: string) => kv.get(k) ?? null,
    kvSet: async (k: string, v: string) => void kv.set(k, v),
    attachmentList: async () => [...disk],
    attachmentDelete: async (p: string) => void disk.delete(p),
  } as unknown as PlatformAdapter;
  return { store: createTodoStore(adapter), saved, disk, kv, adapter };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("2.7 permanent deletion clears content", () => {
  it("purgeTask and emptyTrash leave nothing readable behind", async () => {
    const { store } = makeStore(withTasks("dev", secret(), secret({ id: "u", deletedAt: NOW - DAY })));
    await store.getState().init();
    store.getState().purgeTask("t");
    store.getState().emptyTrash();
    const { tasks } = store.getState().db;
    expect(tasks.map((t) => [t.id, t.purged])).toEqual([["t", true], ["u", true]]);
    expect(JSON.stringify(tasks)).not.toContain("secret");
  });

  it("does not take steps or attachments back from another device, in either direction", () => {
    const old = secret({ updatedAt: NOW - 1000 });
    const purged = scrubPurgedTask({ ...old, deletedAt: NOW, updatedAt: NOW });
    const a = withTasks("a", purged);
    const b = withTasks("b", old);
    for (const merged of [mergeDB(a, b).db, mergeDB(b, a).db]) {
      expect(JSON.stringify(merged.tasks)).not.toContain("secret");
    }
  });

  it("cleans up again when an older client merged content back into a purged task", () => {
    const dirty = secret({ purged: true, deletedAt: NOW, updatedAt: NOW });
    const merged = mergeDB(withTasks("a", scrubPurgedTask(dirty)), withTasks("b", dirty)).db;
    expect(JSON.stringify(merged.tasks)).not.toContain("secret");
  });

  it("clears expired trash on start without refreshing updatedAt, so a later restore elsewhere wins", async () => {
    const deleted = secret({ deletedAt: NOW - TRASH_RETENTION_MS - DAY, updatedAt: NOW - TRASH_RETENTION_MS - DAY });
    const { store, saved } = makeStore(withTasks("a", deleted));
    await store.getState().init();
    const cleared = store.getState().db.tasks[0];
    expect(cleared).toMatchObject({ purged: true, title: "", updatedAt: deleted.updatedAt });
    expect(JSON.stringify(saved[saved.length - 1].tasks)).not.toContain("secret");

    const restored = { ...deleted, deletedAt: undefined, updatedAt: deleted.updatedAt + DAY };
    for (const merged of [
      mergeDB(store.getState().db, withTasks("b", restored)).db,
      mergeDB(withTasks("b", restored), store.getState().db).db,
    ]) {
      expect(merged.tasks[0]).toMatchObject({ title: "secret", deletedAt: undefined });
    }
  });

  it("keeps a task that was restored from a backup after being purged", () => {
    const backup = withTasks("a", secret({ updatedAt: NOW - DAY }));
    const remote = withTasks("b", scrubPurgedTask(secret({ deletedAt: NOW, updatedAt: NOW + 5000 })));
    const restored = prepareBackupRestore(remote, backup).db;
    const merged = mergeDB(restored, remote).db;
    expect(merged.tasks[0]).toMatchObject({ title: "secret", steps: [{ title: "secret" }] });
    expect(merged.tasks[0].deletedAt).toBeUndefined();
  });
});

describe("2.8 local attachment cleanup", () => {
  const files = ["live", "trash", "removed", "purged", "theme", "avatar", "gone"].map(
    (id) => `attachments/${id}.txt`,
  );
  function db(): DB {
    const base = withTasks(
      "dev",
      secret({ id: "1", attachments: [attachment("live"), attachment("removed", NOW)] }),
      secret({ id: "2", deletedAt: NOW, attachments: [attachment("trash")] }),
      secret({ id: "3", deletedAt: NOW, purged: true, attachments: [attachment("purged")] }),
    );
    base.lists[0].theme = { image: { relPath: files[4] } } as DB["lists"][number]["theme"];
    base.shared = { profile: { value: { avatar: { relPath: files[5] } }, updatedAt: 1 } } as unknown as DB["shared"];
    return base;
  }

  it("only deletes files that stayed unreferenced longer than the grace period", async () => {
    const kv = new Map<string, string>();
    const first = makeStore(db(), files, kv);
    await first.store.getState().init();
    await vi.waitFor(() => expect(kv.get("mht-orphan-attachments")).toContain("gone"));
    expect(first.disk.size).toBe(files.length);

    // 回收站里的任务还没到期时附件要留着，所以只推进到刚过宽限期并保持任务仍在回收站
    vi.setSystemTime(NOW + ORPHAN_ATTACHMENT_GRACE_MS + 1);
    const later = db();
    later.tasks[1].deletedAt = NOW + ORPHAN_ATTACHMENT_GRACE_MS;
    const second = makeStore(later, files, kv);
    await second.store.getState().init();
    await vi.waitFor(() => expect(second.disk.size).toBe(4));
    expect([...second.disk]).toEqual([files[0], files[1], files[4], files[5]]);
  });

  it("does nothing when the data could not be loaded", async () => {
    const kv = new Map([["mht-orphan-attachments", JSON.stringify({ [files[0]]: 1 })]]);
    const { store, disk, adapter } = makeStore(createDB("dev"), files, kv);
    adapter.loadDb = async () => ({ db: null, path: "mem", status: "corrupt", warning: "bad" }) as never;
    await store.getState().init();
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.size).toBe(files.length);
  });

  it("restarts the clock for a file that is used again", async () => {
    const kv = new Map([["mht-orphan-attachments", JSON.stringify({ [files[0]]: 1, [files[6]]: 1 })]]);
    const { store, disk } = makeStore(db(), files, kv);
    await store.getState().init();
    await vi.waitFor(() => expect(disk.has(files[6])).toBe(false));
    expect(disk.has(files[0])).toBe(true);
    expect(JSON.parse(kv.get("mht-orphan-attachments")!)[files[0]]).toBeUndefined();
  });
});
