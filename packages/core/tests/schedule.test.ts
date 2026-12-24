import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  addMinutesToDateTime,
  buildDayTimeBlocks,
  buildNextTask,
  buildTaskTimeblock,
  buildWeekSpanLanes,
  clearTaskDueDate,
  clearTaskSchedule,
  createDB,
  createTask,
  describeTaskReminder,
  formatScheduleDurationLabel,
  formatSpanProgressLabel,
  formatTaskScheduleLabel,
  fromRRule,
  getReminderAnchor,
  getSpanDayProgress,
  getTaskScheduleMode,
  groupTasksByCalendarDate,
  hasTaskTimeblock,
  isTaskActiveOnDate,
  isTaskAllDay,
  isTaskInMyDay,
  isTaskOverdueOnDate,
  isRecurringOverdueOnDate,
  isEventTask,
  nextOccurrenceForTask,
  normalizeDb,
  normalizeTaskSchedule,
  plannedBucketKey,
  primaryReminderAt,
  resizeTaskTimeblock,
  resolveTaskReminderTimestamps,
  sanitizeTaskTimeblock,
  selectPendingReminders,
  shiftEventStartDate,
  switchScheduleMode,
  timeblockDurationMinutes,
  toRRule,
  toggleScheduleAllDay,
  type Task,
} from "../src";

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    ...createTask("dev_test", {
      listId: DEFAULT_LIST_ID,
      title: "Test task",
      ...overrides,
    }),
    ...overrides,
  };
}

describe("schedule mode, all-day toggle & boundary auto-correction", () => {
  it("derives point vs span mode and legacy isAllDay cleanly", () => {
    expect(getTaskScheduleMode({ startDate: undefined })).toBe("date");
    expect(getTaskScheduleMode({ startDate: "2026-09-06" })).toBe("span");
    expect(isTaskAllDay({})).toBe(true);
    expect(isTaskAllDay({ dueTime: "14:00" })).toBe(false);
    expect(isTaskAllDay({ startTime: "09:00", isAllDay: true })).toBe(true);
  });

  it("switches Date -> Span preserving all-day or adding +1h (including midnight rollover)", () => {
    const allDay = switchScheduleMode(
      { dueDate: "2026-09-06", isAllDay: true },
      "span",
      "2026-09-01",
    );
    expect(allDay.startDate).toBe("2026-09-06");
    expect(allDay.dueDate).toBe("2026-09-06");
    expect(allDay.isAllDay).toBe(true);
    expect(allDay.startTime).toBeUndefined();
    expect(allDay.dueTime).toBeUndefined();

    const timed = switchScheduleMode(
      { dueDate: "2026-09-06", dueTime: "23:30", isAllDay: false },
      "span",
      "2026-09-01",
    );
    expect(timed.startDate).toBe("2026-09-06");
    expect(timed.startTime).toBe("23:30");
    expect(timed.dueDate).toBe("2026-09-07");
    expect(timed.dueTime).toBe("00:30");
    expect(timed.isAllDay).toBe(false);
  });

  it("switches Span -> Date keeping startDate as new dueDate", () => {
    const collapsed = switchScheduleMode(
      {
        startDate: "2026-09-06",
        startTime: "10:00",
        dueDate: "2026-09-08",
        dueTime: "18:00",
        isAllDay: false,
      },
      "date",
    );
    expect(collapsed.startDate).toBeUndefined();
    expect(collapsed.startTime).toBeUndefined();
    expect(collapsed.dueDate).toBe("2026-09-06");
    expect(collapsed.dueTime).toBe("10:00");
  });

  it("auto-shifts end forward when start moves past end preserving prior span", () => {
    const prev = {
      startDate: "2026-09-06",
      dueDate: "2026-09-08",
      isAllDay: true,
    };
    const shifted = normalizeTaskSchedule(
      { ...prev, startDate: "2026-09-10" },
      prev,
      { edited: "start" },
    );
    expect(shifted.startDate).toBe("2026-09-10");
    expect(shifted.dueDate).toBe("2026-09-12");

    const timedPrev = {
      startDate: "2026-09-06",
      startTime: "09:00",
      dueDate: "2026-09-06",
      dueTime: "11:00",
      isAllDay: false,
    };
    const timedShifted = normalizeTaskSchedule(
      { ...timedPrev, startTime: "14:00" },
      timedPrev,
      { edited: "start" },
    );
    expect(timedShifted.dueDate).toBe("2026-09-06");
    expect(timedShifted.dueTime).toBe("16:00");
  });

  it("toggles all-day and converts relative reminders dynamically", () => {
    const now = new Date(2026, 8, 6, 8, 15, 0);
    const timed = toggleScheduleAllDay(
      {
        startDate: "2026-09-06",
        dueDate: "2026-09-06",
        isAllDay: true,
        reminders: [{ kind: "dayOffset", days: 0, time: "09:00" }],
      },
      false,
      "2026-09-06",
      now,
    );
    expect(timed.isAllDay).toBe(false);
    expect(timed.startTime).toBe("09:00");
    expect(timed.dueTime).toBe("10:00");
    expect(timed.reminders).toEqual([{ kind: "offset", minutes: 0 }]);

    const backAllDay = toggleScheduleAllDay(timed, true, "2026-09-06", now);
    expect(backAllDay.isAllDay).toBe(true);
    expect(backAllDay.startTime).toBeUndefined();
    expect(backAllDay.dueTime).toBeUndefined();
    expect(backAllDay.reminders).toEqual([
      { kind: "dayOffset", days: 0, time: "09:00" },
    ]);
  });

  it("clears all schedule, reminder and recurrence fields", () => {
    const cleared = clearTaskSchedule();
    expect(cleared).toEqual({
      startDate: undefined,
      startTime: undefined,
      dueDate: undefined,
      dueTime: undefined,
      isAllDay: true,
      reminders: undefined,
      reminderAt: undefined,
      recurrence: undefined,
    });
  });

  it("handles addMinutesToDateTime across midnight", () => {
    expect(addMinutesToDateTime("2026-09-06", "23:15", 90)).toEqual({
      iso: "2026-09-07",
      time: "00:45",
    });
  });
});

describe("reminder anchors & multi-reminder scheduling", () => {
  it("anchors point reminders to dueDate and span reminders to startDate", () => {
    const point = makeTask({
      dueDate: "2026-09-10",
      dueTime: "15:00",
      isAllDay: false,
      reminders: [{ kind: "offset", minutes: -30 }],
    });
    expect(getReminderAnchor(point)).toEqual({
      date: "2026-09-10",
      time: "15:00",
    });
    const pointTs = resolveTaskReminderTimestamps(point);
    expect(pointTs).toEqual([new Date(2026, 8, 10, 14, 30, 0, 0).getTime()]);

    const span = makeTask({
      startDate: "2026-09-06",
      dueDate: "2026-09-07",
      isAllDay: true,
      reminders: [
        { kind: "dayOffset", days: -1, time: "09:00" },
        { kind: "dayOffset", days: 0, time: "09:00" },
      ],
    });
    expect(getReminderAnchor(span)).toEqual({
      date: "2026-09-06",
      time: undefined,
    });
    const spanTs = resolveTaskReminderTimestamps(span);
    expect(spanTs).toEqual([
      new Date(2026, 8, 5, 9, 0, 0, 0).getTime(),
      new Date(2026, 8, 6, 9, 0, 0, 0).getTime(),
    ]);
    expect(
      primaryReminderAt(span, new Date(2026, 8, 5, 10, 0, 0).getTime()),
    ).toBe(new Date(2026, 8, 6, 9, 0, 0, 0).getTime());
  });

  it("schedules every pending reminder entry in selectPendingReminders", () => {
    const db = createDB("dev_1");
    db.tasks.push(
      makeTask({
        id: "task_span_rem",
        title: "Beijing trip",
        startDate: "2026-09-06",
        dueDate: "2026-09-07",
        isAllDay: true,
        reminders: [
          { kind: "dayOffset", days: -1, time: "09:00" },
          { kind: "dayOffset", days: 0, time: "09:00" },
        ],
      }),
    );
    const plans = selectPendingReminders(db, {
      now: new Date(2026, 8, 1, 0, 0, 0).getTime(),
      locale: "zh-CN",
    });
    expect(plans).toHaveLength(2);
    expect(plans[0].id).toBe("task:task_span_rem");
    expect(plans[1].id).toBe("task:task_span_rem:1");
  });

  it("formats human-readable reminder labels in zh-CN and en", () => {
    expect(describeTaskReminder({ kind: "dayOffset", days: 0, time: "09:00" }, "zh-CN")).toBe("当天 09:00");
    expect(describeTaskReminder({ kind: "dayOffset", days: -1, time: "09:00" }, "zh-CN")).toBe("提前 1 天 09:00");
    expect(describeTaskReminder({ kind: "offset", minutes: 0 }, "zh-CN")).toBe("准时");
    expect(describeTaskReminder({ kind: "offset", minutes: -30 }, "zh-CN")).toBe("提前 30 分钟");
    expect(describeTaskReminder({ kind: "offset", minutes: -60 }, "en")).toBe("1h before");
    expect(describeTaskReminder({ kind: "offset", minutes: -1440 }, "zh-CN")).toBe("提前 1 天");
    expect(describeTaskReminder({ kind: "offset", minutes: -1440 }, "en")).toBe("1d before");
  });

  it("preserves day-level relative reminders losslessly when toggling all-day on/off", () => {
    const timed = toggleScheduleAllDay(
      {
        startDate: "2026-09-06",
        dueDate: "2026-09-06",
        isAllDay: true,
        reminders: [
          { kind: "dayOffset", days: 0, time: "09:00" },
          { kind: "dayOffset", days: -1, time: "09:00" },
          { kind: "dayOffset", days: -7, time: "09:00" },
        ],
      },
      false,
      "2026-09-06",
      new Date(2026, 8, 6, 8, 15, 0, 0),
    );
    expect(timed.reminders).toEqual([
      { kind: "offset", minutes: 0 },
      { kind: "offset", minutes: -1440 },
      { kind: "dayOffset", days: -7, time: "09:00" },
    ]);

    const backAllDay = toggleScheduleAllDay(
      timed,
      true,
      "2026-09-06",
      new Date(2026, 8, 6, 8, 15, 0, 0),
    );
    expect(backAllDay.reminders).toEqual([
      { kind: "dayOffset", days: 0, time: "09:00" },
      { kind: "dayOffset", days: -1, time: "09:00" },
      { kind: "dayOffset", days: -7, time: "09:00" },
    ]);
  });

  it("formats schedule duration labels for all-day spans and timed blocks", () => {
    expect(
      formatScheduleDurationLabel(
        { startDate: "2026-09-06", dueDate: "2026-09-06", isAllDay: true },
        "zh-CN",
      ),
    ).toBeNull();
    expect(
      formatScheduleDurationLabel(
        { startDate: "2026-09-06", dueDate: "2026-09-08", isAllDay: true },
        "zh-CN",
      ),
    ).toBe("共 3 天");
    expect(
      formatScheduleDurationLabel(
        {
          startDate: "2026-09-06",
          startTime: "14:00",
          dueDate: "2026-09-06",
          dueTime: "15:30",
          isAllDay: false,
        },
        "zh-CN",
      ),
    ).toBe("1 小时 30 分钟");
    expect(
      formatScheduleDurationLabel(
        {
          startDate: "2026-09-06",
          startTime: "14:00",
          dueDate: "2026-09-06",
          dueTime: "14:45",
          isAllDay: false,
        },
        "en",
      ),
    ).toBe("45m");
  });

  it("drops minute-offset reminders when switching a point task to all-day while keeping dayOffset and absolute", () => {
    const absAt = new Date(2026, 8, 5, 20, 0, 0, 0).getTime();
    const res = normalizeTaskSchedule({
      dueDate: "2026-09-06",
      dueTime: undefined,
      isAllDay: true,
      reminders: [
        { kind: "offset", minutes: -30 },
        { kind: "dayOffset", days: -1, time: "09:00" },
        { kind: "absolute", at: absAt },
      ],
    });
    expect(res.reminders).toEqual([
      { kind: "dayOffset", days: -1, time: "09:00" },
      { kind: "absolute", at: absAt },
    ]);
  });

  it("clearTaskDueDate clears date, recurrence, and relative reminders while preserving absolute reminders", () => {
    const absAt = new Date(2026, 8, 5, 19, 0, 0, 0).getTime();
    const cleared = clearTaskDueDate({
      dueDate: "2026-09-06",
      dueTime: "18:00",
      isAllDay: false,
      recurrence: { freq: "weekly", interval: 1 },
      reminders: [
        { kind: "offset", minutes: -30 },
        { kind: "dayOffset", days: -1, time: "09:00" },
        { kind: "absolute", at: absAt },
      ],
    });
    expect(cleared.dueDate).toBeUndefined();
    expect(cleared.dueTime).toBeUndefined();
    expect(cleared.recurrence).toBeUndefined();
    expect(cleared.reminders).toEqual([{ kind: "absolute", at: absAt }]);
    expect(cleared.reminderAt).toBe(absAt);

    // Relative-only reminders are completely cleared
    const clearedRelOnly = clearTaskDueDate({
      dueDate: "2026-09-06",
      isAllDay: true,
      recurrence: { freq: "daily", interval: 1 },
      reminders: [{ kind: "dayOffset", days: 0, time: "09:00" }],
    });
    expect(clearedRelOnly.reminders).toBeUndefined();
    expect(clearedRelOnly.reminderAt).toBeUndefined();
    expect(clearedRelOnly.recurrence).toBeUndefined();
  });
});

describe("span-preserving recurrence & completion basis", () => {
  it("preserves multi-day duration on monthly recurrence (Sep 6-7 -> Oct 6-7)", () => {
    const trip = makeTask({
      title: "Beijing trip",
      startDate: "2026-09-06",
      dueDate: "2026-09-07",
      isAllDay: true,
      reminders: [{ kind: "dayOffset", days: 0, time: "09:00" }],
      recurrence: { freq: "monthly", interval: 1, anchorDay: 6 },
    });
    const nextISO = nextOccurrenceForTask(trip, "2026-09-07")?.date;
    expect(nextISO).toBe("2026-10-06");
    const next = buildNextTask("dev_1", trip, nextISO!);
    expect(next.startDate).toBe("2026-10-06");
    expect(next.dueDate).toBe("2026-10-07");
    expect(next.reminders).toEqual([{ kind: "dayOffset", days: 0, time: "09:00" }]);
    expect(next.reminderAt).toBe(new Date(2026, 9, 6, 9, 0, 0, 0).getTime());
  });

  it("supports basis: completion advancing from actual completion date while keeping span", () => {
    const chore = makeTask({
      title: "Deep clean",
      startDate: "2026-09-01",
      dueDate: "2026-09-02",
      isAllDay: true,
      recurrence: { freq: "daily", interval: 7, basis: "completion" },
    });
    const nextISO = nextOccurrenceForTask(chore, "2026-09-05")?.date;
    expect(nextISO).toBe("2026-09-12");
    const next = buildNextTask("dev_1", chore, nextISO!);
    expect(next.startDate).toBe("2026-09-12");
    expect(next.dueDate).toBe("2026-09-13");
  });

  it("serializes and parses RFC 5545 RRULE round-trips", () => {
    const r1 = toRRule({
      freq: "weekly",
      interval: 2,
      byWeekday: [1, 3, 5],
      endDate: "2026-12-31",
      basis: "completion",
    });
    expect(r1).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;UNTIL=20261231;X-MHT-BASIS=COMPLETION");
    expect(fromRRule(r1)).toEqual({
      freq: "weekly",
      interval: 2,
      byWeekday: [1, 3, 5],
      endDate: "2026-12-31",
      basis: "completion",
    });
  });
});

describe("cross-day My Day inclusion, progress, Planned buckets & Calendar layout", () => {
  it("keeps multi-day span tasks visible on every covered day with Day N/M progress and not overdue", () => {
    const trip = makeTask({
      startDate: "2026-09-06",
      dueDate: "2026-09-08",
      isAllDay: true,
    });
    expect(isTaskActiveOnDate(trip, "2026-09-05")).toBe(false);
    expect(isTaskActiveOnDate(trip, "2026-09-06")).toBe(true);
    expect(isTaskActiveOnDate(trip, "2026-09-07")).toBe(true);
    expect(isTaskActiveOnDate(trip, "2026-09-08")).toBe(true);
    expect(isTaskActiveOnDate(trip, "2026-09-09")).toBe(false);

    expect(isTaskInMyDay(trip, "2026-09-07", { includeDueToday: true })).toBe(true);
    expect(isTaskOverdueOnDate(trip, "2026-09-07", "23:59")).toBe(false);
    // 跨天任务即日程：结束后也不算逾期
    expect(isTaskOverdueOnDate(trip, "2026-09-09", "00:01")).toBe(false);

    const deadline = makeTask({ dueDate: "2026-09-08" });
    expect(isTaskOverdueOnDate(deadline, "2026-09-09", "00:01")).toBe(true);

    expect(getSpanDayProgress(trip, "2026-09-07")).toEqual({ current: 2, total: 3 });
    expect(formatSpanProgressLabel(trip, "2026-09-07", "zh-CN")).toBe("第 2/3 天");
    expect(formatSpanProgressLabel(trip, "2026-09-07", "en")).toBe("Day 2/3");

    expect(plannedBucketKey(trip, "2026-09-07", "2026-09-08", "2026-09-13")).toBe("today");
    expect(plannedBucketKey(trip, "2026-09-05", "2026-09-06", "2026-09-11")).toBe("tomorrow");
    expect(plannedBucketKey(trip, "2026-09-09", "2026-09-10", "2026-09-15")).not.toBe(
      "overdue",
    );
    expect(
      plannedBucketKey(deadline, "2026-09-09", "2026-09-10", "2026-09-15"),
    ).toBe("overdue");
  });

  it("formats schedule labels for point, same-day span, and multi-day span", () => {
    expect(
      formatTaskScheduleLabel(
        { startDate: "2026-09-06", startTime: "09:00", dueDate: "2026-09-06", dueTime: "11:00", isAllDay: false },
        "zh-CN",
        "2026-09-06",
      ),
    ).toContain("09:00–11:00");
    expect(
      formatTaskScheduleLabel(
        { startDate: "2026-09-06", dueDate: "2026-09-07", isAllDay: true },
        "zh-CN",
        "2026-09-01",
      ),
    ).toBe("9月6日 – 9月7日");
  });

  it("expands span tasks into every calendar date and packs non-overlapping week lanes & day time blocks", () => {
    const db = createDB("dev_1");
    const tSpan1 = makeTask({
      id: "s1",
      title: "Trip",
      startDate: "2026-09-06",
      dueDate: "2026-09-09",
      isAllDay: true,
    });
    const tSpan2 = makeTask({
      id: "s2",
      title: "Conference",
      startDate: "2026-09-08",
      dueDate: "2026-09-12",
      isAllDay: true,
    });
    const tBlock1 = makeTask({
      id: "b1",
      title: "Standup",
      startDate: "2026-09-07",
      startTime: "09:00",
      dueDate: "2026-09-07",
      dueTime: "10:00",
      isAllDay: false,
    });
    const tBlock2 = makeTask({
      id: "b2",
      title: "Review",
      startDate: "2026-09-07",
      startTime: "09:30",
      dueDate: "2026-09-07",
      dueTime: "11:00",
      isAllDay: false,
    });
    db.tasks.push(tSpan1, tSpan2, tBlock1, tBlock2);

    const grouped = groupTasksByCalendarDate(db);
    expect(grouped.get("2026-09-06")?.map((t) => t.id)).toContain("s1");
    expect(grouped.get("2026-09-08")?.map((t) => t.id)).toEqual(expect.arrayContaining(["s1", "s2"]));
    expect(grouped.get("2026-09-09")?.map((t) => t.id)).toEqual(expect.arrayContaining(["s1", "s2"]));

    const weekDates = [
      "2026-09-06",
      "2026-09-07",
      "2026-09-08",
      "2026-09-09",
      "2026-09-10",
      "2026-09-11",
      "2026-09-12",
    ];
    const lanes = buildWeekSpanLanes([tSpan1, tSpan2], weekDates);
    expect(lanes).toHaveLength(2);
    expect(lanes[0]).toMatchObject({ lane: 0, startCol: 0, spanCols: 4, continuesBefore: false, continuesAfter: false });
    expect(lanes[1]).toMatchObject({ lane: 1, startCol: 2, spanCols: 5, continuesBefore: false, continuesAfter: false });

    const blocks = buildDayTimeBlocks([tBlock1, tBlock2], "2026-09-07");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ startMinutes: 540, endMinutes: 600, column: 0, totalColumns: 2 });
    expect(blocks[1]).toMatchObject({ startMinutes: 570, endMinutes: 660, column: 1, totalColumns: 2 });
  });

  it("sanitizes invalid schedule fields in normalizeDb without breaking legacy tasks", () => {
    const db = normalizeDb({
      tasks: [
        makeTask({
          startDate: "bad-date",
          startTime: "99:99",
          reminders: [{ kind: "offset", minutes: -15 }, { kind: "offset", minutes: -15 }],
        }),
      ],
    });
    expect(db.tasks[0].startDate).toBeUndefined();
    expect(db.tasks[0].startTime).toBeUndefined();
    expect(db.tasks[0].reminders).toEqual([{ kind: "offset", minutes: -15 }]);
  });
});

describe("event semantics", () => {
  it("treats events as never overdue and exposes isEventTask", () => {
    const event = makeTask({
      kind: "event",
      dueDate: "2026-09-06",
      dueTime: "09:00",
    });
    expect(isEventTask(event)).toBe(true);
    expect(isEventTask(makeTask())).toBe(false);
    expect(isTaskOverdueOnDate(event, "2026-09-07", "10:00")).toBe(false);
    expect(
      isRecurringOverdueOnDate(
        { ...event, recurrence: { freq: "daily", interval: 1 } },
        "2026-09-07",
        "10:00",
      ),
    ).toBe(false);
  });

  it("normalizes schedule by kind: todos drop start fields, events derive start and drop recurrence", () => {
    const rule = { freq: "daily" as const, interval: 1 };
    const todo = normalizeTaskSchedule(
      {
        startDate: "2026-09-06",
        startTime: "09:00",
        dueDate: "2026-09-07",
        dueTime: "10:00",
        recurrence: rule,
      },
      undefined,
      { kind: "todo" },
    );
    expect(todo.startDate).toBeUndefined();
    expect(todo.startTime).toBeUndefined();
    expect(todo.dueDate).toBe("2026-09-07");
    expect(todo.dueTime).toBe("10:00");
    expect(todo.recurrence).toEqual(rule);

    const event = normalizeTaskSchedule(
      { dueDate: "2026-09-07", dueTime: "10:00", recurrence: rule },
      undefined,
      { kind: "event" },
    );
    expect(event.startDate).toBe("2026-09-07");
    expect(event.startTime).toBe("09:00");
    expect(event.dueTime).toBe("10:00");
    expect(event.recurrence).toBeUndefined();
  });
});

describe("recurring overdue marker", () => {
  const rule = { freq: "daily" as const, interval: 1 };

  it("only marks uncompleted recurring tasks that are actually overdue", () => {
    expect(
      isRecurringOverdueOnDate(
        makeTask({ dueDate: "2026-09-06", dueTime: "09:00" }),
        "2026-09-07",
        "10:00",
      ),
    ).toBe(false);
    expect(
      isRecurringOverdueOnDate(
        makeTask({ dueDate: "2026-09-08", dueTime: "09:00", recurrence: rule }),
        "2026-09-07",
        "10:00",
      ),
    ).toBe(false);
    expect(
      isRecurringOverdueOnDate(
        makeTask({ dueDate: "2026-09-06", dueTime: "09:00", recurrence: rule }),
        "2026-09-07",
        "10:00",
      ),
    ).toBe(true);
  });

  it("ignores completed tasks and respects all-day / same-day time boundaries", () => {
    expect(
      isRecurringOverdueOnDate(
        makeTask({
          dueDate: "2026-09-06",
          dueTime: "09:00",
          recurrence: rule,
          completed: true,
          completedAt: 1,
        }),
        "2026-09-07",
        "10:00",
      ),
    ).toBe(false);
    expect(
      isRecurringOverdueOnDate(
        makeTask({ dueDate: "2026-09-07", isAllDay: true, recurrence: rule }),
        "2026-09-07",
        "23:59",
      ),
    ).toBe(false);
    expect(
      isRecurringOverdueOnDate(
        makeTask({ dueDate: "2026-09-07", dueTime: "09:00", recurrence: rule }),
        "2026-09-07",
        "08:00",
      ),
    ).toBe(false);
    expect(
      isRecurringOverdueOnDate(
        makeTask({ dueDate: "2026-09-07", dueTime: "09:00", recurrence: rule }),
        "2026-09-07",
        "10:00",
      ),
    ).toBe(true);
  });

  it("shifts event startDate while preserving multi-day span duration", () => {
    expect(
      shiftEventStartDate(
        { startDate: "2026-12-11", dueDate: "2026-12-14", isAllDay: true },
        "2026-12-15",
      ),
    ).toEqual({
      startDate: "2026-12-15",
      dueDate: "2026-12-18",
    });

    expect(
      shiftEventStartDate(
        {
          startDate: "2026-12-09",
          startTime: "19:00",
          dueDate: "2026-12-09",
          dueTime: "20:15",
          isAllDay: false,
        },
        "2026-12-14",
      ),
    ).toEqual({
      startDate: "2026-12-14",
      dueDate: "2026-12-14",
    });

    expect(shiftEventStartDate({}, "2026-12-14")).toEqual({
      startDate: "2026-12-14",
      dueDate: "2026-12-14",
    });
  });

  it("sanitizes, snaps, and resizes todo timeblocks within 24h bounds", () => {
    expect(
      sanitizeTaskTimeblock({
        date: "2026-12-16",
        startTime: "14:00",
        endTime: "15:00",
      }),
    ).toEqual({ date: "2026-12-16", startTime: "14:00", endTime: "15:00" });
    expect(
      sanitizeTaskTimeblock({
        date: "2026-12-16",
        startTime: "15:00",
        endTime: "14:00",
      }),
    ).toBeUndefined();
    expect(sanitizeTaskTimeblock({ date: "bad", startTime: "09:00", endTime: "10:00" })).toBeUndefined();

    // Snaps to 15-min slots with 60-min default
    const tb = buildTaskTimeblock("2026-12-16", 14 * 60 + 8);
    expect(tb).toEqual({
      date: "2026-12-16",
      startTime: "14:15",
      endTime: "15:15",
    });
    expect(timeblockDurationMinutes(tb)).toBe(60);

    // Clamps near end of day without exceeding 23:59
    expect(buildTaskTimeblock("2026-12-16", 23 * 60 + 30, 60)).toEqual({
      date: "2026-12-16",
      startTime: "23:00",
      endTime: "23:59",
    });

    // Resizes in 15-min increments with 15-min minimum
    expect(resizeTaskTimeblock(tb, 15 * 60 + 44)).toEqual({
      date: "2026-12-16",
      startTime: "14:15",
      endTime: "15:45",
    });
    expect(resizeTaskTimeblock(tb, 14 * 60 + 10)).toEqual({
      date: "2026-12-16",
      startTime: "14:15",
      endTime: "14:30",
    });

    expect(
      hasTaskTimeblock({ kind: "todo", timeblock: tb }),
    ).toBe(true);
    expect(
      hasTaskTimeblock({ kind: "event", timeblock: tb }),
    ).toBe(false);
  });
});
