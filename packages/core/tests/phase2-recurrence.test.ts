import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  completeTaskInDb,
  createDB,
  createTask,
  createTodoStore,
  type DB,
  type PlatformAdapter,
  type RecurrenceRule,
  type Task,
} from "@macrohard-todo/core";

function memoryStore(db: DB) {
  const adapter = {
    loadDb: async () => ({ db: structuredClone(db), path: "mem", status: "ok" }),
    saveDb: async () => {},
    kvGet: async () => null,
    kvSet: async () => {},
  } as unknown as PlatformAdapter;
  return createTodoStore(adapter);
}

function dbWith(...tasks: Partial<Task>[]): DB {
  const db = createDB("dev");
  tasks.forEach((patch, index) => {
    db.tasks.push({
      ...createTask("dev", { listId: DEFAULT_LIST_ID, title: `t${index}`, order: index }),
      id: `t${index}`,
      ...patch,
    });
  });
  return db;
}

const daily: RecurrenceRule = { freq: "daily", interval: 1 };
const monthly = (anchorDay?: number): RecurrenceRule => ({ freq: "monthly", interval: 1, anchorDay });

describe("Phase 2 recurrence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 10, 9, 0, 0));
  });
  afterEach(() => vi.useRealTimers());

  describe("2.1 completing in batch", () => {
    it("spawns the next occurrence, skips events and keeps the original completedAt", async () => {
      const store = memoryStore(
        dbWith(
          { dueDate: "2027-01-10", recurrence: daily },
          { completed: true, completedAt: 123 },
          { kind: "event", startDate: "2027-01-10", dueDate: "2027-01-10" },
        ),
      );
      await store.getState().init();
      const before = store.getState().db.tasks.find((t) => t.id === "t1")!.updatedAt;
      store.getState().batchComplete(["t0", "t1", "t2"], true);
      const tasks = store.getState().db.tasks;
      const next = tasks.filter((t) => t.seriesId === "t0");
      expect(next.map((t) => [t.dueDate, t.completed])).toEqual([["2027-01-11", false]]);
      expect(tasks.find((t) => t.id === "t1")).toMatchObject({ completedAt: 123, updatedAt: before });
      expect(tasks.find((t) => t.id === "t2")!.completed).toBe(false);
    });

    it("does not spawn a duplicate when the next occurrence already exists", () => {
      const db = dbWith({ dueDate: "2027-01-10", recurrence: daily });
      const once = completeTaskInDb(db, "t0", true, "dev", Date.now()).db;
      const twice = completeTaskInDb(once, "t0", true, "dev", Date.now());
      expect(twice.db).toBe(once);
      expect(twice.changed).toBe(false);
    });
  });

  describe("2.2 undoing completion", () => {
    async function completed(rule: RecurrenceRule = daily, dueDate = "2027-01-10") {
      const store = memoryStore(dbWith({ dueDate, recurrence: rule }));
      await store.getState().init();
      store.getState().toggleComplete("t0");
      const next = store.getState().db.tasks.find((t) => t.seriesId === "t0")!;
      return { store, next };
    }
    const openIds = (store: Awaited<ReturnType<typeof completed>>["store"]) =>
      store.getState().db.tasks.filter((t) => !t.deletedAt && !t.completed).map((t) => t.id);

    it("removes the untouched next occurrence without leaving it in the trash", async () => {
      const { store, next } = await completed();
      vi.advanceTimersByTime(5000);
      store.getState().toggleComplete("t0");
      expect(openIds(store)).toEqual(["t0"]);
      expect(store.getState().db.tasks.find((t) => t.id === next.id)!.purged).toBe(true);
      // 再次完成仍会重新生成
      store.getState().toggleComplete("t0");
      expect(openIds(store)).toHaveLength(1);
    });

    it("keeps the next occurrence once the user edited it", async () => {
      const { store, next } = await completed();
      store.getState().updateTask(next.id, { notes: "mine" });
      store.getState().toggleComplete("t0");
      expect(openIds(store).sort()).toEqual(["t0", next.id].sort());
    });

    it("keeps the next occurrence when a step was added", async () => {
      const { store, next } = await completed();
      store.getState().addStep(next.id, "step");
      store.getState().toggleComplete("t0");
      expect(openIds(store)).toContain(next.id);
    });

    it("treats a merely reordered next occurrence as untouched", async () => {
      const { store, next } = await completed();
      store.getState().reorderTaskIds([next.id, "t0"]);
      store.getState().reorderTaskIds(["t0", next.id]);
      store.getState().toggleComplete("t0");
      expect(openIds(store)).toEqual(["t0"]);
    });

    it("finds the occurrence for completion-based rules on a later day", async () => {
      const { store } = await completed({ ...daily, basis: "completion" }, "2027-01-05");
      vi.setSystemTime(new Date(2027, 0, 12, 9, 0, 0));
      store.getState().toggleComplete("t0");
      expect(openIds(store)).toEqual(["t0"]);
    });
  });

  describe("3.6 overdue repeats", () => {
    const complete = (task: Partial<Task>, catchUp?: boolean) => {
      const db = dbWith(task);
      db.settings = { ...db.settings, recurrenceCatchUp: catchUp };
      const done = completeTaskInDb(db, "t0", true, "dev", Date.now());
      return { done, next: done.nextTask };
    };

    it("lands on today or later and counts the skipped dates", () => {
      const { next } = complete({ dueDate: "2026-12-20", recurrence: daily });
      expect(next).toMatchObject({ dueDate: "2027-01-10", recurrence: { occurrenceIndex: 22 } });
      const weekly = complete({
        dueDate: "2026-12-04",
        recurrence: { freq: "weekly", interval: 1, byWeekday: [5] },
      });
      expect(weekly.next!.dueDate).toBe("2027-01-15");
      const month = complete({ dueDate: "2026-10-31", recurrence: monthly(31) });
      expect(month.next!.dueDate).toBe("2027-01-31");
    });

    it("advances one step at a time when catch-up is on", () => {
      const { next } = complete({ dueDate: "2026-12-20", recurrence: daily }, true);
      expect(next).toMatchObject({ dueDate: "2026-12-21", recurrence: { occurrenceIndex: 2 } });
    });

    it("ends the series once the total or end date has passed", () => {
      const limited = { dueDate: "2026-12-20", recurrence: { ...daily, totalOccurrences: 10 } };
      expect(complete(limited).next).toBeUndefined();
      expect(complete(limited, true).next!.dueDate).toBe("2026-12-21");
      expect(
        complete({ dueDate: "2026-12-20", recurrence: { ...daily, totalOccurrences: 22 } }).next!
          .dueDate,
      ).toBe("2027-01-10");
      expect(
        complete({ dueDate: "2026-12-20", recurrence: { ...daily, endDate: "2027-01-09" } }).next,
      ).toBeUndefined();
    });

    it("keeps a multi-day occurrence that is still running", () => {
      const { next } = complete({
        startDate: "2026-12-25",
        dueDate: "2026-12-27",
        recurrence: { freq: "weekly", interval: 1, byWeekday: [5] },
      });
      expect([next!.startDate, next!.dueDate]).toEqual(["2027-01-08", "2027-01-10"]);
    });

    it("finds the generated occurrence again even if the setting changed in between", () => {
      const { done } = complete({ dueDate: "2026-12-20", recurrence: daily });
      const flipped = { ...done.db, settings: { ...done.db.settings, recurrenceCatchUp: true } };
      const undone = completeTaskInDb(flipped, "t0", false, "dev", Date.now() + 1000);
      expect(undone.removedTask?.id).toBe(done.nextTask!.id);
    });
  });

  describe("2.3 monthly / yearly anchor", () => {
    async function nextAfter(
      patch: Partial<Task>,
      rule: RecurrenceRule,
      dueDate: string,
      options?: { keepRecurrenceAnchor?: boolean },
    ) {
      const store = memoryStore(dbWith({ dueDate, recurrence: rule }));
      await store.getState().init();
      store.getState().updateTask("t0", patch, options);
      store.getState().toggleComplete("t0");
      return store.getState().db.tasks.find((t) => t.seriesId === "t0")!.dueDate;
    }

    it("follows a date the user picked", async () => {
      expect(await nextAfter({ dueDate: "2027-01-20" }, monthly(15), "2027-01-15")).toBe("2027-02-20");
      expect(
        await nextAfter(
          { dueDate: "2027-03-08" },
          { freq: "yearly", interval: 1, anchorDay: 15, anchorMonth: 0 },
          "2027-01-15",
        ),
      ).toBe("2028-03-08");
    });

    it("keeps day 31 when only the time changed or the same date was sent", async () => {
      expect(await nextAfter({ dueDate: "2027-02-28", dueTime: "08:00", isAllDay: false }, monthly(31), "2027-02-28")).toBe(
        "2027-03-31",
      );
    });

    it("keeps the anchor for one-off moves", async () => {
      expect(
        await nextAfter({ dueDate: "2027-02-28" }, monthly(31), "2027-01-31", { keepRecurrenceAnchor: true }),
      ).toBe("2027-03-31");
      // 旧规则没有记录锚点：用移动前的日期补上
      expect(
        await nextAfter({ dueDate: "2027-01-16" }, monthly(), "2027-01-15", { keepRecurrenceAnchor: true }),
      ).toBe("2027-02-15");
    });

    it("respects an anchor given explicitly in the patch", async () => {
      expect(
        await nextAfter({ dueDate: "2027-02-28", recurrence: monthly(30) }, monthly(15), "2027-01-15"),
      ).toBe("2027-03-30");
    });
  });
});
