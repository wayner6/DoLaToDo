import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDB,
  createTask,
  createTodoStore,
  DEFAULT_LIST_ID,
  doSyncWith,
  mergeDB,
  normalizeDb,
  type DB,
  type LoadResult,
  type PlatformAdapter,
  type SyncConfig,
  type SyncTransport,
  type WebdavDownloadResult,
  type WebdavUploadResult,
} from "../src";

function makeAdapter(opts?: {
  loadDb?: () => Promise<LoadResult>;
  saveDb?: (db: DB) => Promise<void>;
  kvInit?: Record<string, string>;
  importData?: (path: string) => Promise<string>;
}) {
  const kv = new Map<string, string>(Object.entries(opts?.kvInit ?? {}));
  const saved: DB[] = [];
  const adapter: PlatformAdapter = {
    loadDb:
      opts?.loadDb ??
      (async () => ({
        db: null,
        path: "/mem/todo-data.json",
        warning: null,
        status: "not_found",
      })),
    saveDb:
      opts?.saveDb ??
      (async (db) => {
        saved.push(structuredClone(db));
      }),
    exportData: async () => {},
    importData: opts?.importData ?? (async () => ""),
    attachmentAdd: async () => {
      throw new Error("unused");
    },
    attachmentRead: async () => "",
    attachmentSave: async () => {},
    attachmentExists: async () => false,
    attachmentDelete: async () => {},
    attachmentReveal: async () => {},
    secretSet: async () => {},
    secretGet: async () => null,
    secretDelete: async () => {},
    cryptoEncrypt: async (_p, plain) => plain,
    cryptoDecrypt: async (_p, cipher) => cipher,
    webdavTest: async () => ({ status: 200 }),
    webdavDownload: async () => null,
    webdavUpload: async () => ({ status: 204, precondition: false, etag: '"1"' }),
    webdavMkcol: async () => ({ status: 201 }),
    webdavUploadBinary: async () => ({ status: 201 }),
    webdavDownloadBinary: async () => "",
    kvGet: async (k) => kv.get(k) ?? null,
    kvSet: async (k, v) => {
      kv.set(k, v);
    },
  };
  return { adapter, kv, saved };
}

class SimpleWebdav {
  body: string | null = null;
  etag: string | null = null;
  uploads = 0;

  transport(): SyncTransport {
    return {
      webdavTest: async () => ({ status: 200 }),
      webdavDownload: async (): Promise<WebdavDownloadResult | null> =>
        this.body === null ? null : { body: this.body, etag: this.etag },
      webdavUpload: async (
        _u,
        _usr,
        _p,
        body,
        expectedEtag,
        ifNoneMatch,
      ): Promise<WebdavUploadResult> => {
        if (ifNoneMatch && this.body !== null) {
          return { status: 412, precondition: true, etag: null };
        }
        if (expectedEtag && this.etag !== expectedEtag) {
          return { status: 412, precondition: true, etag: null };
        }
        this.body = body;
        this.uploads += 1;
        this.etag = `"v${this.uploads}"`;
        return { status: 204, precondition: false, etag: this.etag };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavUploadBinary: async () => ({ status: 201 }),
      webdavDownloadBinary: async () => "",
      cryptoEncrypt: async (_p, plain) => plain,
      cryptoDecrypt: async (_p, cipher) => cipher,
    };
  }
}

describe("Phase 1 review fixes (1..6)", () => {
  const BASE = 1_760_000_000_000;
  const cfg: SyncConfig = {
    url: "https://dav.example.com/todo",
    user: "u",
    password: "p",
    encrypt: false,
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Review #1: dragged task moved via moveTask converges between A and B with zero extra uploads", async () => {
    const server = new SimpleWebdav();
    const aMock = makeAdapter();
    const bMock = makeAdapter();
    const storeA = createTodoStore(aMock.adapter);
    const storeB = createTodoStore(bMock.adapter);

    await storeA.getState().init();
    await storeB.getState().init();
    storeA.setState((s) => ({ db: { ...s.db, deviceId: "dev_a" } }));
    storeB.setState((s) => ({ db: { ...s.db, deviceId: "dev_b" } }));

    // A creates list2 and 3 tasks in default list, drags task1 so it has orderUpdatedAt
    const list2 = storeA.getState().addList("List 2")!;
    const t1 = storeA.getState().addTask({ listId: DEFAULT_LIST_ID, title: "T1" })!;
    const t2 = storeA.getState().addTask({ listId: DEFAULT_LIST_ID, title: "T2" })!;
    storeA.getState().addTask({ listId: list2, title: "Existing in L2 #1" });
    storeA.getState().addTask({ listId: list2, title: "Existing in L2 #2" });
    vi.advanceTimersByTime(1000);
    storeA.getState().reorderTasks(DEFAULT_LIST_ID, [t2, t1]);

    // Sync A -> B so both have the dragged task with identical orderUpdatedAt
    let res = await doSyncWith(storeA.getState().db, cfg, server.transport());
    storeA.setState({ db: res.db });
    res = await doSyncWith(storeB.getState().db, cfg, server.transport());
    storeB.setState({ db: res.db });

    // A moves t1 to list2 (order changes!)
    vi.advanceTimersByTime(1000);
    storeA.getState().moveTask(t1, list2);

    // Sync A -> B -> A
    res = await doSyncWith(storeA.getState().db, cfg, server.transport());
    storeA.setState({ db: res.db });
    res = await doSyncWith(storeB.getState().db, cfg, server.transport());
    storeB.setState({ db: res.db });
    res = await doSyncWith(storeA.getState().db, cfg, server.transport());
    storeA.setState({ db: res.db });

    const taskA = storeA.getState().db.tasks.find((t) => t.id === t1)!;
    const taskB = storeB.getState().db.tasks.find((t) => t.id === t1)!;
    expect(taskA.order).toBe(taskB.order);
    expect(taskA.orderUpdatedAt).toBe(taskB.orderUpdatedAt);

    // Further syncs MUST NOT upload!
    const uploadsBefore = server.uploads;
    res = await doSyncWith(storeA.getState().db, cfg, server.transport());
    storeA.setState({ db: res.db });
    res = await doSyncWith(storeB.getState().db, cfg, server.transport());
    storeB.setState({ db: res.db });
    expect(server.uploads).toBe(uploadsBefore);
  });

  it("Review #1: deleteList, deleteGroup, toggleImportance(moveStarredToTop) update orderUpdatedAt and merge symmetrically", async () => {
    const mock = makeAdapter();
    const store = createTodoStore(mock.adapter);
    await store.getState().init();
    store.setState((s) => ({
      db: {
        ...s.db,
        deviceId: "dev_a",
        settings: { ...s.db.settings, moveStarredToTop: true },
      },
    }));

    const g1 = store.getState().addGroup("G1");
    const l1 = store.getState().addList("L1", g1)!;
    const t1 = store.getState().addTask({ listId: l1, title: "Task in L1" })!;
    const t2 = store.getState().addTask({ listId: DEFAULT_LIST_ID, title: "Task in Default" })!;
    const t3 = store.getState().addTask({ listId: DEFAULT_LIST_ID, title: "Task to Star" })!;
    expect(t2).toBeTruthy();

    vi.advanceTimersByTime(1000);
    // addTasksOnTop 默认开启，t3 已在顶部；标星下方的 t2 才会触发置顶并改变 order
    store.getState().toggleImportance(t2);
    const starred = store.getState().db.tasks.find((t) => t.id === t2)!;
    expect(starred.orderUpdatedAt).toBeDefined();
    expect(starred.orderUpdatedBy).toBe("dev_a");

    vi.advanceTimersByTime(1000);
    store.getState().deleteGroup(g1);
    const ungroupedList = store.getState().db.lists.find((l) => l.id === l1)!;
    expect(ungroupedList.orderUpdatedAt).toBeDefined();
    expect(ungroupedList.orderUpdatedBy).toBe("dev_a");

    vi.advanceTimersByTime(1000);
    store.getState().deleteList(l1);
    const movedTask = store.getState().db.tasks.find((t) => t.id === t1)!;
    expect(movedTask.orderUpdatedAt).toBeDefined();
    expect(movedTask.orderUpdatedBy).toBe("dev_a");
  });

  it("Review #2: device A drag (orderUpdatedAt=t+1000) beats device B notes edit (updatedAt=t+2000, no orderUpdatedAt) symmetrically", () => {
    const base = createDB("dev_a");
    const task = createTask("dev_a", {
      listId: DEFAULT_LIST_ID,
      title: "Shared",
      order: 0,
    });
    task.updatedAt = BASE;
    base.tasks.push(task);

    // Device A drags at t+1000
    const dbA = structuredClone(base);
    dbA.tasks[0].order = 5;
    dbA.tasks[0].orderUpdatedAt = BASE + 1000;
    dbA.tasks[0].orderUpdatedBy = "dev_a";

    // Device B edits notes at t+2000 (no orderUpdatedAt!)
    const dbB = structuredClone(base);
    dbB.deviceId = "dev_b";
    dbB.tasks[0].notes = "Edited notes on B";
    dbB.tasks[0].updatedAt = BASE + 2000;
    dbB.tasks[0].updatedBy = "dev_b";

    const ab = mergeDB(dbA, dbB).db.tasks[0];
    const ba = mergeDB(dbB, dbA).db.tasks[0];

    expect(ab.order).toBe(5);
    expect(ab.notes).toBe("Edited notes on B");
    expect(ba.order).toBe(5);
    expect(ba.notes).toBe("Edited notes on B");
    expect(ab.orderUpdatedAt).toBe(BASE + 1000);
    expect(ba.orderUpdatedAt).toBe(BASE + 1000);
  });

  it("Review #4: recoverFromBackup merges emergency KV cache before saving so unsaved tasks are not lost", async () => {
    const backupDb = createDB("dev_a");
    backupDb.tasks.push(
      createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "From backup" }),
    );

    const cacheDb = structuredClone(backupDb);
    vi.advanceTimersByTime(5000);
    cacheDb.tasks.push(
      createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "Unsaved in KV cache" }),
    );

    const mock = makeAdapter({
      loadDb: async () => ({
        db: null,
        path: "/mem/todo-data.json",
        warning: "corrupt",
        status: "corrupt",
        corruptPath: "/mem/todo-data.corrupt-1.json",
      }),
      kvInit: {
        "dolatodo-db": JSON.stringify({ savedAt: Date.now(), db: cacheDb }),
      },
    });

    const store = createTodoStore(mock.adapter);
    await store.getState().init();
    expect(store.getState().loadError?.kind).toBe("corrupt");

    await store.getState().recoverFromBackup(backupDb);

    const titles = store
      .getState()
      .db.tasks.filter((t) => !t.deletedAt)
      .map((t) => t.title)
      .sort();
    expect(titles).toEqual(["From backup", "Unsaved in KV cache"]);
    expect(mock.saved.length).toBe(1);
    expect(mock.kv.get("dolatodo-db")).toBe("");
  });

  it.each([
    { label: "null", payload: null },
    { label: "empty object {}", payload: {} },
    { label: "array []", payload: [] },
    { label: "lists not array", payload: { lists: "nope", tasks: [] } },
    { label: "tasks not array", payload: { lists: [], tasks: 123 } },
  ])(
    "Review #5: init treats valid JSON with invalid DB shape ($label) as corrupt and never overwrites disk",
    async ({ payload }) => {
      const mock = makeAdapter({
        loadDb: async () => ({
          db: payload as unknown as DB,
          path: "/mem/todo-data.json",
          warning: null,
          status: "ok",
        }),
      });
      const store = createTodoStore(mock.adapter);
      await store.getState().init();

      expect(store.getState().ready).toBe(false);
      expect(store.getState().loadError?.kind).toBe("corrupt");
      expect(mock.saved.length).toBe(0);
    },
  );

  it("Review #6: schemaVersion > CURRENT_SCHEMA_VERSION is rejected everywhere without writing", async () => {
    const futureDb = {
      ...createDB("dev_a"),
      schemaVersion: 2,
    } as unknown as DB;

    // 1. normalizeDb rejects
    expect(() => normalizeDb(futureDb)).toThrow();

    // 2. init() rejects and enters read-only loadError without calling saveDb
    const mockInit = makeAdapter({
      loadDb: async () => ({
        db: futureDb,
        path: "/mem/todo-data.json",
        warning: null,
        status: "ok",
      }),
    });
    const store1 = createTodoStore(mockInit.adapter);
    await store1.getState().init();
    expect(store1.getState().ready).toBe(false);
    expect(store1.getState().loadError).not.toBeNull();
    expect(mockInit.saved.length).toBe(0);

    // 3. recoverFromBackup rejects without calling saveDb
    await expect(store1.getState().recoverFromBackup(futureDb)).rejects.toThrow();
    expect(mockInit.saved.length).toBe(0);

    // 4. importJson rejects without calling saveDb
    const mockImport = makeAdapter({
      importData: async () => JSON.stringify(futureDb),
    });
    const store2 = createTodoStore(mockImport.adapter);
    await store2.getState().init();
    const savesBeforeImport = mockImport.saved.length;
    await expect(store2.getState().importJson("/tmp/future.json")).rejects.toThrow();
    expect(mockImport.saved.length).toBe(savesBeforeImport);
  });

  describe("importJson and settings", () => {
    const backup = () => {
      const db = createDB("dev_old");
      db.lists.push({ ...db.lists[0], id: "work", name: "Work", order: 1 });
      db.tasks.push(createTask("dev_old", { listId: "work", title: "kept", order: 0 }));
      db.settings = {
        ...db.settings,
        theme: "dark",
        language: "en",
        webdavUrl: "https://dav.example.com/dav",
        webdavUser: "me",
        lastSyncAt: BASE,
        lastUpdateCheckAt: BASE,
      };
      return db;
    };
    const open = async (loaded: DB | null) => {
      const mock = makeAdapter({
        importData: async () => JSON.stringify(backup()),
        loadDb: async () => ({
          db: loaded,
          path: "/mem/todo-data.json",
          warning: null,
          status: loaded ? "ok" : "not_found",
        }),
      });
      const store = createTodoStore(mock.adapter);
      await store.getState().init();
      return { store, mock };
    };

    it("restores settings on a fresh install but keeps this device's identity", async () => {
      const { store, mock } = await open(null);
      const deviceId = store.getState().db.deviceId;
      await store.getState().importJson("/tmp/backup.json");
      await store.getState().flushSave();

      const { db } = store.getState();
      expect(db.tasks.map((t) => t.title)).toEqual(["kept"]);
      expect(db.lists.map((l) => l.id)).toContain("work");
      expect(db.settings).toMatchObject({
        theme: "dark",
        language: "en",
        webdavUrl: "https://dav.example.com/dav",
        webdavUser: "me",
      });
      expect(db.settings.lastSyncAt).toBeUndefined();
      expect(db.settings.lastUpdateCheckAt).toBeUndefined();
      expect(db.deviceId).toBe(deviceId);
      expect(mock.saved[mock.saved.length - 1]?.settings.theme).toBe("dark");
    });

    it.each([
      ["a task", (db: DB) => db.tasks.push(createTask("d", { listId: DEFAULT_LIST_ID, title: "mine", order: 0 }))],
      ["an extra list", (db: DB) => db.lists.push({ ...db.lists[0], id: "mine", order: 1 })],
      ["sync configured", (db: DB) => { db.settings.webdavUrl = "https://other.example.com"; }],
    ])("keeps current settings when the app already has %s", async (_name, change) => {
      const current = createDB("dev_now");
      current.settings.theme = "light";
      change(current);
      const { store } = await open(current);
      const before = store.getState().db.settings;
      await store.getState().importJson("/tmp/backup.json");
      expect(store.getState().db.settings).toEqual(before);
      expect(store.getState().db.tasks.some((t) => t.title === "kept")).toBe(true);
    });
  });

  it("Tie-break convergence: pickNewer prefers non-DEFAULT_LIST_ID and defined groupId when updatedAt/updatedBy tie, and mergeSteps sorts equal orders by id", () => {
    const base = createDB("dev_a");
    const listL = {
      id: "list_L",
      name: "Project L",
      order: 1,
      groupId: "group_G",
      createdAt: BASE,
      updatedAt: BASE,
      updatedBy: "dev_a",
    };
    const groupG = {
      id: "group_G",
      name: "Work",
      order: 0,
      createdAt: BASE,
      updatedAt: BASE,
      updatedBy: "dev_a",
    };
    const task = createTask("dev_b", {
      listId: "list_L",
      title: "Orphaned then revived list",
      order: 0,
    });
    task.updatedAt = BASE + 1000;
    task.updatedBy = "dev_b";
    base.groups.push(groupG);
    base.lists.push(listL);
    base.tasks.push(task);

    // Simulate Device B had list_L deleted -> repairOrphans moved task to DEFAULT_LIST_ID without bumping updatedAt,
    // and listL had groupId cleared by repairOrphans without bumping updatedAt.
    // Meanwhile Device C revived list_L and group_G with a newer updatedAt.
    const dbRepaired = structuredClone(base);
    dbRepaired.tasks[0].listId = DEFAULT_LIST_ID;
    dbRepaired.lists[1].groupId = undefined;
    dbRepaired.lists[1].updatedAt = BASE + 3000;
    dbRepaired.lists[1].updatedBy = "dev_c";
    dbRepaired.groups[0].updatedAt = BASE + 3000;
    dbRepaired.groups[0].updatedBy = "dev_c";

    const dbIntact = structuredClone(base);
    dbIntact.lists[1].updatedAt = BASE + 3000;
    dbIntact.lists[1].updatedBy = "dev_c";
    dbIntact.groups[0].updatedAt = BASE + 3000;
    dbIntact.groups[0].updatedBy = "dev_c";

    // Merge in BOTH directions must converge to list_L and group_G
    const ab = mergeDB(dbRepaired, dbIntact).db;
    const ba = mergeDB(dbIntact, dbRepaired).db;
    expect(ab.tasks[0].listId).toBe("list_L");
    expect(ba.tasks[0].listId).toBe("list_L");
    expect(ab.lists.find((l) => l.id === "list_L")?.groupId).toBe("group_G");
    expect(ba.lists.find((l) => l.id === "list_L")?.groupId).toBe("group_G");

    // mergeSteps with identical order must sort deterministically by id regardless of merge direction
    const dbStepA = structuredClone(base);
    const dbStepB = structuredClone(base);
    dbStepA.tasks[0].steps = [
      { id: "step_z", title: "Z", completed: false, order: 0, updatedAt: BASE + 2000, updatedBy: "dev_a" },
    ];
    dbStepB.tasks[0].steps = [
      { id: "step_a", title: "A", completed: false, order: 0, updatedAt: BASE + 2000, updatedBy: "dev_b" },
    ];
    const stepAB = mergeDB(dbStepA, dbStepB).db.tasks[0].steps.map((s) => s.id);
    const stepBA = mergeDB(dbStepB, dbStepA).db.tasks[0].steps.map((s) => s.id);
    expect(stepAB).toEqual(["step_a", "step_z"]);
    expect(stepBA).toEqual(["step_a", "step_z"]);
  });
});
