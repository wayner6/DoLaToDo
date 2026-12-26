import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  buildTodoWidgetSnapshot,
  createDB,
  createTask,
  type DB,
} from "@dolatodo/core";

describe("buildTodoWidgetSnapshot", () => {
  it("aggregates open items, overdue count, step progress, and maxItems limit", () => {
    const today = "2026-12-07";
    const base = createDB("dev");
    const workList = {
      id: "list_work",
      name: "Work",
      order: 1,
      createdAt: 1,
      updatedAt: 1,
      updatedBy: "dev",
    };

    const firstTask = createTask("dev", {
      listId: "list_work",
      title: "First",
      importance: "high",
      order: 0,
      steps: [
        { id: "s1", title: "Done step", completed: true, order: 0, updatedAt: 1, updatedBy: "dev" },
        { id: "s2", title: "Open step", completed: false, order: 1, updatedAt: 1, updatedBy: "dev" },
        {
          id: "s3",
          title: "Deleted step",
          completed: true,
          order: 2,
          updatedAt: 1,
          updatedBy: "dev",
          deletedAt: 2,
        },
      ],
    });
    const tasks = [
      firstTask,
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Due Today",
        dueDate: today,
        order: 1,
      }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Overdue",
        dueDate: "2026-12-01",
        order: 2,
      }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Completed today",
        dueDate: "2026-12-01",
        completed: true,
        completedAt: 100,
        order: 3,
      }),
    ];

    const db: DB = {
      ...base,
      lists: [...base.lists, workList],
      tasks,
    };

    const snap = buildTodoWidgetSnapshot(db, {
      today,
      maxItems: 1,
      now: 123456789,
      locale: "en",
    });

    expect(snap.version).toBe(1);
    expect(snap.dateISO).toBe(today);
    expect(snap.updatedAt).toBe(123456789);
    expect(snap.openCount).toBe(3);
    expect(snap.overdueCount).toBe(1);
    expect(snap.items).toHaveLength(1);
    expect(snap.stats.days).toHaveLength(30);
    expect(snap.stats.total).toBeGreaterThanOrEqual(0);
    expect(snap.locale).toBe("en");
    expect(snap.lists.some((list) => list.id === "list_work")).toBe(true);
    expect(snap.items[0]).toMatchObject({
      id: firstTask.id,
      title: "First",
      listName: "Work",
      important: true,
      overdue: false,
      stepsTotal: 2,
      stepsDone: 1,
    });
  });

  it("includes todos with and without a due date", () => {
    const today = "2026-12-07";
    const db = createDB("dev");
    const dueTask = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Due Today Only",
      dueDate: today,
      order: 0,
    });
    const manualTask = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "No date",
      order: 1,
    });
    db.tasks = [dueTask, manualTask];

    const snap = buildTodoWidgetSnapshot(db, { today, locale: "zh-CN" });
    expect(snap.openCount).toBe(2);
    expect(snap.items.map((item) => item.id)).toEqual([dueTask.id, manualTask.id]);
    expect(snap.items[0].listName).toBe("未分类");
  });
});
