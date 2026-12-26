import { describe, expect, it } from "vitest";
import type { DB } from "@dolatodo/core";
import { createAgentHub } from "../../src/agent/hub";
import type { AgentStore } from "../../src/agent/tools";
import { seedDb } from "./helpers";

function setup() {
  let db = seedDb();
  const store: AgentStore = {
    read: () => db,
    write: async (next: DB) => {
      db = next;
    },
    syncConfigured: () => false,
  };
  const sent: { id: number; message: Record<string, any> }[] = [];
  const dispatch = createAgentHub(
    store,
    async (id, line) => {
      expect(line).not.toContain("\n");
      sent.push({ id, message: JSON.parse(line) });
    },
    "1.2.3",
  );
  const post = (id: number, message: object) =>
    dispatch({ kind: "message", id, line: JSON.stringify({ jsonrpc: "2.0", ...message }) });
  const next = async (match: (message: Record<string, any>) => boolean, id = 1) => {
    for (let i = 0; i < 100; i += 1) {
      const found = sent.find((entry) => entry.id === id && match(entry.message));
      if (found) return found.message;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("no matching message");
  };
  const open = async (id: number, capabilities: object = {}) => {
    dispatch({ kind: "open", id });
    post(id, {
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities,
        clientInfo: { name: "test", version: "1" },
      },
    });
    const reply = await next((message) => message.id === 0, id);
    post(id, { method: "notifications/initialized" });
    return reply;
  };
  const callTool = (id: number, requestId: number, name: string, args: object) =>
    post(id, { id: requestId, method: "tools/call", params: { name, arguments: args } });
  return { dispatch, post, next, open, callTool, sent, db: () => db };
}

const envelope = (message: Record<string, any>) => JSON.parse(message.result.content[0].text);

describe("agent hub", () => {
  it("handles an initialize that arrives right after the connection opens", async () => {
    const reply = await setup().open(1);
    expect(reply.result.serverInfo).toEqual({ name: "dolatodo", version: "1.2.3" });
  });

  it("lists the tools and creates a task", async () => {
    const hub = setup();
    await hub.open(1);
    hub.post(1, { id: 1, method: "tools/list" });
    const list = await hub.next((message) => message.id === 1);
    expect(list.result.tools).toHaveLength(14);

    hub.callTool(1, 2, "todo_create_task", { title: "交报告", dueDate: "2030-01-02" });
    const created = envelope(await hub.next((message) => message.id === 2));
    expect(created.ok).toBe(true);
    expect(hub.db().tasks.map((task) => task.title)).toEqual(["交报告"]);
  });

  it.each([
    { action: "accept", confirm: true, created: true },
    { action: "accept", confirm: false, created: false },
    { action: "decline", confirm: undefined, created: false },
  ])("asks before creating a list: $action/$confirm", async ({ action, confirm, created }) => {
    const hub = setup();
    await hub.open(1, { elicitation: {} });
    hub.callTool(1, 3, "todo_create_list", { name: "读书" });
    const ask = await hub.next((message) => message.method === "elicitation/create");
    expect(ask.params.message).toContain("读书");
    expect(hub.db().lists.some((list) => list.name === "读书")).toBe(false);
    hub.post(1, {
      id: ask.id,
      result: { action, ...(confirm === undefined ? {} : { content: { confirm } }) },
    });
    expect(envelope(await hub.next((message) => message.id === 3)).ok).toBe(created);
    expect(hub.db().lists.some((list) => list.name === "读书")).toBe(created);
  });

  it("keeps connections apart and survives invalid input", async () => {
    const hub = setup();
    await hub.open(1);
    await hub.open(2);
    hub.dispatch({ kind: "message", id: 1, line: "not json" });
    hub.dispatch({ kind: "close", id: 1 });
    hub.callTool(1, 4, "todo_list_lists", {});
    hub.callTool(2, 4, "todo_list_lists", {});
    await hub.next((message) => message.id === 4, 2);
    expect(hub.sent.some((entry) => entry.id === 1 && entry.message.id === 4)).toBe(false);
  });
});
