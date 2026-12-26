import { describe, expect, it } from "vitest";
import {
  AGENT_BRIDGE_DOCS_URL,
  AGENT_PACKAGE_URL,
  AGENT_PASSWORD_PLACEHOLDER,
  AGENT_URL_PLACEHOLDER,
  AGENT_USER_PLACEHOLDER,
  buildAgentEnvSnippet,
  buildAgentMcpSnippet,
  getAgentBridgeReadiness,
} from "@dolatodo/core";

describe("agentBridgeGuide", () => {
  it("reports missing_webdav when url or user is absent", () => {
    expect(getAgentBridgeReadiness({}).status).toBe("missing_webdav");
    expect(
      getAgentBridgeReadiness({ webdavUrl: "https://dav.example.com/todo" })
        .status,
    ).toBe("missing_webdav");
    expect(
      getAgentBridgeReadiness({ webdavUser: "alice@example.com" }).status,
    ).toBe("missing_webdav");
  });

  it("reports encrypted_unsupported when legacy webdavEncrypt is enabled", () => {
    const res = getAgentBridgeReadiness({
      webdavUrl: "https://dav.jianguoyun.com/dav/Todo",
      webdavUser: "alice@example.com",
      webdavEncrypt: true,
    });
    expect(res.status).toBe("encrypted_unsupported");
    expect(res.dataUrl).toBe(
      "https://dav.jianguoyun.com/dav/Todo/DoLaToDo/data.json",
    );
  });

  it("reports ready with resolved dataUrl when plaintext WebDAV is configured", () => {
    const res = getAgentBridgeReadiness({
      webdavUrl: "https://dav.jianguoyun.com/dav/Todo/",
      webdavUser: "alice@example.com",
      webdavEncrypt: false,
    });
    expect(res).toEqual({
      status: "ready",
      webdavUrl: "https://dav.jianguoyun.com/dav/Todo/",
      dataUrl: "https://dav.jianguoyun.com/dav/Todo/DoLaToDo/data.json",
      webdavUser: "alice@example.com",
    });
  });

  it("builds valid MCP JSON snippet with redacted password placeholder", () => {
    const raw = buildAgentMcpSnippet({
      webdavUrl: "https://dav.example.com/dav/Todo",
      webdavUser: "alice@example.com",
    });
    const parsed = JSON.parse(raw) as {
      mcpServers: {
        "dolatodo": {
          command: string;
          args: string[];
          env: Record<string, string>;
        };
      };
    };
    const server = parsed.mcpServers["dolatodo"];
    expect(server.command).toBe("npx");
    expect(server.args).toEqual(["-y", AGENT_PACKAGE_URL]);
    expect(server.env.TODO_WEBDAV_URL).toBe("https://dav.example.com/dav/Todo");
    expect(server.env.TODO_WEBDAV_USER).toBe("alice@example.com");
    expect(server.env.TODO_WEBDAV_PASSWORD).toBe(AGENT_PASSWORD_PLACEHOLDER);
  });

  it("starts the scripts shipped with the desktop app when their folder is known", () => {
    const win = JSON.parse(buildAgentMcpSnippet({}, "C:\\Users\\a b\\agent"));
    expect(win.mcpServers.dolatodo).toMatchObject({
      command: "node",
      args: ["C:\\Users\\a b\\agent\\mcp.mjs"],
    });
    const mac = JSON.parse(buildAgentMcpSnippet({}, "/Users/a/agent/"));
    expect(mac.mcpServers.dolatodo.args).toEqual(["/Users/a/agent/mcp.mjs"]);
    expect(buildAgentEnvSnippet({}, "/Users/a/agent")).toContain(
      `todo() { node '/Users/a/agent/cli.mjs' "$@"; }`,
    );
    expect(buildAgentEnvSnippet({})).toContain(`npm install -g ${AGENT_PACKAGE_URL}`);
  });

  it("falls back to placeholders when settings are empty", () => {
    const mcp = buildAgentMcpSnippet({});
    expect(mcp).toContain(AGENT_URL_PLACEHOLDER);
    expect(mcp).toContain(AGENT_USER_PLACEHOLDER);
    expect(mcp).toContain(AGENT_PASSWORD_PLACEHOLDER);

    const env = buildAgentEnvSnippet({});
    expect(env).toContain(`export TODO_WEBDAV_URL='${AGENT_URL_PLACEHOLDER}'`);
    expect(env).toContain(`export TODO_WEBDAV_USER='${AGENT_USER_PLACEHOLDER}'`);
    expect(env).toContain(
      `export TODO_WEBDAV_PASSWORD='${AGENT_PASSWORD_PLACEHOLDER}'`,
    );
    expect(AGENT_BRIDGE_DOCS_URL).toContain("docs/ai-agent-bridge.md");
  });

  it("escapes single quotes in shell env snippet", () => {
    const env = buildAgentEnvSnippet({
      webdavUrl: "https://dav.example.com/alice's-todo",
      webdavUser: "o'hara@example.com",
    });
    expect(env).toContain("alice'\\''s-todo");
    expect(env).toContain("o'\\''hara@example.com");
  });
});
