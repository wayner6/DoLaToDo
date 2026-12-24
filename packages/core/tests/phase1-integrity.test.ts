import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createGroup,
  createStep,
  createTask,
  createTodoStore,
  doSyncWith,
  fingerprint,
  mergeDB,
  normalizeDb,
  prepareBackupRestore,
  type DB,
  type PlatformAdapter,
  type SyncConfig,
  type SyncTransport,
  type TaskList,
} from "@macrohard-todo/core";

function makeList(
  id: string,
  name: string,
  order: number,
  updatedAt: number,
  updatedBy: string,
  groupId?: string,
): TaskList {
  return {
    id,
    name,
    order,
    createdAt: updatedAt,
    updatedAt,
    updatedBy,
    groupId,
  };
}

function createMemoryAdapter(initial?: DB | null): PlatformAdapter {
  let stored: DB | null = initial ? structuredClone(initial) : null;
  const kv = new Map<string, string>();
  return {
    loadDb: async () => ({
      db: stored ? structuredClone(stored) : null,
      path: "/mem/todo-data.json",
      warning: null,
    }),
    saveDb: async (db) => {
      stored = structuredClone(db);
    },
    exportData: async () => {},
    importData: async () => "",
    attachmentAdd: async () => {
      throw new Error("not implemented");
    },
    attachmentRead: async () => "",
    attachmentSave: async () => {},
    attachmentExists: async () => false,
    attachmentDelete: async () => {},
    attachmentReveal: async () => {},
    secretSet: async () => {},
    secretGet: async () => null,
    secretDelete: async () => {},
    kvGet: async (k) => kv.get(k) ?? null,
    kvSet: async (k, v) => {
      kv.set(k, v);
    },
    cryptoEncrypt: async (_p, s) => s,
    cryptoDecrypt: async (_p, s) => s,
    webdavTest: async () => ({ status: 207 }),
    webdavDownload: async () => null,
    webdavUpload: async () => ({ status: 200, precondition: false }),
    webdavMkcol: async () => ({ status: 201 }),
    webdavUploadBinary: async () => ({ status: 200 }),
    webdavDownloadBinary: async () => null,
  };
}

describe("Phase 1.5: monotonic updatedAt under clock skew", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("bumps task, step, list, group, and shared updatedAt past future timestamps", async () => {
    const future = Date.now() + 3600_000; // remote phone clock 1 hour ahead
    const db = createDB("dev_desktop");
    const grp = { ...createGroup("dev_phone", "Work", 0), updatedAt: future };
    const lst = makeList("list_proj", "Project", 1, future, "dev_phone");
    const step = { ...createStep("dev_phone", "Step 1", 0), updatedAt: future };
    const task = {
      ...createTask("dev_phone", { listId: lst.id, title: "Phone title", order: 0 }),
      updatedAt: future,
      steps: [step],
    };
    db.groups.push(grp);
    db.lists.push(lst);
    db.tasks.push(task);
    db.shared["theme:all"] = { value: "blue", updatedAt: future, updatedBy: "dev_phone" };

    const store = createTodoStore(createMemoryAdapter(db));
    await store.getState().init();

    store.getState().updateTask(task.id, { title: "Desktop edited" });
    store.getState().updateStep(task.id, step.id, { title: "Step edited" });
    store.getState().renameList(lst.id, "Project renamed");
    store.getState().renameGroup(grp.id, "Work renamed");
    store.getState().setShared("theme:all", "green");

    const next = store.getState().db;
    const nextTask = next.tasks.find((t) => t.id === task.id)!;
    expect(nextTask.updatedAt).toBeGreaterThan(future);
    expect(nextTask.steps[0].updatedAt).toBeGreaterThan(future);
    expect(next.lists.find((l) => l.id === lst.id)!.updatedAt).toBeGreaterThan(future);
    expect(next.groups.find((g) => g.id === grp.id)!.updatedAt).toBeGreaterThan(future);
    expect(next.shared["theme:all"].updatedAt).toBeGreaterThan(future);
  });
});

describe("Phase 1.8: schemaVersion guard & unknown top-level field preservation", () => {
  it("refuses sync when remote schemaVersion is higher than supported", async () => {
    const local = createDB("dev_old");
    const remoteFuture = {
      ...createDB("dev_new"),
      schemaVersion: 2,
      futureField: { hello: "world" },
    };

    const transport: SyncTransport = {
      cryptoEncrypt: async (_p, s) => s,
      cryptoDecrypt: async (_p, s) => s,
      webdavTest: async () => ({ status: 207 }),
      webdavDownload: async () => ({
        body: JSON.stringify(remoteFuture),
        etag: '"v2"',
      }),
      webdavUpload: async () => ({ status: 200, precondition: false }),
      webdavMkcol: async () => ({ status: 201 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
    };
    const cfg: SyncConfig = {
      url: "https://dav.example/todo",
      user: "u",
      password: "p",
      encrypt: false,
    };

    await expect(doSyncWith(local, cfg, transport)).rejects.toThrow();
  });

  it("preserves unknown top-level fields during mergeDB and normalizeDb", () => {
    const local = {
      ...createDB("dev_a"),
      customLocalMeta: { a: 1 },
    } as DB & Record<string, unknown>;
    const remote = {
      ...createDB("dev_b"),
      customRemoteMeta: { b: 2 },
    } as DB & Record<string, unknown>;

    const merged = mergeDB(local, remote).db as DB & Record<string, unknown>;
    expect(merged.customLocalMeta).toEqual({ a: 1 });
    expect(merged.customRemoteMeta).toEqual({ b: 2 });

    const normalized = normalizeDb(merged) as DB & Record<string, unknown>;
    expect(normalized.customRemoteMeta).toEqual({ b: 2 });
  });
});

describe("Phase 1.7: orphan task and list repair", () => {
  it("reassigns active tasks in deleted/missing lists to DEFAULT_LIST_ID and clears missing groupId deterministically", () => {
    const now = 1_700_000_000_000;
    const devA = createDB("dev_a");
    const devB = createDB("dev_b");

    const grp = { ...createGroup("dev_a", "G", 0), updatedAt: now };
    const list1 = makeList("list_1", "L1", 1, now, "dev_a", grp.id);
    const list2 = makeList("list_2", "L2", 2, now, "dev_a", grp.id);

    devA.groups.push({ ...grp, deletedAt: now + 100, updatedAt: now + 100 });
    devA.lists.push({ ...list1, deletedAt: now + 100, updatedAt: now + 100 }, list2);

    const newTaskInDeletedList = {
      ...createTask("dev_b", { listId: list1.id, title: "Orphan task", order: 0 }),
      updatedAt: now + 200,
    };
    devB.groups.push(grp);
    devB.lists.push(list1, list2);
    devB.tasks.push(newTaskInDeletedList);

    const mergedA = mergeDB(devA, devB).db;
    const mergedB = mergeDB(devB, devA).db;

    const taskA = mergedA.tasks.find((t) => t.id === newTaskInDeletedList.id)!;
    const taskB = mergedB.tasks.find((t) => t.id === newTaskInDeletedList.id)!;
    expect(taskA.listId).toBe(DEFAULT_LIST_ID);
    expect(taskB.listId).toBe(DEFAULT_LIST_ID);
    expect(taskA.updatedAt).toBe(newTaskInDeletedList.updatedAt);

    const l2A = mergedA.lists.find((l) => l.id === list2.id)!;
    const l2B = mergedB.lists.find((l) => l.id === list2.id)!;
    expect(l2A.groupId).toBeUndefined();
    expect(l2B.groupId).toBeUndefined();

    // Both devices must converge to identical fingerprints without ping-pong uploads
    expect(fingerprint(mergedA)).toBe(fingerprint(mergedB));
  });
});

describe("Phase 1.4: independent orderUpdatedAt & minimal reorder writes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("only updates changed items and preserves content updatedAt on reorderTasks/reorderTaskIds/reorganizeLists/reorderGroups", async () => {
    const t0 = Date.now();
    const db = createDB("dev_desktop");
    const g1 = { ...createGroup("dev_desktop", "G1", 0), updatedAt: t0 };
    const g2 = { ...createGroup("dev_desktop", "G2", 1), updatedAt: t0 };
    const l1 = makeList("l1", "L1", 1, t0, "dev_desktop");
    const l2 = makeList("l2", "L2", 2, t0, "dev_desktop");
    const a = { ...createTask("dev_desktop", { listId: DEFAULT_LIST_ID, title: "A", order: 0 }), updatedAt: t0 };
    const b = { ...createTask("dev_desktop", { listId: DEFAULT_LIST_ID, title: "B", order: 1 }), updatedAt: t0 };
    const c = { ...createTask("dev_desktop", { listId: DEFAULT_LIST_ID, title: "C", order: 2 }), updatedAt: t0 };
    db.groups.push(g1, g2);
    db.lists.push(l1, l2);
    db.tasks.push(a, b, c);

    const store = createTodoStore(createMemoryAdapter(db));
    await store.getState().init();
    const beforeFp = fingerprint(store.getState().db);

    vi.advanceTimersByTime(5000);
    // Move B before A; C stays at index 2 (unchanged)
    store.getState().reorderTasks(DEFAULT_LIST_ID, [b.id, a.id, c.id]);

    const after = store.getState().db;
    const nextA = after.tasks.find((x) => x.id === a.id)!;
    const nextB = after.tasks.find((x) => x.id === b.id)!;
    const nextC = after.tasks.find((x) => x.id === c.id)!;

    expect(nextB.order).toBe(0);
    expect(nextA.order).toBe(1);
    expect(nextC.order).toBe(2);
    // Content updatedAt untouched for all 3
    expect(nextA.updatedAt).toBe(t0);
    expect(nextB.updatedAt).toBe(t0);
    expect(nextC.updatedAt).toBe(t0);
    // Only A & B get orderUpdatedAt; C stays untouched
    expect(nextA.orderUpdatedAt).toBeGreaterThan(t0);
    expect(nextB.orderUpdatedAt).toBeGreaterThan(t0);
    expect(nextC.orderUpdatedAt).toBeUndefined();
    // Fingerprint detects order change
    expect(fingerprint(after)).not.toBe(beforeFp);

    // Reorder groups: swap g2, g1
    store.getState().reorderGroups([g2.id, g1.id]);
    const nextG1 = store.getState().db.groups.find((x) => x.id === g1.id)!;
    expect(nextG1.order).toBe(1);
    expect(nextG1.updatedAt).toBe(t0);
    expect(nextG1.orderUpdatedAt).toBeGreaterThan(t0);

    // Reorganize lists: swap order of l2 (2 -> 0) while l1 stays at 1 (groupId unchanged)
    store.getState().reorganizeLists([
      { id: l2.id, groupId: undefined },
      { id: l1.id, groupId: undefined },
    ]);
    const nextL1 = store.getState().db.lists.find((x) => x.id === l1.id)!;
    const nextL2 = store.getState().db.lists.find((x) => x.id === l2.id)!;
    expect(nextL1.order).toBe(1);
    expect(nextL1.updatedAt).toBe(t0);
    expect(nextL1.orderUpdatedAt).toBeUndefined();
    expect(nextL2.order).toBe(0);
    expect(nextL2.updatedAt).toBe(t0);
    expect(nextL2.orderUpdatedAt).toBeGreaterThan(t0);
  });

  it("merges desktop reorder with mobile content edit without losing either", () => {
    const t0 = 1_700_000_000_000;
    const baseTask = {
      ...createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "Old title", order: 0 }),
      updatedAt: t0,
    };

    // Desktop drags order at t0 + 2000 (only bumps orderUpdatedAt)
    const desktopDb = createDB("dev_desktop");
    desktopDb.tasks.push({
      ...baseTask,
      order: 3,
      orderUpdatedAt: t0 + 2000,
      orderUpdatedBy: "dev_desktop",
    });

    // Phone edits title & notes at t0 + 1000 (bumps updatedAt)
    const phoneDb = createDB("dev_phone");
    phoneDb.tasks.push({
      ...baseTask,
      title: "New phone title",
      notes: "Important phone note",
      updatedAt: t0 + 1000,
      updatedBy: "dev_phone",
    });

    const merged = mergeDB(desktopDb, phoneDb).db;
    const result = merged.tasks.find((t) => t.id === baseTask.id)!;
    expect(result.title).toBe("New phone title");
    expect(result.notes).toBe("Important phone note");
    expect(result.order).toBe(3);
    expect(result.orderUpdatedAt).toBe(t0 + 2000);
  });
});

describe("Phase 1.6: initial sync If-None-Match & weak ETag handling", () => {
  const cfg: SyncConfig = {
    url: "https://dav.example/todo",
    user: "u",
    password: "p",
    encrypt: false,
  };

  it("sends If-None-Match on initial 404 upload and re-merges on 412 race", async () => {
    const devA = createDB("dev_a");
    devA.tasks.push(createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "From A", order: 0 }));

    const devB = createDB("dev_b");
    devB.tasks.push(createTask("dev_b", { listId: DEFAULT_LIST_ID, title: "From B", order: 0 }));

    let downloadCount = 0;
    const uploadCalls: Array<{ ifMatch?: string | null; ifNoneMatch?: boolean }> = [];
    let finalBody = "";

    const transport: SyncTransport = {
      cryptoEncrypt: async (_p, s) => s,
      cryptoDecrypt: async (_p, s) => s,
      webdavTest: async () => ({ status: 207 }),
      webdavDownload: async () => {
        downloadCount += 1;
        // First download: 404; second download (after 412): Dev B already uploaded
        if (downloadCount === 1) return null;
        return { body: JSON.stringify(devB), etag: '"etag-b"' };
      },
      webdavUpload: async (_url, _u, _p, body, ifMatch, ifNoneMatch) => {
        uploadCalls.push({ ifMatch, ifNoneMatch });
        if (uploadCalls.length === 1) {
          return { status: 412, precondition: true };
        }
        finalBody = body;
        return { status: 200, precondition: false, etag: '"etag-ab"' };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
    };

    const res = await doSyncWith(devA, cfg, transport);
    expect(uploadCalls[0]).toEqual({ ifMatch: undefined, ifNoneMatch: true });
    expect(uploadCalls[1]).toEqual({ ifMatch: '"etag-b"', ifNoneMatch: undefined });
    const uploadedDb = JSON.parse(finalBody) as DB;
    expect(uploadedDb.tasks.map((t) => t.title).sort()).toEqual(["From A", "From B"]);
    expect(res.db.tasks.map((t) => t.title).sort()).toEqual(["From A", "From B"]);
  });

  it("falls back to unconditional upload when server rejects If-None-Match", async () => {
    const devA = createDB("dev_a");
    devA.tasks.push(createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "Solo A", order: 0 }));
    const uploadCalls: Array<{ ifNoneMatch?: boolean }> = [];

    const transport: SyncTransport = {
      cryptoEncrypt: async (_p, s) => s,
      cryptoDecrypt: async (_p, s) => s,
      webdavTest: async () => ({ status: 207 }),
      webdavDownload: async () => null,
      webdavUpload: async (_url, _u, _p, _body, _ifMatch, ifNoneMatch) => {
        uploadCalls.push({ ifNoneMatch });
        if (ifNoneMatch) {
          return { status: 501, precondition: false, unsupportedPrecondition: true };
        }
        return { status: 201, precondition: false };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
    };

    const res = await doSyncWith(devA, cfg, transport);
    expect(res.uploaded).toBe(true);
    expect(uploadCalls).toEqual([{ ifNoneMatch: true }, { ifNoneMatch: undefined }]);
  });

  it("does not send weak ETag (W/\"...\") in If-Match header", async () => {
    const devA = createDB("dev_a");
    devA.tasks.push(createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "A", order: 0 }));
    const remote = createDB("dev_b");

    let seenIfMatch: string | null | undefined = "UNSET";
    const transport: SyncTransport = {
      cryptoEncrypt: async (_p, s) => s,
      cryptoDecrypt: async (_p, s) => s,
      webdavTest: async () => ({ status: 207 }),
      webdavDownload: async () => ({
        body: JSON.stringify(remote),
        etag: 'W/"weak-etag-123"',
      }),
      webdavUpload: async (_url, _u, _p, _body, ifMatch) => {
        seenIfMatch = ifMatch;
        return { status: 200, precondition: false };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
    };

    await doSyncWith(devA, cfg, transport);
    expect(seenIfMatch).toBeNull();
  });
});

describe("Phase 1.3: backup restore wins against newer remote and preserves local settings", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("restores backup so merging with newer remote equals backup content and keeps local settings/deviceId", () => {
    const tBackup = Date.now() - 2 * 3600_000;
    const tNewer = tBackup + 3600_000;
    const tRestore = tBackup + 1800_000; // even if local clock is behind remote

    // Backup snapshot (old timestamps)
    const backup = createDB("dev_old_machine");
    backup.settings.theme = "dark";
    backup.settings.webdavUrl = "https://old.example/";
    const taskKeep = {
      ...createTask("dev_old_machine", { listId: DEFAULT_LIST_ID, title: "Original Title", order: 0 }),
      id: "task_keep",
      updatedAt: tBackup,
    };
    const taskDeletedLater = {
      ...createTask("dev_old_machine", { listId: DEFAULT_LIST_ID, title: "Restore Me", order: 1 }),
      id: "task_revive",
      updatedAt: tBackup,
    };
    backup.tasks.push(taskKeep, taskDeletedLater);

    // Current local & newer remote state: taskKeep was edited, taskDeletedLater was deleted, taskExtra was added
    const current = createDB("dev_my_pc");
    current.settings.theme = "light";
    current.settings.webdavUrl = "https://my-new-dav.example/";
    const taskExtra = {
      ...createTask("dev_my_pc", { listId: DEFAULT_LIST_ID, title: "Extra After Backup", order: 2 }),
      id: "task_extra",
      updatedAt: tNewer,
    };
    current.tasks.push(
      { ...taskKeep, title: "Edited Later", updatedAt: tNewer, updatedBy: "dev_phone" },
      { ...taskDeletedLater, deletedAt: tNewer, updatedAt: tNewer, updatedBy: "dev_phone" },
      taskExtra,
    );
    const newerRemote = structuredClone(current);

    const plan = prepareBackupRestore(current, backup, tRestore);
    expect(plan.diff).toEqual({ added: 1, modified: 1, removed: 1 });
    expect(plan.db.deviceId).toBe("dev_my_pc");
    expect(plan.db.settings.theme).toBe("light");
    expect(plan.db.settings.webdavUrl).toBe("https://my-new-dav.example/");

    // Merge restored DB with newer remote -> backup content MUST win!
    const synced = mergeDB(plan.db, newerRemote).db;
    const active = synced.tasks
      .filter((t) => !t.deletedAt)
      .map((t) => ({ id: t.id, title: t.title }))
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(active).toEqual([
      { id: "task_keep", title: "Original Title" },
      { id: "task_revive", title: "Restore Me" },
    ]);
    // Extra task is soft-deleted (tombstoned), not resurrected by remote
    expect(synced.tasks.find((t) => t.id === "task_extra")?.deletedAt).toBeDefined();
  });
});

describe("Phase 1.2: emergency KV cache merged on restart and cleared on save success", () => {
  it("merges emergency cache into main DB on restart and clears cache after successful save", async () => {
    const baseDb = createDB("dev_1");
    baseDb.tasks.push(createTask("dev_1", { listId: DEFAULT_LIST_ID, title: "Old Task", order: 0 }));

    let diskDb: DB | null = structuredClone(baseDb);
    let failSave = true;
    const kv = new Map<string, string>();
    const adapter: PlatformAdapter = {
      ...createMemoryAdapter(baseDb),
      loadDb: async () => ({
        db: diskDb ? structuredClone(diskDb) : null,
        path: "/mem/todo-data.json",
        warning: null,
        status: diskDb ? "ok" : "not_found",
      }),
      saveDb: async (db) => {
        if (failSave) throw new Error("EACCES disk full");
        diskDb = structuredClone(db);
      },
      kvGet: async (k) => kv.get(k) ?? null,
      kvSet: async (k, v) => {
        kv.set(k, v);
      },
    };

    // Session 1: init succeeds (with initial save failing), user adds a new task -> saved only to KV emergency cache
    const store1 = createTodoStore(adapter);
    await store1.getState().init();
    store1.getState().addTask({ listId: DEFAULT_LIST_ID, title: "Saved In Emergency Cache" });
    await store1.getState().flushSave();

    expect(kv.get("macrohard-todo-db")).toBeTruthy();
    expect(diskDb!.tasks.map((t) => t.title)).toEqual(["Old Task"]);

    // Session 2: disk is writable again; init() must merge emergency cache with main file and clear cache!
    failSave = false;
    const store2 = createTodoStore(adapter);
    await store2.getState().init();
    expect(store2.getState().db.tasks.map((t) => t.title).sort()).toEqual([
      "Old Task",
      "Saved In Emergency Cache",
    ]);
    expect(diskDb!.tasks.map((t) => t.title).sort()).toEqual([
      "Old Task",
      "Saved In Emergency Cache",
    ]);
    expect(kv.get("macrohard-todo-db")).toBe("");
  });
});

describe("Phase 1.1: read error / corrupt JSON must NEVER overwrite disk with empty DB", () => {
  it("enters read-only loadError state and does not call saveDb when loadDb throws", async () => {
    const saveDb = vi.fn(async () => {});
    const loadDb = vi.fn(async () => {
      throw new Error("EBUSY file locked");
    });
    const adapter: PlatformAdapter = {
      ...createMemoryAdapter(null),
      loadDb,
      saveDb,
    };

    const store = createTodoStore(adapter);
    await store.getState().init();

    expect(loadDb.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(saveDb).not.toHaveBeenCalled();
    expect(store.getState().ready).toBe(false);
    expect(store.getState().loadError?.kind).toBe("read_error");
  });

  it("enters read-only loadError state and does not overwrite when JSON is corrupt", async () => {
    const saveDb = vi.fn(async () => {});
    const adapter: PlatformAdapter = {
      ...createMemoryAdapter(null),
      loadDb: async () => ({
        db: null,
        path: "/mem/todo-data.json",
        warning: "Failed to parse JSON",
        status: "corrupt",
        corruptPath: "/mem/todo-data.corrupt-1.json",
      }),
      saveDb,
    };

    const store = createTodoStore(adapter);
    await store.getState().init();

    expect(saveDb).not.toHaveBeenCalled();
    expect(store.getState().ready).toBe(false);
    expect(store.getState().loadError?.kind).toBe("corrupt");

    // Recovering from a valid backup unlocks the store and persists
    const backup = createDB("dev_1");
    backup.tasks.push(createTask("dev_1", { listId: DEFAULT_LIST_ID, title: "Recovered", order: 0 }));
    await store.getState().recoverFromBackup(backup);
    expect(store.getState().ready).toBe(true);
    expect(store.getState().loadError).toBeNull();
    expect(store.getState().db.tasks[0].title).toBe("Recovered");
    expect(saveDb).toHaveBeenCalledTimes(1);
  });
});
