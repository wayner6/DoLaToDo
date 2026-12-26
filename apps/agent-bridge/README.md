# dolatodo-mcp

MCP server (`dolatodo-mcp` / `todo-mcp`) and CLI (`todo`) for [**DoLaToDo**](https://github.com/wayner6/DoLaToDo) — an open-source, local-first alternative to Microsoft To Do.

Let **Claude Code**, **Cursor**, **Claude Desktop**, or cloud AI agents read and maintain your tasks over **WebDAV** (`data.json`), syncing seamlessly with the DoLaToDo desktop and mobile apps using entity-level last-writer-wins merge and `If-Match` conflict retry.

## Prerequisites

1. Enable **Settings → WebDAV Multi-Device Sync** in DoLaToDo (desktop or mobile) and sync once so `DoLaToDo/data.json` exists on your WebDAV server (Jianguoyun, Nextcloud, Synology NAS, etc.).
2. Node.js 20 or higher.

## Quick Start: MCP Server (Claude Code / Cursor)

Add the following to `.mcp.json` or your MCP client config (zero install required):

```json
{
  "mcpServers": {
    "dolatodo": {
      "command": "npx",
      "args": [
        "-y",
        "https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz"
      ],
      "env": {
        "TODO_WEBDAV_URL": "https://dav.jianguoyun.com/dav/Todo",
        "TODO_WEBDAV_USER": "you@example.com",
        "TODO_WEBDAV_PASSWORD": "<YOUR_WEBDAV_APP_PASSWORD>",
        "TODO_AGENT_ID": "agent:claude-code"
      }
    }
  }
}
```

Or register with Claude Code CLI:

```bash
claude mcp add dolatodo \
  --env TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo' \
  --env TODO_WEBDAV_USER='you@example.com' \
  --env TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>' \
  --env TODO_AGENT_ID='agent:claude-code' \
  -- npx -y https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

### Streamable HTTP Mode (Cloud Agents)

```bash
export TODO_MCP_TOKEN='<STRONG_BEARER_TOKEN>'
npx -y https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz --http --port 8787
```

## Quick Start: CLI (`todo`)

Install globally to use `todo` and `todo-mcp` directly from your terminal:

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz

export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'

todo tasks --myday --json
todo add "Review Q4 roadmap" --due tomorrow --importance high --myday
todo add "Call Mom" --remind-in 30m
todo --help
```

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `TODO_WEBDAV_URL` | Yes | WebDAV directory URL or full `data.json` URL |
| `TODO_WEBDAV_USER` | Yes | WebDAV username |
| `TODO_WEBDAV_PASSWORD` | Yes | WebDAV app password |
| `TODO_AGENT_ID` | No | Agent identifier recorded in `updatedBy` (default `agent:unknown`) |
| `TODO_TIMEZONE` | No | IANA timezone for wall-clock reminders (e.g. `Asia/Shanghai`) |
| `TODO_MCP_TOKEN` | HTTP mode | Bearer token required when running with `--http` |
| `TODO_HTTP_PORT` | HTTP mode | Port for `--http` mode (default `8787`) |

## Documentation & Source

- Beginner onboarding guide: [docs/ai-setup.md](https://github.com/wayner6/DoLaToDo/blob/master/docs/ai-setup.md) ([简体中文](https://github.com/wayner6/DoLaToDo/blob/master/docs/ai-setup.zh-CN.md))
- Full MCP & CLI reference (all 15 tools, confirmation policies, error codes): [docs/mcp-setup.md](https://github.com/wayner6/DoLaToDo/blob/master/docs/mcp-setup.md) ([简体中文](https://github.com/wayner6/DoLaToDo/blob/master/docs/mcp-setup.zh-CN.md))
- Desktop & Mobile downloads: [GitHub Releases](https://github.com/wayner6/DoLaToDo/releases)
- License: MIT
