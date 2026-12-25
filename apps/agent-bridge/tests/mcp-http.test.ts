import type { AddressInfo } from "node:net";
import type { DB, SyncTransport } from "@dolatodo/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BridgeError, CONFIG_MISSING_MESSAGE } from "../src/errors";
import {
  isAuthorized,
  startHttpServer,
  type RunningHttpServer,
} from "../src/mcp";
import { parseToolResult, type ToolEnvelope } from "../src/mcp-tools";
import { seedDb } from "./helpers";

const TOKEN = "test-secret-token";
const PROTOCOL_VERSION = "2024-11-05";

interface RpcResult {
  serverInfo?: { name?: string };
  tools?: Array<{ name: string; inputSchema?: Record<string, unknown> }>;
  content?: Array<{ type: string; text: string }>;
  isError?: boolean;
}

interface RpcMessage {
  id?: string | number;
  method?: string;
  params?: { message?: string };
  result?: RpcResult;
}

describe("isAuthorized", () => {
  it("accepts the exact bearer token, case-insensitively on the scheme", () => {
    expect(isAuthorized(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(isAuthorized(`bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(isAuthorized(`  Bearer   ${TOKEN}  `, TOKEN)).toBe(true);
  });

  it("rejects missing, malformed, wrong and empty tokens", () => {
    expect(isAuthorized(undefined, TOKEN)).toBe(false);
    expect(isAuthorized("", TOKEN)).toBe(false);
    expect(isAuthorized(TOKEN, TOKEN)).toBe(false);
    expect(isAuthorized("Basic abc", TOKEN)).toBe(false);
    expect(isAuthorized("Bearer wrong-token", TOKEN)).toBe(false);
    expect(isAuthorized(`Bearer ${TOKEN}`, "")).toBe(false);
  });
});

describe("HTTP transport", () => {
  let running: RunningHttpServer;
  let sessionId: string;

  beforeAll(async () => {
    running = await startHttpServer({
      env: {},
      token: TOKEN,
      host: "127.0.0.1",
      port: 0,
    });
    const response = await post(initialize, `Bearer ${TOKEN}`);
    sessionId = response.headers.get("mcp-session-id") ?? "";
  });

  afterAll(async () => {
    if (running) await running.close();
  });

  function endpoint(): string {
    const address = running.server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}/mcp`;
  }

  async function post(
    body: unknown,
    authorization?: string,
    session?: string,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (authorization !== undefined) headers.Authorization = authorization;
    if (session !== undefined) {
      headers["mcp-session-id"] = session;
      headers["mcp-protocol-version"] = PROTOCOL_VERSION;
    }
    return fetch(endpoint(), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  /** Read either a JSON body or the SSE frames the stateful transport emits. */
  async function readMessages(response: Response): Promise<RpcMessage[]> {
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    if (!contentType.includes("text/event-stream")) {
      return [JSON.parse(text) as RpcMessage];
    }
    const messages: RpcMessage[] = [];
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.replace(/^data:\s?/, ""))
        .join("\n");
      if (data) messages.push(JSON.parse(data) as RpcMessage);
    }
    return messages;
  }

  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    },
  };

  it("rejects a request without a bearer token", async () => {
    const response = await post(initialize);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
    const payload = (await response.json()) as {
      error: { code: string };
    };
    expect(payload.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects an incorrect bearer token", async () => {
    const response = await post(initialize, "Bearer wrong-token");
    expect(response.status).toBe(401);
  });

  it("creates a stateful session on initialize", async () => {
    expect(sessionId).not.toBe("");
    const response = await post(initialize, `Bearer ${TOKEN}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("mcp-session-id")).toBeTruthy();
    const messages = await readMessages(response);
    expect(messages[0]?.result?.serverInfo?.name).toBe("todo-mcp");
  });

  it("requires a session id for non-initialize requests", async () => {
    const noSession = await post(
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      `Bearer ${TOKEN}`,
    );
    expect(noSession.status).toBe(400);

    const unknown = await post(
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      `Bearer ${TOKEN}`,
      "00000000-0000-0000-0000-000000000000",
    );
    expect(unknown.status).toBe(404);
  });

  it("lists the todo tools over HTTP with strict schemas", async () => {
    const response = await post(
      { jsonrpc: "2.0", id: 4, method: "tools/list", params: {} },
      `Bearer ${TOKEN}`,
      sessionId,
    );
    expect(response.status).toBe(200);
    const messages = await readMessages(response);
    const tools = messages[0]?.result?.tools ?? [];
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("todo_list_tasks");
    expect(names).toContain("todo_delete_task");
    expect(names).toContain("todo_create_list");
    expect(names).toContain("todo_create_group");
    expect(names).toHaveLength(15);

    const deleteTool = tools.find((tool) => tool.name === "todo_delete_task");
    expect(deleteTool?.inputSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
    const required = deleteTool?.inputSchema?.required;
    expect(Array.isArray(required) ? required : []).toContain("id");
  });

  it("returns CONFIG_MISSING from a tool call without WebDAV env", async () => {
    const response = await post(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "todo_list_lists", arguments: {} },
      },
      `Bearer ${TOKEN}`,
      sessionId,
    );
    expect(response.status).toBe(200);
    const messages = await readMessages(response);
    const result = messages[0]?.result;
    expect(result?.isError).toBe(true);
    const text = result?.content?.[0]?.text ?? "{}";
    const envelope: ToolEnvelope = parseToolResult({
      content: [{ type: "text", text }],
      isError: true,
    });
    expect(envelope.ok).toBe(false);
    if (envelope.ok) throw new Error("Expected a failure envelope");
    expect(envelope.error.code).toBe("CONFIG_MISSING");
    expect(envelope.error.message).toBe(CONFIG_MISSING_MESSAGE);
  });

  it("rejects unknown methods and unknown sessions", async () => {
    const put = await fetch(endpoint(), {
      method: "PUT",
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(put.status).toBe(405);

    const getWithoutSession = await fetch(endpoint(), {
      method: "GET",
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(getWithoutSession.status).toBe(400);

    const deleteUnknown = await fetch(endpoint(), {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "mcp-session-id": "00000000-0000-0000-0000-000000000000",
      },
    });
    expect(deleteUnknown.status).toBe(404);
  });

  it("rejects a malformed JSON body after authentication", async () => {
    const response = await fetch(endpoint(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: "{not json",
    });
    expect(response.status).toBe(400);
  });
});

describe("HTTP elicitation", () => {
  let running: RunningHttpServer;
  let sessionId: string;
  let remote: { body: string };
  let puts = 0;

  const env = {
    TODO_WEBDAV_URL: "https://dav.example.com/todos",
    TODO_WEBDAV_USER: "agent",
    TODO_WEBDAV_PASSWORD: "app-password",
    TODO_AGENT_ID: "agent:test",
  };

  beforeAll(async () => {
    remote = { body: JSON.stringify(seedDb()) };
    const transport: SyncTransport = {
      webdavDownload: async () => ({ body: remote.body, etag: '"etag-1"' }),
      webdavUpload: async (_url, _user, _password, body) => {
        puts += 1;
        remote.body = body;
        return { status: 201, precondition: false, etag: '"etag-2"' };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavTest: async () => ({ status: 200 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
      cryptoEncrypt: async () => {
        throw new Error("not supported in tests");
      },
      cryptoDecrypt: async () => {
        throw new Error("not supported in tests");
      },
    };
    running = await startHttpServer({
      env,
      token: TOKEN,
      host: "127.0.0.1",
      port: 0,
      transport,
    });

    const response = await post(initialize, `Bearer ${TOKEN}`);
    sessionId = response.headers.get("mcp-session-id") ?? "";
  });

  afterAll(async () => {
    if (running) await running.close();
  });

  function endpoint(): string {
    const address = running.server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}/mcp`;
  }

  async function post(
    body: unknown,
    authorization?: string,
    session?: string,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (authorization !== undefined) headers.Authorization = authorization;
    if (session !== undefined) {
      headers["mcp-session-id"] = session;
      headers["mcp-protocol-version"] = PROTOCOL_VERSION;
    }
    return fetch(endpoint(), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { elicitation: { form: {} } },
      clientInfo: { name: "elicitation-client", version: "1.0.0" },
    },
  };

  it("asks the client to confirm before creating a list", async () => {
    expect(sessionId).not.toBe("");

    const response = await post(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "todo_create_list", arguments: { name: "Personal" } },
      },
      `Bearer ${TOKEN}`,
      sessionId,
    );
    expect(response.status).toBe(200);

    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const decoder = new TextDecoder();
    let buffer = "";
    let replied = false;
    const messages: RpcMessage[] = [];
    let finished = false;

    while (!finished && reader) {
      const next = await reader.read();
      finished = next.done === true;
      buffer += decoder.decode(next.value ?? new Uint8Array(), { stream: !finished });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.replace(/^data:\s?/, ""))
          .join("\n");
        if (!data) continue;
        const message = JSON.parse(data) as RpcMessage;
        messages.push(message);
        if (message.method === "elicitation/create" && !replied) {
          replied = true;
          expect(message.params?.message).toContain("Personal");
          const reply = await post(
            {
              jsonrpc: "2.0",
              id: message.id,
              result: { action: "accept", content: { confirm: true } },
            },
            `Bearer ${TOKEN}`,
            sessionId,
          );
          expect(reply.status).toBe(202);
          await reply.text();
        }
      }
    }

    expect(replied).toBe(true);
    const toolResult = messages.find((message) => message.result?.content);
    expect(toolResult).toBeDefined();
    expect(toolResult?.result?.isError).not.toBe(true);
    const envelope = parseToolResult({
      content: (toolResult?.result?.content ?? []).map((item) => ({
        type: "text" as const,
        text: item.text,
      })),
    });
    expect(envelope.ok).toBe(true);
    if (!envelope.ok) throw new Error("Expected a success envelope");
    expect(envelope.data).toEqual(expect.objectContaining({ name: "Personal" }));

    const after = JSON.parse(remote.body) as DB;
    expect(after.lists.some((list) => list.name === "Personal")).toBe(true);
    expect(puts).toBe(1);
    // settings/deviceId/lastSyncAt are preserved through the sync path.
    const before = seedDb();
    expect(after.settings).toEqual(before.settings);
    expect(after.deviceId).toBe(before.deviceId);
  });

  it("uses an injected confirmation hook and skips WebDAV on decline", async () => {
    let downloads = 0;
    let uploads = 0;
    const transport: SyncTransport = {
      webdavDownload: async () => {
        downloads += 1;
        return { body: JSON.stringify(seedDb()), etag: '"etag-1"' };
      },
      webdavUpload: async () => {
        uploads += 1;
        return { status: 201, precondition: false, etag: '"etag-2"' };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavTest: async () => ({ status: 200 }),
      webdavUploadBinary: async () => ({ status: 200 }),
      webdavDownloadBinary: async () => null,
      cryptoEncrypt: async () => {
        throw new Error("not supported in tests");
      },
      cryptoDecrypt: async () => {
        throw new Error("not supported in tests");
      },
    };
    const declinedServer = await startHttpServer({
      env,
      token: TOKEN,
      host: "127.0.0.1",
      port: 0,
      transport,
      // Forwarded through startHttpServer -> createTodoMcpServer.
      requestConfirmation: async () => false,
    });
    try {
      const address = declinedServer.server.address() as AddressInfo;
      const url = `http://127.0.0.1:${address.port}/mcp`;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${TOKEN}`,
      };
      const init = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: PROTOCOL_VERSION,
            // No elicitation capability: a regression that dropped the injected
            // hook would fail fast with CONFIRMATION_UNSUPPORTED, not hang.
            capabilities: {},
            clientInfo: { name: "no-elicitation-client", version: "1.0.0" },
          },
        }),
      });
      const sid = init.headers.get("mcp-session-id") ?? "";
      await init.text();
      expect(sid).not.toBe("");

      const response = await fetch(url, {
        method: "POST",
        headers: {
          ...headers,
          "mcp-session-id": sid,
          "mcp-protocol-version": PROTOCOL_VERSION,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "todo_create_list", arguments: { name: "Personal" } },
        }),
      });
      expect(response.status).toBe(200);

      const text = await response.text();
      const messages = text
        .split(/\r?\n\r?\n/)
        .flatMap((block) =>
          block
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.replace(/^data:\s?/, "")),
        )
        .filter((data) => data.length > 0)
        .map((data) => JSON.parse(data) as RpcMessage);
      const toolResult = messages.find((message) => message.result?.content);
      expect(toolResult).toBeDefined();
      const envelope = parseToolResult({
        content: (toolResult?.result?.content ?? []).map((item) => ({
          type: "text" as const,
          text: item.text,
        })),
      });
      expect(envelope.ok).toBe(false);
      if (envelope.ok) throw new Error("Expected a failure envelope");
      expect(envelope.error.code).toBe("USER_DECLINED");
      expect(downloads).toBe(0);
      expect(uploads).toBe(0);
    } finally {
      await declinedServer.close();
    }
  });
});

describe("startHttpServer configuration", () => {
  it("refuses to start without TODO_MCP_TOKEN", async () => {
    try {
      await startHttpServer({ env: {}, port: 0 });
      throw new Error("Expected startHttpServer to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(BridgeError);
      if (!(error instanceof BridgeError)) throw error;
      expect(error.code).toBe("INVALID_INPUT");
      expect(error.message).toContain("TODO_MCP_TOKEN");
    }
  });

  it("rejects an invalid TODO_HTTP_PORT", async () => {
    try {
      await startHttpServer({ env: { TODO_HTTP_PORT: "not-a-port" }, token: TOKEN });
      throw new Error("Expected startHttpServer to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(BridgeError);
      if (!(error instanceof BridgeError)) throw error;
      expect(error.code).toBe("INVALID_INPUT");
      expect(error.message).toContain("TODO_HTTP_PORT");
    }
  });
});
