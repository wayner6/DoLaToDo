import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  MHT1_ARGON2_PARAMS,
  MHT1_HEADER_LEN,
  MHT1_NONCE_LEN,
  MHT1_SALT_LEN,
  buildMyDayWidgetSnapshot,
  createDB,
  createTask,
  createTodoStore,
  packMht1Bytes,
  unpackMht1Bytes,
  type DB,
  type PlatformAdapter,
} from "@dolatodo/core";

function createMemoryAdapter(initial?: DB | null): PlatformAdapter & {
  savedSnapshots: DB[];
  onSavedCalls: number;
} {
  const kv = new Map<string, string>();
  const secrets = new Map<string, string>();
  let storedDb: DB | null = initial ?? null;
  const savedSnapshots: DB[] = [];
  const adapter: PlatformAdapter & { savedSnapshots: DB[]; onSavedCalls: number } = {
    savedSnapshots,
    onSavedCalls: 0,
    loadDb: async () => ({ db: storedDb, path: "memory://todo-data.json" }),
    saveDb: async (db) => {
      storedDb = db;
      savedSnapshots.push(db);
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
    onDbSaved: () => {
      adapter.onSavedCalls += 1;
    },
  };
  return adapter;
}

describe("packages/core: MHT1 framing", () => {
  it("packs and unpacks MHT1 bytes losslessly and validates magic/length", () => {
    const salt = new Uint8Array(MHT1_SALT_LEN).fill(0x11);
    const nonce = new Uint8Array(MHT1_NONCE_LEN).fill(0x22);
    const ciphertext = new Uint8Array([1, 2, 3, 4, 5, 6]);

    const packed = packMht1Bytes({ salt, nonce, ciphertext });
    expect(packed.length).toBe(MHT1_HEADER_LEN + ciphertext.length);
    expect(String.fromCharCode(...packed.slice(0, 4))).toBe("MHT1");

    const unpacked = unpackMht1Bytes(packed);
    expect(unpacked.salt).toEqual(salt);
    expect(unpacked.nonce).toEqual(nonce);
    expect(unpacked.ciphertext).toEqual(ciphertext);

    expect(() => unpackMht1Bytes(new Uint8Array([0, 1, 2]))).toThrow();
    expect(MHT1_ARGON2_PARAMS).toEqual({
      type: "argon2id",
      version: 0x13,
      memoryKiB: 19456,
      iterations: 2,
      parallelism: 1,
      hashLen: 32,
    });
  });
});

describe("packages/core: buildMyDayWidgetSnapshot", () => {
  it("collects incomplete My Day tasks, overdue count, and respects maxItems", () => {
    const db = createDB("dev_widget");
    const today = "2026-11-28";
    db.lists.push({
      id: "list_work",
      name: "💼 兼职",
      order: 1,
      createdAt: 1,
      updatedAt: 1,
    });
    db.tasks.push(
      createTask("dev_widget", {
        listId: "list_work",
        title: "今日主任务",
        myDay: today,
        importance: "high",
        order: 0,
      }),
      createTask("dev_widget", {
        listId: DEFAULT_LIST_ID,
        title: "今天截止自动进我的一天",
        dueDate: today,
        order: 1,
      }),
      createTask("dev_widget", {
        listId: DEFAULT_LIST_ID,
        title: "已完成不显示",
        myDay: today,
        completed: true,
        order: 2,
      }),
      createTask("dev_widget", {
        listId: "list_work",
        title: "已逾期任务",
        dueDate: "2026-11-20",
        order: 3,
      }),
    );

    const snap = buildMyDayWidgetSnapshot(db, { today, maxItems: 1, now: 12345 });
    expect(snap.version).toBe(1);
    expect(snap.dateISO).toBe(today);
    expect(snap.updatedAt).toBe(12345);
    expect(snap.myDayCount).toBe(3);
    expect(snap.overdueCount).toBe(1);
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0].title).toBe("今日主任务");
    expect(snap.items[0].listName).toBe("💼 兼职");
    expect(snap.items[0].important).toBe(true);
  });
});

describe("packages/core: createTodoStore with custom PlatformAdapter", () => {
  it("initializes, mutates, persists, and triggers onDbSaved hook", async () => {
    const adapter = createMemoryAdapter();
    const soundSpy = vi.fn();
    adapter.playCompletionSound = soundSpy;

    const store = createTodoStore(adapter);
    await store.getState().init();
    expect(store.getState().ready).toBe(true);
    expect(adapter.onSavedCalls).toBe(1);

    const taskId = store.getState().addTask({
      listId: DEFAULT_LIST_ID,
      title: "跨端测试任务",
      myDay: true,
    });
    expect(taskId).toBeTruthy();

    store.getState().toggleComplete(taskId!);
    expect(soundSpy).toHaveBeenCalledTimes(1);
    expect(store.getState().db.tasks.find((t) => t.id === taskId)?.completed).toBe(true);
  });

  it("refuses to persist mutations before init() completes to protect existing data", async () => {
    const adapter = createMemoryAdapter();
    const saveSpy = vi.spyOn(adapter, "saveDb");
    const store = createTodoStore(adapter);

    expect(store.getState().ready).toBe(false);
    store.getState().addTask({
      listId: DEFAULT_LIST_ID,
      title: "未初始化前写入不应落盘",
    });

    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it("preserves events, multi-day spans, and todo timeblocks across CSV export/import round-trip", async () => {
    let exported = "";
    const adapter = createMemoryAdapter();
    adapter.exportData = async (_path, content) => {
      exported = content;
    };
    adapter.importData = async () => exported;

    const store = createTodoStore(adapter);
    await store.getState().init();
    store.getState().addTask({
      listId: DEFAULT_LIST_ID,
      kind: "event",
      title: "架构师峰会",
      startDate: "2026-12-16",
      dueDate: "2026-12-19",
      isAllDay: true,
      importance: "high",
    });
    const todoId = store.getState().addTask({
      listId: DEFAULT_LIST_ID,
      kind: "todo",
      title: "整理会议纪要",
      dueDate: "2026-12-18",
    })!;
    store.getState().setTaskTimeblock(todoId, {
      date: "2026-12-17",
      startTime: "14:00",
      endTime: "15:30",
    });

    await store.getState().exportCsv("out.csv");
    expect(exported).toContain("架构师峰会");
    expect(exported).toContain("2026-12-16");
    expect(exported).toContain("2026-12-17 14:00-15:30");

    const store2 = createTodoStore(adapter);
    await store2.getState().init();
    await store2.getState().importCsv("out.csv");

    const importedEvent = store2
      .getState()
      .db.tasks.find((item) => item.title === "架构师峰会");
    const importedTodo = store2
      .getState()
      .db.tasks.find((item) => item.title === "整理会议纪要");

    expect(importedEvent?.kind).toBe("event");
    expect(importedEvent?.startDate).toBe("2026-12-16");
    expect(importedEvent?.dueDate).toBe("2026-12-19");
    expect(importedEvent?.isAllDay).toBe(true);
    expect(importedEvent?.completed).toBe(false);
    expect(importedEvent?.importance).toBe("high");

    expect(importedTodo?.kind).toBe("todo");
    expect(importedTodo?.dueDate).toBe("2026-12-18");
    expect(importedTodo?.timeblock).toEqual({
      date: "2026-12-17",
      startTime: "14:00",
      endTime: "15:30",
    });
  });
});

describe("packages/core: sync re-entrancy", () => {
  it("ignores a second syncNow while a sync is already running", async () => {
    const adapter = createMemoryAdapter();
    let releaseDownload!: () => void;
    const downloadGate = new Promise<void>((resolve) => {
      releaseDownload = resolve;
    });
    let downloads = 0;
    adapter.webdavDownload = async () => {
      downloads += 1;
      await downloadGate;
      return null;
    };

    const store = createTodoStore(adapter);
    await store.getState().init();
    store.getState().updateSettings({
      webdavUrl: "https://dav.example.com/dav/todo",
      webdavUser: "user",
    });

    const first = store.getState().syncNow();
    expect(store.getState().sync.running).toBe(true);

    // 前台（如下拉刷新）与后台任务同时触发时，第二次调用应立即返回。
    const second = store.getState().syncNow();
    await expect(second).resolves.toBeUndefined();

    releaseDownload();
    await first;

    expect(downloads).toBe(1);
    expect(store.getState().sync.running).toBe(false);
  });
});

