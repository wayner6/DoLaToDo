import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  setActiveLocale,
  type DB,
  type Task,
  type TaskGroup,
  type TaskList,
} from "@dolatodo/core";
import {
  completedTasksForView,
  defaultCollapsedSections,
  searchTasks,
  sectionsForView,
  tasksForView,
  type View,
} from "@dolatodo/core";

const now = 1_700_000_000_000;

beforeEach(() => {
  setActiveLocale("zh-CN");
});

function list(
  id: string,
  order: number,
  extra: Partial<TaskList> = {},
): TaskList {
  return {
    id,
    name: id,
    order,
    createdAt: now,
    updatedAt: now,
    updatedBy: "dev",
    ...extra,
  };
}

function group(id: string, order: number): TaskGroup {
  return {
    id,
    name: id,
    order,
    createdAt: now,
    updatedAt: now,
    updatedBy: "dev",
  };
}

function task(over: Partial<Task> & { listId: string; title: string }): Task {
  return createTask("dev", over);
}

const allView: View = { type: "smart", id: "all" };
const completedView: View = { type: "smart", id: "completed" };

describe("defaultCollapsedSections", () => {
  it("平铺视图的已完成区默认折叠，分组视图默认展开", () => {
    expect(defaultCollapsedSections(`list:${DEFAULT_LIST_ID}`)).toEqual([
      "completed",
    ]);
    expect(defaultCollapsedSections("smart:important")).toEqual(["completed"]);
    expect(defaultCollapsedSections("smart:all")).toEqual([]);
    expect(defaultCollapsedSections("smart:completed")).toEqual([]);
  });
});

describe("sectionsForView: 全部", () => {
  function fixture(): DB {
    const db = createDB("dev");
    return {
      ...db,
      lists: [
        ...db.lists,
        list("list_emoji", 1, { name: "😊222" }),
        list("list_g", 2, { name: "组内列表", groupId: "g1" }),
        list("list_empty", 3, { name: "空列表" }),
      ],
      groups: [group("g1", 0)],
      tasks: [
        task({ listId: DEFAULT_LIST_ID, title: "默认", order: 0 }),
        task({ listId: "list_emoji", title: "表情", order: 0 }),
        task({ listId: "list_g", title: "组内", order: 0 }),
        task({ listId: "list_emoji", title: "已完成", completed: true, completedAt: 1 }),
        task({ listId: "missing", title: "孤儿" }),
      ],
    };
  }

  it("按侧栏顺序分组，标题保留原始名称，跳过未知列表", () => {
    const db = fixture();
    const sections = sectionsForView(db, allView, tasksForView(db, allView));
    expect(sections.map((s) => s.key)).toEqual([
      `list:${DEFAULT_LIST_ID}`,
      "list:list_emoji",
      "list:list_g",
    ]);
    expect(sections.map((s) => s.title)).toEqual(["未分类", "😊222", "组内列表"]);
    expect(sections.map((s) => s.tasks.map((t) => t.title))).toEqual([
      ["默认"],
      ["表情"],
      ["组内"],
    ]);
  });

  it("搜索后按命中结果重建分组，空分组不返回", () => {
    const db = fixture();
    const visible = searchTasks(tasksForView(db, allView), "表情");
    const sections = sectionsForView(db, allView, visible);
    expect(sections.map((s) => s.key)).toEqual(["list:list_emoji"]);
    expect(sections[0].tasks.map((t) => t.title)).toEqual(["表情"]);
  });

  it("组内按视图排序（字母顺序）", () => {
    const db: DB = {
      ...createDB("dev"),
      settings: {
        ...createDB("dev").settings,
        sortBy: { "smart:all": "alpha" },
      },
      tasks: [
        task({ listId: DEFAULT_LIST_ID, title: "橘子", order: 0 }),
        task({ listId: DEFAULT_LIST_ID, title: "苹果", order: 1 }),
      ],
    };
    const sections = sectionsForView(db, allView, tasksForView(db, allView));
    expect(sections[0].tasks.map((t) => t.title)).toEqual(["橘子", "苹果"]);
  });
});

describe("sectionsForView: 已完成", () => {
  function fixture(): DB {
    const db = createDB("dev");
    return {
      ...db,
      lists: [
        ...db.lists,
        list("list_emoji", 1, { name: "😊222" }),
        list("list_g", 2, { name: "组内列表", groupId: "g1" }),
      ],
      groups: [group("g1", 0)],
      tasks: [
        task({
          listId: DEFAULT_LIST_ID,
          title: "早完成",
          completed: true,
          completedAt: 10,
        }),
        task({
          listId: DEFAULT_LIST_ID,
          title: "晚完成",
          completed: true,
          completedAt: 30,
        }),
        task({
          listId: "list_emoji",
          title: "表情完成",
          completed: true,
          completedAt: 20,
        }),
        task({ listId: "list_emoji", title: "未完成" }),
        task({
          listId: "missing",
          title: "孤儿完成",
          completed: true,
          completedAt: 40,
        }),
      ],
    };
  }

  it("按侧栏顺序分组，组内完成时间倒序", () => {
    const db = fixture();
    const sections = sectionsForView(
      db,
      completedView,
      tasksForView(db, completedView),
    );
    expect(sections.map((s) => s.key)).toEqual([
      `list:${DEFAULT_LIST_ID}`,
      "list:list_emoji",
    ]);
    expect(sections.map((s) => s.title)).toEqual(["未分类", "😊222"]);
    expect(sections[0].tasks.map((t) => t.title)).toEqual(["晚完成", "早完成"]);
    expect(sections[1].tasks.map((t) => t.title)).toEqual(["表情完成"]);
  });

  it("平铺视图不返回分组", () => {
    const db = fixture();
    expect(sectionsForView(db, { type: "smart", id: "important" }, [])).toEqual([]);
    expect(
      sectionsForView(db, { type: "list", id: DEFAULT_LIST_ID }, []),
    ).toEqual([]);
  });
});

describe("completedTasksForView", () => {

  function fixture(): DB {
    const db = createDB("dev");
    return {
      ...db,
      lists: [...db.lists, list("list_x", 1)],
      tasks: [
        task({
          listId: DEFAULT_LIST_ID,
          title: "列表完成早",
          completed: true,
          completedAt: 10,
        }),
        task({
          listId: DEFAULT_LIST_ID,
          title: "列表完成晚",
          completed: true,
          completedAt: 20,
        }),
        task({ listId: DEFAULT_LIST_ID, title: "未完成" }),
        task({
          listId: "list_x",
          title: "重要完成",
          completed: true,
          completedAt: 6,
          importance: "high",
        }),
        task({
          listId: "list_x",
          title: "普通完成",
          completed: true,
          completedAt: 7,
        }),
      ],
    };
  }

  it("列表视图返回该列表全部已完成任务，完成时间倒序", () => {
    const db = fixture();
    const done = completedTasksForView(db, {
      type: "list",
      id: DEFAULT_LIST_ID,
    });
    expect(done.map((t) => t.title)).toEqual(["列表完成晚", "列表完成早"]);
  });

  it("重要只统计重要且已完成的任务", () => {
    const db = fixture();
    const done = completedTasksForView(db, { type: "smart", id: "important" });
    expect(done.map((t) => t.title)).toEqual(["重要完成"]);
  });

  it("待办 / 已完成没有底部已完成区", () => {
    const db = fixture();
    expect(completedTasksForView(db, allView)).toEqual([]);
    expect(completedTasksForView(db, completedView)).toEqual([]);
  });
});
