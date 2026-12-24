import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createStep,
  createTask,
  planCsvImport,
  setActiveLocale,
  tasksToCsv,
  type DB,
  type Task,
} from "@macrohard-todo/core";

const at = new Date(2027, 0, 5, 8, 30).getTime();

function sample(): DB {
  const db = createDB("dev");
  db.tasks.push(
    createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: 'Pay, "rent"',
      notes: "line1\nline2",
      dueDate: "2027-01-31",
      dueTime: "18:00",
      priority: 5,
      tags: ["home", "a|b", "back\\slash"],
      recurrence: { freq: "monthly", interval: 2, anchorDay: 31, totalOccurrences: 6, occurrenceIndex: 3, basis: "completion" },
      reminders: [
        { kind: "offset", minutes: -30 },
        { kind: "dayOffset", days: -1, time: "09:00" },
        { kind: "absolute", at },
      ],
      steps: [
        createStep("dev", "x | y", 0),
        { ...createStep("dev", "C:\\| end\\", 1), completed: true },
      ],
    }),
    createTask("dev", { listId: DEFAULT_LIST_ID, title: "three stars", priority: 3 }),
    createTask("dev", { listId: DEFAULT_LIST_ID, title: "zero", importance: "normal" }),
  );
  return db;
}

const importInto = (text: string, db = createDB("dev"), skipDuplicates = false) =>
  planCsvImport(db, text, { skipDuplicates });
const byTitle = (db: DB, title: string): Task => db.tasks.find((t) => t.title === title)!;

describe("2.9 CSV round trip", () => {
  afterEach(() => setActiveLocale("zh-CN"));

  for (const locale of ["zh-CN", "en"] as const) {
    it(`keeps stars, tags, recurrence, reminders and steps (${locale})`, () => {
      setActiveLocale(locale);
      const source = sample();
      const { db, added } = importInto(tasksToCsv(source));
      expect(added).toBe(3);
      expect(db.lists).toHaveLength(1);
      const before = source.tasks[0];
      const after = byTitle(db, before.title);
      for (const key of ["notes", "dueDate", "dueTime", "priority", "importance", "tags", "recurrence", "reminders"] as const) {
        expect(after[key], key).toEqual(before[key]);
      }
      expect(after.steps.map((s) => [s.title, s.completed])).toEqual(
        before.steps.map((s) => [s.title, s.completed]),
      );
      expect(byTitle(db, "three stars").priority).toBe(3);
      expect(byTitle(db, "zero").priority).toBe(0);
    });
  }

  it("still reads files exported by older versions", () => {
    const { db, added } = importInto(
      "列表,类型,标题,重要,已完成,步骤\n工作,待办,旧任务,是,是,[x] C:\\dir | [ ] 第二步\n",
    );
    expect(added).toBe(1);
    const task = byTitle(db, "旧任务");
    expect(task).toMatchObject({ importance: "high", priority: 3, completed: true });
    expect(task.tags).toBeUndefined();
    expect(task.steps.map((s) => s.title)).toEqual(["C:\\dir", "第二步"]);
    expect(db.lists.find((l) => l.id === task.listId)!.name).toBe("工作");
  });

  it("counts duplicates and can skip them, without treating rows inside the file as duplicates", () => {
    const source = sample();
    source.tasks.push(createTask("dev", { listId: DEFAULT_LIST_ID, title: "three stars", priority: 3 }));
    const csv = tasksToCsv(source);
    expect(importInto(csv)).toMatchObject({ added: 4, duplicates: 0 });
    expect(importInto(csv, source)).toMatchObject({ added: 4, duplicates: 4 });
    const skipped = importInto(csv, source, true);
    expect(skipped).toMatchObject({ added: 0, duplicates: 4 });
    expect(skipped.db.tasks).toHaveLength(source.tasks.length);
  });
});
