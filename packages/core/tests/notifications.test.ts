import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  MAX_SCHEDULED_REMINDERS,
  addDaysISO,
  appBadgeModeLabel,
  computeAppBadgeCount,
  createDB,
  createTask,
  isReminderNotificationId,
  normalizeDb,
  reminderNotificationId,
  selectPendingReminders,
  setActiveLocale,
  todayISO,
  type DB,
} from "@dolatodo/core";

afterEach(() => {
  setActiveLocale("en");
});

describe("notifications: selectPendingReminders", () => {
  const now = 1_750_000_000_000;

  it("returns empty list when reminderEnabled is false", () => {
    const db: DB = {
      ...createDB("dev"),
      settings: { ...createDB("dev").settings, reminderEnabled: false },
      tasks: [
        createTask("dev", {
          listId: DEFAULT_LIST_ID,
          title: "Future task",
          reminderAt: now + 60_000,
        }),
      ],
    };
    expect(selectPendingReminders(db, { now, locale: "en" })).toEqual([]);
  });

  it("filters out completed, deleted, and past reminders and sorts ascending", () => {
    const today = todayISO();
    const base = createDB("dev");
    base.lists.push({
      id: "list_work",
      name: "Work",
      order: 1,
      createdAt: 1,
      updatedAt: 1,
    });
    const tLate = createTask("dev", {
      listId: "list_work",
      title: "Later",
      reminderAt: now + 120_000,
    });
    const tEarly = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Earlier",
      dueDate: today,
      reminderAt: now + 30_000,
    });
    const tPast = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Past",
      reminderAt: now - 1000,
    });
    const tDone = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Done",
      completed: true,
      reminderAt: now + 10_000,
    });
    const tDeleted = {
      ...createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Deleted",
        reminderAt: now + 10_000,
      }),
      deletedAt: now - 500,
    };
    const db: DB = { ...base, tasks: [tLate, tEarly, tPast, tDone, tDeleted] };

    const enPlans = selectPendingReminders(db, { now, locale: "en" });
    expect(enPlans.map((p) => p.taskId)).toEqual([tEarly.id, tLate.id]);
    expect(enPlans[0].id).toBe(reminderNotificationId(tEarly.id));
    expect(isReminderNotificationId(enPlans[0].id)).toBe(true);
    expect(isReminderNotificationId("other:1")).toBe(false);
    expect(enPlans[0].body).toBe("Uncategorized · Today");
    expect(enPlans[1].body).toBe("Work");

    const zhPlans = selectPendingReminders(db, { now, locale: "zh-CN" });
    expect(zhPlans[0].body).toBe("未分类 · 今天");
  });

  it("caps scheduled reminders to MAX_SCHEDULED_REMINDERS (60) earliest items", () => {
    const base = createDB("dev");
    const tasks = Array.from({ length: 75 }, (_, i) =>
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: `Task ${i}`,
        reminderAt: now + (75 - i) * 60_000,
      }),
    );
    const db: DB = { ...base, tasks };

    const plans = selectPendingReminders(db, { now, locale: "en" });
    expect(plans).toHaveLength(MAX_SCHEDULED_REMINDERS);
    expect(plans[0].reminderAt).toBe(now + 60_000);
    expect(plans[plans.length - 1].reminderAt).toBe(
      now + MAX_SCHEDULED_REMINDERS * 60_000,
    );
  });
});

describe("notifications: computeAppBadgeCount & settings", () => {
  it("computes badge count for off, myday, and overdue_and_today modes", () => {
    const today = "2026-11-29";
    const yesterday = addDaysISO(today, -1);
    const tomorrow = addDaysISO(today, 1);

    const base = createDB("dev");
    const tasks = [
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "MyDay manual", myDay: today }),
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "Due today", dueDate: today }),
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "Overdue", dueDate: yesterday }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Past event should not count as overdue",
        kind: "event",
        startDate: yesterday,
        dueDate: yesterday,
      }),
      createTask("dev", { listId: DEFAULT_LIST_ID, title: "Tomorrow", dueDate: tomorrow }),
      createTask("dev", {
        listId: DEFAULT_LIST_ID,
        title: "Completed today",
        myDay: today,
        dueDate: today,
        completed: true,
      }),
      {
        ...createTask("dev", {
          listId: DEFAULT_LIST_ID,
          title: "Deleted overdue",
          dueDate: yesterday,
        }),
        deletedAt: 1,
      },
    ];

    const db: DB = {
      ...base,
      settings: { ...base.settings, showDueTodayInMyDay: true },
      tasks,
    };

    expect(computeAppBadgeCount(db, { mode: "off", today })).toBe(0);
    expect(computeAppBadgeCount(db, { mode: "myday", today })).toBe(4);
    expect(computeAppBadgeCount(db, { mode: "overdue_and_today", today })).toBe(2);

    const dbManualOnly: DB = {
      ...db,
      settings: { ...db.settings, showDueTodayInMyDay: false },
    };
    expect(computeAppBadgeCount(dbManualOnly, { mode: "myday", today })).toBe(4);
    expect(computeAppBadgeCount(dbManualOnly, { mode: "overdue_and_today", today })).toBe(2);
  });

  it("localizes appBadgeModeLabel and normalizes settings.appBadgeMode safely", () => {
    expect(appBadgeModeLabel("off", "en")).toBe("Off");
    expect(appBadgeModeLabel("myday", "en", true)).toBe("Incomplete");
    expect(appBadgeModeLabel("overdue_and_today", "zh-CN", true)).toBe("今天及已逾期");

    const defaultDb = normalizeDb({ ...createDB("dev"), settings: undefined });
    expect(defaultDb.settings.appBadgeMode).toBe("myday");

    const invalidDb = normalizeDb({
      ...createDB("dev"),
      settings: {
        ...createDB("dev").settings,
        appBadgeMode: "invalid" as unknown as DB["settings"]["appBadgeMode"],
      },
    });
    expect(invalidDb.settings.appBadgeMode).toBe("myday");

    const offDb = normalizeDb({
      ...createDB("dev"),
      settings: { ...createDB("dev").settings, appBadgeMode: "off" },
    });
    expect(offDb.settings.appBadgeMode).toBe("off");
  });
});
