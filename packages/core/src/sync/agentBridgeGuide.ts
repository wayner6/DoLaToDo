import type { Settings } from "../domain/model";
import { resolveDataUrl } from "./syncClient";

export const AGENT_BRIDGE_DOCS_URL =
  "https://github.com/wayner6/DoLaToDo/blob/master/docs/ai-agent-bridge.md";

export const AGENT_URL_PLACEHOLDER = "https://dav.jianguoyun.com/dav/Todo";
export const AGENT_USER_PLACEHOLDER = "you@example.com";
export const AGENT_PASSWORD_PLACEHOLDER = "<YOUR_WEBDAV_APP_PASSWORD>";
export const AGENT_MCP_NPM_PACKAGE = "macrohard-todo-mcp";
export const AGENT_MCP_PATH_PLACEHOLDER =
  "/path/to/DoLaToDo/apps/agent-bridge/dist/mcp.js";

export type AgentBridgeStatus =
  | "missing_webdav"
  | "encrypted_unsupported"
  | "ready";

export interface AgentBridgeReadiness {
  status: AgentBridgeStatus;
  webdavUrl: string;
  dataUrl: string;
  webdavUser: string;
}

export function getAgentBridgeReadiness(
  settings: Pick<Settings, "webdavUrl" | "webdavUser" | "webdavEncrypt">,
): AgentBridgeReadiness {
  const webdavUrl = settings.webdavUrl?.trim() ?? "";
  const webdavUser = settings.webdavUser?.trim() ?? "";

  if (!webdavUrl || !webdavUser) {
    return {
      status: "missing_webdav",
      webdavUrl,
      dataUrl: webdavUrl ? resolveDataUrl(webdavUrl) : "",
      webdavUser,
    };
  }

  const dataUrl = resolveDataUrl(webdavUrl);
  if (settings.webdavEncrypt) {
    return {
      status: "encrypted_unsupported",
      webdavUrl,
      dataUrl,
      webdavUser,
    };
  }

  return {
    status: "ready",
    webdavUrl,
    dataUrl,
    webdavUser,
  };
}

function escapeSingleQuote(value: string): string {
  return value.replace(/'/g, "'\\''");
}

export function buildAgentMcpSnippet(
  settings: Pick<Settings, "webdavUrl" | "webdavUser">,
): string {
  const url = settings.webdavUrl?.trim() || AGENT_URL_PLACEHOLDER;
  const user = settings.webdavUser?.trim() || AGENT_USER_PLACEHOLDER;

  return JSON.stringify(
    {
      mcpServers: {
        "macrohard-todo": {
          command: "npx",
          args: ["-y", AGENT_MCP_NPM_PACKAGE],
          env: {
            TODO_WEBDAV_URL: url,
            TODO_WEBDAV_USER: user,
            TODO_WEBDAV_PASSWORD: AGENT_PASSWORD_PLACEHOLDER,
            TODO_AGENT_ID: "agent:claude-code",
          },
        },
      },
    },
    null,
    2,
  );
}

export function buildAgentEnvSnippet(
  settings: Pick<Settings, "webdavUrl" | "webdavUser">,
): string {
  const url = settings.webdavUrl?.trim() || AGENT_URL_PLACEHOLDER;
  const user = settings.webdavUser?.trim() || AGENT_USER_PLACEHOLDER;

  return [
    `export TODO_WEBDAV_URL='${escapeSingleQuote(url)}'`,
    `export TODO_WEBDAV_USER='${escapeSingleQuote(user)}'`,
    `export TODO_WEBDAV_PASSWORD='${AGENT_PASSWORD_PLACEHOLDER}'`,
    `export TODO_AGENT_ID='agent:my-assistant'`,
  ].join("\n");
}
