import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  completedTasksForView,
  createDB,
  createTask,
  createTodoStore,
  listCounts,
  resolveStartupView,
  smartCounts,
  tasksForView,
  type DB,
  type PlatformAdapter,
} from "@macrohard-todo/core";

function memoryStore(db: DB) {
  return createTodoStore({
    loadDb: async () => ({ db: structuredClone(db), path: "mem", status: "ok" }),
    saveDb: async () => {},
    kvGet: async () => null,
    kvSet: async () => {},
  } as unknown as PlatformAdapter);
}

describe("2.5 sidebar counts match what the pages show", () => {
  it("excludes events from every list the todo pages render", () => {
    const db = createDB("dev");
    db.tasks.push(
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "todo", priority: 3, dueDate: "2099-01-01" }),
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "done", completed: true }),
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "event", priority: 3, kind: "event", startDate: "2099-01-01" }),
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "past", kind: "event", startDate: "2020-01-01" }),
    );
    const counts = smartCounts(db);
    for (const id of ["all", "important", "planned", "completed"] as const) {
      expect(counts[id], id).toBe(tasksForView(db, { type: "smart", id }).length);
    }
    expect(listCounts(db)[DEFAULT_LIST_ID]).toBe(1);
    expect(completedTasksForView(db, { type: "list", id: DEFAULT_LIST_ID })).toHaveLength(1);
    expect(counts.calendar).toBe(1);
  });
});

describe("2.6 batchMoveToList", () => {
  async function setup() {
    const store = memoryStore(createDB("dev"));
    await store.getState().init();
    const s = store.getState();
    const work = s.addList("Work")!;
    const w0 = s.addTask({ listId: work, title: "w0" })!;
    const [a, b, c] = ["a", "b", "c"].map((title) => s.addTask({ listId: DEFAULT_LIST_ID, title })!);
    return { store, work, w0, a, b, c };
  }
  const orders = (store: ReturnType<typeof memoryStore>, listId: string) =>
    tasksForView(store.getState().db, { type: "list", id: listId }).map((t) => [t.title, t.order]);

  it("appends in the original relative order and leaves tasks already there alone", async () => {
    const { store, work, w0, a, c } = await setup();
    const before = store.getState().db.tasks.find((t) => t.id === w0);
    // 默认新任务置顶，所以原来的显示顺序是 c、b、a
    store.getState().batchMoveToList([a, w0, c], work);
    expect(orders(store, work)).toEqual([["w0", 0], ["c", 1], ["a", 2]]);
    expect(store.getState().db.tasks.find((t) => t.id === w0)).toBe(before);
    expect(store.getState().db.tasks.find((t) => t.id === a)!.orderUpdatedAt).toBeGreaterThan(0);
  });

  it("ignores a missing or deleted target list", async () => {
    const { store, work, a } = await setup();
    store.getState().batchMoveToList([a], "nope");
    store.getState().deleteList(work);
    store.getState().batchMoveToList([a], work);
    expect(store.getState().db.tasks.find((t) => t.id === a)!.listId).toBe(DEFAULT_LIST_ID);
  });
});

describe("2.10 removed My Day view", () => {
  const all = { type: "smart", id: "all" };

  it("starts on the to-do page", () => {
    expect(memoryStore(createDB("dev")).getState().view).toEqual(all);
  });

  it("never restores a removed view or a deleted list", () => {
    const db = createDB("dev");
    const now = 1;
    db.lists.push(
      { id: "live", name: "live", order: 1, createdAt: now, updatedAt: now },
      { id: "dead", name: "dead", order: 2, createdAt: now, updatedAt: now, deletedAt: now },
    );
    const resolve = (startupView: DB["settings"]["startupView"], lastViewKey?: string) =>
      resolveStartupView({ ...db, settings: { ...db.settings, startupView, lastViewKey } });
    for (const key of ["smart:myday", "smart:tomorrow", "smart:planned", "smart:bogus", "list:dead", "list:gone", "", undefined]) {
      expect(resolve("last", key), String(key)).toEqual(all);
    }
    expect(resolve("last", "list:live")).toEqual({ type: "list", id: "live" });
    expect(resolve("last", "smart:completed")).toEqual({ type: "smart", id: "completed" });
    expect(resolve("calendar")).toEqual({ type: "smart", id: "calendar" });
    expect(resolve("myday")).toEqual(all);
    expect(resolve(undefined)).toEqual(all);
  });
});
