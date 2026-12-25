import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  applyGraphImport,
  createDB,
  createTask,
  htmlToText,
  mapGraphList,
  mapGraphTask,
  setActiveLocale,
  t,
  type GraphListRaw,
  type GraphTaskRaw,
} from "@dolatodo/core";

describe("htmlToText", () => {
  it("converts HTML tags and entities into clean plain text", () => {
    const html =
      "<div><p>Line 1 &amp; &lt;tag&gt;</p><br/><li>Item &quot;A&quot; &#39;B&#39;&nbsp;C</li></div>";
    expect(htmlToText(html)).toBe("Line 1 & <tag>\n\nItem \"A\" 'B' C");
  });

  it("collapses excessive blank lines and handles empty strings", () => {
    expect(htmlToText("")).toBe("");
    expect(htmlToText("<p>A</p><br><br><br><p>B</p>")).toBe("A\n\nB");
  });
});

describe("mapGraphList & mapGraphTask", () => {
  it("falls back to localized untitled labels when names/titles are blank", () => {
    setActiveLocale("en");
    const list = mapGraphList({ id: "gl_1", displayName: "   " }, "dev", 2);
    expect(list.name).toBe(t("list.untitled"));
    expect(list.sourceId).toBe("gl_1");
    expect(list.order).toBe(2);

    const task = mapGraphTask({ id: "gt_1", title: "" }, list.id, "dev", 0);
    expect(task.title).toBe(t("task.untitled"));
    expect(task.importance).toBe("normal");
    expect(task.completed).toBe(false);
  });

  it("maps notes, dates, importance, checklist steps, and weekly recurrence", () => {
    const raw: GraphTaskRaw = {
      id: "gt_rich",
      title: "  Weekly Standup  ",
      body: { contentType: "html", content: "<p>Discuss <b>blockers</b></p>" },
      importance: "high",
      status: "completed",
      createdDateTime: "2026-11-20T08:30:00.0000000",
      lastModifiedDateTime: "2026-11-21T09:15:00.0000000",
      completedDateTime: { dateTime: "2026-11-22T10:00:00.0000000" },
      dueDateTime: { dateTime: "2026-11-24T14:30:00.0000000" },
      reminderDateTime: { dateTime: "2026-11-24T14:00:00.0000000" },
      checklistItems: [
        { id: "c1", displayName: "Check metrics", isChecked: true },
        { id: "c2", displayName: "Share notes", isChecked: false },
      ],
      recurrence: {
        pattern: {
          type: "weekly",
          interval: 2,
          daysOfWeek: ["Monday", "Wednesday", "Friday"],
        },
        range: {
          type: "endDate",
          endDate: "2027-01-01T00:00:00",
          numberOfOccurrences: 10,
        },
      },
      seriesMasterId: "series_42",
    };

    const task = mapGraphTask(raw, "list_1", "dev", 3);
    expect(task.title).toBe("Weekly Standup");
    expect(task.notes).toBe("Discuss blockers");
    expect(task.importance).toBe("high");
    expect(task.completed).toBe(true);
    expect(task.completedAt).toBeTypeOf("number");
    expect(task.dueDate).toBe("2026-11-24");
    expect(task.dueTime).toBe("14:30");
    expect(task.reminderAt).toBeTypeOf("number");
    expect(task.steps.map((s) => ({ title: s.title, completed: s.completed }))).toEqual([
      { title: "Check metrics", completed: true },
      { title: "Share notes", completed: false },
    ]);
    expect(task.recurrence).toEqual({
      freq: "weekly",
      interval: 2,
      byWeekday: [1, 3, 5],
      endDate: "2027-01-01",
      totalOccurrences: 10,
      occurrenceIndex: 1,
    });
    expect(task.seriesId).toBe("series_42");
    expect(task.sourceId).toBe("gt_rich");
    expect(task.order).toBe(3);
  });

  it("drops midnight 00:00 dueTime and ignores unsupported recurrence pattern types", () => {
    const task = mapGraphTask(
      {
        id: "gt_midnight",
        title: "Date only",
        dueDateTime: { dateTime: "2026-12-01T00:00:00.0000000" },
        recurrence: { pattern: { type: "unknownPattern" } },
      },
      DEFAULT_LIST_ID,
      "dev",
      0,
    );
    expect(task.dueDate).toBe("2026-12-01");
    expect(task.dueTime).toBeUndefined();
    expect(task.recurrence).toBeUndefined();
  });

  it("preserves UTC Z and explicit timeZone=UTC without local timezone shift", () => {
    const task = mapGraphTask(
      {
        id: "gt_utc",
        title: "UTC timestamps",
        createdDateTime: "2026-11-24T08:00:00.0000000Z",
        lastModifiedDateTime: "2026-11-24T09:30:00Z",
        completedDateTime: { dateTime: "2026-11-24T10:00:00.0000000", timeZone: "UTC" },
        reminderDateTime: { dateTime: "2026-11-24T07:15:00.0000000", timeZone: "UTC" },
      },
      DEFAULT_LIST_ID,
      "dev",
      0,
    );
    expect(task.createdAt).toBe(Date.parse("2026-11-24T08:00:00.000Z"));
    expect(task.updatedAt).toBe(Date.parse("2026-11-24T09:30:00.000Z"));
    expect(task.completedAt).toBe(Date.parse("2026-11-24T10:00:00.000Z"));
    expect(task.reminderAt).toBe(Date.parse("2026-11-24T07:15:00.000Z"));
  });
});

describe("applyGraphImport", () => {
  it("reuses lists by sourceId or name, appends new tasks, and stays idempotent on re-import", () => {
    const base = createDB("dev");
    const existingList = {
      id: "list_work",
      name: "Work",
      order: 1,
      createdAt: 1,
      updatedAt: 1,
      updatedBy: "dev",
    };
    const localTask = createTask("dev", {
      listId: "list_work",
      title: "Existing local task",
      order: 5,
    });
    const db = {
      ...base,
      lists: [...base.lists, existingList],
      tasks: [localTask],
    };

    const graphLists: GraphListRaw[] = [
      { id: "g_work", displayName: "Work" },
      { id: "g_personal", displayName: "Personal" },
    ];
    const graphTasks: Record<string, GraphTaskRaw[]> = {
      g_work: [{ id: "gt_1", title: "Imported work task" }],
      g_personal: [
        { id: "gt_2", title: "Buy groceries" },
        { id: "gt_3", title: "Book flights" },
      ],
      g_missing_list: [{ id: "gt_orphan", title: "Should be ignored" }],
    };

    const first = applyGraphImport(db, "dev", graphLists, graphTasks);
    expect(first.stats).toEqual({
      createdLists: 1,
      createdTasks: 3,
      skippedTasks: 0,
    });

    const importedWork = first.db.tasks.find((task) => task.sourceId === "gt_1")!;
    expect(importedWork.listId).toBe("list_work");
    expect(importedWork.order).toBe(6);

    const personalList = first.db.lists.find((l) => l.sourceId === "g_personal")!;
    expect(personalList.name).toBe("Personal");
    expect(
      first.db.tasks.filter((task) => task.listId === personalList.id).map((task) => task.title),
    ).toEqual(["Buy groceries", "Book flights"]);

    // Second run with the same payload + modified title must skip existing tasks without overwriting
    const second = applyGraphImport(first.db, "dev", graphLists, {
      g_work: [{ id: "gt_1", title: "Remote renamed should not overwrite" }],
      g_personal: [
        { id: "gt_2", title: "Buy groceries" },
        { id: "gt_4", title: "Brand new task" },
      ],
    });

    expect(second.stats).toEqual({
      createdLists: 0,
      createdTasks: 1,
      skippedTasks: 2,
    });
    expect(second.db.tasks.find((task) => task.sourceId === "gt_1")?.title).toBe(
      "Imported work task",
    );
    expect(second.db.tasks.find((task) => task.sourceId === "gt_4")?.title).toBe(
      "Brand new task",
    );
  });
});
