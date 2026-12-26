import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  fingerprint,
  mergeDB,
  normalizeDb,
  resolveTaskReminderTimestamps,
  tasksToCsv,
  planCsvImport,
  type DB,
  type Task,
} from "@dolatodo/core";

const at = (iso: string) => new Date(iso).getTime();

function oldDb(...events: Record<string, unknown>[]): DB {
  const db = createDB("old");
  events.forEach((patch, i) =>
    db.tasks.push({
      ...createTask("old", { listId: DEFAULT_LIST_ID, title: `e${i}`, order: i }),
      id: `e${i}`,
      updatedAt: 1000,
      kind: "event",
      ...patch,
    } as unknown as Task),
  );
  return JSON.parse(JSON.stringify(db)) as DB;
}
const convert = (patch: Record<string, unknown>) => normalizeDb(oldDb(patch)).tasks[0];

describe("events from v0.8.1 and earlier become to-dos", () => {
  it("keeps the start and end of a timed event as a time block, and its reminder moment", () => {
    const task = convert({
      startDate: "2027-01-05",
      startTime: "15:00",
      dueDate: "2027-01-05",
      dueTime: "16:30",
      isAllDay: false,
      reminders: [{ kind: "offset", minutes: -10 }],
    });
    expect(task).toMatchObject({
      kind: "todo",
      completed: false,
      dueDate: "2027-01-05",
      dueTime: "15:00",
      timeblock: { date: "2027-01-05", startTime: "15:00", endTime: "16:30" },
      updatedAt: 1000,
    });
    expect(task).not.toHaveProperty("startDate");
    expect(resolveTaskReminderTimestamps(task)).toEqual([at("2027-01-05T14:50:00")]);
  });

  it("uses the last day of a multi-day event, notes the range and keeps reminder moments", () => {
    const allDay = convert({
      startDate: "2027-01-05",
      dueDate: "2027-01-08",
      isAllDay: true,
      notes: "带护照",
      reminders: [{ kind: "dayOffset", days: -1, time: "09:00" }],
    });
    expect(allDay).toMatchObject({ dueDate: "2027-01-08", notes: "2027-01-05 – 2027-01-08\n\n带护照" });
    expect(resolveTaskReminderTimestamps(allDay)).toEqual([at("2027-01-04T09:00:00")]);
    const timed = convert({
      startDate: "2027-01-05",
      startTime: "22:00",
      dueDate: "2027-01-06",
      dueTime: "02:00",
      isAllDay: false,
      reminders: [{ kind: "offset", minutes: -30 }],
    });
    expect(timed).toMatchObject({ dueDate: "2027-01-06", dueTime: "02:00" });
    expect(resolveTaskReminderTimestamps(timed)).toEqual([at("2027-01-05T21:30:00")]);
  });

  it("marks events that were already over as completed instead of overdue", () => {
    expect(convert({ startDate: "2026-10-01", dueDate: "2026-10-01", isAllDay: true })).toMatchObject({
      completed: true,
      dueDate: "2026-10-01",
    });
  });

  it("leaves ordinary to-dos untouched and is stable when repeated", () => {
    const once = normalizeDb(oldDb({ startDate: "2027-01-05", dueDate: "2027-01-07" }, { kind: "todo", dueDate: "2027-02-01" }));
    expect(once.tasks[1]).toMatchObject({ dueDate: "2027-02-01", completed: false });
    expect(fingerprint(normalizeDb(once))).toBe(fingerprint(once));
  });

  it("converts what other devices still upload, with the same result on both sides", () => {
    const remote = oldDb({ startDate: "2027-01-05", startTime: "15:00", dueDate: "2027-01-05", dueTime: "16:00" });
    const local = normalizeDb(remote);
    expect(fingerprint(mergeDB(local, remote).db)).toBe(fingerprint(local));
    expect(fingerprint(mergeDB(remote, local).db)).toBe(fingerprint(local));
    expect(mergeDB(local, remote).changed).toBe(false);
  });

  it("imports event rows from CSV files exported by older versions", () => {
    const csv =
      "标题,类型,开始日期,开始时间,截止日期,截止时间,全天\n组会,日程,2027-01-05,15:00,2027-01-05,16:00,\n";
    const [task] = planCsvImport(createDB("d"), csv).db.tasks;
    expect(task).toMatchObject({ kind: "todo", timeblock: { startTime: "15:00", endTime: "16:00" } });
    expect(tasksToCsv({ ...createDB("d"), tasks: [task] })).not.toContain("日程");
  });
});
