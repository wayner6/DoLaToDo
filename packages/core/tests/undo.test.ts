import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  addDaysISO,
  createTodoStore,
  mergeDB,
  todayISO,
  type DB,
  type PlatformAdapter,
} from "@dolatodo/core";

const content = (db: DB) =>
  db.tasks
    .filter((t) => !t.purged)
    .map(({ updatedAt: _a, updatedBy: _b, orderUpdatedAt: _c, orderUpdatedBy: _d, ...rest }) => rest);

describe("3.1 undo", () => {
  let store: ReturnType<typeof createTodoStore>;
  const s = () => store.getState();
  const task = (id: string) => s().db.tasks.find((t) => t.id === id)!;
  const add = (title: string, extra = {}) =>
    s().addTask({ listId: DEFAULT_LIST_ID, title, ...extra })!;

  beforeEach(async () => {
    vi.useFakeTimers();
    store = createTodoStore({
      loadDb: async () => ({ db: null, path: "x", status: "not_found" }),
      saveDb: async () => {},
      kvGet: async () => null,
      kvSet: async () => {},
      secretGet: async () => null,
    } as unknown as PlatformAdapter);
    await s().init();
  });
  afterEach(() => vi.useRealTimers());

  it("restores every supported action exactly, in reverse order", () => {
    const list = s().addList("Work")!;
    const ids = ["a", "b", "c"].map((x) => add(x));
    const today = todayISO();
    const steps: [string, () => void][] = [
      ["undo.completed", () => s().toggleComplete(ids[0])],
      ["undo.reopened", () => s().toggleComplete(ids[0])],
      ["undo.completed", () => s().batchComplete(ids, true)],
      ["undo.moved", () => s().batchMoveToList(ids, list)],
      ["undo.moved", () => s().moveTask(ids[1], DEFAULT_LIST_ID)],
      ["undo.starred", () => s().batchSetPriority(ids, 4)],
      ["undo.rescheduled", () => s().updateTask(ids[2], { dueDate: today })],
      ["undo.deleted", () => s().deleteTask(ids[2])],
      ["undo.deleted", () => s().batchDelete(ids)],
      ["undo.listDeleted", () => s().deleteList(list)],
    ];
    const snapshots: unknown[] = [];
    for (const [label, run] of steps) {
      snapshots.push(content(s().db));
      vi.advanceTimersByTime(1000);
      run();
      expect(s().undoNotice).toMatchObject({ label, undone: false });
    }
    while (snapshots.length > 0) {
      expect(s().undoLast()).toBe(true);
      expect(content(s().db)).toEqual(snapshots.pop());
    }
    expect(s().db.lists.find((l) => l.id === list)?.deletedAt).toBeUndefined();
    expect(s().undoLast()).toBe(false);
  });

  it("removes the generated next occurrence, unless it has been edited", () => {
    const today = todayISO();
    const id = add("daily", { dueDate: today, recurrence: { freq: "daily", interval: 1 } });
    s().toggleComplete(id);
    expect(content(s().db)).toHaveLength(2);
    s().undoLast();
    expect(content(s().db)).toHaveLength(1);
    expect(task(id).completed).toBe(false);

    s().toggleComplete(id);
    const next = s().db.tasks.find((t) => t.title === "daily" && !t.completed && !t.purged)!;
    vi.advanceTimersByTime(1000);
    s().updateTask(next.id, { notes: "mine" });
    s().undoLast();
    expect(task(next.id)).toMatchObject({ notes: "mine" });
    expect(task(next.id).deletedAt).toBeUndefined();
  });

  it("keeps edits that arrived after the action and wins over the synced action", () => {
    const id = add("x", { dueDate: todayISO() });
    vi.advanceTimersByTime(1000);
    s().deleteTask(id);
    const remote = s().db;
    vi.advanceTimersByTime(1000);
    s().replaceDb({
      ...remote,
      tasks: remote.tasks.map((t) =>
        t.id === id ? { ...t, title: "renamed elsewhere", updatedAt: t.updatedAt + 500, updatedBy: "other" } : t,
      ),
    });
    const synced = s().db;
    s().undoLast();
    expect(task(id).deletedAt).toBeUndefined();
    expect(task(id).title).toBe("renamed elsewhere");
    for (const merged of [mergeDB(s().db, synced).db, mergeDB(synced, s().db).db]) {
      expect(merged.tasks.find((t) => t.id === id)?.deletedAt).toBeUndefined();
    }
  });

  it("does not overwrite a field that changed again, nor revive purged content", () => {
    const today = todayISO();
    const id = add("x", { dueDate: today });
    s().updateTask(id, { dueDate: addDaysISO(today, 1) });
    const later = s().db;
    s().replaceDb({
      ...later,
      tasks: later.tasks.map((t) =>
        t.id === id ? { ...t, dueDate: addDaysISO(today, 9), updatedAt: t.updatedAt + 1 } : t,
      ),
    });
    s().undoLast();
    expect(task(id).dueDate).toBe(addDaysISO(today, 9));

    s().deleteTask(id);
    s().emptyTrash();
    s().undoLast();
    expect(task(id)).toMatchObject({ purged: true, title: "" });
    expect(task(id).deletedAt).toBeDefined();
  });

  it("undoes changes written by an AI agent", () => {
    const kept = add("kept");
    const before = content(s().db);
    const db = s().db;
    const added = { ...task(kept), id: "task_ai", title: "from AI" };
    s().applyAgentChange({
      ...db,
      tasks: [...db.tasks.map((t) => (t.id === kept ? { ...t, title: "changed" } : t)), added],
    });
    expect(s().db.tasks.map((t) => t.title)).toEqual(["changed", "from AI"]);
    expect(s().undoNotice).toMatchObject({ label: "undo.agent", undone: false });
    vi.advanceTimersByTime(1000);
    s().undoLast();
    expect(content(s().db)).toEqual(before);
  });

  it("stays silent for edits that are not undoable", () => {
    const id = add("x", { dueDate: todayISO() });
    s().updateTask(id, { title: "y" });
    s().updateTask(id, { dueDate: todayISO() });
    expect(s().undoNotice).toBeNull();
  });
});
