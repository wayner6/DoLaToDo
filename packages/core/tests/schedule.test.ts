import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  buildDayTimeBlocks,
  buildNextTask,
  buildTaskTimeblock,
  buildWeekSpanLanes,
  clearTaskDueDate,
  clearTaskSchedule,
  createDB,
  createTask,
  describeTaskReminder,
  formatTaskScheduleLabel,
  fromRRule,
  getReminderAnchor,
  groupTasksByCalendarDate,
  hasTaskTimeblock,
  isTaskActiveOnDate,
  isTaskAllDay,
  isTaskInMyDay,
  isTaskOverdueOnDate,
  isRecurringOverdueOnDate,
  nextOccurrenceForTask,
  normalizeDb,
  normalizeTaskSchedule,
  plannedBucketKey,
  primaryReminderAt,
  resizeTaskTimeblock,
  resolveTaskReminderTimestamps,
  sanitizeTaskTimeblock,
  selectPendingReminders,
  timeblockDurationMinutes,
  toRRule,
  describeTaskReminders,
  newTaskSchedule,
  toggleScheduleAllDay,
  toggleTaskReminder,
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
  it("derives all-day from the due time", () => {
    expect(isTaskAllDay({})).toBe(true);
    expect(isTaskAllDay({ dueTime: "14:00" })).toBe(false);
    expect(isTaskAllDay({ dueTime: "14:00", isAllDay: true })).toBe(true);
  });

  it("toggles all-day and converts relative reminders dynamically", () => {
    const now = new Date(2026, 8, 6, 8, 15, 0);
    const timed = toggleScheduleAllDay(
      {
        dueDate: "2026-09-06",
        isAllDay: true,
        reminders: [{ kind: "dayOffset", days: 0, time: "09:00" }],
      },
      false,
      "2026-09-06",
      now,
    );
    expect(timed.isAllDay).toBe(false);
    expect(timed.dueTime).toBe("09:00");
    expect(timed.reminders).toEqual([{ kind: "offset", minutes: 0 }]);

    const backAllDay = toggleScheduleAllDay(timed, true, "2026-09-06", now);
    expect(backAllDay.isAllDay).toBe(true);
    expect(backAllDay.dueTime).toBeUndefined();
    // 准时提醒跟着具体时间走，去掉时间就不再提醒
    expect(backAllDay.reminders).toBeUndefined();
    expect(backAllDay.reminderAt).toBeUndefined();
  });

  it("reminds on time by default once a time is set, and keeps an explicit choice", () => {
    const now = new Date(2026, 8, 6, 8, 15);
    const onTime = [{ kind: "offset", minutes: 0 }];
    const timed = toggleScheduleAllDay({ dueDate: "2026-09-08" }, false, "2026-09-06", now);
    expect(timed.dueTime).toBe("09:00");
    expect(timed.reminders).toEqual(onTime);
    expect(timed.reminderAt).toBe(new Date(2026, 8, 8, 9, 0).getTime());

    const absolute = [{ kind: "absolute" as const, at: new Date(2026, 8, 7, 20).getTime() }];
    expect(
      toggleScheduleAllDay({ dueDate: "2026-09-08", reminders: absolute }, false, "2026-09-06", now)
        .reminders,
    ).toEqual(absolute);
    expect(
      toggleScheduleAllDay({}, false, "2026-09-06", new Date(2026, 8, 6, 23, 30)).dueTime,
    ).toBe("23:59");

    expect(newTaskSchedule("2026-09-08", "10:00").reminders).toEqual(onTime);
    expect(newTaskSchedule("2026-09-08").reminders).toBeUndefined();
    expect(newTaskSchedule(undefined, "10:00").reminderAt).toBeUndefined();
  });

  it("summarises and toggles reminders", () => {
    const onTime = { kind: "offset", minutes: 0 } as const;
    const hour = { kind: "offset", minutes: -60 } as const;
    expect(describeTaskReminders(undefined, "zh-CN")).toBe("不提醒");
    expect(describeTaskReminders([onTime], "zh-CN")).toBe("准时");
    expect(describeTaskReminders([onTime, hour], "zh-CN")).toBe("2 个提醒");
    expect(toggleTaskReminder([onTime], hour)).toEqual([hour]);
    expect(toggleTaskReminder([hour], onTime)).toEqual([hour, onTime]);
    expect(toggleTaskReminder([onTime, hour], onTime)).toEqual([hour]);
  });

  it("clears all schedule, reminder and recurrence fields", () => {
    const cleared = clearTaskSchedule();
    expect(cleared).toEqual({
      dueDate: undefined,
      dueTime: undefined,
      isAllDay: true,
      reminders: undefined,
      reminderAt: undefined,
      recurrence: undefined,
    });
  });
});

describe("reminder anchors & multi-reminder scheduling", () => {
  it("anchors reminders to the due date", () => {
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

    const allDay = makeTask({
      dueDate: "2026-09-06",
      isAllDay: true,
      reminders: [
        { kind: "dayOffset", days: -1, time: "09:00" },
        { kind: "dayOffset", days: 0, time: "09:00" },
      ],
    });
    expect(getReminderAnchor(allDay)).toEqual({
      date: "2026-09-06",
      time: undefined,
    });
    const allDayTs = resolveTaskReminderTimestamps(allDay);
    expect(allDayTs).toEqual([
      new Date(2026, 8, 5, 9, 0, 0, 0).getTime(),
      new Date(2026, 8, 6, 9, 0, 0, 0).getTime(),
    ]);
    expect(
      primaryReminderAt(allDay, new Date(2026, 8, 5, 10, 0, 0).getTime()),
    ).toBe(new Date(2026, 8, 6, 9, 0, 0, 0).getTime());
  });

  it("schedules every pending reminder entry in selectPendingReminders", () => {
    const db = createDB("dev_1");
    db.tasks.push(
      makeTask({
        id: "task_span_rem",
        title: "Beijing trip",
        dueDate: "2026-09-06",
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
      { kind: "dayOffset", days: -1, time: "09:00" },
      { kind: "dayOffset", days: -7, time: "09:00" },
    ]);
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

describe("recurrence & completion basis", () => {
  it("carries relative reminders to the next monthly occurrence", () => {
    const trip = makeTask({
      title: "Beijing trip",
      dueDate: "2026-09-06",
      isAllDay: true,
      reminders: [{ kind: "dayOffset", days: 0, time: "09:00" }],
      recurrence: { freq: "monthly", interval: 1, anchorDay: 6 },
    });
    const nextISO = nextOccurrenceForTask(trip, "2026-09-06")?.date;
    expect(nextISO).toBe("2026-10-06");
    const next = buildNextTask("dev_1", trip, nextISO!);
    expect(next.dueDate).toBe("2026-10-06");
    expect(next.reminders).toEqual([{ kind: "dayOffset", days: 0, time: "09:00" }]);
    expect(next.reminderAt).toBe(new Date(2026, 9, 6, 9, 0, 0, 0).getTime());
  });

  it("supports basis: completion advancing from actual completion date", () => {
    const chore = makeTask({
      title: "Deep clean",
      dueDate: "2026-09-02",
      isAllDay: true,
      recurrence: { freq: "daily", interval: 7, basis: "completion" },
    });
    const nextISO = nextOccurrenceForTask(chore, "2026-09-05")?.date;
    expect(nextISO).toBe("2026-09-12");
    const next = buildNextTask("dev_1", chore, nextISO!);
    expect(next.dueDate).toBe("2026-09-12");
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
  it("shows a task only on its due date and marks it overdue afterwards", () => {
    const deadline = makeTask({ dueDate: "2026-09-08" });
    expect(isTaskActiveOnDate(deadline, "2026-09-07")).toBe(false);
    expect(isTaskActiveOnDate(deadline, "2026-09-08")).toBe(true);
    expect(isTaskInMyDay(deadline, "2026-09-08", { includeDueToday: true })).toBe(true);
    expect(isTaskOverdueOnDate(deadline, "2026-09-08", "23:59")).toBe(false);
    expect(isTaskOverdueOnDate(deadline, "2026-09-09", "00:01")).toBe(true);
    expect(plannedBucketKey(deadline, "2026-09-08", "2026-09-09", "2026-09-14")).toBe("today");
    expect(plannedBucketKey(deadline, "2026-09-07", "2026-09-08", "2026-09-13")).toBe("tomorrow");
    expect(plannedBucketKey(deadline, "2026-09-09", "2026-09-10", "2026-09-15")).toBe("overdue");
  });

  it("formats schedule labels with and without a time", () => {
    const label = (t: Partial<Task>) => formatTaskScheduleLabel(t, "zh-CN", "2026-09-01");
    expect(label({ dueDate: "2026-09-06", dueTime: "09:00", isAllDay: false })).toContain("09:00");
    expect(label({ dueDate: "2026-09-06", isAllDay: true })).not.toContain(":");
  });

  it("stacks all-day tasks into week lanes and overlapping time blocks into columns", () => {
    const weekDates = ["06", "07", "08", "09", "10", "11", "12"].map((d) => `2026-09-${d}`);
    const lanes = buildWeekSpanLanes(
      [makeTask({ id: "s1", dueDate: "2026-09-08" }), makeTask({ id: "s2", dueDate: "2026-09-08" })],
      weekDates,
    );
    expect(lanes).toMatchObject([
      { lane: 0, startCol: 2, spanCols: 1 },
      { lane: 1, startCol: 2, spanCols: 1 },
    ]);

    const date = "2026-09-07";
    const db = createDB("dev_1");
    db.tasks.push(
      makeTask({ id: "b1", timeblock: { date, startTime: "09:00", endTime: "10:00" } }),
      makeTask({ id: "b2", timeblock: { date, startTime: "09:30", endTime: "11:00" } }),
    );
    const day = groupTasksByCalendarDate(db).get(date) ?? [];
    expect(buildDayTimeBlocks(day, date)).toMatchObject([
      { startMinutes: 540, endMinutes: 600, column: 0, totalColumns: 2 },
      { startMinutes: 570, endMinutes: 660, column: 1, totalColumns: 2 },
    ]);
  });

  it("sanitizes invalid schedule fields in normalizeDb without breaking legacy tasks", () => {
    const db = normalizeDb({
      tasks: [
        makeTask({
          ...({ startDate: "bad-date", startTime: "99:99" } as object),
          reminders: [{ kind: "offset", minutes: -15 }, { kind: "offset", minutes: -15 }],
        }),
      ],
    });
    expect(db.tasks[0]).not.toHaveProperty("startDate");
    expect(db.tasks[0]).not.toHaveProperty("startTime");
    expect(db.tasks[0].reminders).toEqual([{ kind: "offset", minutes: -15 }]);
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

    expect(hasTaskTimeblock({ timeblock: tb })).toBe(true);
    expect(hasTaskTimeblock({})).toBe(false);
  });
});
