import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { JsonSchemaValidator, jsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/types.js";
import { createToolSpecs, type ToolDeps } from "./tools";

/**
 * SDK 默认的校验器靠 new Function 生成代码，会被软件的 CSP 拦下。
 * 这里只有一个“是否确认”的表单，结果在下面自己判断。
 */
const passThroughValidator: jsonSchemaValidator = {
  getValidator<T>(): JsonSchemaValidator<T> {
    return (input) => ({ valid: true, data: input as T, errorMessage: undefined });
  },
};

/**
 * 每个 agent 连接一个 MCP 服务。
 * 新建列表或分组前，通过 agent 的界面请用户确认（MCP elicitation）。
 */
export function createTodoMcpServer(deps: ToolDeps, version: string): McpServer {
  const server = new McpServer(
    { name: "dolatodo", version },
    { capabilities: { tools: {} }, jsonSchemaValidator: passThroughValidator },
  );
  const withConfirmation: ToolDeps = {
    requestConfirmation: async (message, relatedRequestId) => {
      const result = await server.server.elicitInput(
        {
          mode: "form",
          message,
          requestedSchema: {
            type: "object",
            properties: {
              confirm: {
                type: "boolean",
                title: "Create",
                description: "Confirm creating this item in DoLaToDo.",
              },
            },
            required: ["confirm"],
          },
        },
        relatedRequestId !== undefined ? { relatedRequestId } : undefined,
      );
      return result.action === "accept" && result.content?.confirm === true;
    },
    ...deps,
  };
  for (const spec of createToolSpecs(withConfirmation)) {
    server.registerTool(
      spec.name,
      { description: spec.description, inputSchema: spec.schema },
      async (args, extra) => spec.handler(args, extra),
    );
  }
  return server;
}
