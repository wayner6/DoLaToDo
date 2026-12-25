import {
  DEFAULT_LIST_ID,
  addDaysISO,
  todayISO,
  type DB,
  type SyncTransport,
  type Task,
} from "@dolatodo/core";
import { describe, expect, it } from "vitest";
import { BridgeError, CONFIG_MISSING_MESSAGE } from "../src/errors";
import {
  TOOL_NAMES,
  invokeTool,
  parseToolResult,
  type McpDeps,
  type ToolEnvelope,
} from "../src/mcp-tools";
import { seedDb, WORK_LIST_ID } from "./helpers";

const ENV: Record<string, string> = {
  TODO_WEBDAV_URL: "https://dav.example.com/todos",
  TODO_WEBDAV_USER: "agent",
  TODO_WEBDAV_PASSWORD: "app-password",
  TODO_AGENT_ID: "agent:test",
};

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    listId: DEFAULT_LIST_ID,
    title: "Task",
    completed: false,
    createdAt: 1,
    updatedAt: 1,
    importance: "normal",
    myDay: null,
    steps: [],
    order: 0,
    ...overrides,
  };
}

/** In-memory WebDAV server: GET returns the body, PUT replaces it and the ETag. */
class FakeServer {
  body: string;
  etag = '"etag-1"';
  gets = 0;
  puts = 0;
  private etagSeq = 0;

  constructor(db: DB) {
    this.body = JSON.stringify(db);
  }

  db(): DB {
    return JSON.parse(this.body) as DB;
  }

  transport(): SyncTransport {
    return {
      webdavDownload: async () => {
        this.gets += 1;
        return { body: this.body, etag: this.etag };
      },
      webdavUpload: async (_url, _user, _password, body) => {
        this.puts += 1;
        this.body = body;
        this.etag = `"etag-${++this.etagSeq}"`;
        return { status: 201, precondition: false, etag: this.etag };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavTest: async () => ({ status: 200 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
      cryptoEncrypt: async () => {
        throw new Error("encryption is not supported in tests");
      },
      cryptoDecrypt: async () => {
        throw new Error("encryption is not supported in tests");
      },
    };
  }
}

function serverWithTasks(): FakeServer {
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
  return new FakeServer(db);
}

async function call(
  name: string,
  args: unknown,
  server: FakeServer,
  env: Record<string, string | undefined> = ENV,
  extra: Partial<McpDeps> = {},
): Promise<{ envelope: ToolEnvelope; isError: boolean }> {
  const result = await invokeTool(name, args, {
    env,
    transport: server.transport(),
    ...extra,
  });
  return {
    envelope: parseToolResult(result),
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

/** Transport that fails loudly if any tool touches the network. */
function forbiddenTransport(): { transport: SyncTransport; calls: () => number } {
  let calls = 0;
  const guard = (): never => {
    calls += 1;
    throw new Error("network must not be touched");
  };
  return {
    calls: () => calls,
    transport: {
      webdavDownload: async () => guard(),
      webdavUpload: async () => guard(),
      webdavMkcol: async () => guard(),
      webdavTest: async () => guard(),
      webdavUploadBinary: async () => guard(),
      webdavDownloadBinary: async () => guard(),
      cryptoEncrypt: async () => guard(),
      cryptoDecrypt: async () => guard(),
    },
  };
}

describe("tool matrix", () => {
  it("registers exactly the documented tools", () => {
    expect(TOOL_NAMES).toEqual([
      "todo_list_lists",
      "todo_list_groups",
      "todo_create_list",
      "todo_create_group",
      "todo_list_tasks",
      "todo_get_task",
      "todo_create_task",
      "todo_update_task",
      "todo_complete_task",
      "todo_set_my_day",
      "todo_add_step",
      "todo_toggle_step",
      "todo_delete_step",
      "todo_move_task",
      "todo_delete_task",
    ]);
  });

  it("rejects unknown properties with a strict schema", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_create_task",
      { title: "Hi", bogus: true },
      server,
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(server.gets).toBe(0);
    expect(server.puts).toBe(0);
  });
});

describe("read tools", () => {
  it("lists lists and groups with stable ids", async () => {
    const server = serverWithTasks();

    const lists = await call("todo_list_lists", {}, server);
    expectOk(lists);
    expect((lists.envelope.data as Array<{ id: string }>).map((l) => l.id)).toEqual([
      DEFAULT_LIST_ID,
      WORK_LIST_ID,
    ]);

    const groups = await call("todo_list_groups", {}, server);
    expectOk(groups);
    expect(Array.isArray(groups.envelope.data)).toBe(true);
    expect(server.puts).toBe(0);
  });

  it("lists tasks with every filter, list and search", async () => {
    const server = serverWithTasks();

    const ids = async (args: Record<string, unknown>): Promise<string[]> => {
      const result = await call("todo_list_tasks", args, server);
      expectOk(result);
      return (result.envelope.data as Task[]).map((task) => task.id);
    };

    expect(await ids({})).toEqual(["task_overdue", "task_today", "task_work"]);
    expect(await ids({ filter: "overdue" })).toEqual(["task_overdue"]);
    expect(await ids({ filter: "today" })).toEqual(["task_today"]);
    expect(await ids({ filter: "myDay" })).toEqual(["task_today"]);
    expect(await ids({ filter: "completed" })).toEqual(["task_done"]);
    expect(await ids({ listId: WORK_LIST_ID })).toEqual(["task_work"]);
    expect(await ids({ search: "rent" })).toEqual(["task_overdue"]);
  });

  it("rejects an unknown list id", async () => {
    const server = serverWithTasks();
    const result = await call("todo_list_tasks", { listId: "list_missing" }, server);
    expectErrorCode(result, "NOT_FOUND");
  });

  it("gets one task and reports missing ids", async () => {
    const server = serverWithTasks();

    const found = await call("todo_get_task", { id: "task_today" }, server);
    expectOk(found);
    expect(found.envelope.data).toEqual(
      expect.objectContaining({ id: "task_today", title: "Standup" }),
    );

    const missing = await call("todo_get_task", { id: "task_missing" }, server);
    expectErrorCode(missing, "NOT_FOUND");
  });
});

describe("write tools", () => {
  it("creates a task in the default list with fields and steps", async () => {
    const server = serverWithTasks();
    const before = server.db();
    const taskCount = before.tasks.length;

    const result = await call(
      "todo_create_task",
      {
        title: "Submit weekly report",
        dueDate: addDaysISO(todayISO(), 1),
        dueTime: "15:00",
        importance: "high",
        myDay: true,
        notes: "include metrics",
        steps: ["Draft outline", "Send email"],
      },
      server,
    );
    expectOk(result);
    expect(result.envelope.uploaded).toBe(true);
    const task = result.envelope.data as Task;
    expect(task).toEqual(
      expect.objectContaining({
        title: "Submit weekly report",
        listId: DEFAULT_LIST_ID,
        dueTime: "15:00",
        importance: "high",
        myDay: todayISO(),
        updatedBy: "agent:test",
      }),
    );
    expect(task.steps.map((step) => step.title)).toEqual([
      "Draft outline",
      "Send email",
    ]);

    const after = server.db();
    expect(after.tasks).toHaveLength(taskCount + 1);
    expect(after.deviceId).toBe(before.deviceId);
    expect(after.settings).toEqual(before.settings);
    expect(server.puts).toBe(1);
  });

  it("creates in an explicit list and pins a myDay date", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_create_task",
      { title: "Plan sprint", listId: WORK_LIST_ID, myDay: "2026-12-05" },
      server,
    );
    expectOk(result);
    expect(result.envelope.data).toEqual(
      expect.objectContaining({ listId: WORK_LIST_ID, myDay: "2026-12-05" }),
    );
  });

  it("updates fields and clears nullable ones", async () => {
    const server = serverWithTasks();

    const result = await call(
      "todo_update_task",
      {
        id: "task_overdue",
        title: "Pay rent tomorrow",
        dueDate: "2026-12-03",
        importance: "high",
        notes: null,
      },
      server,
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
    expect(server.puts).toBe(1);
  });

  it("rejects an update with no fields", async () => {
    const server = serverWithTasks();
    const result = await call("todo_update_task", { id: "task_overdue" }, server);
    expectErrorCode(result, "INVALID_INPUT");
    expect(server.puts).toBe(0);
  });

  it("completes and uncompletes a task", async () => {
    const server = serverWithTasks();

    const completed = await call("todo_complete_task", { id: "task_today" }, server);
    expectOk(completed);
    expect((completed.envelope.data as Task).completed).toBe(true);

    const uncompleted = await call(
      "todo_complete_task",
      { id: "task_today", completed: false },
      server,
    );
    expectOk(uncompleted);
    expect((uncompleted.envelope.data as Task).completed).toBe(false);
  });

  it("sets, changes and clears My Day", async () => {
    const server = serverWithTasks();

    const tomorrow = addDaysISO(todayISO(), 1);
    const set = await call(
      "todo_set_my_day",
      { id: "task_overdue", date: "tomorrow" },
      server,
    );
    expectOk(set);
    expect((set.envelope.data as Task).myDay).toBe(tomorrow);

    const today = await call(
      "todo_set_my_day",
      { id: "task_overdue", date: "today" },
      server,
    );
    expectOk(today);
    expect((today.envelope.data as Task).myDay).toBe(todayISO());

    const cleared = await call(
      "todo_set_my_day",
      { id: "task_overdue", date: null },
      server,
    );
    expectOk(cleared);
    expect((cleared.envelope.data as Task).myDay).toBeNull();
  });

  it("adds, toggles and deletes steps", async () => {
    const server = serverWithTasks();

    const added = await call(
      "todo_add_step",
      { taskId: "task_overdue", title: "Find invoice" },
      server,
    );
    expectOk(added);
    const step = added.envelope.data as { id: string; completed: boolean };
    expect(step.completed).toBe(false);

    const toggled = await call(
      "todo_toggle_step",
      { taskId: "task_overdue", stepId: step.id },
      server,
    );
    expectOk(toggled);
    expect((toggled.envelope.data as { completed: boolean }).completed).toBe(true);

    const deleted = await call(
      "todo_delete_step",
      { taskId: "task_overdue", stepId: step.id },
      server,
    );
    expectOk(deleted);

    const task = server.db().tasks.find((task) => task.id === "task_overdue");
    const deletedStep = task?.steps.find((candidate) => candidate.id === step.id);
    expect(deletedStep?.deletedAt).toBeTypeOf("number");
  });

  it("moves a task to another list", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_move_task",
      { id: "task_overdue", listId: WORK_LIST_ID },
      server,
    );
    expectOk(result);
    expect((result.envelope.data as Task).listId).toBe(WORK_LIST_ID);
  });

  it("refuses delete without confirm and writes nothing", async () => {
    const server = serverWithTasks();
    const result = await call("todo_delete_task", { id: "task_overdue" }, server);

    expectErrorCode(result, "INVALID_INPUT");
    expect(server.gets).toBe(0);
    expect(server.puts).toBe(0);
    expect(server.db().tasks.find((task) => task.id === "task_overdue")?.deletedAt).toBeUndefined();
  });

  it("deletes as a tombstone when confirmed", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_delete_task",
      { id: "task_overdue", confirm: true },
      server,
    );
    expectOk(result);

    const task = server.db().tasks.find((candidate) => candidate.id === "task_overdue");
    expect(task?.deletedAt).toBeTypeOf("number");
    expect(server.puts).toBe(1);
  });
});

describe("list and group creation tools", () => {
  it("creates a list after the user accepts the confirmation", async () => {
    const server = serverWithTasks();
    const before = server.db();
    const prompts: string[] = [];

    const result = await call(
      "todo_create_list",
      { name: "  Personal  " },
      server,
      ENV,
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
    expect(result.envelope.uploaded).toBe(true);
    const list = result.envelope.data as {
      id: string;
      name: string;
      order: number;
      updatedBy: string;
    };
    expect(list.name).toBe("Personal");
    expect(list.order).toBe(2);
    expect(list.updatedBy).toBe("agent:test");
    expect(result.envelope.changes[0].action).toBe("list.create");

    const after = server.db();
    expect(after.lists.some((entry) => entry.id === list.id)).toBe(true);
    expect(after.settings).toEqual(before.settings);
    expect(after.deviceId).toBe(before.deviceId);
    expect(server.puts).toBe(1);
  });

  it("creates a group and a list inside it", async () => {
    const server = serverWithTasks();
    const group = await call("todo_create_group", { name: "Home" }, server, ENV, {
      requestConfirmation: async () => true,
    });
    expectOk(group);
    expect(group.envelope.changes[0].action).toBe("group.create");
    const groupId = (group.envelope.data as { id: string }).id;

    const list = await call(
      "todo_create_list",
      { name: "Chores", groupId },
      server,
      ENV,
      { requestConfirmation: async (message) => message.includes(groupId) },
    );
    expectOk(list);
    expect(list.envelope.data).toEqual(expect.objectContaining({ groupId }));
  });

  it("declines without any network call", async () => {
    const server = serverWithTasks();
    const before = server.db().lists.length;

    const result = await call(
      "todo_create_list",
      { name: "Personal" },
      server,
      ENV,
      { requestConfirmation: async () => false },
    );
    expectErrorCode(result, "USER_DECLINED");
    expect(server.gets).toBe(0);
    expect(server.puts).toBe(0);
    expect(server.db().lists).toHaveLength(before);
  });

  it("maps a cancellation to USER_DECLINED too", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_create_group",
      { name: "Home" },
      server,
      ENV,
      { requestConfirmation: async () => false },
    );
    expectErrorCode(result, "USER_DECLINED");
    expect(server.gets).toBe(0);
    expect(server.puts).toBe(0);
    expect(server.db().groups).toEqual([]);
  });

  it("maps elicitation failures to CONFIRMATION_UNSUPPORTED without writing", async () => {
    const server = serverWithTasks();

    const thrown = await call(
      "todo_create_list",
      { name: "Personal" },
      server,
      ENV,
      {
        requestConfirmation: async () => {
          throw new Error("client does not support elicitation");
        },
      },
    );
    expectErrorCode(thrown, "CONFIRMATION_UNSUPPORTED");

    const unsupported = await call("todo_create_group", { name: "Home" }, server);
    expectErrorCode(unsupported, "CONFIRMATION_UNSUPPORTED");

    expect(server.gets).toBe(0);
    expect(server.puts).toBe(0);
  });

  it("validates arguments before asking the user", async () => {
    const server = serverWithTasks();
    let asked = 0;
    const result = await call(
      "todo_create_list",
      { name: "   " },
      server,
      ENV,
      {
        requestConfirmation: async () => {
          asked += 1;
          return true;
        },
      },
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(asked).toBe(0);
    expect(server.gets).toBe(0);
    expect(server.puts).toBe(0);
  });

  it("todo_update_task clears notes when passed an empty string", async () => {
    const server = serverWithTasks();
    const updated = await call(
      "todo_update_task",
      { id: "task_overdue", notes: "" },
      server,
    );
    expectOk(updated);
    const task = updated.envelope.data as Task;
    expect(task.notes).toBeUndefined();
  });

  it("rejects duplicate names and unknown groups without uploading", async () => {
    const server = serverWithTasks();
    const confirm = { requestConfirmation: async () => true };

    const duplicate = await call("todo_create_list", { name: "work" }, server, ENV, confirm);
    expectErrorCode(duplicate, "INVALID_INPUT");
    expect(duplicate.envelope.ok === false && duplicate.envelope.error.message).toContain(
      WORK_LIST_ID,
    );

    const missingGroup = await call(
      "todo_create_list",
      { name: "Projects", groupId: "group_missing" },
      server,
      ENV,
      confirm,
    );
    expectErrorCode(missingGroup, "NOT_FOUND");
    expect(server.puts).toBe(0);
  });
});

describe("reminder tools", () => {
  const ASIA_SHANGHAI_9AM = Date.UTC(2030, 11, 2, 1, 0, 0);

  it("creates with reminderInMinutes and returns the sync warning", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_create_task",
      { title: "Soon", reminderInMinutes: 15 },
      server,
    );
    expectOk(result);

    const task = result.envelope.data as Task;
    expect(task.reminderAt).toBeTypeOf("number");
    expect(
      result.envelope.warnings?.some((warning) => warning.includes("20 minutes")),
    ).toBe(true);
    expect(server.puts).toBe(1);
  });

  it("accepts ISO with an offset and a wall clock with timeZone", async () => {
    const server = serverWithTasks();

    const iso = await call(
      "todo_create_task",
      { title: "ISO", reminderAt: "2030-12-02T09:00:00+08:00" },
      server,
    );
    expectOk(iso);
    expect((iso.envelope.data as Task).reminderAt).toBe(ASIA_SHANGHAI_9AM);

    const wall = await call(
      "todo_create_task",
      { title: "Wall", reminderAt: "2030-12-02 09:00", timeZone: "Asia/Shanghai" },
      server,
    );
    expectOk(wall);
    expect((wall.envelope.data as Task).reminderAt).toBe(ASIA_SHANGHAI_9AM);
  });

  it("rejects a wall clock without a timezone and writes nothing", async () => {
    const server = serverWithTasks();
    const before = server.db().tasks.length;

    const result = await call(
      "todo_create_task",
      { title: "Wall", reminderAt: "2030-12-02 09:00" },
      server,
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(server.puts).toBe(0);
    expect(server.db().tasks).toHaveLength(before);
  });

  it("clears a reminder with clearReminder", async () => {
    const server = serverWithTasks();
    const created = await call(
      "todo_create_task",
      { title: "Later", reminderAt: "2030-12-02T09:00:00+08:00" },
      server,
    );
    expectOk(created);
    const id = (created.envelope.data as Task).id;

    const cleared = await call("todo_update_task", { id, clearReminder: true }, server);
    expectOk(cleared);
    expect((cleared.envelope.data as Task).reminderAt).toBeUndefined();
  });

  it("warns but still saves when reminders are disabled", async () => {
    const server = serverWithTasks();
    const db = server.db();
    db.settings.reminderEnabled = false;
    server.body = JSON.stringify(db);

    const result = await call(
      "todo_create_task",
      { title: "Disabled", reminderAt: "2030-12-02T09:00:00+08:00" },
      server,
    );
    expectOk(result);
    expect(
      result.envelope.warnings?.some((warning) => warning.includes("disabled")),
    ).toBe(true);
    expect(server.db().settings.reminderEnabled).toBe(false);
  });

  it("rejects a past reminder without writing", async () => {
    const server = serverWithTasks();
    const result = await call(
      "todo_update_task",
      { id: "task_today", reminderAt: "2000-01-01T00:00:00Z" },
      server,
    );
    expectErrorCode(result, "INVALID_INPUT");
    expect(server.puts).toBe(0);
  });
});

describe("missing configuration", () => {
  it("returns CONFIG_MISSING with remediation and never touches the network", async () => {
    const guard = forbiddenTransport();
    const argsByName: Record<string, unknown> = {
      todo_list_lists: {},
      todo_list_groups: {},
      todo_create_list: { name: "Work" },
      todo_create_group: { name: "Home" },
      todo_list_tasks: {},
      todo_get_task: { id: "task_x" },
      todo_create_task: { title: "Hi" },
      todo_update_task: { id: "task_x", title: "Hi" },
      todo_complete_task: { id: "task_x" },
      todo_set_my_day: { id: "task_x", date: null },
      todo_add_step: { taskId: "task_x", title: "Step" },
      todo_toggle_step: { taskId: "task_x", stepId: "step_x" },
      todo_delete_step: { taskId: "task_x", stepId: "step_x" },
      todo_move_task: { id: "task_x", listId: "list_x" },
      todo_delete_task: { id: "task_x", confirm: true },
    };

    for (const name of TOOL_NAMES) {
      const result = await invokeTool(name, argsByName[name], {
        env: {},
        transport: guard.transport,
      });
      const envelope = parseToolResult(result);
      expect(result.isError).toBe(true);
      if (envelope.ok) throw new Error(`Expected ${name} to fail`);
      expect(envelope.error.code).toBe("CONFIG_MISSING");
      expect(envelope.error.message).toBe(CONFIG_MISSING_MESSAGE);
    }

    expect(guard.calls()).toBe(0);
  });

  it("reports CONFIG_MISSING for an unconfirmed delete too", async () => {
    const guard = forbiddenTransport();
    const result = await invokeTool(
      "todo_delete_task",
      { id: "task_x" },
      { env: {}, transport: guard.transport },
    );
    const envelope = parseToolResult(result);
    expect(result.isError).toBe(true);
    if (envelope.ok) throw new Error("Expected failure");
    expect(envelope.error.code).toBe("CONFIG_MISSING");
    expect(envelope.error.message).toBe(CONFIG_MISSING_MESSAGE);
    expect(guard.calls()).toBe(0);
  });
});

describe("backend error propagation", () => {
  it("maps auth failures and keeps the message", async () => {
    const server = serverWithTasks();
    const transport = server.transport();
    const failing: SyncTransport = {
      ...transport,
      webdavDownload: async () => {
        throw new BridgeError("AUTH_FAILED", "WebDAV authentication failed.");
      },
    };
    const result = await invokeTool("todo_get_task", { id: "task_today" }, {
      env: ENV,
      transport: failing,
    });
    const envelope = parseToolResult(result);
    expect(result.isError).toBe(true);
    if (envelope.ok) throw new Error("Expected failure");
    expect(envelope.error).toEqual({
      code: "AUTH_FAILED",
      message: "WebDAV authentication failed.",
    });
  });

  it("returns a parseable JSON envelope for every call", async () => {
    const server = serverWithTasks();
    const result = await invokeTool("todo_list_lists", {}, {
      env: ENV,
      transport: server.transport(),
    });
    const text = result.content[0]?.text ?? "";
    expect(JSON.parse(text)).toEqual(
      expect.objectContaining({ ok: true, uploaded: false }),
    );
  });
});
