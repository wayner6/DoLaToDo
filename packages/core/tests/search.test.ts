import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  globalSearch,
  matchesQuery,
  normalizeQuery,
} from "@macrohard-todo/core";

describe("search", () => {
  it("normalizeQuery trims surrounding whitespace and lowercases ASCII", () => {
    expect(normalizeQuery("  Buy MILK  ")).toBe("buy milk");
    expect(normalizeQuery("   ")).toBe("");
    expect(normalizeQuery("\t周报\n")).toBe("周报");
  });

  it("empty or whitespace-only query matches every task", () => {
    const task = createTask("dev", { listId: DEFAULT_LIST_ID, title: "任意任务" });
    expect(matchesQuery(task, "")).toBe(true);
    expect(matchesQuery(task, "   \t ")).toBe(true);
  });

  it("matches across title, notes, tags, and active steps with case-insensitive multi-token AND", () => {
    const task = createTask("dev", {
      listId: DEFAULT_LIST_ID,
      title: "Prepare Q4 Roadmap",
      notes: "Sync with Design team about WebDAV",
      tags: ["Urgent", "Frontend"],
      steps: [
        {
          id: "s1",
          title: "Draft architecture doc",
          completed: false,
          order: 0,
          updatedAt: 1,
          updatedBy: "dev",
        },
        {
          id: "s2",
          title: "Obsolete secret keyword",
          completed: false,
          order: 1,
          updatedAt: 2,
          updatedBy: "dev",
          deletedAt: 2,
        },
      ],
    });

    expect(matchesQuery(task, "roadmap")).toBe(true);
    expect(matchesQuery(task, "q4 webdav urgent architecture")).toBe(true);
    expect(matchesQuery(task, "FRONTEND design")).toBe(true);
    // All tokens must match
    expect(matchesQuery(task, "roadmap nonexistent")).toBe(false);
    // Soft-deleted steps must not match
    expect(matchesQuery(task, "obsolete")).toBe(false);
    expect(matchesQuery(task, "secret")).toBe(false);
  });
});

describe("3.3 global search", () => {
  it("covers every list, groups by kind and skips the trash", () => {
    const db = createDB("dev");
    const make = (title: string, extra: Record<string, unknown> = {}) => {
      const task = {
        ...createTask("dev", { listId: DEFAULT_LIST_ID, title, order: 0 }),
        ...extra,
      };
      db.tasks.push(task);
    };
    make("report later", { dueDate: "2026-12-30" });
    make("report no date", { listId: "other" });
    make("report sooner", { dueDate: "2026-12-25" });
    make("report done", { completed: true, completedAt: 5 });
    make("report past meeting", { kind: "event", startDate: "2026-12-01", dueDate: "2026-12-01" });
    make("report meeting", { kind: "event", startDate: "2026-12-26", dueDate: "2026-12-26" });
    make("report deleted", { deletedAt: 1 });
    make("milk");
    const found = globalSearch(db, " REPORT ", "2026-12-24");
    expect(found.open.map((t) => t.title)).toEqual([
      "report sooner",
      "report later",
      "report no date",
    ]);
    expect(found.completed.map((t) => t.title)).toEqual(["report done"]);
    expect(found.events.map((t) => t.title)).toEqual(["report meeting", "report past meeting"]);
    expect(globalSearch(db, "  ")).toEqual({ open: [], completed: [], events: [] });
  });
});
