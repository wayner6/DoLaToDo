import { describe, expect, it } from "vitest";
import {
  DEFAULT_DESKTOP_WIDGET_SETTINGS,
  addDaysISO,
  buildCompletionStats,
  buildTimelineBuckets,
  isValidDesktopWidgetPinMode,
  matchDesktopWidgetSizePreset,
  normalizeDb,
  normalizeDesktopWidgetSettings,
  resolveDesktopWidgetTheme,
  todayISO,
  widgetTaskSections,
  type Task,
} from "../src";

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: overrides.id ?? "task_1",
    listId: overrides.listId ?? "list_default",
    title: overrides.title ?? "任务",
    completed: overrides.completed ?? false,
    createdAt: overrides.createdAt ?? 0,
    updatedAt: overrides.updatedAt ?? 0,
    importance: overrides.importance ?? "normal",
    steps: [],
    order: overrides.order ?? 0,
    ...overrides,
  };
}

describe("Desktop widget settings normalization (#10)", () => {
  it("validates pin modes and provides safe defaults", () => {
    expect(isValidDesktopWidgetPinMode("normal")).toBe(true);
    expect(isValidDesktopWidgetPinMode("top")).toBe(true);
    expect(isValidDesktopWidgetPinMode("bottom")).toBe(true);
    expect(isValidDesktopWidgetPinMode("floating")).toBe(false);

    expect(normalizeDesktopWidgetSettings(undefined)).toEqual(
      DEFAULT_DESKTOP_WIDGET_SETTINGS,
    );
  });

  it("clamps opacity, width, height and sanitizes invalid fields", () => {
    const normalized = normalizeDesktopWidgetSettings({
      enabled: true,
      viewKey: "invalid-key",
      displayMode: "invalid" as "list",
      pinMode: "bogus" as "normal",
      locked: true,
      opacity: -0.2,
      x: 120.7,
      y: Number.NaN,
      width: 50,
      height: 5000,
    });

    expect(normalized).toEqual({
      enabled: true,
      viewKey: "smart:all",
      displayMode: "list",
      pinMode: "normal",
      sizePreset: "custom",
      themeMode: "follow",
      showCompleted: true,
      clickThrough: false,
      locked: true,
      opacity: 0,
      x: 121,
      y: undefined,
      width: 240,
      height: 1000,
    });

    expect(
      normalizeDesktopWidgetSettings({
        viewKey: "list:list_work",
        displayMode: "calendar",
        pinMode: "top",
        opacity: 1.8,
        width: 420.4,
        height: 510.6,
      }),
    ).toEqual({
      enabled: false,
      viewKey: "list:list_work",
      displayMode: "calendar",
      pinMode: "top",
      sizePreset: "custom",
      themeMode: "follow",
      showCompleted: true,
      clickThrough: false,
      locked: false,
      opacity: 1,
      x: undefined,
      y: undefined,
      width: 420,
      height: 511,
    });
  });

  it("matches size presets and resolves widget theme", () => {
    expect(matchDesktopWidgetSizePreset(320, 440)).toBe("standard");
    expect(matchDesktopWidgetSizePreset(280, 262)).toBe("compact");
    expect(matchDesktopWidgetSizePreset(400, 620)).toBe("large");
    expect(matchDesktopWidgetSizePreset(360, 500)).toBe("custom");
    expect(matchDesktopWidgetSizePreset(undefined, 440)).toBe("custom");
    expect(matchDesktopWidgetSizePreset(320, 440)).toBe("standard");

    const night = new Date(2026, 0, 1, 22, 0, 0);
    const morning = new Date(2026, 0, 1, 9, 0, 0);
    expect(resolveDesktopWidgetTheme("follow", "light", night)).toBe("light");
    expect(resolveDesktopWidgetTheme("follow", "dark", morning)).toBe("dark");
    expect(resolveDesktopWidgetTheme("light", "dark", night)).toBe("light");
    expect(resolveDesktopWidgetTheme("dark", "light", morning)).toBe("dark");
    // Legacy "night" mode falls back to "follow" when normalized
    expect(
      normalizeDesktopWidgetSettings({ themeMode: "night" as never }).themeMode,
    ).toBe("follow");
  });

  it("normalizeDb leaves desktopWidget undefined for legacy files and normalizes when present", () => {
    const legacy = normalizeDb({ deviceId: "dev_legacy" });
    expect(legacy.settings.desktopWidget).toBeUndefined();

    const withWidget = normalizeDb({
      deviceId: "dev_widget",
      settings: {
        desktopWidget: {
          enabled: true,
          viewKey: "smart:tomorrow",
          displayMode: "calendar",
          pinMode: "bottom",
          locked: false,
          opacity: 0.85,
          x: 300,
          y: 120,
          width: 340,
          height: 480,
        },
      } as never,
    });
    expect(withWidget.settings.desktopWidget).toEqual({
      enabled: true,
      viewKey: "smart:all",
      displayMode: "calendar",
      pinMode: "bottom",
      sizePreset: "custom",
      themeMode: "follow",
      showCompleted: true,
      clickThrough: false,
      locked: false,
      opacity: 0.85,
      x: 300,
      y: 120,
      width: 340,
      height: 480,
    });
  });
});

describe("Desktop widget list sections", () => {
  const today = todayISO();
  const db = normalizeDb({
    deviceId: "dev_sections",
    lists: [
      {
        id: "list_default",
        name: "默认",
        order: 0,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    tasks: [
      makeTask({ id: "overdue", dueDate: addDaysISO(today, -5), order: 0 }),
      makeTask({ id: "today", dueDate: today, order: 1 }),
      makeTask({ id: "tomorrow", dueDate: addDaysISO(today, 1), order: 2 }),
      makeTask({ id: "later", dueDate: addDaysISO(today, 10), order: 3 }),
      makeTask({ id: "noDate", order: 4 }),
    ],
  });

  it("buckets flat list tasks by due date", () => {
    const tasks = db.tasks;
    const sections = widgetTaskSections(
      db,
      { type: "list", id: "list_default" },
      tasks,
      "zh-CN",
    );
    expect(sections.map((section) => section.key)).toEqual([
      "overdue",
      "today",
      "tomorrow",
      "later",
      "noDate",
    ]);
    expect(sections.map((section) => section.tasks.length)).toEqual([
      1, 1, 1, 1, 1,
    ]);
    expect(sections[4].title).toBe("无日期");
  });

  it("returns no sections for completed view", () => {
    expect(
      widgetTaskSections(db, { type: "smart", id: "completed" }, db.tasks),
    ).toEqual([]);
  });
});

describe("Desktop widget timeline & completion stats", () => {
  it("splits timed and all-day tasks", () => {
    const buckets = buildTimelineBuckets([
      makeTask({ id: "b", dueTime: "14:00", order: 0 }),
      makeTask({ id: "a", dueTime: "09:00", order: 1 }),
      makeTask({ id: "c", order: 2 }),
    ]);
    expect(buckets.timed.map((task) => task.id)).toEqual(["a", "b"]);
    expect(buckets.allDay.map((task) => task.id)).toEqual(["c"]);
  });

  it("aggregates the last 30 days of completions", () => {
    const now = new Date(2026, 11, 8, 12, 0, 0);
    const at = (iso: string) => new Date(`${iso}T10:00:00`).getTime();
    const stats = buildCompletionStats(
      [
        makeTask({ id: "1", completed: true, completedAt: at("2026-12-08") }),
        makeTask({ id: "2", completed: true, completedAt: at("2026-12-08") }),
        makeTask({ id: "3", completed: true, completedAt: at("2026-12-01") }),
        makeTask({ id: "4", completed: true, completedAt: at("2026-01-01") }),
        makeTask({ id: "5", completed: false }),
      ],
      now,
      30,
    );

    expect(stats.days).toHaveLength(30);
    expect(stats.days[stats.days.length - 1]).toEqual({
      iso: "2026-12-08",
      count: 2,
    });
    expect(stats.today).toBe(2);
    expect(stats.total).toBe(3);
    expect(stats.average).toBe(0.1);
    expect(stats.best).toEqual({ iso: "2026-12-08", count: 2 });
  });
});
