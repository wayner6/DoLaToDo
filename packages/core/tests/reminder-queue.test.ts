import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  checkReminders,
  createTask,
  parseReminderState,
  type ReminderState,
  type Task,
} from "@macrohard-todo/core";

const NOW = new Date(2026, 11, 24, 9, 0, 0).getTime();
const MIN = 60_000;
const at = (id: string, minutesAgo: number, extra: Partial<Task> = {}): Task => ({
  ...createTask("dev", { listId: DEFAULT_LIST_ID, title: id, order: 0 }),
  id,
  reminderAt: NOW - minutesAgo * MIN,
  ...extra,
});
const state = (minutesAgo: number, extra: Partial<ReminderState> = {}): ReminderState => ({
  lastCheckedAt: NOW - minutesAgo * MIN,
  delivered: {},
  snoozed: {},
  ...extra,
});
const ids = (tasks: Task[]) => tasks.map((t) => t.id);

describe("3.4 desktop reminders", () => {
  it("separates current reminders from those missed while asleep", () => {
    const tasks = [at("now", 0), at("late", 9), at("missed", 60), at("future", -5)];
    const result = checkReminders(tasks, state(8 * 60), NOW);
    expect(ids(result.due)).toEqual(["now", "late"]);
    expect(ids(result.missed)).toEqual(["missed"]);
    const again = checkReminders(tasks, result.state, NOW + 30_000);
    expect([again.due, again.missed]).toEqual([[], []]);
  });

  it("does not repeat after a restart, and forgets old records", () => {
    const first = checkReminders([at("a", 1)], state(5), NOW);
    const restarted = parseReminderState(JSON.stringify(first.state), NOW + MIN);
    expect(checkReminders([at("a", 1)], restarted, NOW + MIN).due).toEqual([]);
    const nextDay = checkReminders([], restarted, NOW + 25 * 60 * MIN);
    expect(nextDay.state.delivered).toEqual({});
  });

  it("ignores old reminders that were imported, and everything on first run", () => {
    expect(checkReminders([at("imported", 3 * 24 * 60)], state(1), NOW).missed).toEqual([]);
    expect(checkReminders([at("old", 60)], parseReminderState(null, NOW), NOW).missed).toEqual([]);
  });

  it("skips completed and deleted tasks", () => {
    const tasks = [
      at("done", 60, { completed: true }),
      at("trashed", 60, { deletedAt: 1 }),
      at("doneNow", 1, { completed: true }),
    ];
    const result = checkReminders(tasks, state(120, { snoozed: { done: NOW - 1 } }), NOW);
    expect([result.due, result.missed, result.state.snoozed]).toEqual([[], [], {}]);
  });

  it("reminds again after a snooze", () => {
    const tasks = [at("a", 60, { reminderAt: undefined })];
    const waiting = checkReminders(tasks, state(1, { snoozed: { a: NOW + MIN } }), NOW);
    expect(waiting.due).toEqual([]);
    const rings = checkReminders(tasks, waiting.state, NOW + 2 * MIN);
    expect(ids(rings.due)).toEqual(["a"]);
    expect(rings.state.snoozed).toEqual({});
  });

  it("survives a damaged record and a clock moved backwards", () => {
    for (const raw of ["{broken", "null", "[]", '{"delivered":{}}']) {
      expect(parseReminderState(raw, NOW).lastCheckedAt).toBe(NOW);
    }
    expect(
      parseReminderState(JSON.stringify(state(-600)), NOW).lastCheckedAt,
    ).toBe(NOW);
  });
});
