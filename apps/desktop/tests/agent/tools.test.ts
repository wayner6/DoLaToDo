import {
  DEFAULT_LIST_ID,
  addDaysISO,
  todayISO,
  type DB,
  type Task,
} from "@dolatodo/core";
import { describe, expect, it } from "vitest";
import {
  createToolSpecs,
  type AgentStore,
  type ToolDeps,
  type ToolEnvelope,
} from "../../src/agent/tools";
import { AgentError } from "../../src/agent/errors";
import { seedDb, WORK_LIST_ID } from "./helpers";

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    listId: DEFAULT_LIST_ID,
    title: "Task",
    completed: false,
    createdAt: 1,
    updatedAt: 1,
    importance: "normal",
    steps: [],
    order: 0,
    ...overrides,
  };
}

/** Stands in for the running app; counts writes so refusals can be checked. */
class FakeStore implements AgentStore {
  writes = 0;
  constructor(
    public db: DB,
    private readonly synced = true,
  ) {}
  read() {
    return this.db;
  }
  async write(next: DB) {
    this.writes += 1;
    this.db = next;
  }
  syncConfigured() {
    return this.synced;
  }
}

function storeWithTasks(): FakeStore {
  const db = seedDb();
  db.tasks.push(
    makeTask({
      id: "task_overdue",
      title: "Pay rent",
      dueDate: "2000-01-01",
      order: 2,
      updatedAt: 10,
    }),
    makeTask({
      id: "task_today",
      title: "Standup",
      dueDate: todayISO(),
      order: 3,
      updatedAt: 11,
    }),
    makeTask({
      id: "task_done",
      title: "Done thing",
      completed: true,
      completedAt: 123,
      order: 4,
      updatedAt: 12,
    }),
    makeTask({
      id: "task_work",
      title: "Work item",
      listId: WORK_LIST_ID,
      order: 5,
      updatedAt: 13,
    }),
  );
  return new FakeStore(db);
}

async function call(
  name: string,
  args: unknown,
  store: FakeStore,
  extra: Partial<ToolDeps> = {},
): Promise<{ envelope: ToolEnvelope; isError: boolean }> {
  const spec = createToolSpecs({ store, ...extra }).find((tool) => tool.name === name);
  if (!spec) throw new Error(`Unknown tool ${name}`);
  const result = await spec.handler(args);
  return {
    envelope: JSON.parse(result.content[0].text) as ToolEnvelope,
    isError: result.isError === true,
  };
}

function expectOk(
  call: { envelope: ToolEnvelope; isError: boolean },
): asserts call is { envelope: Extract<ToolEnvelope, { ok: true }>; isError: false } {
  expect(call.envelope.ok).toBe(true);
  expect(call.isError).toBe(false);
}

function expectErrorCode(
  call: { envelope: ToolEnvelope; isError: boolean },
  code: string,
): void {
  expect(call.isError).toBe(true);
  if (call.envelope.ok) throw new Error("Expected an error envelope");
  expect(call.envelope.error.code).toBe(code);
}

describe("tool matrix", () => {
  it("registers exactly the documented tools", () => {
    expect(createToolSpecs({ store: storeWithTasks() }).map((tool) => tool.name)).toEqual([
      "todo_list_lists",
      "todo_list_groups",
      "todo_create_list",
      "todo_create_group",
      "todo_list_tasks",
      "todo_get_task",
      "todo_create_task",
      "todo_update_task",
      "todo_complete_task",
      "todo_add_step",
      "todo_toggle_step",
      "todo_delete_step",
      "todo_move_task",
      "todo_delete_task",
    ]);
  });

  it("rejects unknown properties with a strict schema", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_create_task",
      { title: "Hi", bogus: true },
      store,
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(store.writes).toBe(0);
  });
});

describe("read tools", () => {
  it("lists lists and groups with stable ids", async () => {
    const store = storeWithTasks();

    const lists = await call("todo_list_lists", {}, store);
    expectOk(lists);
    expect((lists.envelope.data as Array<{ id: string }>).map((l) => l.id)).toEqual([
      DEFAULT_LIST_ID,
      WORK_LIST_ID,
    ]);

    const groups = await call("todo_list_groups", {}, store);
    expectOk(groups);
    expect(Array.isArray(groups.envelope.data)).toBe(true);
    expect(store.writes).toBe(0);
  });

  it("lists tasks with every filter, list and search", async () => {
    const store = storeWithTasks();

    const ids = async (args: Record<string, unknown>): Promise<string[]> => {
      const result = await call("todo_list_tasks", args, store);
      expectOk(result);
      return (result.envelope.data as Task[]).map((task) => task.id);
    };

    expect(await ids({})).toEqual(["task_overdue", "task_today", "task_work"]);
    expect(await ids({ filter: "overdue" })).toEqual(["task_overdue"]);
    expect(await ids({ filter: "today" })).toEqual(["task_today"]);
    expect(await ids({ filter: "completed" })).toEqual(["task_done"]);
    expect(await ids({ listId: WORK_LIST_ID })).toEqual(["task_work"]);
    expect(await ids({ search: "rent" })).toEqual(["task_overdue"]);
  });

  it("rejects an unknown list id", async () => {
    const store = storeWithTasks();
    const result = await call("todo_list_tasks", { listId: "list_missing" }, store);
    expectErrorCode(result, "NOT_FOUND");
  });

  it("gets one task and reports missing ids", async () => {
    const store = storeWithTasks();

    const found = await call("todo_get_task", { id: "task_today" }, store);
    expectOk(found);
    expect(found.envelope.data).toEqual(
      expect.objectContaining({ id: "task_today", title: "Standup" }),
    );

    const missing = await call("todo_get_task", { id: "task_missing" }, store);
    expectErrorCode(missing, "NOT_FOUND");
  });
});

describe("write tools", () => {
  it("creates a task in the default list with fields and steps", async () => {
    const store = storeWithTasks();
    const before = store.db;
    const taskCount = before.tasks.length;

    const result = await call(
      "todo_create_task",
      {
        title: "Submit weekly report",
        dueDate: addDaysISO(todayISO(), 1),
        dueTime: "15:00",
        importance: "high",
        notes: "include metrics",
        steps: ["Draft outline", "Send email"],
      },
      store,
    );
    expectOk(result);
    const task = result.envelope.data as Task;
    expect(task).toEqual(
      expect.objectContaining({
        title: "Submit weekly report",
        listId: DEFAULT_LIST_ID,
        dueTime: "15:00",
        importance: "high",
        updatedBy: "dev_test",
      }),
    );
    expect(task.steps.map((step) => step.title)).toEqual([
      "Draft outline",
      "Send email",
    ]);

    const after = store.db;
    expect(after.tasks).toHaveLength(taskCount + 1);
    expect(after.deviceId).toBe(before.deviceId);
    expect(after.settings).toEqual(before.settings);
    expect(store.writes).toBe(1);
  });

  it("creates in an explicit list", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_create_task",
      { title: "Plan sprint", listId: WORK_LIST_ID },
      store,
    );
    expectOk(result);
    expect(result.envelope.data).toEqual(
      expect.objectContaining({ listId: WORK_LIST_ID }),
    );
  });

  it("updates fields and clears nullable ones", async () => {
    const store = storeWithTasks();

    const result = await call(
      "todo_update_task",
      {
        id: "task_overdue",
        title: "Pay rent tomorrow",
        dueDate: "2026-12-03",
        importance: "high",
        notes: null,
      },
      store,
    );
    expectOk(result);
    expect(result.envelope.data).toEqual(
      expect.objectContaining({
        id: "task_overdue",
        title: "Pay rent tomorrow",
        dueDate: "2026-12-03",
        importance: "high",
      }),
    );
    expect((result.envelope.data as Task).notes).toBeUndefined();
    expect(store.writes).toBe(1);
  });

  it("rejects an update with no fields", async () => {
    const store = storeWithTasks();
    const result = await call("todo_update_task", { id: "task_overdue" }, store);
    expectErrorCode(result, "INVALID_INPUT");
    expect(store.writes).toBe(0);
  });

  it("completes and uncompletes a task", async () => {
    const store = storeWithTasks();

    const completed = await call("todo_complete_task", { id: "task_today" }, store);
    expectOk(completed);
    expect((completed.envelope.data as Task).completed).toBe(true);

    const uncompleted = await call(
      "todo_complete_task",
      { id: "task_today", completed: false },
      store,
    );
    expectOk(uncompleted);
    expect((uncompleted.envelope.data as Task).completed).toBe(false);
  });

  it("adds, toggles and deletes steps", async () => {
    const store = storeWithTasks();

    const added = await call(
      "todo_add_step",
      { taskId: "task_overdue", title: "Find invoice" },
      store,
    );
    expectOk(added);
    const step = added.envelope.data as { id: string; completed: boolean };
    expect(step.completed).toBe(false);

    const toggled = await call(
      "todo_toggle_step",
      { taskId: "task_overdue", stepId: step.id },
      store,
    );
    expectOk(toggled);
    expect((toggled.envelope.data as { completed: boolean }).completed).toBe(true);

    const deleted = await call(
      "todo_delete_step",
      { taskId: "task_overdue", stepId: step.id },
      store,
    );
    expectOk(deleted);

    const task = store.db.tasks.find((task) => task.id === "task_overdue");
    const deletedStep = task?.steps.find((candidate) => candidate.id === step.id);
    expect(deletedStep?.deletedAt).toBeTypeOf("number");
  });

  it("moves a task to another list", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_move_task",
      { id: "task_overdue", listId: WORK_LIST_ID },
      store,
    );
    expectOk(result);
    expect((result.envelope.data as Task).listId).toBe(WORK_LIST_ID);
  });

  it("refuses delete without confirm and writes nothing", async () => {
    const store = storeWithTasks();
    const result = await call("todo_delete_task", { id: "task_overdue" }, store);

    expectErrorCode(result, "INVALID_INPUT");
    expect(store.writes).toBe(0);
    expect(store.db.tasks.find((task) => task.id === "task_overdue")?.deletedAt).toBeUndefined();
  });

  it("deletes as a tombstone when confirmed", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_delete_task",
      { id: "task_overdue", confirm: true },
      store,
    );
    expectOk(result);

    const task = store.db.tasks.find((candidate) => candidate.id === "task_overdue");
    expect(task?.deletedAt).toBeTypeOf("number");
    expect(store.writes).toBe(1);
  });
});

describe("list and group creation tools", () => {
  it("creates a list after the user accepts the confirmation", async () => {
    const store = storeWithTasks();
    const before = store.db;
    const prompts: string[] = [];

    const result = await call(
      "todo_create_list",
      { name: "  Personal  " },
      store,
      {
        requestConfirmation: async (message) => {
          prompts.push(message);
          return true;
        },
      },
    );
    expectOk(result);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Personal");
    const list = result.envelope.data as {
      id: string;
      name: string;
      order: number;
      updatedBy: string;
    };
    expect(list.name).toBe("Personal");
    expect(list.order).toBe(2);
    expect(list.updatedBy).toBe("dev_test");
    expect(result.envelope.changes[0].action).toBe("list.create");

    const after = store.db;
    expect(after.lists.some((entry) => entry.id === list.id)).toBe(true);
    expect(after.settings).toEqual(before.settings);
    expect(after.deviceId).toBe(before.deviceId);
    expect(store.writes).toBe(1);
  });

  it("creates a group and a list inside it", async () => {
    const store = storeWithTasks();
    const group = await call("todo_create_group", { name: "Home" }, store, {
      requestConfirmation: async () => true,
    });
    expectOk(group);
    expect(group.envelope.changes[0].action).toBe("group.create");
    const groupId = (group.envelope.data as { id: string }).id;

    const list = await call(
      "todo_create_list",
      { name: "Chores", groupId },
      store,
      { requestConfirmation: async (message) => message.includes(groupId) },
    );
    expectOk(list);
    expect(list.envelope.data).toEqual(expect.objectContaining({ groupId }));
  });

  it("declines without any network call", async () => {
    const store = storeWithTasks();
    const before = store.db.lists.length;

    const result = await call(
      "todo_create_list",
      { name: "Personal" },
      store,
      { requestConfirmation: async () => false },
    );
    expectErrorCode(result, "USER_DECLINED");
    expect(store.writes).toBe(0);
    expect(store.db.lists).toHaveLength(before);
  });

  it("maps a cancellation to USER_DECLINED too", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_create_group",
      { name: "Home" },
      store,
      { requestConfirmation: async () => false },
    );
    expectErrorCode(result, "USER_DECLINED");
    expect(store.writes).toBe(0);
    expect(store.db.groups).toEqual([]);
  });

  it("maps elicitation failures to CONFIRMATION_UNSUPPORTED without writing", async () => {
    const store = storeWithTasks();

    const thrown = await call(
      "todo_create_list",
      { name: "Personal" },
      store,
      {
        requestConfirmation: async () => {
          throw new Error("client does not support elicitation");
        },
      },
    );
    expectErrorCode(thrown, "CONFIRMATION_UNSUPPORTED");

    const unsupported = await call("todo_create_group", { name: "Home" }, store);
    expectErrorCode(unsupported, "CONFIRMATION_UNSUPPORTED");

    expect(store.writes).toBe(0);
  });

  it("validates arguments before asking the user", async () => {
    const store = storeWithTasks();
    let asked = 0;
    const result = await call(
      "todo_create_list",
      { name: "   " },
      store,
      {
        requestConfirmation: async () => {
          asked += 1;
          return true;
        },
      },
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(asked).toBe(0);
    expect(store.writes).toBe(0);
  });

  it("todo_update_task clears notes when passed an empty string", async () => {
    const store = storeWithTasks();
    const updated = await call(
      "todo_update_task",
      { id: "task_overdue", notes: "" },
      store,
    );
    expectOk(updated);
    const task = updated.envelope.data as Task;
    expect(task.notes).toBeUndefined();
  });

  it("rejects duplicate names and unknown groups without uploading", async () => {
    const store = storeWithTasks();
    const confirm = { requestConfirmation: async () => true };

    const duplicate = await call("todo_create_list", { name: "work" }, store, confirm);
    expectErrorCode(duplicate, "INVALID_INPUT");
    expect(duplicate.envelope.ok === false && duplicate.envelope.error.message).toContain(
      WORK_LIST_ID,
    );

    const missingGroup = await call(
      "todo_create_list",
      { name: "Projects", groupId: "group_missing" },
      store,
      confirm,
    );
    expectErrorCode(missingGroup, "NOT_FOUND");
    expect(store.writes).toBe(0);
  });
});

describe("reminder tools", () => {
  const ASIA_SHANGHAI_9AM = Date.UTC(2030, 11, 2, 1, 0, 0);

  it("creates with reminderInMinutes and returns the sync warning", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_create_task",
      { title: "Soon", reminderInMinutes: 15 },
      store,
    );
    expectOk(result);

    const task = result.envelope.data as Task;
    expect(task.reminderAt).toBeTypeOf("number");
    expect(
      result.envelope.warnings?.some((warning) => warning.includes("20 minutes")),
    ).toBe(true);
    expect(store.writes).toBe(1);
  });

  it("accepts ISO with an offset and a wall clock with timeZone", async () => {
    const store = storeWithTasks();

    const iso = await call(
      "todo_create_task",
      { title: "ISO", reminderAt: "2030-12-02T09:00:00+08:00" },
      store,
    );
    expectOk(iso);
    expect((iso.envelope.data as Task).reminderAt).toBe(ASIA_SHANGHAI_9AM);

    const wall = await call(
      "todo_create_task",
      { title: "Wall", reminderAt: "2030-12-02 09:00", timeZone: "Asia/Shanghai" },
      store,
    );
    expectOk(wall);
    expect((wall.envelope.data as Task).reminderAt).toBe(ASIA_SHANGHAI_9AM);
  });

  it("treats a wall clock as local time by default", async () => {
    const result = await call(
      "todo_create_task",
      { title: "Wall", reminderAt: "2030-12-02 09:00" },
      storeWithTasks(),
    );
    expectOk(result);
    expect((result.envelope.data as Task).reminderAt).toBe(
      new Date(2030, 11, 2, 9, 0).getTime(),
    );
  });

  it("clears a reminder with clearReminder", async () => {
    const store = storeWithTasks();
    const created = await call(
      "todo_create_task",
      { title: "Later", reminderAt: "2030-12-02T09:00:00+08:00" },
      store,
    );
    expectOk(created);
    const id = (created.envelope.data as Task).id;

    const cleared = await call("todo_update_task", { id, clearReminder: true }, store);
    expectOk(cleared);
    expect((cleared.envelope.data as Task).reminderAt).toBeUndefined();
  });

  it("warns but still saves when reminders are disabled", async () => {
    const store = storeWithTasks();
    const db = store.db;
    db.settings.reminderEnabled = false;

    const result = await call(
      "todo_create_task",
      { title: "Disabled", reminderAt: "2030-12-02T09:00:00+08:00" },
      store,
    );
    expectOk(result);
    expect(
      result.envelope.warnings?.some((warning) => warning.includes("disabled")),
    ).toBe(true);
    expect(store.db.settings.reminderEnabled).toBe(false);
  });

  it("rejects a past reminder without writing", async () => {
    const store = storeWithTasks();
    const result = await call(
      "todo_update_task",
      { id: "task_today", reminderAt: "2000-01-01T00:00:00Z" },
      store,
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(store.writes).toBe(0);
  });
});

describe("app not ready", () => {
  it("reports the reason and writes nothing", async () => {
    const store = storeWithTasks();
    store.read = () => {
      throw new AgentError("APP_NOT_READY", "data could not be loaded");
    };
    for (const [name, args] of [
      ["todo_list_tasks", {}],
      ["todo_create_task", { title: "Hi" }],
    ] as const) {
      expectErrorCode(await call(name, args, store), "APP_NOT_READY");
    }
    expect(store.writes).toBe(0);
  });
});
