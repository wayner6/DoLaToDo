import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  buildMyDayWidgetSnapshot,
  createDB,
  createTask,
  type DB,
} from "@dolatodo/core";

describe("buildMyDayWidgetSnapshot", () => {
  it("aggregates myDay items, overdue count, step progress, and maxItems limit", () => {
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

    const myDayTask = createTask("dev", {
      listId: "list_work",
      title: "Manual My Day",
      myDay: today,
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
      myDayTask,
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Due Today",
        dueDate: today,
        order: 1,
      }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Overdue not in My Day",
        dueDate: "2026-12-01",
        order: 2,
      }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Past event excluded from widget",
        kind: "event",
        startDate: "2026-12-01",
        dueDate: "2026-12-01",
        order: 2.5,
      }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Completed today",
        myDay: today,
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

    const snap = buildMyDayWidgetSnapshot(db, {
      today,
      maxItems: 1,
      now: 123456789,
      locale: "en",
    });

    expect(snap.version).toBe(1);
    expect(snap.dateISO).toBe(today);
    expect(snap.updatedAt).toBe(123456789);
    expect(snap.myDayCount).toBe(3);
    expect(snap.overdueCount).toBe(1);
    expect(snap.items).toHaveLength(1);
    expect(snap.stats.days).toHaveLength(30);
    expect(snap.stats.total).toBeGreaterThanOrEqual(0);
    expect(snap.locale).toBe("en");
    expect(snap.lists.some((list) => list.id === "list_work")).toBe(true);
    expect(snap.items[0]).toMatchObject({
      id: myDayTask.id,
      title: "Manual My Day",
      listName: "Work",
      important: true,
      overdue: false,
      stepsTotal: 2,
      stepsDone: 1,
    });
  });

  it("includes all active todos regardless of legacy myDay settings", () => {
    const today = "2026-12-07";
    const db = createDB("dev");
    db.settings.showDueTodayInMyDay = false;
    const dueTask = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Due Today Only",
      dueDate: today,
      order: 0,
    });
    const manualTask = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Manual",
      myDay: today,
      order: 1,
    });
    db.tasks = [dueTask, manualTask];

    const snap = buildMyDayWidgetSnapshot(db, { today, locale: "zh-CN" });
    expect(snap.myDayCount).toBe(2);
    expect(snap.items.map((item) => item.id)).toEqual([dueTask.id, manualTask.id]);
    expect(snap.items[0].listName).toBe("未分类");
  });
});
