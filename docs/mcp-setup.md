# MCP Setup & Full Reference

**English** · [简体中文](mcp-setup.zh-CN.md) · [← AI Integration Quickstart](ai-setup.md) · [iOS Sideload Guide →](ios-sideload.md)

Complete configuration and reference guide for **`dolatodo-mcp`** — the standalone zero-dependency MCP server (`dolatodo-mcp` / `todo-mcp`) and CLI (`todo`) for DoLaToDo.

> [!TIP]
> First time connecting an AI assistant? Start with the 3-minute [**AI Integration Quickstart**](ai-setup.md) to copy a pre-filled config right out of the app.

---

## 1. How It Works

`dolatodo-mcp` acts as an independent WebDAV sync client. It reads and writes the remote `DoLaToDo/data.json` using the exact same entity-level Last-Writer-Wins (LWW) merge, tombstone deletes, and `ETag` / `If-Match` conflict retry used by the desktop and mobile apps.

```mermaid
flowchart TB
    subgraph AI["AI Clients & Agents"]
        CC["Claude Code / Cursor /<br/>Claude Desktop (stdio)"]
        Cloud["Cloud Agent / Remote MCP<br/>(Streamable HTTP / CLI)"]
    end

    subgraph Bridge["dolatodo-mcp (Node 20+)"]
        MCP["MCP Server<br/>(15 todo_* tools)"]
        CLI["todo CLI<br/>(JSON & human output)"]
        Core["Shared LWW Merge +<br/>If-Match Conflict Retry"]
        MCP --> Core
        CLI --> Core
    end

    WD[("Your WebDAV Server<br/>DoLaToDo/data.json")]

    subgraph Apps["Your Devices"]
        Desk["Desktop App<br/>(auto-sync ~5 min)"]
        Mob["Mobile App<br/>(foreground >60s / bg ~15 min)"]
    end

    CC --> MCP
    Cloud --> MCP
    Cloud --> CLI
    Core <-->|"GET / PUT / MKCOL"| WD
    WD <--> Desk
    WD <--> Mob
```

- **Prerequisite**: Enable **Settings → WebDAV Multi-Device Sync** in DoLaToDo and run one sync so `DoLaToDo/data.json` exists remotely.
- **No Local File Edits**: The bridge never edits local `todo-data.json` and never touches `settings`, `deviceId`, or `lastSyncAt`.
- **Node.js Requirement**: Node.js **20 or higher**.

---

## 2. Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `TODO_WEBDAV_URL` | Yes | WebDAV folder URL (auto-appends `DoLaToDo/data.json`) or full `data.json` URL |
| `TODO_WEBDAV_USER` | Yes | WebDAV login username / email |
| `TODO_WEBDAV_PASSWORD` | Yes | WebDAV **App Password** (used verbatim without trimming) |
| `TODO_AGENT_ID` | No | Agent identifier written to `updatedBy` (default `agent:unknown`) |
| `TODO_TIMEZONE` | No | Default IANA timezone (e.g. `Asia/Shanghai`, `America/Los_Angeles`) for wall-clock reminders (`YYYY-MM-DD HH:mm`) |
| `TODO_MCP_TOKEN` | HTTP mode | Non-empty Bearer token required when running `--http` |
| `TODO_HTTP_PORT` | HTTP mode | Listening port for `--http` (default `8787`) |

**URL Resolution Rule**:
```text
https://dav.jianguoyun.com/dav/Todo                     -> .../Todo/DoLaToDo/data.json
https://dav.jianguoyun.com/dav/Todo/DoLaToDo/data.json -> used as-is
```

> [!TIP]
> You can copy a pre-filled redacted config directly from **Settings → Sync & Data → AI Agent Integration** in the desktop or mobile app:
>
> ![In-App AI Agent Integration Guide](screenshots/desktop-agent-bridge-en.png)

---

## 3. MCP Client Setup (stdio — Recommended)

### Option A: `.mcp.json` / Client JSON Config (Claude Code, Cursor, Claude Desktop, Cherry Studio)

On a computer with the desktop app, use the config copied from **Settings → Sync & Data → AI Agent Integration** (`node` plus a local script path, nothing to download). Elsewhere, `npx` runs it from the GitHub release (it is not on npm):

```json
{
  "mcpServers": {
    "dolatodo": {
      "command": "npx",
      "args": ["-y", "https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz"],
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

### Option B: Claude Code CLI Registration

```bash
claude mcp add dolatodo \
  --env TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo' \
  --env TODO_WEBDAV_USER='you@example.com' \
  --env TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>' \
  --env TODO_AGENT_ID='agent:claude-code' \
  -- npx -y https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

Verify registration with `claude mcp list`. Every MCP tool returns a structured JSON envelope; failures set `isError: true` with `error.code`.

---

## 4. Streamable HTTP Mode (Remote & Cloud Agents)

Run the MCP server over stateful Streamable HTTP with Bearer authentication:

```bash
export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'
export TODO_MCP_TOKEN='<STRONG_RANDOM_TOKEN>'
export TODO_HTTP_PORT=8787

npx -y https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz --http
```

- Listens on `127.0.0.1:8787` (`POST`, `GET`, `DELETE` on `/mcp`).
- Every request must include `Authorization: Bearer <TODO_MCP_TOKEN>` (missing/wrong token returns `401`).
- **Stateful Sessions & Elicitation**: `initialize` returns an `Mcp-Session-Id` response header that subsequent requests must include. Bidirectional SSE stays active so the server can send `elicitation/create` confirmations when creating lists or groups.
- **TLS**: No built-in TLS — place behind a reverse proxy (Caddy / Nginx) or VPN for remote access.

Client config example:

```json
{
  "mcpServers": {
    "dolatodo": {
      "type": "http",
      "url": "http://127.0.0.1:8787/mcp",
      "headers": {
        "Authorization": "Bearer ${TODO_MCP_TOKEN}"
      }
    }
  }
}
```

---

## 5. Safety & Confirmation Policy

Destructive or structural operations are guarded before any WebDAV request is sent:

```mermaid
sequenceDiagram
    actor User
    participant Client as AI Client (MCP)
    participant Server as dolatodo-mcp
    participant WebDAV as WebDAV data.json

    Note over Client,Server: Creating a list or group (todo_create_list / todo_create_group)
    Client->>Server: call tool (name, groupId?)
    Server->>Client: elicitation/create (ask user to confirm)
    Client->>User: Show confirmation dialog
    alt User approves
        User-->>Client: Accept & check confirm
        Client-->>Server: Confirmed
        Server->>WebDAV: GET + merge + PUT (If-Match)
        Server-->>Client: ok: true (created entity)
    else User declines or client unsupported
        Client-->>Server: Declined / Unsupported
        Server-->>Client: USER_DECLINED or CONFIRMATION_UNSUPPORTED (zero WebDAV writes)
    end
```

- **`todo_delete_task`**: Requires explicit `confirm: true` (soft-deletes via tombstone). Omitting it returns `INVALID_INPUT` without writing.
- **`todo_create_list` / `todo_create_group`**: Triggers MCP `elicitation/create` before touching WebDAV. Clients that do not support elicitation receive `CONFIRMATION_UNSUPPORTED` (it will never silently create).
- **Name validation**: Trimmed, non-empty, max 100 chars, case-insensitively unique among active entities.

---

## 6. MCP Tools Reference (15 Tools)

| Tool | Parameters | Description |
| --- | --- | --- |
| `todo_list_lists` | *(none)* | List all active task lists and IDs |
| `todo_list_groups` | *(none)* | List all active list groups and IDs |
| `todo_create_list` | `name`, `groupId?` | Create a list (prompts user via elicitation first) |
| `todo_create_group` | `name` | Create a list group (prompts user via elicitation first) |
| `todo_list_tasks` | `filter?: "all" \| "myDay" \| "today" \| "overdue" \| "completed"`, `listId?`, `search?` | Query tasks (default `all` = incomplete tasks) |
| `todo_get_task` | `id` | Fetch full task details including steps |
| `todo_create_task` | `title`, `listId?`, `notes?`, `dueDate?`, `dueTime?`, `importance?: "normal" \| "high"`, `myDay?: boolean \| "YYYY-MM-DD"`, `steps?: string[]`, `reminderAt?: string \| number`, `reminderInMinutes?: number`, `timeZone?: string` | Create a new task |
| `todo_update_task` | `id`, `title?`, `notes?`, `dueDate?`, `dueTime?`, `importance?`, `myDay?`, `reminderAt?`, `reminderInMinutes?`, `clearReminder?`, `timeZone?` | Update task fields (`null` clears nullable fields) |
| `todo_complete_task` | `id`, `completed?: boolean` | Mark task completed/incomplete (auto-spawns next recurrence) |
| `todo_set_my_day` | `id`, `date: "YYYY-MM-DD" \| "today" \| "tomorrow" \| null` | Add to or remove from *My Day* |
| `todo_add_step` | `taskId`, `title` | Add a subtask step |
| `todo_toggle_step` | `taskId`, `stepId` | Toggle subtask completion |
| `todo_delete_step` | `taskId`, `stepId` | Delete a subtask step |
| `todo_move_task` | `id`, `listId` | Move a task to another list |
| `todo_delete_task` | `id`, `confirm: true` | Soft-delete task with tombstone (`confirm: true` required) |

### Reminder Input Formats

| Format | Example | Timezone Required? |
| --- | --- | --- |
| ISO 8601 with offset / `Z` | `2026-12-02T09:00:00+08:00` | No |
| Epoch milliseconds | `1796115600000` | No |
| Wall-clock date & time | `2026-12-02 09:00` or `2026-12-02T09:00` | Yes (`timeZone` / `--timezone` or `TODO_TIMEZONE`) |
| Relative duration | `reminderInMinutes: 30` / `--remind-in 30m` (`2h`, `1d`) | No |

- Past timestamps are rejected (`INVALID_INPUT`).
- Reminders less than **20 minutes** from now or when `settings.reminderEnabled` is `false` succeed with a `warnings` array in the JSON envelope (giving devices time to sync before scheduling native notifications).

---

## 7. Standalone `todo` CLI Reference

Install globally to register `todo`, `todo-mcp`, and `dolatodo-mcp`:

```bash
npm install -g https://github.com/wayner6/DoLaToDo/releases/latest/download/dolatodo-mcp.tgz
```

Set your environment variables (Bash / PowerShell):

```bash
export TODO_WEBDAV_URL='https://dav.jianguoyun.com/dav/Todo'
export TODO_WEBDAV_USER='you@example.com'
export TODO_WEBDAV_PASSWORD='<YOUR_WEBDAV_APP_PASSWORD>'
export TODO_AGENT_ID='agent:cli'
```

Common commands (all support `--json`, `--dry-run`, `--agent <name>`):

```bash
# Read
todo lists --json
todo groups --json
todo tasks --myday --json            # all | --myday | --today | --overdue | --completed
todo tasks --search "roadmap" --json
todo task <taskId> --json

# Create & Update
todo add "Review Q4 roadmap" --due tomorrow --time 15:00 --importance high --myday --step "Draft outline"
todo add "Call Mom" --remind-in 30m
todo add "Catch flight" --remind "2026-12-10 09:00" --timezone Asia/Shanghai
todo update <taskId> --due 2026-12-12 --notes "Updated scope"
todo update <taskId> --no-remind
todo add "Meeting" --block "tomorrow 14:00-15:00"   # time block; --block "" clears it
todo complete <taskId>
todo myday <taskId> --remove

# Steps, Move, Delete & Structure
todo step add <taskId> "Confirm venue"
todo step toggle <taskId> <stepId>
todo move <taskId> --list list_work
todo delete <taskId> --yes           # requires --yes after user approval
todo list add "Work" --confirm       # requires --confirm after user approval
todo group add "Personal" --confirm
```

---

## 8. Limits, Security & Error Codes

- **Security**: Always use a scoped **WebDAV App Password**; keep secrets in env vars or a secret manager; never enable legacy E2E encryption on the WebDAV file used with the bridge (the bridge expects plain JSON).
- **Not Supported by Bridge**: Attachments, renaming/deleting lists or groups, moving lists across groups, themes, or modifying app settings.
- **Sync Cadence**: Desktop syncs ~every 5 min; mobile foreground >60s / background ~15 min.

### Error Codes & CLI Exit Codes

| Error Code | Exit Code | Typical Cause | Resolution |
| --- | --- | --- | --- |
| `CONFIG_MISSING` | `2` | Missing WebDAV env vars or non-http(s) URL | Enable WebDAV in the app and set `TODO_WEBDAV_URL`, `TODO_WEBDAV_USER`, `TODO_WEBDAV_PASSWORD` |
| `AUTH_FAILED` | `5` | Wrong credentials or main login password used | Use a dedicated **WebDAV App Password** and verify username |
| `NETWORK_ERROR` | `5` | DNS failure, proxy issue, timeout (30s), or non-2xx status | Check network/URL reachability |
| `REMOTE_NOT_FOUND` | `4` | Remote `data.json` does not exist yet | Sync once in DoLaToDo to initialize remote file |
| `REMOTE_INVALID` | `4` | URL points to a non-Todo file | Verify `TODO_WEBDAV_URL` |
| `ENCRYPTED_OR_INVALID_REMOTE` | `4` | Remote file is encrypted or corrupted JSON | Disable legacy encryption and re-sync plain JSON from the app |
| `CONFLICT` | `3` | Repeated HTTP 412 concurrent writes | Re-read tasks and retry in smaller batches |
| `NOT_FOUND` | `2` | Task / list / group / step ID not found or deleted | Re-fetch IDs via `todo_list_tasks` / `todo_list_lists` |
| `INVALID_INPUT` | `2` | Invalid arguments, missing `confirm: true`, past reminder, or wall-clock reminder missing timezone | Fix parameters per error message |
| `USER_DECLINED` | `2` | User declined creation or CLI missing `--confirm` | Ask user before retrying with confirmation |
| `CONFIRMATION_UNSUPPORTED` | `2` | MCP client does not support elicitation | Use an elicitation-capable client (e.g. Claude Code) or create the list/group in the app |
| `UNAUTHORIZED` | HTTP `401` | Missing or invalid HTTP Bearer token | Set `TODO_MCP_TOKEN` and send `Authorization: Bearer <token>` |
| `INTERNAL` | `1` | Unexpected internal error | Capture full error log for troubleshooting |
