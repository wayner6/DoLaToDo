import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  createTodoStore,
  normalizeDb,
  prepareBackupRestore,
  validateDB,
  type DB,
  type Task,
} from "@dolatodo/core";
import { fail, files, reset } from "./stubs/expo-file-system";

vi.mock("../src/notifications/scheduler", () => ({ scheduleNotificationSync: vi.fn() }));
vi.mock("../src/utils/feedback", () => ({
  playMobileCompletionSound: vi.fn(),
  playMobileStepSound: vi.fn(),
  triggerMobileFeedback: vi.fn(),
}));

// 每个用例都重新加载模块，机器繁忙时首次编译就可能超过默认的 5 秒
vi.setConfig({ testTimeout: 30_000 });

const DB_PATH = "file:///doc/dolatodo/todo-data.json";
const BACKUPS = "file:///doc/dolatodo/backups/";

function dbWith(...tasks: Partial<Task>[]): DB {
  const db = createDB("phone");
  // 固定时间：两份数据可能在不同毫秒生成，否则默认列表会被算作有改动
  for (const list of db.lists) list.createdAt = 1;
  tasks.forEach((patch, order) =>
    db.tasks.push({
      ...createTask("phone", { listId: DEFAULT_LIST_ID, title: `t${order}`, order }),
      id: `t${order}`,
      ...patch,
    }),
  );
  return db;
}

/** 每个用例都像刚启动应用一样重新加载适配器 */
async function launch() {
  vi.resetModules();
  const fs = await import("./stubs/expo-file-system");
  fs.files.clear();
  for (const [path, text] of files) fs.files.set(path, text);
  Object.assign(fs.fail, fail);
  const mobile = await import("../src/adapter/mobileAdapter");
  const store = createTodoStore({ ...mobile.mobileAdapter, onDbSaved: undefined });
  await store.getState().init();
  return { ...mobile, store, fs };
}

describe("mobile storage", () => {
  beforeEach(() => reset());

  it("batch edits survive a restart", async () => {
    files.set(
      DB_PATH,
      JSON.stringify(
        dbWith({}, { dueDate: "2020-01-01", recurrence: { freq: "daily", interval: 1 } }, {}),
      ),
    );
    const first = await launch();
    first.store.getState().batchComplete(["t0", "t1"], true);
    first.store.getState().batchDelete(["t2"]);
    await first.store.getState().flushSave();

    files.clear();
    for (const [path, text] of first.fs.files) files.set(path, text);
    const { store } = await launch();
    const tasks = store.getState().db.tasks;
    expect(tasks.filter((t) => t.completed).map((t) => t.id)).toEqual(["t0", "t1"]);
    expect(tasks.find((t) => t.id === "t2")!.deletedAt).toBeTruthy();
    expect(tasks.filter((t) => t.seriesId === "t1" && !t.completed)).toHaveLength(1);
  });

  it.each([
    ["unreadable", JSON.stringify(dbWith({})), "todo-data.json", "read_error"],
    ["not JSON", "{broken", undefined, "corrupt"],
    ["empty object", "{}", undefined, "corrupt"],
  ])("never overwrites a data file that is %s", async (_name, content, read, kind) => {
    files.set(DB_PATH, content);
    fail.read = read;
    const { store, fs } = await launch();
    expect(store.getState().loadError?.kind).toBe(kind);
    store.getState().addTask({ listId: DEFAULT_LIST_ID, title: "x" });
    await store.getState().flushSave();
    expect(fs.files.get(DB_PATH)).toBe(content);
  });

  it("restores a listed backup and keeps a snapshot of what it replaced", async () => {
    const current = JSON.stringify(dbWith({ title: "edited" }, { title: "added later" }));
    files.set(DB_PATH, current);
    files.set(`${BACKUPS}todo-2026-01-02.json`, JSON.stringify(dbWith({ title: "old" })));
    files.set(`${BACKUPS}todo-2026-01-01.json`, "{}");
    const { store, fs, describeMobileBackups, readMobileBackup, backupRawMobileDbFile } =
      await launch();
    const listed = (await describeMobileBackups()).filter((b) => b.date?.startsWith("2026-01-0"));
    expect(listed.map((b) => b.date)).toEqual(["2026-01-02", "2026-01-01"]);

    const snapshot = await backupRawMobileDbFile();
    const backup = normalizeDb(validateDB(JSON.parse(await readMobileBackup(listed[0].name))));
    const plan = prepareBackupRestore(store.getState().db, backup);
    expect(plan.diff).toEqual({ added: 0, modified: 1, removed: 1 });
    store.getState().replaceDb(plan.db);
    await store.getState().flushSave();

    const saved = JSON.parse(fs.files.get(DB_PATH)!) as DB;
    expect(saved.tasks.filter((t) => !t.deletedAt).map((t) => t.title)).toEqual(["old"]);
    const kept = JSON.parse(fs.files.get(`${BACKUPS}${snapshot}`)!) as DB;
    expect(kept.tasks.map((t) => t.title)).toEqual(["edited", "added later"]);
    expect((await describeMobileBackups()).find((b) => b.name === snapshot)!.date).toBeUndefined();
  });

  it("reports a failed snapshot instead of continuing the restore", async () => {
    files.set(DB_PATH, JSON.stringify(dbWith({})));
    fail.copyTo = "pre-restore-raw";
    const { backupRawMobileDbFile } = await launch();
    await expect(backupRawMobileDbFile()).rejects.toThrow("disk full");
  });

  it("keeps the previous file when a save fails, and the edit in the emergency copy", async () => {
    const before = JSON.stringify(dbWith({}));
    files.set(DB_PATH, before);
    fail.moveTo = "todo-data.json";
    const { store, fs } = await launch();
    store.getState().updateTask("t0", { title: "unsaved" });
    await store.getState().flushSave();
    expect(store.getState().saving).toBe("error");
    expect(fs.files.get(DB_PATH)).toBe(before);
    expect([...fs.files.values()].some((text) => text.includes("unsaved"))).toBe(true);
  });
});
