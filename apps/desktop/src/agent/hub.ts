/** 每个 agent 连接对应一个 MCP 服务；消息由 Rust 逐行转来，回复逐行送回 */
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { JSONRPCMessageSchema, type JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { createLogger, formatLogError } from "@dolatodo/core";
import { createTodoMcpServer } from "./server";
import type { AgentStore } from "./tools";

const log = createLogger("desktop.agent");

export type AgentEvent =
  | { kind: "open"; id: number }
  | { kind: "message"; id: number; line: string }
  | { kind: "close"; id: number };

class LineTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;

  constructor(private readonly write: (line: string) => Promise<void>) {}

  async start() {}

  async send(message: JSONRPCMessage) {
    await this.write(JSON.stringify(message));
  }

  async close() {
    this.onclose?.();
  }

  receive(line: string) {
    let message: JSONRPCMessage;
    try {
      message = JSONRPCMessageSchema.parse(JSON.parse(line));
    } catch (err) {
      this.onerror?.(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    this.onmessage?.(message);
  }
}

/** 按连接分发消息；返回的函数处理 Rust 发来的事件 */
export function createAgentHub(
  store: AgentStore,
  send: (id: number, line: string) => Promise<void>,
  version: string,
): (event: AgentEvent) => void {
  const connections = new Map<number, LineTransport>();
  return (event) => {
    if (event.kind === "open") {
      const transport = new LineTransport((line) => send(event.id, line));
      connections.set(event.id, transport);
      const server = createTodoMcpServer({ store }, version);
      server.server.onerror = (err) =>
        log.warn("agent message failed", { error: formatLogError(err) });
      // connect 在返回 Promise 之前就已接好 onmessage，后面的消息不会漏
      void server.connect(transport).catch((err: unknown) =>
        log.error("agent session failed to start", { error: formatLogError(err) }),
      );
      return;
    }
    const transport = connections.get(event.id);
    if (!transport) return;
    if (event.kind === "message") {
      transport.receive(event.line);
      return;
    }
    connections.delete(event.id);
    void transport.close();
  };
}
