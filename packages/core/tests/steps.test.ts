import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  completeRatio,
  createDB,
  createTodoStore,
  mergeDB,
  type DB,
  type PlatformAdapter,
} from "@dolatodo/core";

function createMemoryAdapter(initial?: DB | null): PlatformAdapter {
  const kv = new Map<string, string>();
  const secrets = new Map<string, string>();
  let storedDb: DB | null = initial ?? null;
  return {
    loadDb: async () => ({ db: storedDb, path: "memory://todo-data.json" }),
    saveDb: async (db) => {
      storedDb = db;
    },
    exportData: async () => {},
    importData: async () => "{}",
    attachmentAdd: async () => {
      throw new Error("not implemented");
    },
    attachmentRead: async () => "",
    attachmentSave: async () => {},
    attachmentExists: async () => false,
    attachmentDelete: async () => {},
    attachmentReveal: async () => {},
    secretSet: async (k, v) => {
      secrets.set(k, v);
    },
    secretGet: async (k) => secrets.get(k) ?? null,
    secretDelete: async (k) => {
      secrets.delete(k);
    },
    cryptoEncrypt: async (_p, plain) => plain,
    cryptoDecrypt: async (_p, payload) => payload,
    webdavTest: async () => ({ status: 207 }),
    webdavDownload: async () => null,
    webdavUpload: async () => ({ status: 201, precondition: false }),
    webdavMkcol: async () => ({ status: 201 }),
    webdavUploadBinary: async () => ({ status: 201 }),
    webdavDownloadBinary: async () => null,
    kvGet: (k) => kv.get(k) ?? null,
    kvSet: (k, v) => {
      kv.set(k, v);
    },
    kvGetSync: (k) => kv.get(k) ?? null,
  };
}

describe("step reordering", () => {
  it("reorders active steps sequentially and preserves tombstoned steps", async () => {
    const adapter = createMemoryAdapter(createDB("dev_a"));
    const store = createTodoStore(adapter);
    await store.getState().init();

    const taskId = store.getState().addTask({
      listId: DEFAULT_LIST_ID,
      title: "Launch checklist",
    });
    expect(taskId).toBeTruthy();

    store.getState().addStep(taskId!, "First");
    store.getState().addStep(taskId!, "Second");
    store.getState().addStep(taskId!, "Third");
    store.getState().addStep(taskId!, "Removed");

    const before = store.getState().db.tasks.find((t) => t.id === taskId)!;
    const [s1, s2, s3, s4] = before.steps;
    store.getState().deleteStep(taskId!, s4.id);

    store.getState().reorderSteps(taskId!, [s3.id, s1.id, s2.id]);

    const after = store.getState().db.tasks.find((t) => t.id === taskId)!;
    const active = after.steps
      .filter((s) => !s.deletedAt)
      .sort((a, b) => a.order - b.order);
    expect(active.map((s) => s.title)).toEqual(["Third", "First", "Second"]);
    expect(active.map((s) => s.order)).toEqual([0, 1, 2]);

    const deleted = after.steps.find((s) => s.id === s4.id);
    expect(deleted?.deletedAt).toBeDefined();
    expect(deleted?.order).toBe(s4.order);
  });

  it("syncs reordered step order cleanly via mergeDB", async () => {
    const base = createDB("dev_a");
    const adapterA = createMemoryAdapter(base);
    const storeA = createTodoStore(adapterA);
    await storeA.getState().init();

    const taskId = storeA.getState().addTask({
      listId: DEFAULT_LIST_ID,
      title: "Sync steps",
    })!;
    storeA.getState().addStep(taskId, "Alpha");
    storeA.getState().addStep(taskId, "Beta");
    storeA.getState().addStep(taskId, "Gamma");

    const snapshot = structuredClone(storeA.getState().db);
    snapshot.deviceId = "dev_b";

    const [a, b, c] = storeA.getState().db.tasks.find((t) => t.id === taskId)!.steps;
    await new Promise((r) => setTimeout(r, 5));
    const storeB = createTodoStore(createMemoryAdapter(snapshot));
    await storeB.getState().init();
    storeB.getState().reorderSteps(taskId, [c.id, b.id, a.id]);

    const merged = mergeDB(storeA.getState().db, storeB.getState().db).db;
    const mergedTask = merged.tasks.find((t) => t.id === taskId)!;
    const orderedTitles = mergedTask.steps
      .filter((s) => !s.deletedAt)
      .sort((x, y) => x.order - y.order)
      .map((s) => s.title);

    expect(orderedTitles).toEqual(["Gamma", "Beta", "Alpha"]);
  });

  it("completeRatio ignores soft-deleted steps", async () => {
    const adapter = createMemoryAdapter(createDB("dev_a"));
    const store = createTodoStore(adapter);
    await store.getState().init();

    const taskId = store.getState().addTask({
      listId: DEFAULT_LIST_ID,
      title: "Ratio check",
    })!;
    store.getState().addStep(taskId, "Done step");
    store.getState().addStep(taskId, "Deleted step");
    const task = store.getState().db.tasks.find((t) => t.id === taskId)!;
    store.getState().toggleStep(taskId, task.steps[0].id);
    store.getState().deleteStep(taskId, task.steps[1].id);

    const updated = store.getState().db.tasks.find((t) => t.id === taskId)!;
    expect(completeRatio(updated)).toBe(1);
  });
});
